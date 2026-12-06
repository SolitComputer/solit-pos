// src/app/api/service/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { SERVICE_VIEW_ROLES, SERVICE_TEKNISI_ROLES, SERVICE_CREATE_ROLES, expandRolesWithParents, hasAnyRole } from "@/lib/permissions";
import { createClient } from "@supabase/supabase-js";
import type { ServiceStatus } from "@/types/service";
import { recordOutflow } from "@/lib/accessoryOutflow";
import { markLoansSoldOnSale } from "@/lib/itemLoanSync"; //  NEW — unit dipakai service → pinjaman jadi "Terjual"
import { AKUN, jakartaDate, periodFromDate, totalOf } from "@/lib/accounting";
import { draftToLineRows } from "@/lib/accountingSource";

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

// Insert 1 jurnal MANUAL instan (dipakai saat Simpan Sparepart). Best-effort:
// kalau gagal, dicatat ke log & pencatatan sparepart tetap lanjut.
async function insertSparepartJournal(
  supabase: ReturnType<typeof getAdmin>,
  opts: { nominal: number; debit: string; kredit: string; keterangan: string; userId: string }
) {
  try {
    const tanggal = jakartaDate(new Date().toISOString());
    const period = periodFromDate(tanggal);
    const lines = [
      { account_code: opts.debit, side: "DEBIT" as const, nominal: opts.nominal },
      { account_code: opts.kredit, side: "KREDIT" as const, nominal: opts.nominal },
    ];
    const { data: entry, error } = await supabase
      .from("journal_entries")
      .insert({
        period, tanggal, keterangan: opts.keterangan,
        ref: null, source_type: "MANUAL", source_id: null,
        source_category: "SPAREPART_SERVICE",
        total: totalOf(lines), created_by: opts.userId,
      })
      .select("id").single();
    if (error || !entry) { console.error("[sparepart jurnal] entry:", error?.message); return; }

    const { error: lineErr } = await supabase.from("journal_lines").insert(draftToLineRows(entry.id, lines));
    if (lineErr) {
      await supabase.from("journal_entries").delete().eq("id", entry.id);
      console.error("[sparepart jurnal] lines:", lineErr.message);
      return;
    }
    await supabase.from("journal_audit_logs").insert({
      entry_id: entry.id, period, action: "CREATE",
      before_data: null, after_data: { tanggal, keterangan: opts.keterangan, lines },
      changed_by: opts.userId,
    });
  } catch (e) {
    console.error("[sparepart jurnal] exception:", e);
  }
}

// Jurnal SEMUA modal sparepart milik 1 service, dipanggil saat status jadi
// Selesai/Gagal. Modal diambil dari 2 sumber:
//   1. accessory_outflows (source=service, status active) → modal STOK, D450/K170
//   2. biaya_sparepart di service_orders → modal MANUAL, D460/K171
// Anti-dobel: cuma dipanggil sekali, di transisi menuju DONE/GAGAL_DIPERBAIKI.
// Kalau outflow sudah pernah dijurnal (mis. data lama), skip lewat flag di notes.
async function journalSparepartOnCompletion(
  supabase: ReturnType<typeof getAdmin>,
  opts: { serviceId: string; nama: string | null; userId: string }
) {
  const { serviceId, nama, userId } = opts;

  // ── 1) Modal STOK dari accessory_outflows ──
  const { data: outflows } = await supabase
    .from("accessory_outflows")
    .select("id, accessory_id, unit_id, qty, notes")
    .eq("source_type", "service")
    .eq("service_id", serviceId)
    .eq("status", "active");

  let modalStok = 0;
  const sns: string[] = [];
  if (outflows && outflows.length > 0) {
    const accIds = [...new Set(outflows.map((o: any) => o.accessory_id).filter(Boolean))];
    const unitIds = outflows.map((o: any) => o.unit_id).filter(Boolean) as string[];
    const [{ data: accRows }, { data: unitRows }] = await Promise.all([
      accIds.length
        ? supabase.from("accessories").select("id, buy_price").in("id", accIds)
        : Promise.resolve({ data: [] as any[] }),
      unitIds.length
        ? supabase.from("accessory_units").select("id, serial_number, buy_price").in("id", unitIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const accBuyMap = new Map((accRows ?? []).map((a: any) => [a.id, Math.round(Number(a.buy_price ?? 0))]));
    const unitInfoMap = new Map(
      (unitRows ?? []).map((u: any) => [u.id, { sn: u.serial_number as string, buy: Math.round(Number(u.buy_price ?? 0)) }])
    );

    for (const o of outflows as any[]) {
      const info = o.unit_id ? unitInfoMap.get(o.unit_id) : undefined;
      if (info?.sn) sns.push(info.sn);
      const unitBuy = info?.buy ?? 0;
      modalStok += (unitBuy > 0 ? unitBuy : (accBuyMap.get(o.accessory_id) ?? 0)) * Number(o.qty || 1);
    }
  }

  if (modalStok > 0) {
    const keterangan = `Sparepart · ${nama ?? "—"}${sns.length ? ` · ${sns.join(", ")}` : ""}`;
    await insertSparepartJournal(supabase, {
      nominal: modalStok,
      debit: AKUN.BIAYA_PRINTILAN,  // 450
      kredit: AKUN.AKSESORIS,        // 170
      keterangan,
      userId,
    });
  }

  // ── 2) Modal MANUAL dari biaya_sparepart ──
  const { data: svc } = await supabase
    .from("service_orders")
    .select("biaya_sparepart")
    .eq("id", serviceId)
    .single();

  const modalManual = Math.round(Number(svc?.biaya_sparepart ?? 0));
  if (modalManual > 0) {
    await insertSparepartJournal(supabase, {
      nominal: modalManual,
      debit: AKUN.MODAL_SERVICE_KELUAR, // 460
      kredit: AKUN.AKSESORIS_SERVICE,    // 171
      keterangan: `Sparepart · ${nama ?? "—"}`,
      userId,
    });
  }
}

async function getAuthUser(req: NextRequest) {
  const token = req.cookies.get("token")?.value;
  if (!token) return null;
  return verifyToken(token);
}

// Sama seperti middleware.ts — expand role PKL ke parent-nya (mis. PKL_CUSTOMER_SERVICE
// → CUSTOMER_SERVICE) supaya konsisten dengan pengecekan akses di level middleware.
function getEffectiveRoles(user: { role: string; roles?: string[] }): string[] {
  return expandRolesWithParents(user.roles ?? [user.role]);
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  if (!hasAnyRole(getEffectiveRoles(user), SERVICE_VIEW_ROLES))
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ success: false, message: "ID tidak valid" }, { status: 400 });

  const supabase = getAdmin();
  const { data, error } = await supabase
    .from("service_orders")
    .select(`
        *,
        created_by_user:users!service_orders_created_by_fkey(id, name),
        dikerjakan_by_user:users!service_orders_dikerjakan_by_fkey(id, name),
        diambil_by_user:users!service_orders_diambil_by_fkey(id, name),
        payment_by_user:users!service_orders_payment_by_fkey(id, name)
      `)
    .eq("id", id)
    .single();

  if (error || !data)
    return NextResponse.json({ success: false, message: "Data tidak ditemukan" }, { status: 404 });

  const { data: logs } = await supabase
    .from("service_order_logs")
    .select("*, changed_by_user:users!service_order_logs_changed_by_fkey(id, name)")
    .eq("service_order_id", id)
    .order("changed_at", { ascending: true });

  return NextResponse.json({ success: true, data: { ...data, logs: logs ?? [] } });
}

// ── PATCH /api/service/[id] ───────────────────────────────────────────────────
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  if (!hasAnyRole(getEffectiveRoles(user), SERVICE_VIEW_ROLES))
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ success: false, message: "ID tidak valid" }, { status: 400 });

  const body = await req.json();
  const {
    action,
    alasan,
    hasil_analisa,
    estimasi_harga,
    payment_amount,
    payment_note,
    payment_method,
    accessories_used,
    payment_status, //  NEW
    total_tagihan, //  NEW
    cicilan_amount, //  NEW
    payment_proof_url, //  NEW — url foto bukti transfer
    sparepart_mode,    //  NEW — "stock" | "manual"
    sparepart_modal,   //  NEW — modal input manual
    sparepart_entry,   //  NEW — baris siap-tampil "label§harga" utk kolom Sparepart
    catatan_pengerjaan, //  NEW — catatan progres pengerjaan teknisi
  } = body as {
    action: string;
    alasan?: string;
    hasil_analisa?: string;
    estimasi_harga?: number;
    payment_amount?: number;
    payment_note?: string;
    payment_method?: string;
    accessories_used?: { accessory_id: string; unit_id?: string; qty: number }[];
    payment_status?: "LUNAS" | "DP"; //  NEW
    total_tagihan?: number; //  NEW
    cicilan_amount?: number; //  NEW
    payment_proof_url?: string | null; //  CHANGED — izinkan null utk hapus foto dari action "update_payment"
    sparepart_mode?: "stock" | "manual"; //  NEW
    sparepart_modal?: number; //  NEW
    sparepart_entry?: string; //  NEW
    catatan_pengerjaan?: string; //  NEW
  };

  const supabase = getAdmin();
  const { data: current, error: fetchErr } = await supabase
    .from("service_orders")
    .select("*")
    .eq("id", id)
    .single();

  if (fetchErr || !current)
    return NextResponse.json({ success: false, message: "Order tidak ditemukan" }, { status: 404 });

  const oldStatus: ServiceStatus = current.status;
  let newStatus: ServiceStatus;
  let updatePayload: Record<string, unknown> = {};
  let logCatatan = "";

  //  NEW — dipakai buat cek boleh/tidaknya aksi bayar-di-muka & pelunasan
  const isOrderSelesai = oldStatus === "DONE" || oldStatus === "GAGAL_DIPERBAIKI";
  const isOrderAktif = oldStatus === "ANTRIAN" || oldStatus === "SEDANG_DIKERJAKAN" || oldStatus === "MENUNGGU_SPAREPART";

  switch (action) {
    case "mulai":
      if (!hasAnyRole(getEffectiveRoles(user), SERVICE_TEKNISI_ROLES))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      if (oldStatus !== "ANTRIAN" && oldStatus !== "MENUNGGU_SPAREPART")
        return NextResponse.json({ success: false, message: `Status '${oldStatus}' tidak valid` }, { status: 400 });
      newStatus = "SEDANG_DIKERJAKAN";
      updatePayload = {
        dikerjakan_by: user.id,
        tanggal_mulai: current.tanggal_mulai ?? new Date().toISOString(),
        ...(estimasi_harga !== undefined ? { estimasi_harga: Number(estimasi_harga) } : {}),
      };
      logCatatan = estimasi_harga
        ? `Mulai dikerjakan · Estimasi: Rp ${Number(estimasi_harga).toLocaleString("id-ID")}`
        : "Mulai dikerjakan";
      break;

    //  NEW — simpan catatan progres. HANYA saat SEDANG_DIKERJAKAN, ditimpa tiap simpan.
    case "update_catatan": {
      if (!hasAnyRole(getEffectiveRoles(user), SERVICE_TEKNISI_ROLES))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      if (oldStatus !== "SEDANG_DIKERJAKAN")
        return NextResponse.json({ success: false, message: "Catatan hanya bisa diisi saat status Sedang Dikerjakan" }, { status: 400 });
      newStatus = oldStatus; // status tidak berubah
      const catatanClean = (catatan_pengerjaan ?? "").toString().trim();
      updatePayload = { catatan_pengerjaan: catatanClean || null };
      logCatatan = catatanClean ? "Catatan pengerjaan diperbarui" : "Catatan pengerjaan dikosongkan";
      break;
    }

    case "sparepart": {
      //  CHANGED — dicatat dari Data Services (CS + teknisi + full access), bukan aksi khusus teknisi
      //  CHANGED — tambahkan admin agar +Tambah Sparepart dari Riwayat (admin-only) dijamin lolos.
      //  Teknisi/CS tetap diizinkan karena action ini dipakai bersama di Data Services.
      if (!hasAnyRole(getEffectiveRoles(user), [...SERVICE_TEKNISI_ROLES, "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE", "ADMIN", "PROGRAMMER", "ASISTEN_CEO"]))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      //  CHANGED — tidak wajib SEDANG_DIKERJAKAN & TIDAK mengubah status perbaikan teknisi.
      //  Boleh dicatat selama order masih aktif, sudah selesai tapi belum diambil,
      //  ATAU sudah masuk Riwayat (SUDAH_DIAMBIL/TIDAK_JADI) — biar sparepart yg lupa
      //  dicatat masih bisa ditambahkan belakangan dari halaman Riwayat.
      const isOrderRiwayat = oldStatus === "SUDAH_DIAMBIL" || oldStatus === "TIDAK_JADI"; //  NEW
      //  NEW — khusus order yang SUDAH di Riwayat: pencatatan sparepart HANYA admin.
      //  Teknisi/CS tetap boleh untuk order aktif/DONE di Data Services — tidak kena blok ini.
      if (isOrderRiwayat && !hasAnyRole(getEffectiveRoles(user), ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"]))
        return NextResponse.json({ success: false, message: "Order sudah di Riwayat — hanya admin yang boleh menambah sparepart" }, { status: 403 });
      if (!isOrderAktif && oldStatus !== "DONE" && !isOrderRiwayat)
        return NextResponse.json({ success: false, message: "Order sudah tidak aktif, sparepart tidak bisa dicatat" }, { status: 400 });
      newStatus = oldStatus; //  CHANGED — status tidak berubah, cuma catat part/biaya
      logCatatan = alasan ? `Sparepart dicatat: ${alasan}` : "Sparepart dicatat";

      const ketServis = (alasan ?? "").trim() || "Sparepart";

      //  NEW — entri kolom "Sparepart": pakai sparepart_entry (label§harga) kalau ada, fallback ke keterangan
      const entryText = (sparepart_entry ?? "").toString().trim() || ketServis;
      const prevSpareItems = (current.sparepart_items ?? "").toString().trim();
      const mergedSpareItems = prevSpareItems ? `${prevSpareItems}\n${entryText}` : entryText;

      if (accessories_used && accessories_used.length > 0) {
        // ── DARI STOK → cuma catat keluarnya stok. Jurnal muncul sbg DRAFT PENDING
        //    (buildSparepartDrafts) utk dikonfirmasi — bukan jurnal instan.
        const usedUnitIds: string[] = []; //  NEW — unit ber-SN yang keluar utk sparepart
        for (const acc of accessories_used) {
          if (acc.unit_id) {
            await supabase.from("accessory_units").update({ status: "KELUAR" }).eq("id", acc.unit_id);
            usedUnitIds.push(acc.unit_id); //  NEW
          }
          await recordOutflow({
            accessory_id: acc.accessory_id,
            unit_id: acc.unit_id || null,
            source_type: "service",
            service_id: id,
            qty: acc.qty,
            notes: `Sparepart service · ${ketServis}`,
            taken_by_role: "TEKNISI",
            created_by: user.id,
          });
          await supabase.rpc("decrement_accessory_stock", {
            p_accessory_id: acc.accessory_id,
            p_qty: acc.qty,
          });
        }
        //  NEW — unit yg dipakai kalau lagi DIPINJAM → pinjaman jadi "Terjual" & masuk Riwayat
        try { await markLoansSoldOnSale(supabase, usedUnitIds, `SERVICE-${current.no_urut || id}`); } catch { /* best-effort */ }
        updatePayload = {};
      } else if (sparepart_mode === "manual" && Number(sparepart_modal) > 0) {
        // ── MANUAL → simpan modal di biaya_sparepart. Draft pending yang jurnalkan.
        updatePayload = { biaya_sparepart: Math.round(Number(sparepart_modal)) };
      } else {
        updatePayload = {};
      }
      updatePayload = { ...updatePayload, sparepart_items: mergedSpareItems };
      break;
    }

    case "done":
      if (!hasAnyRole(getEffectiveRoles(user), SERVICE_TEKNISI_ROLES))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      if (oldStatus !== "SEDANG_DIKERJAKAN" && oldStatus !== "ANTRIAN" && oldStatus !== "MENUNGGU_SPAREPART")
        return NextResponse.json({ success: false, message: "Status tidak valid" }, { status: 400 });
      newStatus = "DONE";
      updatePayload = {
        dikerjakan_by: user.id,
        tanggal_selesai: new Date().toISOString(),
        ...(hasil_analisa ? { hasil_analisa } : {}),
        // Payment jika langsung diisi saat done
        ...(payment_amount !== undefined ? {
          payment_amount,
          payment_note: payment_note || null,
          payment_method: payment_method || "CASH",
          payment_by: user.id,
          payment_confirmed_at: new Date().toISOString(),
        } : {}),
      };
      logCatatan = payment_amount
        ? `Selesai · Biaya: Rp ${payment_amount.toLocaleString("id-ID")}`
        : "Pekerjaan selesai";

      if (accessories_used && accessories_used.length > 0) {
        const usedUnitIds: string[] = []; //  NEW — unit ber-SN yang keluar saat Selesai
        for (const acc of accessories_used) {
          if (acc.unit_id) {
            await supabase.from("accessory_units").update({ status: "KELUAR" }).eq("id", acc.unit_id);
            usedUnitIds.push(acc.unit_id); //  NEW
          }
          await recordOutflow({
            accessory_id: acc.accessory_id,
            unit_id: acc.unit_id || null,
            source_type: "service",
            service_id: id,
            qty: acc.qty,
            notes: `Dipakai untuk servis ${current.no_urut || id}`,
            taken_by_role: "TEKNISI",
            created_by: user.id,
          });
          await supabase.rpc("decrement_accessory_stock", {
            p_accessory_id: acc.accessory_id,
            p_qty: acc.qty,
          });
        }
        //  NEW — unit yg dipakai kalau lagi DIPINJAM → pinjaman jadi "Terjual" & masuk Riwayat
        try { await markLoansSoldOnSale(supabase, usedUnitIds, `SERVICE-${current.no_urut || id}`); } catch { /* best-effort */ }
      }

      //  CHANGED — sparepart kini dijurnal SAAT ditambahkan (case "sparepart"), tidak lagi di sini (hindari dobel).
      break;

    case "gagal_diperbaiki":
      // ✅ NEW: teknisi tidak bisa perbaiki
      if (!hasAnyRole(getEffectiveRoles(user), SERVICE_TEKNISI_ROLES))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      if (oldStatus !== "SEDANG_DIKERJAKAN" && oldStatus !== "MENUNGGU_SPAREPART" && oldStatus !== "ANTRIAN")
        return NextResponse.json({ success: false, message: "Status tidak valid" }, { status: 400 });
      if (!alasan?.trim())
        return NextResponse.json({ success: false, message: "Alasan wajib diisi" }, { status: 400 });
      newStatus = "GAGAL_DIPERBAIKI";
      updatePayload = {
        dikerjakan_by: user.id,
        tanggal_selesai: new Date().toISOString(),
        alasan_tidak_jadi: alasan.trim(),
      };
      logCatatan = `Gagal diperbaiki: ${alasan.trim()}`;
      //  CHANGED — sparepart sudah dijurnal saat ditambahkan; tidak dijurnal lagi di sini.
      break;

    case "diambil":
      if (oldStatus !== "DONE" && oldStatus !== "GAGAL_DIPERBAIKI")
        return NextResponse.json({ success: false, message: "Status tidak valid untuk diambil" }, { status: 400 });

      //  NEW — kalau ada nominal payment yang ditagihkan (bukan Garansi gratis), foto bukti wajib
      if (payment_amount !== undefined && payment_amount > 0 && !payment_proof_url?.toString().trim()) {
        return NextResponse.json({ success: false, message: "Foto bukti pembayaran wajib diupload" }, { status: 400 });
      }

      if (payment_status === "DP") {
        //  NEW — bayar DP: order TETAP di status semula (DONE/GAGAL_DIPERBAIKI), belum diambil
        if (!payment_amount || payment_amount <= 0)
          return NextResponse.json({ success: false, message: "Nominal DP wajib diisi" }, { status: 400 });
        newStatus = oldStatus;
        updatePayload = {
          payment_status: "DP",
          total_tagihan: total_tagihan ?? payment_amount,
          payment_amount,
          payment_note: payment_note || null,
          payment_method: payment_method || "CASH",
          payment_proof_url: payment_proof_url?.toString().trim() || null, //  NEW
          payment_by: user.id,
          payment_confirmed_at: new Date().toISOString(),
        };
        logCatatan = `DP diterima · Rp ${payment_amount.toLocaleString("id-ID")} dari total Rp ${Number(total_tagihan ?? payment_amount).toLocaleString("id-ID")}`;
      } else {
        newStatus = "SUDAH_DIAMBIL";
        updatePayload = {
          diambil_by: user.id,
          tanggal_diambil: new Date().toISOString(),
          ...(payment_amount !== undefined && payment_amount > 0 ? {
            payment_amount,
            payment_status: "LUNAS", //  NEW
            total_tagihan: total_tagihan ?? payment_amount, //  NEW
            payment_note: payment_note || null,
            payment_method: payment_method || "CASH",
            payment_proof_url: payment_proof_url?.toString().trim() || null, //  NEW
            payment_by: user.id,
            payment_confirmed_at: new Date().toISOString(),
          } : {}),
        };
        logCatatan = payment_amount
          ? `Laptop sudah diambil · Biaya: Rp ${payment_amount.toLocaleString("id-ID")}`
          : "Laptop sudah diambil pelanggan";
      }
      break;

    //  NEW — pelunasan sisa DP (bisa dari halaman Selesai ATAU dari Antrian/bayar di muka)
    case "bayar_lunas": {
      if (current.payment_status !== "DP")
        return NextResponse.json({ success: false, message: "Order ini tidak dalam status DP" }, { status: 400 });
      if (!isOrderSelesai && !isOrderAktif)
        return NextResponse.json({ success: false, message: "Status tidak valid" }, { status: 400 });

      const totalTagihanLunas = Number(current.total_tagihan ?? 0);
      const sisaLunas = totalTagihanLunas - Number(current.payment_amount ?? 0);

      //  NEW — cuma tandai "diambil" kalau servisnya memang SUDAH selesai dikerjakan
      newStatus = oldStatus; //  CHANGED — pelunasan TIDAK langsung "diambil"; konfirmasi Diambil terpisah (2 langkah)
      updatePayload = {
        payment_amount: totalTagihanLunas,
        payment_status: "LUNAS",
        payment_confirmed_at: new Date().toISOString(),
      };
      logCatatan = `Pelunasan sisa DP · Rp ${sisaLunas.toLocaleString("id-ID")} · Total lunas Rp ${totalTagihanLunas.toLocaleString("id-ID")}`;
      break;
    }

    //  NEW — cicilan sebagian dari sisa DP (bisa dari halaman Selesai ATAU Antrian/bayar di muka)
    case "bayar_cicilan": {
      if (current.payment_status !== "DP")
        return NextResponse.json({ success: false, message: "Order ini tidak dalam status DP" }, { status: 400 });
      if (!isOrderSelesai && !isOrderAktif)
        return NextResponse.json({ success: false, message: "Status tidak valid" }, { status: 400 });
      if (!cicilan_amount || cicilan_amount <= 0)
        return NextResponse.json({ success: false, message: "Nominal cicilan wajib diisi" }, { status: 400 });

      const totalTagihanCicil = Number(current.total_tagihan ?? 0);
      const sudahDibayar = Number(current.payment_amount ?? 0);
      const totalBaru = sudahDibayar + cicilan_amount;
      const sudahLunas = totalBaru >= totalTagihanCicil;

      newStatus = oldStatus; //  CHANGED — cicilan (walau pas lunas) TIDAK langsung "diambil"; Diambil terpisah
      updatePayload = {
        payment_amount: totalBaru,
        payment_status: sudahLunas ? "LUNAS" : "DP",
        payment_confirmed_at: new Date().toISOString(),
      };
      logCatatan = sudahLunas
        ? `Cicilan Rp ${cicilan_amount.toLocaleString("id-ID")} · Lunas total Rp ${totalBaru.toLocaleString("id-ID")}`
        : `Cicilan Rp ${cicilan_amount.toLocaleString("id-ID")} · Sisa Rp ${(totalTagihanCicil - totalBaru).toLocaleString("id-ID")}`;
      break;
    }

    //  NEW — bayar di muka: servis masih ANTRIAN/dikerjakan, tapi uangnya sudah masuk (lunas atau DP)
    case "bayar_dimuka": {
      //  CHANGED — izinkan juga order yg sudah DONE/GAGAL tapi belum dibayar (tombol Bayar muncul utk mereka juga)
      if (!isOrderAktif && oldStatus !== "DONE" && oldStatus !== "GAGAL_DIPERBAIKI")
        return NextResponse.json({ success: false, message: "Order sudah tidak aktif, tidak bisa dibayar" }, { status: 400 });
      if (current.payment_amount) //  FIX — payment_status bisa default "LUNAS" di DB walau belum ada duit masuk sama sekali
        return NextResponse.json({ success: false, message: "Order ini sudah punya catatan pembayaran. Gunakan tombol Lunas/Cicil." }, { status: 400 });
      if (!payment_amount || payment_amount <= 0)
        return NextResponse.json({ success: false, message: "Nominal pembayaran wajib diisi" }, { status: 400 });
      if (!payment_proof_url?.toString().trim()) //  NEW — foto bukti wajib, backend juga validasi (bukan cuma frontend)
        return NextResponse.json({ success: false, message: "Foto bukti pembayaran wajib diupload" }, { status: 400 });

      const statusBayarDimuka = payment_status === "DP" ? "DP" : "LUNAS";
      const totalTagihanDimuka = statusBayarDimuka === "DP" ? Number(total_tagihan ?? payment_amount) : payment_amount;

      newStatus = oldStatus; // status servis TIDAK berubah — cuma catat pembayarannya
      updatePayload = {
        payment_amount,
        payment_status: statusBayarDimuka,
        total_tagihan: totalTagihanDimuka,
        payment_note: payment_note || null,
        payment_method: payment_method || "CASH",
        payment_proof_url: payment_proof_url.toString().trim(), //  NEW
        payment_by: user.id,
        payment_confirmed_at: new Date().toISOString(),
      };
      logCatatan = statusBayarDimuka === "LUNAS"
        ? `Bayar di muka (LUNAS) · Rp ${payment_amount.toLocaleString("id-ID")}`
        : `DP di muka · Rp ${payment_amount.toLocaleString("id-ID")} dari total Rp ${totalTagihanDimuka.toLocaleString("id-ID")}`;
      break;
    }

    //  NEW — Batal Services (langkah 1). Laptop masih di toko → status DIBATALKAN.
    //  Hanya untuk order yang BELUM ada pembayaran (hindari urusan refund).
    case "batal_service": {
      if (!hasAnyRole(getEffectiveRoles(user), [...SERVICE_TEKNISI_ROLES, "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE"]))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      if (!isOrderAktif && oldStatus !== "DONE" && oldStatus !== "GAGAL_DIPERBAIKI") //  CHANGED — izinkan juga Batal utk order DONE/GAGAL yg belum dibayar
        return NextResponse.json({ success: false, message: "Order sudah tidak aktif" }, { status: 400 });
      if (current.payment_amount)
        return NextResponse.json({ success: false, message: "Order sudah ada pembayaran, tidak bisa dibatalkan" }, { status: 400 });
      if (!alasan?.trim())
        return NextResponse.json({ success: false, message: "Alasan pembatalan wajib diisi" }, { status: 400 });

      //  CHANGED — part yg terlanjur keluar sudah dijurnal saat ditambahkan (D450/K170),
      //  jadi tidak dijurnal lagi di sini. Stok & akuntansi tetap sinkron.
      newStatus = "DIBATALKAN";
      updatePayload = { alasan_tidak_jadi: alasan.trim() };
      logCatatan = `Servis dibatalkan: ${alasan.trim()}`;
      break;
    }

    //  NEW — Batal Services (langkah 2). Laptop yg dibatalkan sudah diambil → masuk Riwayat (TIDAK_JADI).
    case "batal_diambil": {
      if (oldStatus !== "DIBATALKAN")
        return NextResponse.json({ success: false, message: "Status tidak valid" }, { status: 400 });
      newStatus = "TIDAK_JADI";
      updatePayload = {
        diambil_by: user.id,
        tanggal_diambil: new Date().toISOString(),
      };
      logCatatan = "Laptop (dibatalkan) sudah diambil pelanggan";
      break;
    }

    //  NEW — Klaim Garansi: nominal 0, laptop langsung diambil → masuk Riwayat (SUDAH_DIAMBIL)
    case "klaim_garansi": {
      if (!hasAnyRole(getEffectiveRoles(user), [...SERVICE_TEKNISI_ROLES, "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE"]))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      if (!isOrderAktif && oldStatus !== "DONE" && oldStatus !== "GAGAL_DIPERBAIKI")
        return NextResponse.json({ success: false, message: "Order sudah tidak aktif" }, { status: 400 });
      if (current.payment_amount)
        return NextResponse.json({ success: false, message: "Order sudah ada pembayaran, tidak bisa klaim garansi" }, { status: 400 });

      //  CHANGED — sparepart sudah dijurnal saat ditambahkan; tidak dijurnal lagi di sini.
      newStatus = oldStatus; //  CHANGED — garansi tidak langsung diambil; tombol "Diambil" muncul setelah ini
      updatePayload = {
        payment_amount: 0,
        payment_status: "LUNAS",
        total_tagihan: 0,
        payment_method: "CASH",
        payment_note: "Klaim Garansi",
        payment_by: user.id,
        payment_confirmed_at: new Date().toISOString(),
      };
      logCatatan = "Klaim garansi (Rp 0) · menunggu diambil";
      break;
    }

    //  NEW — set/ubah estimasi biaya servis KAPAN SAJA (perkiraan untuk pelanggan).
    //  TIDAK masuk cashflow, TIDAK mengubah status. Dipakai tombol "Estimasi" di Data Services.
    case "set_estimasi": {
      if (!hasAnyRole(getEffectiveRoles(user), [...SERVICE_TEKNISI_ROLES, "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE"]))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      if (estimasi_harga === undefined || !Number.isFinite(Number(estimasi_harga)) || Number(estimasi_harga) < 0)
        return NextResponse.json({ success: false, message: "Estimasi harga wajib diisi dan tidak boleh negatif" }, { status: 400 });
      newStatus = oldStatus;
      updatePayload = { estimasi_harga: Math.round(Number(estimasi_harga)) };
      logCatatan = `Estimasi biaya diperbarui: Rp ${Math.round(Number(estimasi_harga)).toLocaleString("id-ID")}`;
      break;
    }

    //  NEW — Edit data formulir servis (nama, HP, laptop, keluhan, dll).
    //  Boleh KAPAN SAJA termasuk status DONE/GAGAL. TIDAK mengubah status
    //  perbaikan maupun data pembayaran — murni perbaikan data input.
    case "edit": {
      if (!hasAnyRole(getEffectiveRoles(user), SERVICE_CREATE_ROLES))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });

      const trimStr = (v: unknown) => (typeof v === "string" ? v.trim() : "");
      const namaEdit = trimStr(body.nama);
      const noHpEdit = trimStr(body.no_hp);
      const typeLaptopEdit = trimStr(body.type_laptop);
      const keluhanEdit = trimStr(body.keluhan);

      //  Validasi field wajib — konsisten dengan POST /api/service
      if (!namaEdit || !noHpEdit || !typeLaptopEdit || !keluhanEdit)
        return NextResponse.json({ success: false, message: "Nama, No HP, Type Laptop, dan Keluhan wajib diisi." }, { status: 400 });

      //  Cabang — fail-safe ke UTAMA kalau bukan JOGJA (sama seperti POST)
      const branchEdit = body.branch === "JOGJA" ? "JOGJA" : "UTAMA";

      newStatus = oldStatus; //  status TIDAK berubah
      updatePayload = {
        nama: namaEdit,
        no_hp: noHpEdit,
        alamat: trimStr(body.alamat) || null,
        type_laptop: typeLaptopEdit,
        cpu: trimStr(body.cpu) || null,
        ram: trimStr(body.ram) || null,
        storage: trimStr(body.storage) || null,
        kelengkapan: trimStr(body.kelengkapan) || null,
        keluhan: keluhanEdit,
        hasil_analisa: trimStr(body.hasil_analisa) || null,
        branch: branchEdit,
      };
      logCatatan = "Data servis diperbarui (edit)";

      //  NEW — Edit pembayaran (opsional). HANYA admin & HANYA kalau order sudah
      //  punya catatan pembayaran. Tidak mengubah status servis & tidak menyentuh
      //  foto bukti. Untuk LUNAS, total_tagihan ikut nominal (sisa = 0); DP dibiarkan.
      const canEditPayment = hasAnyRole(getEffectiveRoles(user), ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"]);
      if (body.edit_payment === true && canEditPayment && current.payment_confirmed_at != null) {
        const amt = Math.round(Number(body.payment_amount));
        if (!Number.isFinite(amt) || amt < 0)
          return NextResponse.json({ success: false, message: "Nominal pembayaran tidak valid" }, { status: 400 });
        updatePayload = {
          ...updatePayload,
          payment_amount: amt,
          payment_method: trimStr(body.payment_method) || "CASH",
          payment_note: trimStr(body.payment_note) || null,
          ...(current.payment_status === "DP" ? {} : { total_tagihan: amt }),
        };
        logCatatan = `${logCatatan} · payment → Rp ${amt.toLocaleString("id-ID")}`;
      }
      break;
    }

    case "tidak_jadi":
      if (oldStatus !== "DONE")
        return NextResponse.json({ success: false, message: "Hanya DONE yang bisa tidak jadi" }, { status: 400 });
      if (!alasan?.trim())
        return NextResponse.json({ success: false, message: "Alasan wajib diisi" }, { status: 400 });
      newStatus = "TIDAK_JADI";
      updatePayload = { alasan_tidak_jadi: alasan.trim(), tanggal_selesai: null, dikerjakan_by: null };
      logCatatan = `Tidak jadi: ${alasan.trim()}`;
      break;

    case "kembali_antrian":
      if (oldStatus !== "TIDAK_JADI" && oldStatus !== "GAGAL_DIPERBAIKI")
        return NextResponse.json({ success: false, message: "Status tidak valid" }, { status: 400 });
      if (!hasAnyRole(getEffectiveRoles(user), SERVICE_TEKNISI_ROLES))
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
      newStatus = "ANTRIAN";
      updatePayload = { alasan_tidak_jadi: null, tanggal_selesai: null };
      logCatatan = "Dikembalikan ke antrian";
      break;

    // ✅ Update payment saja (tanpa ubah status) — dipakai dari halaman Riwayat Servis
    case "update_payment": {
      //  NEW — edit payment (dari Riwayat) HANYA admin
      if (!hasAnyRole(getEffectiveRoles(user), ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"]))
        return NextResponse.json({ success: false, message: "Hanya admin yang boleh mengedit payment" }, { status: 403 });
      if (payment_amount === undefined || !Number.isFinite(Number(payment_amount)) || Number(payment_amount) < 0)
        return NextResponse.json({ success: false, message: "Jumlah biaya wajib diisi dan tidak boleh negatif" }, { status: 400 });

      //  NEW — susun payload update. payment_proof_url bersifat 3-state:
      //   • undefined  → user tidak menyentuh foto, JANGAN update kolom (biarin foto lama tetap)
      //   • string     → user upload foto baru, update ke url baru
      //   • null       → user hapus foto tanpa ganti, set jadi null
const updatePaymentPayload: Record<string, unknown> = {
    payment_amount,
    payment_status: "LUNAS",
    total_tagihan: payment_amount,
    payment_note: payment_note || null,
    payment_method: payment_method || "CASH",
    payment_by: user.id,
    payment_confirmed_at: new Date().toISOString(),
};

      //  NEW — tangkap url foto lama SEBELUM update, buat dihapus dari storage kalau berubah
      const oldProofUrl = (current as { payment_proof_url?: string | null }).payment_proof_url ?? null;
      let shouldDeleteOldProof = false;
      if (payment_proof_url !== undefined) {
        const newProofUrl = payment_proof_url?.toString().trim() || null;

        //  NEW — validasi URL (defense-in-depth):
        //  Walaupun frontend kita yg generate URL ini, endpoint ini bisa dipanggil dari mana saja.
        //  Pastikan URL harus https:// atau null — cegah input URL aneh (javascript:, data:, dll).
        if (newProofUrl && !newProofUrl.startsWith("https://")) {
          return NextResponse.json({ success: false, message: "URL bukti pembayaran tidak valid" }, { status: 400 });
        }

        updatePaymentPayload.payment_proof_url = newProofUrl;
        //  foto lama perlu dihapus kalau: ada foto lama + url berubah (ganti/hapus)
        shouldDeleteOldProof = !!oldProofUrl && oldProofUrl !== newProofUrl;
      }

      const { data: paid, error: payErr } = await supabase
        .from("service_orders")
        .update(updatePaymentPayload)
        .eq("id", id)
        .select("*")
        .single();
      if (payErr) return NextResponse.json({ success: false, message: payErr.message }, { status: 500 });

      //  NEW — best-effort hapus file foto lama dari storage (gak blok response kalau gagal)
      //  Ini mencegah orphan file numpuk di bucket Supabase Storage.
      if (shouldDeleteOldProof && oldProofUrl) {
        try {
          //  Extract path dari public URL:
          //  https://xxx.supabase.co/storage/v1/object/public/payment-proofs/<path>
          const match = oldProofUrl.match(/\/storage\/v1\/object\/public\/payment-proofs\/(.+)$/);
          if (match?.[1]) {
            const oldPath = decodeURIComponent(match[1]);
            const { error: delErr } = await supabase.storage.from("payment-proofs").remove([oldPath]);
            if (delErr) console.error("[update_payment] gagal hapus foto lama:", delErr.message);
          }
        } catch (e) {
          console.error("[update_payment] exception hapus foto lama:", e);
        }
      }

      //  NEW — catatan log ikut sebut perubahan foto biar audit-trail jelas
      const proofLogSuffix =
        payment_proof_url === undefined
          ? ""
          : payment_proof_url
            ? " · bukti foto diperbarui"
            : " · bukti foto dihapus";

      await supabase.from("service_order_logs").insert({
        service_order_id: id,
        status_from: oldStatus,
        status_to: oldStatus,
        catatan: `Payment diperbarui: Rp ${payment_amount.toLocaleString("id-ID")} · ${payment_method || "CASH"}${proofLogSuffix}`,
        changed_by: user.id,
      });
      return NextResponse.json({ success: true, data: paid });
    }

    default:
      return NextResponse.json({ success: false, message: `Aksi '${action}' tidak dikenal` }, { status: 400 });
  }

  const { data: updated, error: updateErr } = await supabase
    .from("service_orders")
    .update({ status: newStatus, ...updatePayload })
    .eq("id", id)
    .select("*")
    .single();

  if (updateErr) return NextResponse.json({ success: false, message: updateErr.message }, { status: 500 });

  await supabase.from("service_order_logs").insert({
    service_order_id: id,
    status_from: oldStatus,
    status_to: newStatus,
    catatan: logCatatan,
    changed_by: user.id,
  });

  return NextResponse.json({ success: true, data: updated });
}
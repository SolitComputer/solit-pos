import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/services/supabase";
import { withAuth, AuthUser } from "@/lib/auth";
import { logActivity } from "@/lib/activityLogger";
import { SO_ROLES, SO_LIMITED_USER_IDS, expandRolesWithParents } from "@/lib/permissions";

interface Props {
  params: Promise<{ id: string }>;
}

// Sama seperti canSoLaptop() di lib/permissions — role di SO_ROLES bebas SO
// model apa saja; akun di SO_LIMITED_USER_IDS HANYA boleh kalau siap_jual > 0.
// Dicek ulang di sini (bukan cuma di frontend) supaya tidak bisa dibypass
// dengan langsung memanggil endpoint ini. Role di-expand ke parent (PKL dst)
// sama seperti yang sebelumnya dilakukan withAuth(allowedRoles).
// "Siap Jual" dihitung dari laptop_units (bukan kolom di tabel laptops) —
// harus konsisten dengan hitungan siapJualReady di LaptopsContent.tsx
// (status SIAP_JUAL + harga lengkap).
async function countSiapJual(laptopId: string): Promise<number> {
  const { count } = await supabase
    .from("laptop_units")
    .select("id", { count: "exact", head: true })
    .eq("laptop_id", laptopId)
    .eq("status", "SIAP_JUAL")
    .eq("is_price_complete", true);
  return count ?? 0;
}

async function canSoLaptop(user: AuthUser, laptopId: string): Promise<boolean> {
  const effectiveRoles = expandRolesWithParents(user.roles ?? [user.role]);
  if (effectiveRoles.some((r) => (SO_ROLES as string[]).includes(r))) return true;
  if (SO_LIMITED_USER_IDS.includes(user.id)) return (await countSiapJual(laptopId)) > 0;
  return false;
}

// Reset SO sekarang MANUAL via endpoint POST /api/so/reset — tidak ada lagi
// TTL harian otomatis. Status SO aktif = kolom so_at TIDAK NULL. Konstanta
// WIB_OFFSET_MS / toWibDateStr sengaja dihapus karena sudah tidak dipakai.

async function patchHandler(req: NextRequest, props: Props, user: AuthUser) {
  try {
    const { id } = await props.params;
    let notes: string | undefined = undefined;
    try {
      const body = await req.json();
      notes = typeof body?.notes === "string" ? body.notes.trim() : undefined;
    } catch {
      // Body opsional (misal request tanpa JSON body)
    }

    // Cek status SO sekarang untuk memutuskan set atau clear
    const { data: current, error: readErr } = await supabase
      .from("laptops")
      .select("id, laptop_name, so_at, so_by")
      .eq("id", id)
      .single();

    if (readErr || !current) {
      return NextResponse.json(
        { success: false, message: readErr?.message || "Laptop tidak ditemukan" },
        { status: 404 }
      );
    }

    if (!(await canSoLaptop(user, id))) {
      return NextResponse.json(
        { success: false, message: "Forbidden: laptop ini tidak punya stok Siap Jual" },
        { status: 403 }
      );
    }

    // SELALU set/refresh so_at (bukan toggle off). Undo per-model sekarang
    // hanya lewat tombol Reset SO manual (POST /api/so/reset). "SO Ulang"
    // di UI = update timestamp, bukan clear.
    const wasAlreadySo = current.so_at != null;
    const nowIso = new Date().toISOString();
    const payload = { so_at: nowIso, so_by: user.name };

    const { data, error } = await supabase
      .from("laptops")
      .update(payload)
      .eq("id", id)
      .select("id, so_at, so_by")
      .single();

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 400 });
    }

    // ✅ FIX: PROPAGATE ke SEMUA unit aktif — supaya tab SO Laptop (per-unit)
    // juga sync. Dulu endpoint ini cuma update laptops.so_at, jadi kalau user
    // "SO" dari Data Barang → di SO Laptop semua unit masih "Belum SO".
    // Filter aktif = OUT_STATUSES (sama dengan rollup di /api/units/[id]/so
    // & dengan UnifiedBarangContent.tsx) + bukan anggota Kelompok MSJ.
    const OUT_STATUSES_PROPAGATE = new Set([
      "SOLD", "TERJUAL", "KELUAR", "RETURNED", "RESERVED", "HELD", "PACKING", "PENDING",
    ]);
    try {
      const { data: unitsBefore } = await supabase
        .from("laptop_units")
        .select("id, serial_number, status")
        .eq("laptop_id", id);

      const unitAktif = (unitsBefore ?? []).filter(
        (u) => !OUT_STATUSES_PROPAGATE.has(u.status)
      );

      if (unitAktif.length > 0) {
        const unitIds = unitAktif.map((u) => u.id);
        // Update semua unit aktif sekaligus — 1 query, atomic.
        const { data: unitTersimpan, error: unitErr } = await supabase
          .from("laptop_units")
          .update({ so_at: nowIso, so_by: user.name })
          .in("id", unitIds)
          .select("id");

        // Supabase TIDAK melempar exception saat gagal, jadi wajib dicek manual.
        if (unitErr || (unitTersimpan?.length ?? 0) !== unitIds.length) {
          console.error("[PATCH /api/laptops/[id]/so] gagal sinkron unit:", unitErr);
          return NextResponse.json(
            { success: false, message: "SO gagal disinkronkan ke unit. Silakan coba lagi." },
            { status: 500 }
          );
        }

        // Log tiap unit ke laptop_unit_so_logs supaya riwayat SO per-unit
        // di tab SO Laptop juga nyata, bukan "tiba-tiba sudah SO".
        const unitLogs = unitAktif.map((u) => ({
          unit_id: u.id,
          action: "SO" as const,
          so_by: user.name,
          so_at: nowIso,
          notes: wasAlreadySo
            ? (notes ? `${notes} (SO Ulang — dari SO Model)` : "SO Ulang (dari SO Model)")
            : (notes ? `${notes} (dari SO Model)` : "Dari SO Model"),
        }));
        await supabase.from("laptop_unit_so_logs").insert(unitLogs);
      }
    } catch {
      // Propagate gagal TIDAK membatalkan SO model yang sudah sukses.
      // Admin bisa tutup celah sinkronisasi secara manual lewat tab SO Laptop.
    }

    // History "siapa yang SO" tercatat permanen di activity log — action
    // selalu "SO", niat "SO Ulang" dicatat di reason kalau sebelumnya
    // sudah pernah di-SO.
    await logActivity({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: "SO",
      entity: "laptop",
      entityId: id,
      entityLabel: current.laptop_name,
      reason: wasAlreadySo
        ? (notes ? `${notes} (SO Ulang)` : "SO Ulang")
        : (notes || null),
    });

    // Catat juga ke laptop_so_logs untuk kebutuhan tab Riwayat SO di modal.
    await supabase.from("laptop_so_logs").insert({
      laptop_id: id,
      action: "SO",
      so_by: user.name,
      so_at: nowIso,
      notes: wasAlreadySo
        ? (notes ? `${notes} (SO Ulang)` : "SO Ulang")
        : (notes || null),
    });

    return NextResponse.json({ success: true, data });
  } catch {
    return NextResponse.json(
      { success: false, message: "Terjadi kesalahan server" },
      { status: 500 }
    );
  }
}

async function getHandler(req: NextRequest, props: Props, user: AuthUser) {
  try {
    const { id } = await props.params;

    const { data: current, error: readErr } = await supabase
      .from("laptops")
      .select("so_at, so_by")
      .eq("id", id)
      .single();

    if (readErr) {
      return NextResponse.json({ success: false, message: readErr.message }, { status: 400 });
    }

    if (!(await canSoLaptop(user, id))) {
      return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
    }

    // Riwayat lengkap (SO & UNSO), terbaru dulu — tidak terpengaruh TTL.
    const { data: history, error: historyErr } = await supabase
      .from("laptop_so_logs")
      .select("id, action, so_by, so_at, notes")
      .eq("laptop_id", id)
      .order("so_at", { ascending: false })
      .limit(20);

    if (historyErr) {
      return NextResponse.json({ success: false, message: historyErr.message }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      data: { current, history: history ?? [] },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Terjadi kesalahan server" },
      { status: 500 }
    );
  }
}

// Role check tidak lagi dilempar ke withAuth (allowedRoles) supaya akun di
// SO_LIMITED_USER_IDS (role di luar SO_ROLES) tetap bisa masuk handler —
// otorisasi sebenarnya dicek manual via canSoLaptop() di atas.
export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
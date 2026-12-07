import { NextRequest, NextResponse } from "next/server";
import { supabase, supabaseAdmin } from "@/services/supabase";
import { withAuth, AuthUser } from "@/lib/auth";
import { logActivity } from "@/lib/activityLogger";
import { recalcLaptopParentQty } from "@/lib/laptopStock";
import { BARANG_FULL_ACCESS_ROLES } from "@/lib/permissions";

interface Props {
  params: Promise<{ id: string }>;
}

// Unit yang sudah keluar dari gudang — SKIP (tidak di-reset ke NEEDS_QC).
// Bukan OUT_STATUSES versi UI (yang masukin RESERVED/HELD/dll sebagai "keluar"
// dari TAMPILAN stok); di sisi database hanya status final yang benar-benar
// sudah tidak ada barangnya.
const OUT_STATUSES = new Set(["SOLD", "TERJUAL", "KELUAR", "RETURNED"]);

// Unit yang sedang transaksi berjalan — TOLAK dengan error. Fisik masih ada
// tapi sudah di-booking/pack, kirim ke QC akan merusak alur transaksi.
const BLOCKED_STATUSES = new Set(["RESERVED", "HELD", "PACKING", "PENDING"]);

// Dari daftar unit ber-status blocked, balikin ID unit yang BENAR-BENAR masih
// nempel transaksi aktif. Dicek 2 sumber: transaction_items.unit_id DAN
// laptop_units.reserved_invoice. Kalau dua-duanya nggak nunjuk transaksi aktif
// → unit itu ORPHAN (status nyangkut), bukan beneran kekunci.
async function findGenuinelyLockedUnitIds(
  blocked: Array<{ id: string; reserved_invoice?: string | null }>
): Promise<Set<string>> {
  const locked = new Set<string>();
  if (blocked.length === 0) return locked;

  const ACTIVE_TX = ["RESERVED", "HELD", "PACKING", "PENDING"];
  const blockedIds = blocked.map((u) => u.id);

  const { data: items } = await supabaseAdmin
    .from("transaction_items")
    .select("unit_id, invoice_number")
    .in("unit_id", blockedIds);

  const invoiceSet = new Set<string>();
  for (const it of items ?? []) if (it.invoice_number) invoiceSet.add(it.invoice_number);
  for (const u of blocked) if (u.reserved_invoice) invoiceSet.add(u.reserved_invoice);
  if (invoiceSet.size === 0) return locked; // nggak ada invoice sama sekali → semua orphan

  const { data: activeTx } = await supabaseAdmin
    .from("transactions")
    .select("invoice_number")
    .in("invoice_number", [...invoiceSet])
    .in("status", ACTIVE_TX);
  const activeInvoices = new Set((activeTx ?? []).map((t) => t.invoice_number));
  if (activeInvoices.size === 0) return locked; // semua invoice udah batal → semua orphan

  const itemsByUnit = new Map<string, string[]>();
  for (const it of items ?? []) {
    if (!it.unit_id) continue;
    const arr = itemsByUnit.get(it.unit_id) ?? [];
    if (it.invoice_number) arr.push(it.invoice_number);
    itemsByUnit.set(it.unit_id, arr);
  }
  for (const u of blocked) {
    const viaReserved = !!u.reserved_invoice && activeInvoices.has(u.reserved_invoice);
    const viaItems = (itemsByUnit.get(u.id) ?? []).some((inv) => activeInvoices.has(inv));
    if (viaReserved || viaItems) locked.add(u.id);
  }
  return locked;
}

async function postHandler(req: NextRequest, props: Props, user: AuthUser) {
  try {
    const { id } = await props.params;

    // Body opsional: { unit_ids?: string[] }. Dari Kelola Unit (bulk-pilih via
    // checklist) kirim daftar unit yang mau di-reset. Dari Data Barang (stok
    // = 1) body kosong = apply ke semua unit aktif model (yang isinya 1 unit).
    const body = await req.json().catch(() => ({}));
    const requestedUnitIds: string[] | null =
      Array.isArray(body?.unit_ids) && body.unit_ids.every((x: unknown) => typeof x === "string")
        ? (body.unit_ids as string[])
        : null;

    // Ambil nama laptop untuk entityLabel di activity log
    // ✅ FIX: pakai supabaseAdmin (bypass RLS)
    const { data: laptop } = await supabaseAdmin
      .from("laptops")
      .select("id, laptop_name")
      .eq("id", id)
      .single();

    // ── SN Lepas: kalau laptop tidak ketemu, cari sebagai unit langsung ───
    if (!laptop) {
      const { data: snLepasUnit, error: snLepasErr } = await supabaseAdmin
        .from("laptop_units")
        .select("id, status, laptop_id, serial_number, reserved_invoice")
        .eq("id", id)
        .is("laptop_id", null)
        .single();

      if (snLepasErr || !snLepasUnit) {
        return NextResponse.json(
          { success: false, message: "Laptop atau SN Lepas tidak ditemukan" },
          { status: 404 }
        );
      }

      if (BLOCKED_STATUSES.has(snLepasUnit.status)) {
        // Cek beneran di transaksi aktif, atau cuma status nyangkut (orphan).
        const locked = await findGenuinelyLockedUnitIds([snLepasUnit]);
        if (locked.has(snLepasUnit.id)) {
          return NextResponse.json({
            success: false,
            message: "Unit sedang dalam transaksi. Batalkan transaksi dulu sebelum kirim ke QC.",
          }, { status: 400 });
        }
        // else: orphan → lanjut; status di-reset di update bawah (sembuh).
      }

      if (OUT_STATUSES.has(snLepasUnit.status)) {
        return NextResponse.json({
          success: false,
          message: "Unit sudah keluar dari gudang, tidak bisa dikirim ke QC.",
        }, { status: 400 });
      }

      const { error: updateErr } = await supabaseAdmin
        .from("laptop_units")
        .update({ status: "BELUM_SIAP", qc_status: "NEEDS_QC" })
        .eq("id", id);

      if (updateErr) {
        return NextResponse.json({ success: false, message: updateErr.message }, { status: 400 });
      }

      await logActivity({
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        action: "PERLU_QC" as any,
        entity: "laptop",
        entityId: id,
        entityLabel: `SN Lepas: ${snLepasUnit.serial_number}`,
      });

      return NextResponse.json({ success: true, data: { count: 1 } });
    }

    // Ambil semua unit milik laptop ini
    const { data: units, error: unitsErr } = await supabaseAdmin
      .from("laptop_units")
      .select("id, status, reserved_invoice")
      .eq("laptop_id", id);

    if (unitsErr) {
      return NextResponse.json({ success: false, message: unitsErr.message }, { status: 400 });
    }
    if (!units || units.length === 0) {
      return NextResponse.json(
        { success: false, message: "Laptop ini belum punya unit" },
        { status: 400 }
      );
    }

    // Scope unit yang relevan untuk operasi ini. Kalau client kirim unit_ids,
    // hanya unit yang dipilih user yang dievaluasi — unit lain di model yang
    // sama (termasuk yang mungkin RESERVED) TIDAK boleh bikin seluruh request
    // di-reject, karena user mungkin sengaja skip unit yang lagi transaksi.
    const scopedUnits = requestedUnitIds
      ? units.filter(u => requestedUnitIds.includes(u.id))
      : units;

    if (requestedUnitIds && scopedUnits.length === 0) {
      return NextResponse.json({
        success: false,
        message: "Unit terpilih tidak ditemukan di laptop ini",
      }, { status: 400 });
    }

    // Dulu: SEKALI ada unit blocked → SELURUH card ditolak. Masalahnya status
    // unit bisa NYANGKUT (orphan): transaksi udah batal/hapus tapi status unit
    // nggak ke-reset → unit mustahil masuk QC selamanya. Sekarang: pisahkan
    // blocked jadi (a) beneran di transaksi aktif → di-SKIP, dan (b) orphan →
    // IKUT dikirim ke QC (sekalian nyembuhin statusnya di update bawah).
    const blocked = scopedUnits.filter(u => BLOCKED_STATUSES.has(u.status));
    const genuinelyLocked = await findGenuinelyLockedUnitIds(blocked);
    const reallyBlocked = blocked.filter(u => genuinelyLocked.has(u.id));

    const targetIds = scopedUnits
      .filter(u => !OUT_STATUSES.has(u.status) && !genuinelyLocked.has(u.id))
      .map(u => u.id);

    if (targetIds.length === 0) {
      return NextResponse.json({
        success: false,
        message: reallyBlocked.length > 0
          ? `${reallyBlocked.length} unit masih di transaksi aktif. Batalkan transaksi dulu sebelum kirim ke QC.`
          : (requestedUnitIds
              ? "Tidak ada unit terpilih yang bisa dikirim ke QC"
              : "Tidak ada unit aktif untuk dikirim ke QC"),
      }, { status: 400 });
    }

    // Reset ke BELUM_SIAP + NEEDS_QC. Field spek (brand/cpu/ram/storage/
    // selling_price/dll) TIDAK disentuh — jadi di QcEditModal nanti otomatis
    // muncul sebagai default, bukan kosong.
    //
    // minus_status & analisa SENGAJA TIDAK di-reset:
    //  - minus_status kolomnya NOT NULL di schema → null ditolak DB
    //  - Default existing "BELUM_DIATASI" aman karena qc_status = NEEDS_QC
    //    sudah menandakan unit kembali di antrian QC (bukan di minus flow)
    //  - analisa dibiarkan sebagai referensi Team QC — kalau dulu pernah
    //    ditandai MINUS, konteks alasannya masih ada sebagai info
    const { error: updateErr } = await supabaseAdmin
      .from("laptop_units")
      .update({
        status: "BELUM_SIAP",
        qc_status: "NEEDS_QC",
        // Hapus jejak reservasi — penting buat unit ORPHAN biar nggak ke-detect
        // "sedang transaksi" lagi di kemudian hari.
        reserved_by: null,
        reserved_invoice: null,
      })
      .in("id", targetIds);

    if (updateErr) {
      return NextResponse.json({ success: false, message: updateErr.message }, { status: 400 });
    }

    // Audit trail — pakai helper yang sama dengan tombol Audit/SO.
    // ⚠️ TODO: tambah "PERLU_QC" ke union LogAction di @/lib/activityLogger.ts
    // biar cast "as any" ini bisa dihapus. Sementara cast dulu biar build jalan.
    await logActivity({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: "PERLU_QC" as any,
      entity: "laptop",
      entityId: id,
      entityLabel: laptop.laptop_name,
    });

    // Recalc qty parent — semua unit yang tadi SIAP_JUAL turun jadi BELUM_SIAP,
    // jadi laptops.qty harus di-update biar halaman Siap Jual langsung konsisten.
    await recalcLaptopParentQty(supabase, id);

    return NextResponse.json({
      success: true,
      data: { count: targetIds.length },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Terjadi kesalahan server" },
      { status: 500 }
    );
  }
}

export const POST = withAuth(postHandler, BARANG_FULL_ACCESS_ROLES);
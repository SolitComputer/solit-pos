import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/services/supabase";
import { withAuth, AuthUser } from "@/lib/auth";
import {
  LAPTOP_VIEW_ROLES,
  BARANG_PRIVATE_VIEW_ROLES,
  hasAnyRole,
  canViewHargaModal,
  stripHargaModalFromUnit,
} from "@/lib/permissions";

// Paksa Next.js TIDAK cache response endpoint ini sama sekali.
// Data laptop (termasuk status SO per-unit) harus real-time karena
// banyak user operate bersamaan — Diki SO di akunnya, Chalista harus
// langsung lihat update tanpa perlu hard refresh.
export const dynamic = "force-dynamic";
export const revalidate = 0;

async function handler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    //  purchase_price, source, created_at ditambahkan supaya tabel Data Barang
    //  bisa menampilkan kolom Harga Modal / Sumber / Tanggal Masuk saat stok = 1.
    const { data, error } = await supabase
      .from("laptops")
      .select(`
        *,
        laptop_categories ( id, name ),
        laptop_units (
          id,
          serial_number,
          grade,
          status,
          qc_status,
          selling_price,
          official_price,
          purchase_price,
          sparepart_cost,
          source,
          created_at,
          is_pedagang_listed,
          msj_group_id,
                 so_at,
          so_by,
          audited_at,
        audited_by,
          branch,
          condition_note,
          condition_checks,
          qc_tested_by,
          qc_printed_at
        )
      `)
      .order("laptop_name", { ascending: true });

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 400 });
    }

    //  Field sensitif disaring DI SERVER, bukan sekadar disembunyikan di UI.
    //  Kalau hanya disembunyikan di frontend, Sales tetap bisa membacanya
    //  lewat Network tab DevTools.
    const canSeePrivate = hasAnyRole(user.roles ?? [user.role], BARANG_PRIVATE_VIEW_ROLES);
    //  Harga Modal lebih ketat: walau role boleh lihat Sumber/Tgl Masuk
    //  (canSeePrivate), belum tentu boleh lihat Harga Modal.
    const canSeeHargaModal = canViewHargaModal(user.roles ?? [user.role]);

    //  Hitung flag "is_price_complete" SEBELUM data privat disaring, supaya
    //  role yang tidak boleh lihat Harga Modal (mis. Sales) tetap bisa tahu
    //  status kelengkapan harga tanpa perlu tahu angka aslinya.
    const withReadyFlag = (data ?? []).map((l: Record<string, any>) => ({
      ...l,
      // Fallback ke kolom text `category` kalau FK join kosong — ini terjadi untuk
      // folder yang dibuat lewat AddFolderOnlyModal (SN-First rework) yang save
      // category sebagai text, bukan category_id FK.
      category_name: l.laptop_categories?.name ?? l.category ?? null,
      laptop_units: (l.laptop_units ?? []).map((u: Record<string, any>) => ({
        ...u,
        is_price_complete: Number(u.purchase_price) > 0 && Number(u.selling_price) > 0,
      })),
    }));

    //  Branch "boleh lihat data privat": tetap strip Harga Modal
    //  (purchase_price + sparepart_cost) kalau role-nya bukan ADMIN /
    //  KEPALA_ADMIN_BARANG. Sumber & Tgl Masuk tetap dikirim.
    const privateData = canSeeHargaModal
      ? withReadyFlag
      : withReadyFlag.map((l: Record<string, any>) => ({
        ...l,
        laptop_units: (l.laptop_units ?? []).map((u: Record<string, any>) =>
          stripHargaModalFromUnit(u)
        ),
      }));

    const safe = canSeePrivate
      ? privateData
      : withReadyFlag.map((l: Record<string, any>) => ({
        ...l,
        laptop_units: (l.laptop_units ?? []).map((u: Record<string, any>) => ({
          id: u.id,
          serial_number: u.serial_number,
          grade: u.grade,
          status: u.status,
          qc_status: u.qc_status ?? null, // ⬅️ BARU: dipakai untuk badge "Sedang di QC" di Data Barang
          selling_price: u.selling_price,
          official_price: u.official_price,
          is_price_complete: u.is_price_complete,
          is_pedagang_listed: u.is_pedagang_listed,
          msj_group_id: u.msj_group_id, // penanda sudah masuk Kelompok MSJ — dipakai filter Data Barang
          // SO & Audit per-unit ikut dikirim ke SEMUA role (bukan data sensitif
          // seperti harga) supaya tabel Data Barang bisa hitung progress X/Y.
          so_at: u.so_at ?? null,
          so_by: u.so_by ?? null,
          audited_at: u.audited_at ?? null,
          audited_by: u.audited_by ?? null,
           branch: u.branch ?? null, // ⬅️ BARU: cabang per unit (bukan sensitif)
            // ⬅️ FIX: hasil QC per-unit (bukan sensitif) — biar Print QC laptop lama yang sudah di-QC gak kosong
            condition_note: u.condition_note ?? null,
            condition_checks: u.condition_checks ?? null,
            qc_tested_by: u.qc_tested_by ?? null,
            qc_printed_at: u.qc_printed_at ?? null,
          })),
      }));

    return NextResponse.json({ success: true, data: safe });
  } catch {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const GET = withAuth(handler, LAPTOP_VIEW_ROLES);
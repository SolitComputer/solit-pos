// app/api/laptops/qc/mark-printed/route.ts
//
// Tandai unit laptop yang hasil QC-nya SUDAH dicetak (dipanggil dari QcPrintModal
// pas user klik "Print Sekarang"). Set qc_printed_at = now() + qc_printed_by = user.id.
import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/services/supabase";
import { withAuth, AuthUser } from "@/lib/auth";
import { UserRole } from "@/lib/permissions";

// Role yang boleh nandai "sudah diprint" = sama persis dengan yang punya tombol Print QC.
const PRINT_QC_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG",
  "PENYEDIA_BARANG",
  "PENGELOLA_BARANG", "KEPALA_PENGELOLA_BARANG", "PKL_PENGELOLA_BARANG",
] as UserRole[];

async function postHandler(req: NextRequest, _ctx: unknown, user: AuthUser) {
  try {
    const { unit_ids } = await req.json();

    if (!Array.isArray(unit_ids) || unit_ids.length === 0) {
      return NextResponse.json(
        { success: false, message: "unit_ids wajib (array tidak boleh kosong)" },
        { status: 400 }
      );
    }

    const printedAt = new Date().toISOString();
    const { error } = await supabase
      .from("laptop_units")
      .update({ qc_printed_at: printedAt, qc_printed_by: user.id })
      .in("id", unit_ids);

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, printed_at: printedAt, count: unit_ids.length });
  } catch (err) {
    console.error("[qc mark-printed POST]", err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const POST = withAuth(postHandler, PRINT_QC_ROLES);
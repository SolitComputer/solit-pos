import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    // Nama tabel akun DITEBAK dari relasi di /api/marketing-awareness
    // (account.brand_platform_id → brand_platforms → brands). Kalau beda → graceful (kosong).
    try {
      const { data, error } = await supabaseAdmin
        .from("marketing_platform_accounts")
        .select("id, name, platform:brand_platform_id ( name, brand:brand_id ( name ) )")
        .is("deleted_at", null)
        .order("name", { ascending: true });
      if (error) throw error;
      const accounts = (data ?? []).map((a: any) => ({
        id: a.id, name: a.name,
        platform: a.platform?.name ?? null,
        brand: a.platform?.brand?.name ?? null,
      }));
      return NextResponse.json({ success: true, accounts });
    } catch (inner: any) {
      console.error("awareness-accounts query mismatch:", inner?.message);
      return NextResponse.json({ success: true, accounts: [], note: "tabel akun belum cocok" });
    }
  } catch (e: any) {
    console.error("GET awareness-accounts error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function getHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";

    // HANYA model yang punya minimal 1 unit SIAP_JUAL (inner join + filter).
    let query = supabaseAdmin
      .from("laptops")
      .select("id, laptop_name, brand, cpu, ram, storage, laptop_units!inner(status)")
      .eq("laptop_units.status", "SIAP_JUAL")
      .order("laptop_name", { ascending: true })
      .limit(50);
    if (q) query = query.ilike("laptop_name", `%${q}%`);

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const laptops = (data ?? []).map((l: any) => ({
      id: l.id,
      name: l.laptop_name,
      meta: [l.brand, l.cpu, l.ram, l.storage].filter(Boolean).join(" · "),
      siap_count: (l.laptop_units ?? []).length,
    }));
    return NextResponse.json({ success: true, laptops });
  } catch (e: any) {
    console.error("GET division laptops error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal memuat barang" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
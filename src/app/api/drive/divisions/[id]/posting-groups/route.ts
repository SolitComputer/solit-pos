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

    const { data, error } = await supabaseAdmin
      .from("drive_posting_groups")
      .select("id, name, sort_order")
      .eq("division_id", divisionId)
      .order("sort_order", { ascending: true });
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, groups: data ?? [] });
  } catch (e: any) {
    console.error("GET posting-groups error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canManage) return NextResponse.json({ success: false, message: "Tidak boleh mengubah" }, { status: 403 });

    const body = await req.json();
    const name = String(body.name ?? "").trim();
    if (!name) return NextResponse.json({ success: false, message: "Nama grup wajib diisi" }, { status: 400 });

    const { data: maxRow } = await supabaseAdmin
      .from("drive_posting_groups").select("sort_order")
      .eq("division_id", divisionId).order("sort_order", { ascending: false }).limit(1).maybeSingle();
    const nextOrder = ((maxRow as any)?.sort_order ?? 0) + 1;

    const { data, error } = await supabaseAdmin
      .from("drive_posting_groups")
      .insert({ division_id: divisionId, name, sort_order: nextOrder })
      .select("id, name, sort_order").single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, group: data });
  } catch (e: any) {
    console.error("POST posting-groups error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const POST = withAuth(postHandler);
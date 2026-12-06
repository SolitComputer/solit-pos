import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";
const CUSTOM_STAGES = ["promo_wa", "promosi_ecom", "promosi_sosmed"];

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    const { data, error } = await supabaseAdmin
      .from("drive_pipeline_options")
      .select("id, stage, label")
      .eq("division_id", divisionId)
      .order("stage").order("sort_order").order("created_at");
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, options: data ?? [] });
  } catch (e: any) {
    console.error("GET pipeline-options error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh menambah opsi" }, { status: 403 });

    const body = await req.json();
    const stage = String(body.stage ?? "");
    const label = String(body.label ?? "").trim();
    if (!CUSTOM_STAGES.includes(stage)) return NextResponse.json({ success: false, message: "Stage tidak valid" }, { status: 400 });
    if (!label) return NextResponse.json({ success: false, message: "Label wajib diisi" }, { status: 400 });

    const { data, error } = await supabaseAdmin
      .from("drive_pipeline_options")
      .insert({ division_id: divisionId, stage, label, created_by: user.id })
      .select("id, stage, label").single();
    if (error) {
      if ((error as any).code === "23505") return NextResponse.json({ success: false, message: "Opsi itu sudah ada" }, { status: 409 });
      throw new Error(error.message);
    }
    return NextResponse.json({ success: true, option: data });
  } catch (e: any) {
    console.error("POST pipeline-options error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const POST = withAuth(postHandler);
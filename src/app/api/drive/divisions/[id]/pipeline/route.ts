import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";

export const dynamic = "force-dynamic";
const STAGES = ["checklist", "promo_wa", "rawat_akun", "promosi_fb", "promosi_ecom", "promosi_sosmed"];

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    const { data, error } = await supabaseAdmin
      .from("drive_pipeline_status")
      .select("resource_type, resource_id, stage, checked, value, value_ref")
      .eq("division_id", divisionId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, statuses: data ?? [] });
  } catch (e: any) {
    console.error("GET pipeline error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function putHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh mengubah checklist" }, { status: 403 });

    const body = await req.json();
    const resourceType = body.resourceType === "file" ? "file" : "folder";
    const resourceId = String(body.resourceId ?? "");
    const stage = String(body.stage ?? "");
    const checked = !!body.checked;
    const value = body.value === null || body.value === undefined || body.value === "" ? null : String(body.value);
    const valueRef = body.valueRef ? String(body.valueRef) : null;
    if (!resourceId || !STAGES.includes(stage)) return NextResponse.json({ success: false, message: "Data tidak valid" }, { status: 400 });

    // Pastikan item memang milik divisi ini
    if (resourceType === "folder") {
      const chain = await getFolderChain(resourceId);
      if (chain.length === 0 || chain[0].division_id !== divisionId)
        return NextResponse.json({ success: false, message: "Item tidak ada di divisi ini" }, { status: 404 });
    } else {
      const res = await supabaseAdmin.from("drive_files").select("division_id").eq("id", resourceId).maybeSingle();
      if (!res.data || (res.data as any).division_id !== divisionId)
        return NextResponse.json({ success: false, message: "Item tidak ada di divisi ini" }, { status: 404 });
    }

    const { error } = await supabaseAdmin.from("drive_pipeline_status").upsert({
      division_id: divisionId, resource_type: resourceType, resource_id: resourceId,
      stage, checked, value, value_ref: valueRef, updated_by: user.id, updated_at: new Date().toISOString(),
    }, { onConflict: "resource_type,resource_id,stage" });
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("PUT pipeline error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menyimpan" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const PUT = withAuth(putHandler);
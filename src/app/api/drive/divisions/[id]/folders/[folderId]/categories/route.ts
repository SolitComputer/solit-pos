import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

const VALID_CAT_SLUGS = ["design", "gaming", "Kantor", "kuliah", "pelajar", "premium"];

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const folderId = String(params?.folderId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });
    const chain = await getFolderChain(folderId);
    if (chain.length === 0 || chain[0].division_id !== divisionId)
      return NextResponse.json({ success: false, message: "Folder tidak ada di divisi ini" }, { status: 404 });

    const { data } = await supabaseAdmin
      .from("drive_folders").select("catalog_categories").eq("id", folderId).maybeSingle();
    return NextResponse.json({ success: true, categories: (data?.catalog_categories ?? []) });
  } catch (e: any) {
    console.error("GET folder categories error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const folderId = String(params?.folderId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh mengubah" }, { status: 403 });
    const chain = await getFolderChain(folderId);
    if (chain.length === 0 || chain[0].division_id !== divisionId)
      return NextResponse.json({ success: false, message: "Folder tidak ada di divisi ini" }, { status: 404 });

    const body = await req.json();
    const categories = Array.isArray(body.categories)
      ? (body.categories as unknown[]).map(String).filter((s) => VALID_CAT_SLUGS.includes(s))
      : [];

    const { error } = await supabaseAdmin
      .from("drive_folders").update({ catalog_categories: categories }).eq("id", folderId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, categories });
  } catch (e: any) {
    console.error("PATCH folder categories error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
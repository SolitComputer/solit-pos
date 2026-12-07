import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });
    return NextResponse.json({
      success: true,
      division: {
        id: acc.division.id, slug: acc.division.slug, name: acc.division.name,
        info_youtube_url: acc.division.info_youtube_url,
        info_note: acc.division.info_note,
        can_view: acc.canView, can_edit: acc.canEdit, can_manage: acc.canManage,
      },
    });
  } catch (e: any) {
    console.error("GET /api/drive/divisions/[id] error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canManage) return NextResponse.json({ success: false, message: "Hanya kepala divisi/admin yang bisa ubah info" }, { status: 403 });

    const body = await req.json();
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if ("infoYoutubeUrl" in body) {
      const raw = body.infoYoutubeUrl;
      patch.info_youtube_url = raw === null || raw === "" ? null : String(raw).trim();
    }
    if ("infoNote" in body) {
      patch.info_note = body.infoNote === null || body.infoNote === "" ? null : String(body.infoNote);
    }

    const { error } = await supabaseAdmin
      .from("drive_divisions")
      .update(patch)
      .eq("id", divisionId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("PATCH /api/drive/divisions/[id] error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menyimpan" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";
import { DRIVE_BUCKET } from "@/lib/drive";

export const dynamic = "force-dynamic";

interface FileRow { id: string; division_id: string | null; name: string; storage_path: string | null; kind: string; }

async function loadFile(divisionId: string, fileId: string): Promise<FileRow | null> {
  const res = await supabaseAdmin
    .from("drive_files")
    .select("id, division_id, name, storage_path, kind")
    .eq("id", fileId).is("deleted_at", null).maybeSingle();
  const f = res.data as FileRow | null;
  if (!f || f.division_id !== divisionId) return null;
  return f;
}

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const fileId = String(params?.fileId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });
    const f = await loadFile(divisionId, fileId);
    if (!f) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });
    if (f.kind === "note" || !f.storage_path)
      return NextResponse.json({ success: false, message: "Ini catatan, bukan file" }, { status: 400 });
    const { data, error } = await supabaseAdmin.storage.from(DRIVE_BUCKET).createSignedUrl(f.storage_path, 600);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, url: data.signedUrl });
  } catch (e: any) {
    console.error("GET division file error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const fileId = String(params?.fileId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh mengubah" }, { status: 403 });
    const f = await loadFile(divisionId, fileId);
    if (!f) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });

    const body = await req.json();
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
    if (f.kind === "note" && typeof body.content === "string") {
      patch.content = body.content;
      patch.size_bytes = Buffer.byteLength(body.content, "utf8");
    }
    const { error } = await supabaseAdmin.from("drive_files").update(patch).eq("id", fileId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("PATCH division file error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const fileId = String(params?.fileId ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh menghapus" }, { status: 403 });
    const f = await loadFile(divisionId, fileId);
    if (!f) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });

    if (f.storage_path) {
      const { error: sErr } = await supabaseAdmin.storage.from(DRIVE_BUCKET).remove([f.storage_path]);
      if (sErr) console.error("storage remove error:", sErr.message);
    }
    const { error } = await supabaseAdmin.from("drive_files").delete().eq("id", fileId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("DELETE division file error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menghapus" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
export const DELETE = withAuth(deleteHandler);
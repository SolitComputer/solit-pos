import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain, collectSubtree } from "@/lib/driveServer";
import { DRIVE_BUCKET } from "@/lib/drive";

export const dynamic = "force-dynamic";

async function ensureFolder(divisionId: string, folderId: string) {
  const chain = await getFolderChain(folderId);
  if (chain.length === 0 || chain[0].division_id !== divisionId) return null;
  return chain[0];
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const folderId = String(params?.folderId ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh mengubah" }, { status: 403 });
    const folder = await ensureFolder(divisionId, folderId);
    if (!folder)
      return NextResponse.json({ success: false, message: "Folder tidak ada di divisi ini" }, { status: 404 });

    const body = await req.json();
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
    if ("infoYoutubeUrl" in body) {
      if (!acc.canManage) return NextResponse.json({ success: false, message: "Hanya kepala divisi/admin yang bisa set info" }, { status: 403 });
      const raw = body.infoYoutubeUrl;
      patch.info_youtube_url = raw === null || raw === "" ? null : String(raw).trim();
    }
    if ("infoNote" in body) {
      if (!acc.canManage) return NextResponse.json({ success: false, message: "Hanya kepala divisi/admin yang bisa set info" }, { status: 403 });
      patch.info_note = body.infoNote === null || body.infoNote === "" ? null : String(body.infoNote);
    }
    if ("linkedLaptopId" in body) {
      if (folder.parent_id !== null) return NextResponse.json({ success: false, message: "Hanya folder utama (level 1) yang bisa dihubungkan ke barang" }, { status: 400 });
      patch.linked_laptop_id = body.linkedLaptopId ? String(body.linkedLaptopId) : null;
      patch.linked_laptop_label = body.linkedLaptopLabel ? String(body.linkedLaptopLabel) : null;
    }
    if ("checklistDone" in body) {
      patch.checklist_done = !!body.checklistDone;
    }

    const { error } = await supabaseAdmin.from("drive_folders").update(patch).eq("id", folderId);
    if (error) {
      if ((error as any).code === "23505")
        return NextResponse.json({ success: false, message: "Nama folder sudah ada di sini" }, { status: 409 });
      throw new Error(error.message);
    }
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("PATCH division folder error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const folderId = String(params?.folderId ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh menghapus" }, { status: 403 });
    if (!(await ensureFolder(divisionId, folderId)))
      return NextResponse.json({ success: false, message: "Folder tidak ada di divisi ini" }, { status: 404 });

    // subtree → hapus byte storage (file saja, note tidak ada storage) → hapus baris (cascade)
    const { files } = await collectSubtree(folderId);
    const paths = files.map((f) => f.storage_path).filter((p): p is string => !!p);
    if (paths.length) {
      const { error: sErr } = await supabaseAdmin.storage.from(DRIVE_BUCKET).remove(paths);
      if (sErr) console.error("storage remove error:", sErr.message);
    }
    const { error } = await supabaseAdmin.from("drive_folders").delete().eq("id", folderId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("DELETE division folder error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menghapus" }, { status: 500 });
  }
}

export const PATCH = withAuth(patchHandler);
export const DELETE = withAuth(deleteHandler);
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh upload" }, { status: 403 });

    const body = await req.json();
    const fileId = String(body.fileId ?? "").trim();
    const name = String(body.name ?? "").trim();
    const folderId = body.folderId ? String(body.folderId) : null;
    const mimeType = body.mimeType ? String(body.mimeType) : null;
    const size = Number(body.size ?? 0);
    if (!fileId || !name) return NextResponse.json({ success: false, message: "Data file tidak lengkap" }, { status: 400 });

    if (folderId) {
      const chain = await getFolderChain(folderId);
      if (chain.length === 0 || chain[0].division_id !== divisionId)
        return NextResponse.json({ success: false, message: "Folder tujuan tidak valid" }, { status: 400 });
    }

    const storagePath = `div/${divisionId}/${fileId}`;
    const { error } = await supabaseAdmin.from("drive_files").insert({
      id: fileId, owner_id: user.id, created_by: user.id, division_id: divisionId,
      folder_id: folderId, name, storage_path: storagePath, mime_type: mimeType,
      size_bytes: Number.isFinite(size) && size > 0 ? Math.trunc(size) : 0, kind: "file",
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("POST division file error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menyimpan file" }, { status: 500 });
  }
}

export const POST = withAuth(postHandler);
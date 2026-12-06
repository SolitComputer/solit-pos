import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh membuat catatan" }, { status: 403 });

    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const content = typeof body.content === "string" ? body.content : "";
    const folderId = body.folderId ? String(body.folderId) : null;
    if (!name) return NextResponse.json({ success: false, message: "Judul catatan wajib" }, { status: 400 });

    if (folderId) {
      const chain = await getFolderChain(folderId);
      if (chain.length === 0 || chain[0].division_id !== divisionId)
        return NextResponse.json({ success: false, message: "Folder tujuan tidak valid" }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin.from("drive_files").insert({
      owner_id: user.id, created_by: user.id, division_id: divisionId,
      folder_id: folderId, name, kind: "note", content,
      mime_type: "text/plain", size_bytes: Buffer.byteLength(content, "utf8"), storage_path: null,
    }).select("id").single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, id: data.id });
  } catch (e: any) {
    console.error("POST division note error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal membuat catatan" }, { status: 500 });
  }
}

export const POST = withAuth(postHandler);
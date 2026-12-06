import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";
import { DRIVE_BUCKET } from "@/lib/drive";
import crypto from "crypto";

export const dynamic = "force-dynamic";

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak boleh upload di divisi ini" }, { status: 403 });

    const body = await req.json();
    const folderId = body.folderId ? String(body.folderId) : null;
    if (folderId) {
      const chain = await getFolderChain(folderId);
      if (chain.length === 0 || chain[0].division_id !== divisionId)
        return NextResponse.json({ success: false, message: "Folder tujuan tidak valid" }, { status: 400 });
    }

    const fileId = crypto.randomUUID();
    const path = `div/${divisionId}/${fileId}`;
    const { data, error } = await supabaseAdmin.storage.from(DRIVE_BUCKET).createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, fileId, path: data.path, token: data.token });
  } catch (e: any) {
    console.error("POST division upload-url error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menyiapkan upload" }, { status: 500 });
  }
}

export const POST = withAuth(postHandler);
// src/app/api/drive/files/upload-url/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { DRIVE_BUCKET, buildStoragePath, formatBytes } from "@/lib/drive";
import { getRoles, resolveFolderAccess, getOrCreateQuota } from "@/lib/driveServer";

export const runtime = "nodejs";

async function postHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const roles = getRoles(user);
  const body = await req.json().catch(() => ({}));
  const folderId: string | null = body?.folderId ?? null;
  const size = Number(body?.size ?? 0);
  if (!Number.isFinite(size) || size <= 0) return NextResponse.json({ success: false, message: "Ukuran file tidak valid" }, { status: 400 });

  // Tentukan owner drive + cek izin tulis
  let ownerId = user.id;
  if (folderId) {
    const acc = await resolveFolderAccess(folderId, user.id, roles);
    if (!acc.folder) return NextResponse.json({ success: false, message: "Folder tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak punya izin upload di sini" }, { status: 403 });
    ownerId = acc.folder.owner_id;
  }

  // Cek kuota (perkiraan awal; kuota final dicek lagi saat confirm pakai ukuran asli)
  const quota = await getOrCreateQuota(ownerId);
  if (quota.used_bytes + size > quota.max_bytes) {
    return NextResponse.json({
      success: false,
      message: `Kuota tidak cukup. Sisa ${formatBytes(Math.max(0, quota.max_bytes - quota.used_bytes))}.`,
    }, { status: 413 });
  }

  const fileId = crypto.randomUUID();
  const path = buildStoragePath(ownerId, fileId);
  const { data, error } = await supabaseAdmin.storage.from(DRIVE_BUCKET).createSignedUploadUrl(path);
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });

  // signedUrl bersifat relatif ke host Storage; client akan prepend NEXT_PUBLIC_SUPABASE_URL
  return NextResponse.json({
    success: true, fileId, path, ownerId,
    signedUrl: data.signedUrl, token: data.token,
  });
}

export const POST = withAuth(postHandler);
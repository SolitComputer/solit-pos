// src/app/api/drive/files/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { DRIVE_BUCKET, buildStoragePath, formatBytes } from "@/lib/drive";
import { getRoles, resolveFolderAccess, getOrCreateQuota, addUsedBytes } from "@/lib/driveServer";

export const runtime = "nodejs";

async function postHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const roles = getRoles(user);
  const body = await req.json().catch(() => ({}));
  const fileId: string = body?.fileId;
  const folderId: string | null = body?.folderId ?? null;
  const name = (body?.name ?? "").toString().trim();
  const mimeType: string | null = body?.mimeType ?? null;
  if (!fileId || !name) return NextResponse.json({ success: false, message: "Data tidak lengkap" }, { status: 400 });

  // Owner + izin (sama dgn upload-url)
  let ownerId = user.id;
  if (folderId) {
    const acc = await resolveFolderAccess(folderId, user.id, roles);
    if (!acc.folder) return NextResponse.json({ success: false, message: "Folder tidak ditemukan" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });
    ownerId = acc.folder.owner_id;
  }

  const path = buildStoragePath(ownerId, fileId);

  // Ambil ukuran ASLI dari Storage (anti-spoof dari client)
  const { data: listed } = await supabaseAdmin.storage.from(DRIVE_BUCKET).list(ownerId, { search: fileId });
  const obj = (listed ?? []).find((o) => o.name === fileId);
  if (!obj) return NextResponse.json({ success: false, message: "Upload belum selesai / file tidak ditemukan" }, { status: 400 });
  const realSize = Number((obj as any)?.metadata?.size ?? 0);

  // Gate kuota final pakai ukuran asli
  const quota = await getOrCreateQuota(ownerId);
  if (quota.used_bytes + realSize > quota.max_bytes) {
    await supabaseAdmin.storage.from(DRIVE_BUCKET).remove([path]); // rollback byte
    return NextResponse.json({ success: false, message: `Kuota tidak cukup. Sisa ${formatBytes(Math.max(0, quota.max_bytes - quota.used_bytes))}.` }, { status: 413 });
  }

  const { data, error } = await supabaseAdmin.from("drive_files").insert({
    id: fileId, owner_id: ownerId, folder_id: folderId, name,
    storage_path: path, mime_type: mimeType, size_bytes: realSize, created_by: user.id,
  }).select("id, name, folder_id, mime_type, size_bytes, created_at").single();

  if (error) {
    await supabaseAdmin.storage.from(DRIVE_BUCKET).remove([path]); // rollback kalau gagal catat
    const dup = (error as any).code === "23505";
    return NextResponse.json({ success: false, message: dup ? "Nama file sudah ada di sini" : error.message }, { status: dup ? 409 : 500 });
  }

  await addUsedBytes(ownerId, realSize);
  return NextResponse.json({ success: true, file: data });
}

export const POST = withAuth(postHandler);
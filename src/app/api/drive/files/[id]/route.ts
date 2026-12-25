// src/app/api/drive/files/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive, DRIVE_BUCKET } from "@/lib/drive";
import {
  getRoles, resolveFileAccess, resolveFolderAccess, addUsedBytes,
  nearestLockedFolder, verifyPinCookie, pinCookieName,
} from "@/lib/driveServer";

export const runtime = "nodejs";

async function loadFile(id: string) {
  const { data } = await supabaseAdmin.from("drive_files")
    .select("id, owner_id, folder_id, name, mime_type, size_bytes, storage_path, deleted_at")
    .eq("id", id).maybeSingle();
  return data && !data.deleted_at ? data : null;
}

async function getHandler(req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);
  const file = await loadFile(id);
  if (!file) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });

  const acc = await resolveFileAccess(file, user.id, roles);
  if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

  // PIN gating (admin bypass)
  if (!canAdminDrive(roles) && file.owner_id !== user.id && file.folder_id) {
    const locked = nearestLockedFolder(acc.chain);
    if (locked && !verifyPinCookie(req.cookies.get(pinCookieName(locked.id))?.value, locked.id, user.id)) {
      return NextResponse.json({ success: false, pinRequired: true, lockedFolderId: locked.id }, { status: 403 });
    }
  }

  // ?download=1 → Supabase kirim header "attachment" → browser langsung simpan ke device
   const wantDownload = req.nextUrl.searchParams.get("download") === "1";
  // ?preview=1 → link berlaku 1 jam, biar video panjang tetap bisa diputar & di-seek di popup
  const wantPreview = req.nextUrl.searchParams.get("preview") === "1";
  const { data, error } = await supabaseAdmin.storage
    .from(DRIVE_BUCKET)
    .createSignedUrl(file.storage_path, wantPreview ? 3600 : 120, wantDownload ? { download: file.name } : undefined);
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  return NextResponse.json({ success: true, url: data.signedUrl, name: file.name, mimeType: file.mime_type });
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);
  const file = await loadFile(id);
  if (!file) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });
  const acc = await resolveFileAccess(file, user.id, roles);
  if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak punya izin edit" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const patch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
  if (body.folderId !== undefined) {
    const target: string | null = body.folderId;
    if (target) {
      const t = await resolveFolderAccess(target, user.id, roles);
      if (!t.folder || t.folder.owner_id !== file.owner_id)
        return NextResponse.json({ success: false, message: "Folder tujuan tidak valid" }, { status: 400 });
    }
    patch.folder_id = target;
  }
  const { error } = await supabaseAdmin.from("drive_files").update(patch).eq("id", id);
  if (error) {
    const dup = (error as any).code === "23505";
    return NextResponse.json({ success: false, message: dup ? "Nama sudah dipakai di lokasi itu" : error.message }, { status: dup ? 409 : 500 });
  }
  return NextResponse.json({ success: true });
}

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);
  const file = await loadFile(id);
  if (!file) return NextResponse.json({ success: false, message: "File tidak ditemukan" }, { status: 404 });
  const acc = await resolveFileAccess(file, user.id, roles);
  if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak punya izin hapus" }, { status: 403 });

  await supabaseAdmin.storage.from(DRIVE_BUCKET).remove([file.storage_path]);
  await supabaseAdmin.from("drive_files").delete().eq("id", id);
  await supabaseAdmin.from("drive_shares").delete().eq("resource_type", "file").eq("resource_id", id);
  await addUsedBytes(file.owner_id, -(file.size_bytes || 0));
  return NextResponse.json({ success: true });
}

export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
export const DELETE = withAuth(deleteHandler);
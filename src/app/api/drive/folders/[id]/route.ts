// src/app/api/drive/folders/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive, DRIVE_BUCKET } from "@/lib/drive";
import { getRoles, resolveFolderAccess, collectSubtree, addUsedBytes } from "@/lib/driveServer";

export const runtime = "nodejs";

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);
  const acc = await resolveFolderAccess(id, user.id, roles);
  if (!acc.folder) return NextResponse.json({ success: false, message: "Folder tidak ditemukan" }, { status: 404 });
  if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak punya izin edit" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const patch: Record<string, any> = { updated_at: new Date().toISOString() };

  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();

  // Set public ↔ PIN SALING EKSKLUSIF — HANYA owner/admin (editor jangan bisa ubah)
  if (typeof body.isPublic === "boolean") {
    const isOwnerOrAdmin = acc.folder.owner_id === user.id || canAdminDrive(roles);
    if (!isOwnerOrAdmin) return NextResponse.json({ success: false, message: "Hanya pemilik yang bisa ubah status publik" }, { status: 403 });
    patch.is_public = body.isPublic;
    if (body.isPublic) patch.pin_hash = null;
  }

  // Pindah folder — validasi target milik owner yg sama & bukan ke anak sendiri (anti-cycle)
  if (body.parentId !== undefined) {
    const newParent: string | null = body.parentId;
    if (newParent) {
      if (newParent === id) return NextResponse.json({ success: false, message: "Tidak bisa pindah ke dirinya sendiri" }, { status: 400 });
      const chain = await resolveFolderAccess(newParent, user.id, roles);
      if (!chain.folder || chain.folder.owner_id !== acc.folder.owner_id)
        return NextResponse.json({ success: false, message: "Folder tujuan tidak valid" }, { status: 400 });
      if (chain.chain.some((f) => f.id === id))
        return NextResponse.json({ success: false, message: "Tidak bisa pindah folder ke dalam anaknya sendiri" }, { status: 400 });
    }
    patch.parent_id = newParent;
  }

  const { error } = await supabaseAdmin.from("drive_folders").update(patch).eq("id", id);
  if (error) {
    const dup = (error as any).code === "23505";
    return NextResponse.json({ success: false, message: dup ? "Nama sudah dipakai di lokasi itu" : error.message }, { status: dup ? 409 : 500 });
  }
  return NextResponse.json({ success: true });
}

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);
  const acc = await resolveFolderAccess(id, user.id, roles);
  if (!acc.folder) return NextResponse.json({ success: false, message: "Folder tidak ditemukan" }, { status: 404 });
  if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak punya izin hapus" }, { status: 403 });

  const { folderIds, files } = await collectSubtree(id);

  // Hapus byte di Storage (batch 100)
  const paths = files.map((f) => f.storage_path);
  for (let i = 0; i < paths.length; i += 100) {
    if (paths.length) await supabaseAdmin.storage.from(DRIVE_BUCKET).remove(paths.slice(i, i + 100));
  }

  // Hapus baris file lalu folder
  if (files.length) await supabaseAdmin.from("drive_files").delete().in("id", files.map((f) => f.id));
  await supabaseAdmin.from("drive_folders").delete().in("id", folderIds);

  // Kurangi kuota per owner (normalnya satu owner)
  const byOwner = new Map<string, number>();
  for (const f of files) byOwner.set(f.owner_id, (byOwner.get(f.owner_id) ?? 0) + (f.size_bytes || 0));
  for (const [ownerId, total] of byOwner) await addUsedBytes(ownerId, -total);

  return NextResponse.json({ success: true, deletedFiles: files.length, deletedFolders: folderIds.length });
}

export const PATCH = withAuth(patchHandler);
export const DELETE = withAuth(deleteHandler);
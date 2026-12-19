// src/app/api/drive/folders/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive } from "@/lib/drive";
import {
  getRoles, resolveFolderAccess, nearestLockedFolder, verifyPinCookie, pinCookieName,
} from "@/lib/driveServer";

export const runtime = "nodejs";

async function getHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const roles = getRoles(user);
  const admin = canAdminDrive(roles);
  const sp = req.nextUrl.searchParams;
  const folderId = sp.get("folderId"); // null = root
  const ownerParam = sp.get("ownerId") || user.id;

  let effectiveOwner = ownerParam;
  let currentFolder: any = null;
  let breadcrumb: { id: string; name: string }[] = [];
  let canEdit = false;

  if (!folderId) {
    // Root: hanya owner-nya sendiri atau admin.
    if (!(admin || ownerParam === user.id)) {
      return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });
    }
    canEdit = admin || ownerParam === user.id;
  } else {
    const acc = await resolveFolderAccess(folderId, user.id, roles);
    if (!acc.folder) return NextResponse.json({ success: false, message: "Folder tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    // PIN gating (admin bypass)
    if (!admin) {
      const locked = nearestLockedFolder(acc.chain);
      if (locked && !verifyPinCookie(req.cookies.get(pinCookieName(locked.id))?.value, locked.id, user.id)) {
        return NextResponse.json({
          success: true, pinRequired: true,
          lockedFolderId: locked.id, lockedFolderName: locked.name,
        });
      }
    }

    effectiveOwner = acc.folder.owner_id;
    canEdit = acc.canEdit;
    currentFolder = {
      id: acc.folder.id, owner_id: acc.folder.owner_id, parent_id: acc.folder.parent_id,
      name: acc.folder.name, is_public: acc.folder.is_public, has_pin: !!acc.folder.pin_hash,
    };
    breadcrumb = [...acc.chain].reverse().map((f) => ({ id: f.id, name: f.name }));
  }

  // Query folder + file di level ini
  let fq = supabaseAdmin.from("drive_folders")
    .select("id, owner_id, parent_id, name, is_public, pin_hash, created_at, updated_at")
    .eq("owner_id", effectiveOwner).is("deleted_at", null).is("division_id", null);
  fq = folderId ? fq.eq("parent_id", folderId) : fq.is("parent_id", null);

  let flq = supabaseAdmin.from("drive_files")
    .select("id, owner_id, folder_id, name, mime_type, size_bytes, created_at, updated_at")
    .eq("owner_id", effectiveOwner).is("deleted_at", null).is("division_id", null);
  flq = folderId ? flq.eq("folder_id", folderId) : flq.is("folder_id", null);

  const [{ data: folderRows }, { data: fileRows }] = await Promise.all([
    fq.order("name"), flq.order("name"),
  ]);

  const folders = (folderRows ?? []).map((f) => ({
    id: f.id, owner_id: f.owner_id, parent_id: f.parent_id, name: f.name,
    is_public: f.is_public, has_pin: !!f.pin_hash, created_at: f.created_at, updated_at: f.updated_at,
  }));

  return NextResponse.json({
    success: true, pinRequired: false,
    folder: currentFolder, breadcrumb, canEdit,
    folders, files: fileRows ?? [],
  });
}

async function postHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const body = await req.json().catch(() => null);
  const name = (body?.name ?? "").toString().trim();
  const parentId: string | null = body?.parentId ?? null;
  if (!name) return NextResponse.json({ success: false, message: "Nama folder wajib diisi" }, { status: 400 });

  // Root (tanpa parent) = drive sendiri. Punya parent = boleh kalau punya izin EDIT
  // di folder induk (owner / admin / share edit). Folder baru IKUT pemilik drive
  // induk, bukan si pembuat — biar rantai akses & kuota tetap konsisten.
  let ownerId = user.id;
  if (parentId) {
    const roles = getRoles(user);
    const acc = await resolveFolderAccess(parentId, user.id, roles);
    if (!acc.folder) return NextResponse.json({ success: false, message: "Folder induk tidak ada" }, { status: 404 });
    if (!acc.canEdit) return NextResponse.json({ success: false, message: "Tidak punya izin buat folder di sini" }, { status: 403 });
    ownerId = acc.folder.owner_id;
  }

  const { data, error } = await supabaseAdmin.from("drive_folders")
    .insert({ owner_id: ownerId, parent_id: parentId, name, created_by: user.id })
    .select("id, name, parent_id").single();

  if (error) {
    // 23505 = unique violation (nama dobel di level yang sama)
    const dup = (error as any).code === "23505";
    return NextResponse.json(
      { success: false, message: dup ? "Sudah ada folder dengan nama itu di sini" : error.message },
      { status: dup ? 409 : 500 }
    );
  }
  return NextResponse.json({ success: true, folder: data });
}

export const GET = withAuth(getHandler);
export const POST = withAuth(postHandler);
// src/app/api/drive/folders/[id]/pin/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive } from "@/lib/drive";
import {
  getRoles, resolveFolderAccess, hashPin, verifyPin,
  signPinCookie, pinCookieName, PIN_COOKIE_MAX_AGE,
} from "@/lib/driveServer";

export const runtime = "nodejs";

function setPinCookie(res: NextResponse, folderId: string, userId: string) {
  res.cookies.set(pinCookieName(folderId), signPinCookie(folderId, userId), {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", maxAge: PIN_COOKIE_MAX_AGE,
  });
}

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);
  const body = await req.json().catch(() => ({}));
  const action: string = body?.action;
  const pin: string = (body?.pin ?? "").toString();

  const acc = await resolveFolderAccess(id, user.id, roles);
  if (!acc.folder) return NextResponse.json({ success: false, message: "Folder tidak ditemukan" }, { status: 404 });

  if (action === "set") {
    // Hanya owner atau admin yang boleh pasang/ubah PIN
    const isOwner = acc.folder.owner_id === user.id;
    if (!isOwner && !canAdminDrive(roles)) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });
    if (!/^\d{4,8}$/.test(pin)) return NextResponse.json({ success: false, message: "PIN harus 4–8 digit angka" }, { status: 400 });
    // Set PIN mematikan Public (eksklusif)
    const { error } = await supabaseAdmin.from("drive_folders")
      .update({ pin_hash: hashPin(pin), is_public: false, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    const res = NextResponse.json({ success: true });
    setPinCookie(res, id, user.id); // langsung unlock buat yang pasang
    return res;
  }

  if (action === "verify") {
    if (canAdminDrive(roles)) { const res = NextResponse.json({ success: true }); setPinCookie(res, id, user.id); return res; }
    if (!acc.folder.pin_hash) return NextResponse.json({ success: true }); // tidak terkunci
    if (!verifyPin(pin, acc.folder.pin_hash)) return NextResponse.json({ success: false, message: "PIN salah" }, { status: 401 });
    const res = NextResponse.json({ success: true });
    setPinCookie(res, id, user.id);
    return res;
  }

  return NextResponse.json({ success: false, message: "Action tidak dikenal" }, { status: 400 });
}

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);
  const acc = await resolveFolderAccess(id, user.id, roles);
  if (!acc.folder) return NextResponse.json({ success: false, message: "Folder tidak ditemukan" }, { status: 404 });
  const isOwner = acc.folder.owner_id === user.id;
  if (!isOwner && !canAdminDrive(roles)) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });
  const { error } = await supabaseAdmin.from("drive_folders")
    .update({ pin_hash: null, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export const POST = withAuth(postHandler);
export const DELETE = withAuth(deleteHandler);
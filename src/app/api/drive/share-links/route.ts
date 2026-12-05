// src/app/api/drive/share-links/route.ts
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive } from "@/lib/drive";
import { getRoles } from "@/lib/driveServer";

export const runtime = "nodejs";

async function postHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const roles = getRoles(user);
  const body = await req.json().catch(() => ({}));
  const resourceType = body?.resourceType;
  const resourceId = body?.resourceId;
  const permission = body?.permission === "edit" ? "edit" : "view";
  const expiresInDays = Number(body?.expiresInDays ?? 0);
  if (resourceType !== "folder" && resourceType !== "file") return NextResponse.json({ success: false, message: "resourceType tidak valid" }, { status: 400 });
  if (!resourceId) return NextResponse.json({ success: false, message: "resourceId wajib" }, { status: 400 });

  const table = resourceType === "folder" ? "drive_folders" : "drive_files";
  const { data: res } = await supabaseAdmin.from(table).select("owner_id, deleted_at").eq("id", resourceId).maybeSingle();
  if (!res || res.deleted_at) return NextResponse.json({ success: false, message: "Item tidak ditemukan" }, { status: 404 });
  if (res.owner_id !== user.id && !canAdminDrive(roles)) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });

  const token = crypto.randomBytes(18).toString("base64url");
  const expires_at = expiresInDays > 0 ? new Date(Date.now() + expiresInDays * 86400000).toISOString() : null;

  const { data, error } = await supabaseAdmin.from("drive_share_links")
    .insert({ token, resource_type: resourceType, resource_id: resourceId, permission, created_by: user.id, expires_at })
    .select("token, permission, expires_at").single();
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });

  return NextResponse.json({
    success: true, token: data.token,
    path: `/dashboard/drive/s/${data.token}`, // link internal (wajib login)
    permission: data.permission, expires_at: data.expires_at,
  });
}

export const POST = withAuth(postHandler);
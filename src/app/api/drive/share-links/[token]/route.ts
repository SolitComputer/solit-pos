// src/app/api/drive/share-links/[token]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive } from "@/lib/drive";
import { getRoles } from "@/lib/driveServer";

export const runtime = "nodejs";

async function postHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  const { token } = await ctx.params;
  const roles = getRoles(user);

  const { data: link } = await supabaseAdmin.from("drive_share_links")
    .select("resource_type, resource_id, permission, expires_at").eq("token", token).maybeSingle();
  if (!link) return NextResponse.json({ success: false, message: "Link tidak valid" }, { status: 404 });
  if (link.expires_at && new Date(link.expires_at).getTime() < Date.now())
    return NextResponse.json({ success: false, message: "Link sudah kedaluwarsa" }, { status: 410 });

  const table = link.resource_type === "folder" ? "drive_folders" : "drive_files";
  const { data: res } = await supabaseAdmin.from(table).select("id, owner_id, name, deleted_at").eq("id", link.resource_id).maybeSingle();
  if (!res || res.deleted_at) return NextResponse.json({ success: false, message: "Item sudah tidak ada" }, { status: 404 });

  // Owner/admin tidak perlu grant. Selain itu: BUKA LINK = otomatis ditambahkan
  // sebagai penerima share (sesuai izin link) — model "internal, siapa pun yg
  // pegang link bisa akses". Idempotent lewat unique constraint drive_shares.
  if (res.owner_id !== user.id && !canAdminDrive(roles)) {
    await supabaseAdmin.from("drive_shares").upsert(
      { resource_type: link.resource_type, resource_id: link.resource_id, shared_with_user_id: user.id, permission: link.permission, shared_by: res.owner_id },
      { onConflict: "resource_type,resource_id,shared_with_user_id" }
    );
  }

  return NextResponse.json({ success: true, kind: link.resource_type, resourceId: res.id, ownerId: res.owner_id, name: res.name });
}

export const POST = withAuth(postHandler);
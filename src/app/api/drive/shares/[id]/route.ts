// src/app/api/drive/shares/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive } from "@/lib/drive";
import { getRoles } from "@/lib/driveServer";

export const runtime = "nodejs";

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  const { id } = await ctx.params;
  const roles = getRoles(user);

  const { data: share } = await supabaseAdmin.from("drive_shares")
    .select("id, resource_type, resource_id").eq("id", id).maybeSingle();
  if (!share) return NextResponse.json({ success: false, message: "Share tidak ditemukan" }, { status: 404 });

  const table = share.resource_type === "folder" ? "drive_folders" : "drive_files";
  const { data: res } = await supabaseAdmin.from(table).select("owner_id").eq("id", share.resource_id).maybeSingle();
  if (res?.owner_id !== user.id && !canAdminDrive(roles)) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });

  await supabaseAdmin.from("drive_shares").delete().eq("id", id);
  return NextResponse.json({ success: true });
}

export const DELETE = withAuth(deleteHandler);
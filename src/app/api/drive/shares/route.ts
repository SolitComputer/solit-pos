// src/app/api/drive/shares/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive } from "@/lib/drive";
import { getRoles } from "@/lib/driveServer";

export const runtime = "nodejs";

async function resourceOwner(resourceType: string, resourceId: string): Promise<string | null> {
  const table = resourceType === "folder" ? "drive_folders" : "drive_files";
  const { data } = await supabaseAdmin.from(table).select("owner_id, deleted_at").eq("id", resourceId).maybeSingle();
  if (!data || data.deleted_at) return null;
  return data.owner_id;
}

async function getHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const roles = getRoles(user);
  const sp = req.nextUrl.searchParams;
  const resourceType = sp.get("resourceType");
  const resourceId = sp.get("resourceId");
  if (resourceType !== "folder" && resourceType !== "file") return NextResponse.json({ success: false, message: "resourceType tidak valid" }, { status: 400 });
  if (!resourceId) return NextResponse.json({ success: false, message: "resourceId wajib" }, { status: 400 });

  const owner = await resourceOwner(resourceType, resourceId);
  if (!owner) return NextResponse.json({ success: false, message: "Item tidak ditemukan" }, { status: 404 });
  if (owner !== user.id && !canAdminDrive(roles)) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });

  const { data: shares } = await supabaseAdmin.from("drive_shares")
    .select("id, shared_with_user_id, permission, created_at")
    .eq("resource_type", resourceType).eq("resource_id", resourceId);

  const ids = (shares ?? []).map((s) => s.shared_with_user_id);
  const names: Record<string, string> = {};
  if (ids.length) {
    const { data: users } = await supabaseAdmin.from("users").select("id, name").in("id", ids);
    for (const u of users ?? []) names[u.id] = u.name;
  }
  return NextResponse.json({
    success: true,
    shares: (shares ?? []).map((s) => ({ ...s, user_name: names[s.shared_with_user_id] ?? "—" })),
  });
}

async function postHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const roles = getRoles(user);
  const body = await req.json().catch(() => ({}));
  const resourceType = body?.resourceType;
  const resourceId = body?.resourceId;
  const targetUserId = body?.userId;
  const permission = body?.permission === "edit" ? "edit" : "view";
  if (resourceType !== "folder" && resourceType !== "file") return NextResponse.json({ success: false, message: "resourceType tidak valid" }, { status: 400 });
  if (!resourceId || !targetUserId) return NextResponse.json({ success: false, message: "Data tidak lengkap" }, { status: 400 });

  const owner = await resourceOwner(resourceType, resourceId);
  if (!owner) return NextResponse.json({ success: false, message: "Item tidak ditemukan" }, { status: 404 });
  if (owner !== user.id && !canAdminDrive(roles)) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });
  if (targetUserId === owner) return NextResponse.json({ success: false, message: "Tidak perlu share ke diri sendiri" }, { status: 400 });

  const { data: tgt } = await supabaseAdmin.from("users").select("id").eq("id", targetUserId).maybeSingle();
  if (!tgt) return NextResponse.json({ success: false, message: "User tidak ditemukan" }, { status: 404 });

  const { error } = await supabaseAdmin.from("drive_shares").upsert(
    { resource_type: resourceType, resource_id: resourceId, shared_with_user_id: targetUserId, permission, shared_by: user.id },
    { onConflict: "resource_type,resource_id,shared_with_user_id" }
  );
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export const GET = withAuth(getHandler);
export const POST = withAuth(postHandler);
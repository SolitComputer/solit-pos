// src/app/api/drive/shares/mine/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";

export const runtime = "nodejs";

async function getHandler(_req: NextRequest, _ctx: any, user: AuthUser) {
  const { data: shares } = await supabaseAdmin.from("drive_shares")
    .select("resource_type, resource_id, permission, created_at")
    .eq("shared_with_user_id", user.id)
    .order("created_at", { ascending: false });

  const rows = shares ?? [];
  const folderIds = rows.filter((s) => s.resource_type === "folder").map((s) => s.resource_id);
  const fileIds = rows.filter((s) => s.resource_type === "file").map((s) => s.resource_id);

  const [{ data: folders }, { data: files }] = await Promise.all([
    folderIds.length
      ? supabaseAdmin.from("drive_folders").select("id, owner_id, name, deleted_at").in("id", folderIds)
      : Promise.resolve({ data: [] as any[] }),
    fileIds.length
      ? supabaseAdmin.from("drive_files").select("id, owner_id, folder_id, name, mime_type, size_bytes, deleted_at").in("id", fileIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const liveFolders = (folders ?? []).filter((f) => !f.deleted_at);
  const liveFiles = (files ?? []).filter((f) => !f.deleted_at);

  // Nama owner
  const ownerIds = new Set<string>();
  for (const f of liveFolders) ownerIds.add(f.owner_id);
  for (const f of liveFiles) ownerIds.add(f.owner_id);
  const names: Record<string, string> = {};
  if (ownerIds.size) {
    const { data: users } = await supabaseAdmin.from("users").select("id, name").in("id", [...ownerIds]);
    for (const u of users ?? []) names[u.id] = u.name;
  }

  const permOf = new Map(rows.map((s) => [`${s.resource_type}:${s.resource_id}`, s.permission]));

  return NextResponse.json({
    success: true,
    folders: liveFolders.map((f) => ({
      id: f.id, owner_id: f.owner_id, owner_name: names[f.owner_id] ?? "—",
      name: f.name, permission: permOf.get(`folder:${f.id}`) ?? "view",
    })),
    files: liveFiles.map((f) => ({
      id: f.id, owner_id: f.owner_id, owner_name: names[f.owner_id] ?? "—",
      name: f.name, mime_type: f.mime_type, size_bytes: f.size_bytes,
      permission: permOf.get(`file:${f.id}`) ?? "view",
    })),
  });
}

export const GET = withAuth(getHandler);
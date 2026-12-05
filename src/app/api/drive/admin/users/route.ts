// src/app/api/drive/admin/users/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canAdminDrive, quotaPercent, DEFAULT_QUOTA_BYTES } from "@/lib/drive";
import { isPKLRole } from "@/lib/permissions";
import { getRoles } from "@/lib/driveServer";

export const runtime = "nodejs";

async function getHandler(_req: NextRequest, _ctx: any, user: AuthUser) {
  const roles = getRoles(user);
  if (!canAdminDrive(roles)) return NextResponse.json({ success: false, message: "Hanya admin" }, { status: 403 });

  const { data: users } = await supabaseAdmin.from("users").select("id, name, role").order("name");
  const karyawan = (users ?? []).filter((u: any) => !isPKLRole(u.role));
  const ids = karyawan.map((u: any) => u.id);

  const { data: quotas } = ids.length
    ? await supabaseAdmin.from("drive_quotas").select("user_id, max_bytes, used_bytes").in("user_id", ids)
    : { data: [] as any[] };
  const qmap = new Map((quotas ?? []).map((q: any) => [q.user_id, q]));

  return NextResponse.json({
    success: true,
    users: karyawan.map((u: any) => {
      const q = qmap.get(u.id);
      const max = q?.max_bytes ?? DEFAULT_QUOTA_BYTES;
      const used = q?.used_bytes ?? 0;
      return { id: u.id, name: u.name, role: u.role, max_bytes: max, used_bytes: used, percent: quotaPercent(used, max) };
    }),
  });
}

export const GET = withAuth(getHandler);
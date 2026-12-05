// src/app/api/drive/quota/[userId]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { quotaPercent, canManageQuota } from "@/lib/drive";
import { getRoles, getOrCreateQuota } from "@/lib/driveServer";

export const runtime = "nodejs";

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  const { userId } = await ctx.params;
  const roles = getRoles(user);
  if (userId !== user.id && !canManageQuota(roles)) return NextResponse.json({ success: false, message: "Tidak punya izin" }, { status: 403 });
  const q = await getOrCreateQuota(userId);
  return NextResponse.json({ success: true, ...q, percent: quotaPercent(q.used_bytes, q.max_bytes) });
}

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  const { userId } = await ctx.params;
  const roles = getRoles(user);
  if (!canManageQuota(roles)) return NextResponse.json({ success: false, message: "Hanya admin yang boleh set kuota" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const maxGb = Number(body?.maxGb);
  if (!Number.isFinite(maxGb) || maxGb <= 0 || maxGb > 1024) return NextResponse.json({ success: false, message: "Maks GB tidak valid (1–1024)" }, { status: 400 });
  const max_bytes = Math.round(maxGb * 1024 ** 3);

  await getOrCreateQuota(userId); // pastikan row ada
  const { error } = await supabaseAdmin.from("drive_quotas").update({ max_bytes, updated_at: new Date().toISOString() }).eq("user_id", userId);
  if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  return NextResponse.json({ success: true, max_bytes });
}

export const GET = withAuth(getHandler);
export const PATCH = withAuth(patchHandler);
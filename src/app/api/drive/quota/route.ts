// src/app/api/drive/quota/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { quotaPercent, isQuotaNearFull } from "@/lib/drive";
import { getOrCreateQuota } from "@/lib/driveServer";

export const runtime = "nodejs";

async function getHandler(_req: NextRequest, _ctx: any, user: AuthUser) {
  const q = await getOrCreateQuota(user.id);
  return NextResponse.json({
    success: true,
    max_bytes: q.max_bytes,
    used_bytes: q.used_bytes,
    percent: quotaPercent(q.used_bytes, q.max_bytes),
    near_full: isQuotaNearFull(q.used_bytes, q.max_bytes),
  });
}

export const GET = withAuth(getHandler);
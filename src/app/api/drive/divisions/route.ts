import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { getRoles, getAccessibleDivisions } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function getHandler(_req: NextRequest, _ctx: any, user: AuthUser) {
  try {
    const roles = getRoles(user);
    const divisions = await getAccessibleDivisions(user.id, roles);
    return NextResponse.json({ success: true, divisions });
  } catch (e: any) {
    console.error("GET /api/drive/divisions error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal memuat divisi" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
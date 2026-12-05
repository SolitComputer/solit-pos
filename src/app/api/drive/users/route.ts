// src/app/api/drive/users/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { isPKLRole } from "@/lib/permissions";

export const runtime = "nodejs";

async function getHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
  const { data: users } = await supabaseAdmin.from("users").select("id, name, role").order("name").limit(500);
  let list = (users ?? []).filter((u: any) => !isPKLRole(u.role) && u.id !== user.id);
  if (q) list = list.filter((u: any) => (u.name || "").toLowerCase().includes(q));
  return NextResponse.json({ success: true, users: list.slice(0, 30).map((u: any) => ({ id: u.id, name: u.name })) });
}

export const GET = withAuth(getHandler);
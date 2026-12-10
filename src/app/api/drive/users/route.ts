// src/app/api/drive/users/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { isPKLRole, humanizeRoleKey } from "@/lib/permissions";

export const runtime = "nodejs";

async function getHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim().toLowerCase();
  const includePkl = sp.get("includePkl") === "1"; // Atur Akses butuh PKL (mis. PKL Marketing)

  const { data: users } = await supabaseAdmin.from("users").select("id, name, role").order("name").limit(500);
  let list = (users ?? []).filter((u: any) => u.id !== user.id);
  if (!includePkl) list = list.filter((u: any) => !isPKLRole(u.role));

  if (q) {
    list = list.filter((u: any) => {
      const name = (u.name || "").toLowerCase();
      const roleRaw = (u.role || "").toLowerCase();                  // "pkl_marketing"
      const roleHuman = humanizeRoleKey(u.role || "").toLowerCase(); // "pkl marketing"
      return name.includes(q) || roleRaw.includes(q) || roleHuman.includes(q);
    });
  }

  return NextResponse.json({
    success: true,
    users: list.slice(0, 50).map((u: any) => ({ id: u.id, name: u.name, role: u.role })),
  });
}

export const GET = withAuth(getHandler);
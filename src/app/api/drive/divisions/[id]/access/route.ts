import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function guardManage(ctx: any, user: AuthUser) {
  const params: any = await (ctx?.params ?? {});
  const divisionId = String(params?.id ?? "");
  const roles = getRoles(user);
  const acc = await resolveDivisionAccess(divisionId, user.id, roles);
  return { divisionId, acc };
}

async function getHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const { divisionId, acc } = await guardManage(ctx, user);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canManage) return NextResponse.json({ success: false, message: "Hanya kepala divisi/admin" }, { status: 403 });

    const { data: rows, error } = await supabaseAdmin
      .from("drive_division_access")
      .select("id, user_id, permission")
      .eq("division_id", divisionId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);

    const ids = (rows ?? []).map((r: any) => r.user_id);
    const nameMap = new Map<string, string>();
    if (ids.length) {
      const { data: us } = await supabaseAdmin.from("users").select("id, name").in("id", ids);
      for (const u of (us ?? []) as any[]) nameMap.set(u.id, u.name);
    }
    const members = (rows ?? []).map((r: any) => ({
      id: r.id, user_id: r.user_id, user_name: nameMap.get(r.user_id) ?? "—", permission: r.permission,
    }));
    return NextResponse.json({ success: true, members });
  } catch (e: any) {
    console.error("GET /api/drive/divisions/[id]/access error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const { divisionId, acc } = await guardManage(ctx, user);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canManage) return NextResponse.json({ success: false, message: "Hanya kepala divisi/admin" }, { status: 403 });

    const body = await req.json();
    const targetUserId = String(body.userId ?? "").trim();
    const permission = body.permission === "edit" ? "edit" : "view";
    if (!targetUserId) return NextResponse.json({ success: false, message: "User wajib dipilih" }, { status: 400 });

    const { error } = await supabaseAdmin
      .from("drive_division_access")
      .upsert(
        { division_id: divisionId, user_id: targetUserId, permission, granted_by: user.id },
        { onConflict: "division_id,user_id" }
      );
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("POST /api/drive/divisions/[id]/access error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menambah akses" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
export const POST = withAuth(postHandler);
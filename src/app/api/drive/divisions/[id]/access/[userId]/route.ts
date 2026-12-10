import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const targetUserId = String(params?.userId ?? "");
    if (!divisionId || !targetUserId) {
      return NextResponse.json({ success: false, message: "Param tidak lengkap" }, { status: 400 });
    }

    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canManage) return NextResponse.json({ success: false, message: "Hanya kepala divisi/admin" }, { status: 403 });

    const { error } = await supabaseAdmin
      .from("drive_division_access")
      .delete()
      .eq("division_id", divisionId)
      .eq("user_id", targetUserId);
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("DELETE /api/drive/divisions/[id]/access/[userId] error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal menghapus akses" }, { status: 500 });
  }
}

export const DELETE = withAuth(deleteHandler);
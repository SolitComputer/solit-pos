import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";
import { hasAnyRole, SALES_REPORT_AUDIT_ROLES } from "@/lib/permissions";

export const dynamic = "force-dynamic";

function getUserRoles(user: AuthUser): string[] {
  const anyUser = user as any;
  return Array.isArray(anyUser?.roles) && anyUser.roles.length > 0
    ? anyUser.roles
    : [anyUser?.role].filter(Boolean);
}

// PUT /api/marketing-awareness/[id] — edit laporan
async function putHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    if (!hasAnyRole(getUserRoles(user), SALES_REPORT_AUDIT_ROLES)) {
      return NextResponse.json(
        { success: false, message: "Tidak punya akses" },
        { status: 403 }
      );
    }

    const { id } = await ctx.params;
    const body = await req.json();

    const edit_reason = String(body.edit_reason ?? "").trim();
    if (!edit_reason) {
      return NextResponse.json(
        { success: false, message: "Alasan edit wajib diisi" },
        { status: 400 }
      );
    }

    const payload: Record<string, unknown> = {
      edited_by_name: user.name,
      edited_at: new Date().toISOString(),
      edit_reason,
    };

    if (body.jangkauan !== undefined) {
      const jangkauan = Number(body.jangkauan);
      if (!Number.isFinite(jangkauan) || jangkauan < 0) {
        return NextResponse.json(
          { success: false, message: "Jangkauan harus angka >= 0" },
          { status: 400 }
        );
      }
      payload.jangkauan = Math.trunc(jangkauan);
    }

    if (Array.isArray(body.foto_bukti_urls)) {
      payload.foto_bukti_url = body.foto_bukti_urls.length > 0
        ? JSON.stringify(body.foto_bukti_urls)
        : null;
    }

    if (body.merk !== undefined) {
      payload.merk = body.merk ? String(body.merk).trim() : null;
    }

    const { error } = await supabaseAdmin
      .from("marketing_awareness_reports")
      .update(payload)
      .eq("id", id);

    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("PUT awareness error:", error);
    return NextResponse.json(
      { success: false, message: "Gagal mengedit laporan" },
      { status: 500 }
    );
  }
}

// DELETE /api/marketing-awareness/[id] — soft delete
async function deleteHandler(_req: NextRequest, ctx: any, user: AuthUser) {
  try {
    if (!hasAnyRole(getUserRoles(user), SALES_REPORT_AUDIT_ROLES)) {
      return NextResponse.json(
        { success: false, message: "Tidak punya akses" },
        { status: 403 }
      );
    }

    const { id } = await ctx.params;
    const { error } = await supabaseAdmin
      .from("marketing_awareness_reports")
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by_name: user.name,
      })
      .eq("id", id);

    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE awareness error:", error);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus laporan" },
      { status: 500 }
    );
  }
}

export const PUT = withAuth(putHandler);
export const DELETE = withAuth(deleteHandler);

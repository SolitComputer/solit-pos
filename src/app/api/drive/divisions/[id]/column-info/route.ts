import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

const KINDS = ["internal", "rawat", "fb", "ecom", "sosmed"];

async function patchHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const acc = await resolveDivisionAccess(divisionId, user.id, getRoles(user));
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canManage) return NextResponse.json({ success: false, message: "Tidak boleh mengubah" }, { status: 403 });

    const body = await req.json();
    const kind = String(body.kind ?? "");
    if (!KINDS.includes(kind)) return NextResponse.json({ success: false, message: "Kolom tidak valid" }, { status: 400 });
    const note = body.note != null ? String(body.note) : null;
    const youtubeUrl = body.youtubeUrl != null ? String(body.youtubeUrl) : null;

    const { error } = await supabaseAdmin
      .from("drive_posting_column_info")
      .upsert(
        { division_id: divisionId, kind, note, youtube_url: youtubeUrl, updated_at: new Date().toISOString() },
        { onConflict: "division_id,kind" }
      );
    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("PATCH column-info error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const PATCH = withAuth(patchHandler);
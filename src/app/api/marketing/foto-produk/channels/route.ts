import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

function folderState(checklistDone: boolean, hasContent: boolean): string {
  return checklistDone ? "selesai" : hasContent ? "dikerjakan" : "belum";
}

async function getHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  try {
    const { searchParams } = new URL(req.url);
    const divisionId = searchParams.get("divisionId") ?? "";
    const campaignId = searchParams.get("campaignId") ?? "";
    if (!divisionId || !campaignId)
      return NextResponse.json({ success: false, message: "divisionId & campaignId wajib" }, { status: 400 });

    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division || !acc.canView)
      return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    const { data: chRows, error: chErr } = await supabaseAdmin
      .from("drive_folders")
      .select("id, name, checklist_done")
      .eq("division_id", divisionId)
      .eq("parent_id", campaignId)
      .is("deleted_at", null)
      .order("name", { ascending: true });
    if (chErr) throw new Error(chErr.message);
    const channels = (chRows ?? []) as { id: string; name: string; checklist_done: boolean }[];
    const channelIds = channels.map((c) => c.id);

    const hasFile: Record<string, boolean> = {};
    const approvalMap: Record<string, { total: number; approved: number }> = {};

    if (channelIds.length > 0) {
      const { data: fileRows } = await supabaseAdmin
        .from("drive_files")
        .select("folder_id, approval_status")
        .eq("division_id", divisionId)
        .is("deleted_at", null)
        .in("folder_id", channelIds);

      for (const f of (fileRows ?? []) as { folder_id: string; approval_status: string | null }[]) {
        hasFile[f.folder_id] = true;
        const bucket = (approvalMap[f.folder_id] ??= { total: 0, approved: 0 });
        bucket.total++;
        if (f.approval_status === "approved") bucket.approved++;
      }
    }

    const result = channels.map((c) => ({
      id: c.id,
      name: c.name,
      state: folderState(!!c.checklist_done, !!hasFile[c.id]),
      approval: approvalMap[c.id] ?? { total: 0, approved: 0 },
    }));

    return NextResponse.json({ success: true, channels: result });
  } catch (e: any) {
    console.error("GET /api/marketing/foto-produk/channels error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);

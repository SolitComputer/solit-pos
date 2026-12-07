import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

async function getHandler(req: NextRequest, ctx: any, user: AuthUser) {
  try {
    const params: any = await (ctx?.params ?? {});
    const divisionId = String(params?.id ?? "");
    const roles = getRoles(user);
    const acc = await resolveDivisionAccess(divisionId, user.id, roles);
    if (!acc.division) return NextResponse.json({ success: false, message: "Divisi tidak ditemukan" }, { status: 404 });
    if (!acc.canView) return NextResponse.json({ success: false, message: "Tidak punya akses" }, { status: 403 });

    const { searchParams } = new URL(req.url);
    const folderId = searchParams.get("folderId");

    let breadcrumb: { id: string; name: string }[] = [];
    let currentFolder: { id: string; name: string; info_youtube_url: string | null } | null = null;
    if (folderId) {
      const chain = await getFolderChain(folderId);
      if (chain.length === 0 || chain[0].division_id !== divisionId)
        return NextResponse.json({ success: false, message: "Folder tidak ada di divisi ini" }, { status: 404 });
      currentFolder = { id: chain[0].id, name: chain[0].name, info_youtube_url: chain[0].info_youtube_url };
      breadcrumb = chain.map((f) => ({ id: f.id, name: f.name })).reverse();
    }

    let fq = supabaseAdmin
      .from("drive_folders")
      .select("id, owner_id, parent_id, name, is_public, pin_hash, division_id, info_youtube_url, info_note, linked_laptop_id, linked_laptop_label, created_at, updated_at")
      .eq("division_id", divisionId)
      .is("deleted_at", null);
    fq = folderId ? fq.eq("parent_id", folderId) : fq.is("parent_id", null);
    const { data: folderRows, error: fErr } = await fq.order("name", { ascending: true });
    if (fErr) throw new Error(fErr.message);

    let xq = supabaseAdmin
      .from("drive_files")
      .select("id, owner_id, folder_id, name, mime_type, size_bytes, kind, content, approval_status, approved_by_name, approved_at, created_at, updated_at")
      .eq("division_id", divisionId)
      .is("deleted_at", null);
    xq = folderId ? xq.eq("folder_id", folderId) : xq.is("folder_id", null);
    const { data: fileRows, error: xErr } = await xq.order("name", { ascending: true });
    if (xErr) throw new Error(xErr.message);

    // ── Rollup status approval per folder campaign (cuma di level root) ──
    // foto = folder "Mentahan Foto Produk"; edit = channel lain (WA/IG/E-com/dll)
    const MENTAHAN = "Mentahan Foto Produk";
    const statusByCampaign: Record<string, { foto: string; edit: string }> = {};
    if (!folderId && (folderRows ?? []).length > 0) {
      const campaignIds = (folderRows ?? []).map((f: any) => f.id);
      const { data: chRows } = await supabaseAdmin
        .from("drive_folders")
        .select("id, parent_id, name")
        .eq("division_id", divisionId)
        .is("deleted_at", null)
        .in("parent_id", campaignIds);
      const channels = chRows ?? [];
      const channelIds = channels.map((c: any) => c.id);

      const approvalByFolder: Record<string, string[]> = {};
      if (channelIds.length > 0) {
        const { data: chFiles } = await supabaseAdmin
          .from("drive_files")
          .select("folder_id, approval_status")
          .eq("division_id", divisionId)
          .is("deleted_at", null)
          .eq("kind", "file")
          .in("folder_id", channelIds);
        for (const cf of chFiles ?? []) {
          (approvalByFolder[cf.folder_id] ??= []).push(cf.approval_status ?? "pending");
        }
      }

      const rollup = (arr: string[]): string => {
        if (arr.length === 0) return "empty";
        return arr.every((s) => s === "approved") ? "approved" : "pending";
      };

      for (const cid of campaignIds) {
        const mine = channels.filter((c: any) => c.parent_id === cid);
        const foto: string[] = [];
        const edit: string[] = [];
        for (const ch of mine) {
          const st = approvalByFolder[ch.id] ?? [];
          if (ch.name === MENTAHAN) foto.push(...st);
          else edit.push(...st);
        }
        statusByCampaign[cid] = { foto: rollup(foto), edit: rollup(edit) };
      }
    }

    const folders = (folderRows ?? []).map((f: any) => ({
      id: f.id, owner_id: f.owner_id, parent_id: f.parent_id, name: f.name,
      is_public: f.is_public, has_pin: !!f.pin_hash,
      division_id: f.division_id, info_youtube_url: f.info_youtube_url, info_note: f.info_note,
      linked_laptop_id: f.linked_laptop_id, linked_laptop_label: f.linked_laptop_label,
      created_at: f.created_at, updated_at: f.updated_at,
      status: statusByCampaign[f.id] ?? null,
    }));

    return NextResponse.json({
      success: true,
      canEdit: acc.canEdit, canManage: acc.canManage,
      currentFolder, breadcrumb, folders, files: fileRows ?? [],
    });
  } catch (e: any) {
    console.error("GET /api/drive/divisions/[id]/contents error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal memuat isi divisi" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
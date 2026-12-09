import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { getRoles, resolveDivisionAccess, getFolderChain } from "@/lib/driveServer";

export const dynamic = "force-dynamic";

// selesai (diceklis) > dikerjakan (ada isi) > belum (kosong)
function folderState(checklistDone: boolean, hasContent: boolean): string {
  return checklistDone ? "selesai" : hasContent ? "dikerjakan" : "belum";
}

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
    const dateParam = searchParams.get("date");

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
      .select("id, owner_id, parent_id, name, is_public, pin_hash, division_id, info_youtube_url, info_note, linked_laptop_id, linked_laptop_label, checklist_done, created_at, updated_at")
      .eq("division_id", divisionId)
      .is("deleted_at", null);
    fq = folderId ? fq.eq("parent_id", folderId) : fq.is("parent_id", null);
    if (!folderId && dateParam) fq = fq.eq("work_date", dateParam);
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

    // ── State tiap folder yang dilihat (buat kolom Status di dalam campaign) ──
    const stateById: Record<string, string> = {};
    {
      const ids = (folderRows ?? []).map((f: any) => f.id);
      const hasFile: Record<string, boolean> = {};
      if (ids.length > 0) {
        const { data: df } = await supabaseAdmin
          .from("drive_files").select("folder_id")
          .eq("division_id", divisionId).is("deleted_at", null).in("folder_id", ids);
        for (const x of (df ?? []) as any[]) hasFile[x.folder_id] = true;
      }
      for (const f of (folderRows ?? []) as any[]) {
        stateById[f.id] = folderState(!!f.checklist_done, !!hasFile[f.id]);
      }
    }

    // ── Rollup channels per campaign + posting per CHANNEL per kind (level root) ──
    type ChKinds = { internal: string[]; fb: string[]; ecom: string[]; sosmed: string[] };
    const emptyKinds = (): ChKinds => ({ internal: [], fb: [], ecom: [], sosmed: [] });
    const channelsByCampaign: Record<string, { id: string; name: string; state: string; postings: ChKinds }[]> = {};
    const rawatByCampaign: Record<string, string[]> = {};
    if (!folderId && (folderRows ?? []).length > 0) {
      const campaignIds = (folderRows ?? []).map((f: any) => f.id);
      const { data: chRows } = await supabaseAdmin
        .from("drive_folders")
        .select("id, parent_id, name, checklist_done")
        .eq("division_id", divisionId).is("deleted_at", null)
        .in("parent_id", campaignIds).order("name", { ascending: true });
      const channels = (chRows ?? []) as any[];
      const channelIds = channels.map((c) => c.id);

      const hasFileCh: Record<string, boolean> = {};
      if (channelIds.length > 0) {
        const { data: chFiles } = await supabaseAdmin
          .from("drive_files").select("folder_id")
          .eq("division_id", divisionId).is("deleted_at", null).in("folder_id", channelIds);
        for (const cf of (chFiles ?? []) as any[]) hasFileCh[cf.folder_id] = true;
      }

      // posting per folder channel, dikelompokkan per kind
      const postingsByChannel: Record<string, ChKinds> = {};
      if (channelIds.length > 0) {
        const { data: pRows } = await supabaseAdmin
          .from("drive_internal_postings")
          .select("folder_id, group_key, kind")
          .neq("kind", "rawat")
          .in("folder_id", channelIds);
        for (const p of (pRows ?? []) as any[]) {
          const bucket = (postingsByChannel[p.folder_id] ??= emptyKinds());
          const kind = (p.kind ?? "internal") as keyof ChKinds;
          if (bucket[kind]) bucket[kind].push(p.group_key);
        }
      }

      // rawat akun per campaign (folder_id = campaign, kind = 'rawat')
      const { data: rawatRows } = await supabaseAdmin
        .from("drive_internal_postings")
        .select("folder_id, group_key")
        .eq("kind", "rawat")
        .in("folder_id", campaignIds);
      for (const r of (rawatRows ?? []) as any[]) {
        (rawatByCampaign[r.folder_id] ??= []).push(r.group_key);
      }

      for (const c of channels) {
        const state = folderState(!!c.checklist_done, !!hasFileCh[c.id]);
        (channelsByCampaign[c.parent_id] ??= []).push({
          id: c.id, name: c.name, state, postings: postingsByChannel[c.id] ?? emptyKinds(),
        });
      }
    }

    // ── Daftar grup tujuan posting internal (dinamis) ──
    const { data: groupRows } = await supabaseAdmin
      .from("drive_posting_groups")
      .select("id, name, sort_order")
      .eq("division_id", divisionId)
      .order("sort_order", { ascending: true });
    const groups = (groupRows ?? []).map((g: any) => ({ id: g.id, name: g.name }));

    // ── Akun marketing toko SOLIT: Facebook / Ecommerce (Shopee+TOCO) / Threads ──
    let fbAccounts: { id: string; name: string; brand: string | null }[] = [];
    let ecomAccounts: { id: string; name: string; brand: string | null }[] = [];
    let threadsAccounts: { id: string; name: string; brand: string | null }[] = [];
    if (!folderId) {
      const { data: solitBrands } = await supabaseAdmin
        .from("marketing_brands").select("id")
        .is("deleted_at", null).ilike("name", "solit");
      const brandIds = (solitBrands ?? []).map((b: any) => b.id);
      if (brandIds.length > 0) {
        // Semua platform SOLIT sekali ambil, lalu disaring per nama
        const { data: platRows } = await supabaseAdmin
          .from("marketing_brand_platforms")
          .select("id, name")
          .is("deleted_at", null)
          .in("brand_id", brandIds);
        const plats = (platRows ?? []) as { id: string; name: string }[];
        const norm = (s: string) => (s ?? "").trim().toLowerCase();
        const platNameById: Record<string, string> = {};
        for (const p of plats) platNameById[p.id] = p.name;

        const fbPlatIds = plats.filter((p) => norm(p.name) === "facebook").map((p) => p.id); // exclude "Facebook META"
        const ecomPlatIds = plats.filter((p) => norm(p.name) === "shopee" || norm(p.name) === "toco").map((p) => p.id);
        const threadsPlatIds = plats.filter((p) => norm(p.name) === "threads").map((p) => p.id);

        // ambil akun utk sekumpulan platform; withPrefix = tambahkan "Platform - " di depan nama
        const loadAccs = async (platIds: string[], withPrefix: boolean) => {
          if (platIds.length === 0) return [] as { id: string; name: string; brand: string | null }[];
          const { data: accs } = await supabaseAdmin
            .from("marketing_platform_accounts")
            .select("id, name, brand_platform_id")
            .is("deleted_at", null)
            .in("brand_platform_id", platIds)
            .order("name", { ascending: true });
          return (accs ?? []).map((a: any) => ({
            id: a.id,
            name: withPrefix ? `${platNameById[a.brand_platform_id] ?? "?"} - ${a.name}` : a.name,
            brand: null as string | null,
          }));
        };

        fbAccounts = await loadAccs(fbPlatIds, false);
        ecomAccounts = await loadAccs(ecomPlatIds, true);      // "Shopee - akun" / "TOCO - akun"
        threadsAccounts = await loadAccs(threadsPlatIds, true); // "Threads - akun"
      }
    }

    // ── Info per kolom posting (catatan + video YouTube), per divisi ──
    const { data: ciRows } = await supabaseAdmin
      .from("drive_posting_column_info")
      .select("kind, note, youtube_url")
      .eq("division_id", divisionId);
    const columnInfo: Record<string, { note: string | null; youtube_url: string | null }> = {};
    for (const ci of (ciRows ?? []) as any[]) columnInfo[ci.kind] = { note: ci.note, youtube_url: ci.youtube_url };

    const folders = (folderRows ?? []).map((f: any) => ({
      id: f.id, owner_id: f.owner_id, parent_id: f.parent_id, name: f.name,
      is_public: f.is_public, has_pin: !!f.pin_hash,
      division_id: f.division_id, info_youtube_url: f.info_youtube_url, info_note: f.info_note,
      linked_laptop_id: f.linked_laptop_id, linked_laptop_label: f.linked_laptop_label,
      checklist_done: f.checklist_done,
      created_at: f.created_at, updated_at: f.updated_at,
      state: stateById[f.id] ?? "belum",
      channels: channelsByCampaign[f.id] ?? null,
      rawat: rawatByCampaign[f.id] ?? [],
    }));

    return NextResponse.json({
      success: true,
      canEdit: acc.canEdit, canManage: acc.canManage,
      currentFolder, breadcrumb, folders, files: fileRows ?? [], groups, fbAccounts, ecomAccounts, threadsAccounts, columnInfo,
    });
  } catch (e: any) {
    console.error("GET /api/drive/divisions/[id]/contents error:", e);
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal memuat isi divisi" }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
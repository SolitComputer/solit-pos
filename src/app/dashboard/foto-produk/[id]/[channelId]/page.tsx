"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import type { DriveDivision } from "@/lib/drive";
import { createClient } from "@supabase/supabase-js";
import {
  Upload, Download, CheckCircle2, CircleDashed, Clock, ImageIcon, FileTextIcon, X, Trash2,
  LayoutGrid, LayoutList, Settings, ChevronRight, Copy, Camera, Palette, Timer,
} from "lucide-react";
import MarketingMascot, { type MascotSettings } from "@/components/marketing/MarketingMascot";
import MascotSettingsModal from "@/components/marketing/MascotSettingsModal";
import { SectionHeader, EmptyState, btnPrimary, btnSecondary } from "@/components/marketing/MarketingSection";
import MarketingBackButton from "@/components/marketing/MarketingBackButton";
import { toast } from "sonner";

const storage = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

// Full mapping: label buat tampil + team (Foto/Poster) buat label kecil di hero.
// Entry baru di sini otomatis dapet label + team-nya tanpa nambah logic.
const CHANNEL_DISPLAY: Record<string, { label: string; team: "Foto" | "Poster" }> = {
  "Mentahan Bahan Posting": { label: "Mentahan foto",  team: "Foto" },
  "E-Commerce":             { label: "E-Commerce",     team: "Poster" },
  "Story Instagram":        { label: "Story Instagram", team: "Poster" },
  "Story WhatsApp":         { label: "Story WhatsApp",  team: "Poster" },
  "Bahan Story Toko":       { label: "Bahan Story Toko", team: "Poster" },
};

type ChannelState = "belum" | "dikerjakan" | "selesai";

const STATE_META: Record<ChannelState, { label: string; tone: string; Icon: typeof CheckCircle2 }> = {
  selesai:    { label: "Selesai",          tone: "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/15", Icon: CheckCircle2 },
  dikerjakan: { label: "Dikerjakan",       tone: "text-amber-700   dark:text-amber-400   bg-amber-500/10   border-amber-500/15",   Icon: Clock },
  belum:      { label: "Belum dikerjakan", tone: "text-fg-muted                           bg-surface-2      border-line",            Icon: CircleDashed },
};

function ChannelStatusBadge({ state }: { state: ChannelState }) {
  const meta = STATE_META[state];
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${meta.tone}`}>
      <meta.Icon className="w-3 h-3" />
      {meta.label}
    </span>
  );
}

interface FileItem {
  id: string;
  name: string;
  mime_type: string | null;
  size_bytes: number;
  kind: string | null;
  content: string | null;
  approval_status: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
}

export default function ChannelFilesPage() {
  const params = useParams();
  const campaignId = params.id as string;
  const channelId = params.channelId as string;
  const { user } = useAuthUser();

  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [campaignName, setCampaignName] = useState("");
  const [channelName, setChannelName] = useState("");
  // Raw (un-translated) folder name — dipake buat lookup CHANNEL_DISPLAY (team).
  const [channelRaw, setChannelRaw] = useState("");
  // State channel (belum/dikerjakan/selesai) dari API /api/marketing/foto-produk/channels
  // — sumber & logika sama persis kaya level-2 (channel list).
  const [channelState, setChannelState] = useState<ChannelState | null>(null);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [selectedPhotos, setSelectedPhotos] = useState<Record<string, boolean>>({});
  const [noteModal, setNoteModal] = useState<{ mode: "create" | "edit"; id?: string; name: string; content: string } | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    if (typeof window !== "undefined") {
      return (localStorage.getItem("fotoproduk-view") as "grid" | "list") || "grid";
    }
    return "grid";
  });
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [mascotSettings, setMascotSettings] = useState<MascotSettings | null>(null);
  const [mascotModalOpen, setMascotModalOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const userRoles: string[] = Array.isArray(user?.roles) && user.roles.length > 0
    ? user.roles : user?.role ? [user.role] : [];
  const isKepalaOrAdmin = userRoles.some((r) =>
    r === "KEPALA_MARKETING" || r === "ADMIN" || r === "PROGRAMMER",
  );

  const photoFiles = files.filter((f) => f.kind !== "note" && f.mime_type?.startsWith("image/"));
  const selectedCount = photoFiles.filter((f) => selectedPhotos[f.id]).length;

  // ── Stat computed buat chips hero (REUSE data yang udah di-fetch, nggak ada fetch baru) ──
  const noteCount = files.filter((f) => f.kind === "note").length;
  // approval_status per-file (sama kaya level-2 ngitung). Kalau foto kosong → tampilin "0/0".
  const approvedCount = photoFiles.filter((f) => f.approval_status === "approved").length;
  // approval_status field JELAS ada di FileItem interface, jadi chip ACC selalu rendered.
  // (user minta skip kalau "TERNYATA nggak ada di data" — di sini ada, jadi tampil.)
  // Tanggal file paling baru — pake created_at yang udah di-fetch.
  const lastUpdateIso = files.reduce<string | null>(
    (acc, f) => (!acc || f.created_at > acc ? f.created_at : acc),
    null,
  );
  const channelTeam = CHANNEL_DISPLAY[channelRaw]?.team ?? null;

  const loadDivision = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const mkt = (j.divisions as (DriveDivision & { can_edit?: boolean; can_manage?: boolean })[]).find((d) =>
        /marketing/i.test(d.name),
      );
      if (mkt) {
        setDivisionId(mkt.id);
        setCanEdit(!!mkt.can_edit);
        setCanManage(!!mkt.can_manage);
      }
    } catch { /* abaikan */ }
  }, []);

  const loadFiles = useCallback(async () => {
    if (!divisionId) return;
    setLoading(true);
    try {
      const r = await fetch(
        `/api/drive/divisions/${divisionId}/contents?folderId=${channelId}`,
        { cache: "no-store" },
      );
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal memuat"); return; }
      setFiles(
        (j.files ?? []).map((f: any) => ({
          id: f.id,
          name: f.name,
          mime_type: f.mime_type,
          size_bytes: f.size_bytes,
          kind: f.kind ?? null,
          content: f.content ?? null,
          approval_status: f.approval_status ?? null,
          approved_by_name: f.approved_by_name ?? null,
          approved_at: f.approved_at ?? null,
          created_at: f.created_at,
        })),
      );
      if (j.currentFolder?.name) {
        const raw = j.currentFolder.name as string;
        setChannelRaw(raw);
        setChannelName(CHANNEL_DISPLAY[raw]?.label ?? raw);
      }
      const bc = (j.breadcrumb ?? []) as { id: string; name: string }[];
      const campaign = bc.find((b) => b.id === campaignId);
      if (campaign) setCampaignName(campaign.name);
    } catch {
      toast.error("Gagal memuat file");
    } finally {
      setLoading(false);
    }
  }, [divisionId, channelId, campaignId]);

  const loadMascotSettings = useCallback(async () => {
    if (!divisionId) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/mascot-settings?pageKey=foto-produk-channel`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setMascotSettings(j.settings);
    } catch { /* fallback default */ }
  }, [divisionId]);

  // REUSE API level-2: ambil state channel (yang hitung checklist_done + content)
  // dari sumber yang sama, biar logika "selesai/dikerjakan/belum" konsisten.
  const loadChannelState = useCallback(async () => {
    if (!divisionId || !campaignId || !channelId) return;
    try {
      const r = await fetch(
        `/api/marketing/foto-produk/channels?divisionId=${divisionId}&campaignId=${campaignId}`,
        { cache: "no-store" },
      );
      const j = await r.json();
      if (!j.success) return;
      const match = (j.channels as { id: string; state: ChannelState }[] | undefined)?.find(
        (c) => c.id === channelId,
      );
      if (match) setChannelState(match.state);
    } catch { /* abaikan — badge disembunyiin kalau nggak ada */ }
  }, [divisionId, campaignId, channelId]);

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => {
    if (divisionId) {
      loadFiles();
      loadMascotSettings();
      loadChannelState();
    }
  }, [divisionId, loadFiles, loadMascotSettings, loadChannelState]);

  useEffect(() => {
    if (!divisionId) return;
    const imgs = files.filter((f) => f.kind !== "note" && f.mime_type?.startsWith("image/") && !thumbUrls[f.id]);
    if (imgs.length === 0) return;
    let cancelled = false;
    (async () => {
      const batch: Record<string, string> = {};
      for (const f of imgs) {
        if (cancelled) break;
        try {
          const r = await fetch(`/api/drive/divisions/${divisionId}/files/${f.id}`, { cache: "no-store" });
          const j = await r.json();
          if (j.success && j.url) batch[f.id] = j.url;
        } catch { /* skip */ }
      }
      if (!cancelled) setThumbUrls((prev) => ({ ...prev, ...batch }));
    })();
    return () => { cancelled = true; };
  }, [divisionId, files]);

  const switchView = (mode: "grid" | "list") => {
    setViewMode(mode);
    localStorage.setItem("fotoproduk-view", mode);
  };

  const doUpload = async (fileList: FileList | null) => {
    if (!divisionId || !fileList || fileList.length === 0) return;
    const list = Array.from(fileList);
    setUploading({ done: 0, total: list.length });
    let ok = 0;
    for (const file of list) {
      try {
        const ur = await fetch(`/api/drive/divisions/${divisionId}/files/upload-url`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folderId: channelId }),
        });
        const uj = await ur.json();
        if (!uj.success) { toast.error(`${file.name}: ${uj.message ?? "gagal"}`); continue; }
        const up = await storage.storage
          .from("drive")
          .uploadToSignedUrl(uj.path, uj.token, file, { contentType: file.type || undefined });
        if (up.error) { toast.error(`${file.name}: ${up.error.message}`); continue; }
        const cr = await fetch(`/api/drive/divisions/${divisionId}/files`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileId: uj.fileId,
            folderId: channelId,
            name: file.name,
            mimeType: file.type,
            size: file.size,
          }),
        });
        const cj = await cr.json();
        if (cj.success) ok++;
        else toast.error(`${file.name}: ${cj.message ?? "gagal"}`);
      } catch (e: any) {
        toast.error(`${file.name}: ${e?.message ?? "error"}`);
      } finally {
        setUploading((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
    }
    setUploading(null);
    if (ok > 0) toast.success(`${ok} file terupload`);
    loadFiles();
    loadChannelState();
    if (fileRef.current) fileRef.current.value = "";
  };

  const downloadPhotos = async (filesToDl: FileItem[]) => {
    if (!divisionId || filesToDl.length === 0) return;
    let ok = 0;
    for (const f of filesToDl) {
      try {
        const r = await fetch(`/api/drive/divisions/${divisionId}/files/${f.id}`, { cache: "no-store" });
        const j = await r.json();
        if (!j.success || !j.url) { toast.error(`${f.name}: gagal ambil link`); continue; }
        try {
          const blob = await (await fetch(j.url)).blob();
          const objUrl = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = objUrl; a.download = f.name;
          document.body.appendChild(a); a.click(); a.remove();
          URL.revokeObjectURL(objUrl);
        } catch {
          window.open(j.url, "_blank");
        }
        ok++;
        await new Promise((res) => setTimeout(res, 400));
      } catch (e: any) {
        toast.error(`${f.name}: ${e?.message ?? "gagal unduh"}`);
      }
    }
    if (ok > 0) toast.success(`${ok} foto diunduh`);
  };

  const toggleApproval = async (file: FileItem) => {
    if (!divisionId) return;
    const approve = file.approval_status !== "approved";
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/files/${file.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approve }),
      });
      const j = await r.json();
      if (j.success) {
        toast.success(approve ? "File di-ACC" : "ACC dibatalkan");
        loadFiles();
        loadChannelState();
      } else {
        toast.error(j.message ?? "Gagal");
      }
    } catch {
      toast.error("Gagal mengubah status ACC");
    }
  };

  const deleteFile = async (file: FileItem) => {
    if (!divisionId) return;
    const isNote = file.kind === "note";
    if (!window.confirm(`Yakin hapus ${isNote ? "catatan" : "file"} "${file.name}"? Tindakan ini tidak bisa dibatalkan.`)) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/files/${file.id}`, {
        method: "DELETE",
      });
      const j = await r.json();
      if (j.success) {
        toast.success("File dihapus");
        loadFiles();
        loadChannelState();
      } else {
        toast.error(j.message ?? "Gagal menghapus");
      }
    } catch {
      toast.error("Gagal menghapus file");
    }
  };

  const toggleSelectAll = () => {
    const allSelected = selectedCount === photoFiles.length && photoFiles.length > 0;
    const next: Record<string, boolean> = {};
    if (!allSelected) {
      for (const f of photoFiles) next[f.id] = true;
    }
    setSelectedPhotos(next);
  };

  const saveDivNote = async (data: { mode: "create" | "edit"; id?: string; name: string; content: string }) => {
    if (!divisionId) return;
    if (data.mode === "create") {
      const r = await fetch(`/api/drive/divisions/${divisionId}/notes`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name, content: data.content, folderId: channelId }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Catatan dibuat"); loadFiles(); loadChannelState(); } else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    } else {
      const r = await fetch(`/api/drive/divisions/${divisionId}/files/${data.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name, content: data.content }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Catatan disimpan"); loadFiles(); } else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    }
  };

  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });

  const togglePhoto = (id: string) =>
    setSelectedPhotos((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id]; else next[id] = true;
      return next;
    });

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-7 space-y-5 sm:space-y-6">
        {/* ── HERO HEADER ── */}
        <div
          className={[
            "relative isolate overflow-hidden rounded-[22px]",
            "bg-surface border border-line",
            "shadow-[0_1px_2px_rgba(15,23,42,.04),0_14px_36px_-22px_rgba(8,145,178,.3)]",
            "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_14px_36px_-22px_rgba(6,182,212,.18)]",
          ].join(" ")}
        >
          <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.07] via-transparent to-transparent pointer-events-none" />
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -left-10 -top-14 w-44 h-44 rounded-full bg-primary/[0.14] dark:bg-primary/[0.08] blur-[60px]" />
          </div>

          {/* Back button di dalam hero, pojok kiri atas */}
          <div className="relative z-20 pt-3 pl-3 sm:pt-4 sm:pl-5">
            <MarketingBackButton />
          </div>

          <div className="relative z-10 flex items-center gap-5 sm:gap-6 px-5 pb-5 sm:px-6 sm:pb-6 -mt-1">
            <div className="flex-1 min-w-0">
              {/* breadcrumb */}
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-fg-muted min-w-0">
                <span className="truncate min-w-0">{campaignName || "Produk"}</span>
                <ChevronRight className="w-3 h-3 text-fg-subtle shrink-0" />
              </div>
              <div className="flex items-center gap-2 mt-0.5 min-w-0">
                <span className="inline-flex shrink-0 w-7 h-7 rounded-lg bg-primary/10 text-primary items-center justify-center">
                  <ImageIcon className="w-3.5 h-3.5" />
                </span>
                <h1 className="text-base sm:text-xl font-extrabold text-fg tracking-tight truncate min-w-0">
                  {channelName || "Channel"}
                </h1>
              </div>
              {/* Badge status + label tim (Foto/Poster) */}
              <div className="flex flex-wrap items-center gap-1.5 mt-2 sm:ml-9">
                {channelState && <ChannelStatusBadge state={channelState} />}
                {channelTeam && (
                  <span
                    className={[
                      "inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border",
                      channelTeam === "Foto"
                        ? "text-cyan-700 dark:text-cyan-300 bg-cyan-500/10 border-cyan-500/15"
                        : "text-violet-700 dark:text-violet-300 bg-violet-500/10 border-violet-500/15",
                    ].join(" ")}
                  >
                    {channelTeam === "Foto"
                      ? <Camera className="w-3 h-3" />
                      : <Palette className="w-3 h-3" />}
                    {channelTeam}
                  </span>
                )}
              </div>

              {/* Stat chips: Foto · Catatan · Sudah ACC · Terakhir update */}
              <div className="flex flex-wrap items-center gap-1.5 mt-2 sm:ml-9">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-muted bg-surface-2 border border-line px-2 py-0.5 rounded-full">
                  <ImageIcon className="w-3 h-3" />
                  <span className="text-fg">{photoFiles.length}</span> foto
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-muted bg-surface-2 border border-line px-2 py-0.5 rounded-full">
                  <FileTextIcon className="w-3 h-3" />
                  <span className="text-fg">{noteCount}</span> catatan
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-muted bg-surface-2 border border-line px-2 py-0.5 rounded-full">
                  <CheckCircle2 className={`w-3 h-3 ${approvedCount > 0 && approvedCount === photoFiles.length ? "text-emerald-600 dark:text-emerald-400" : ""}`} />
                  <span className="text-fg">{approvedCount}/{photoFiles.length}</span> ACC
                </span>
                {lastUpdateIso && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-muted bg-surface-2 border border-line px-2 py-0.5 rounded-full">
                    <Timer className="w-3 h-3" />
                    <span className="text-fg">{fmtDate(lastUpdateIso)}</span>
                  </span>
                )}
              </div>
            </div>
            <div className="shrink-0 relative self-center">
              <MarketingMascot size={120} className="sm:hidden" settings={mascotSettings} />
              <MarketingMascot size={180} className="hidden sm:flex" settings={mascotSettings} />
              {canManage && (
                <button
                  type="button"
                  onClick={() => setMascotModalOpen(true)}
                  className="absolute -bottom-1 right-0 p-1.5 rounded-full bg-surface border border-line shadow-md text-fg-muted hover:text-primary hover:border-primary/40 hover:shadow-lg transition-all"
                  title="Atur Maskot"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ── TOOLBAR ── */}
        <div className="rounded-2xl bg-surface border border-line p-3 sm:p-3.5 shadow-[0_1px_2px_rgba(15,23,42,.03)] dark:shadow-[0_1px_2px_rgba(0,0,0,.25)]">
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            {canEdit && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => doUpload(e.target.files)}
                />
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={!!uploading}
                  className={btnPrimary}
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? `${uploading.done}/${uploading.total}...` : "Upload Foto"}
                </button>
                <button
                  onClick={() => setNoteModal({ mode: "create", name: "", content: "" })}
                  className={btnSecondary}
                >
                  <FileTextIcon className="w-3.5 h-3.5" />
                  Catatan
                </button>
                <span className="hidden sm:inline-block w-px h-5 bg-line mx-0.5" />
              </>
            )}

            {photoFiles.length > 0 && (
              <>
                <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-fg-muted cursor-pointer select-none bg-surface-2 border border-line px-2.5 py-1.5 rounded-lg hover:bg-surface-hover transition-colors">
                  <input
                    type="checkbox"
                    checked={selectedCount === photoFiles.length && photoFiles.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded border-line text-primary focus:ring-primary/30 w-3.5 h-3.5"
                  />
                  Pilih semua
                  <span className="text-fg-subtle">({selectedCount}/{photoFiles.length})</span>
                </label>
                {selectedCount > 0 && (
                  <button
                    disabled={selectedCount === 0}
                    onClick={() => downloadPhotos(photoFiles.filter((f) => selectedPhotos[f.id]))}
                    className={btnPrimary}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh ({selectedCount})
                  </button>
                )}
              </>
            )}

            {/* spacer */}
            <div className="flex-1" />

            {/* view toggle */}
            <div className="inline-flex border border-line bg-surface-2/60 rounded-lg p-0.5 gap-0.5">
              <button
                onClick={() => switchView("grid")}
                className={[
                  "p-1.5 rounded-md transition-all duration-150",
                  viewMode === "grid"
                    ? "bg-surface text-primary shadow-sm"
                    : "text-fg-subtle hover:text-fg",
                ].join(" ")}
                aria-label="Grid view"
                title="Tampilan Grid"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => switchView("list")}
                className={[
                  "p-1.5 rounded-md transition-all duration-150",
                  viewMode === "list"
                    ? "bg-surface text-primary shadow-sm"
                    : "text-fg-subtle hover:text-fg",
                ].join(" ")}
                aria-label="List view"
                title="Tampilan List"
              >
                <LayoutList className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* ── CONTENT ── */}
        {loading ? (
          viewMode === "grid" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="bg-surface border border-line rounded-2xl overflow-hidden animate-pulse">
                  <div className="aspect-square bg-surface-2" />
                  <div className="p-3 space-y-2">
                    <div className="h-3 w-3/4 rounded bg-surface-2" />
                    <div className="h-2.5 w-1/2 rounded bg-surface-2" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="border border-line rounded-2xl overflow-hidden bg-surface divide-y divide-line">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3 animate-pulse">
                  <div className="w-10 h-10 rounded-lg bg-surface-2 shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3.5 w-40 rounded bg-surface-2" />
                    <div className="h-2.5 w-20 rounded bg-surface-2" />
                  </div>
                </div>
              ))}
            </div>
          )
        ) : files.length === 0 ? (
          <div className="rounded-2xl bg-surface border border-line">
            <EmptyState
              icon={<ImageIcon className="w-6 h-6" />}
              title="Belum ada file di channel ini"
              description={canEdit ? "Klik \"Upload Foto\" atau \"Catatan\" di toolbar untuk mulai menambahkan konten." : "Belum ada konten yang diupload."}
              action={canEdit ? (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => fileRef.current?.click()}
                    disabled={!!uploading}
                    className={btnPrimary}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload Foto
                  </button>
                  <button
                    onClick={() => setNoteModal({ mode: "create", name: "", content: "" })}
                    className={btnSecondary}
                  >
                    <FileTextIcon className="w-3.5 h-3.5" />
                    Catatan
                  </button>
                </div>
              ) : undefined}
            />
          </div>
        ) : viewMode === "grid" ? (
          /* ── GRID VIEW ── */
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {files.map((f) => {
              const isPhoto = f.kind !== "note" && f.mime_type?.startsWith("image/");
              const isNote = f.kind === "note";
              const isApproved = f.approval_status === "approved";
              const thumb = isPhoto ? thumbUrls[f.id] : undefined;

              if (isNote) {
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setNoteModal({ mode: "edit", id: f.id, name: f.name, content: f.content ?? "" })}
                    className={[
                      "group relative text-left overflow-hidden flex flex-col",
                      "rounded-2xl bg-gradient-to-br from-amber-50 to-amber-50/40 dark:from-amber-500/[0.08] dark:to-amber-500/[0.03]",
                      "border border-amber-200/80 dark:border-amber-500/20",
                      "p-3.5",
                      "shadow-[0_1px_2px_rgba(15,23,42,.03),0_6px_16px_-12px_rgba(245,158,11,.4)]",
                      "hover:-translate-y-0.5 hover:border-amber-400/70 dark:hover:border-amber-400/40",
                      "hover:shadow-[0_1px_2px_rgba(15,23,42,.03),0_14px_28px_-14px_rgba(245,158,11,.5)]",
                      "transition-all duration-[200ms] ease-out",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50",
                    ].join(" ")}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex w-8 h-8 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 items-center justify-center group-hover:scale-105 transition-transform">
                        <FileTextIcon className="w-4 h-4" />
                      </span>
                      <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/15 px-1.5 py-0.5 rounded-full">
                        Catatan
                      </span>
                    </div>
                    <p className="text-xs font-bold text-fg truncate mb-1 group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors">{f.name}</p>
                    <p className="text-[11px] text-fg-muted line-clamp-3 flex-1 leading-relaxed">{f.content || "Kosong"}</p>
                    <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-amber-200/60 dark:border-amber-500/15">
                      <span className="text-[10px] text-fg-subtle">{fmtDate(f.created_at)}</span>
                      {canEdit && (
                        <span
                          role="button"
                          onClick={(e) => { e.stopPropagation(); deleteFile(f); }}
                          className="text-[10px] font-bold text-red-500 hover:text-red-600 hover:underline"
                        >
                          Hapus
                        </span>
                      )}
                    </div>
                  </button>
                );
              }

              return (
                <div
                  key={f.id}
                  className={[
                    "group relative overflow-hidden",
                    "rounded-2xl bg-surface border border-line",
                    "shadow-[0_1px_2px_rgba(15,23,42,.03),0_6px_16px_-14px_rgba(15,23,42,.18)]",
                    "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_6px_16px_-14px_rgba(0,0,0,.5)]",
                    "hover:-translate-y-0.5 hover:border-primary/30",
                    "hover:shadow-[0_1px_2px_rgba(15,23,42,.03),0_14px_30px_-14px_rgba(8,145,178,.3)]",
                    "dark:hover:shadow-[0_1px_2px_rgba(0,0,0,.25),0_14px_30px_-14px_rgba(6,182,212,.22)]",
                    "transition-all duration-[200ms] ease-out",
                  ].join(" ")}
                >
                  {/* checkbox */}
                  {isPhoto && (
                    <div className="absolute top-2.5 left-2.5 z-10">
                      <input
                        type="checkbox"
                        checked={!!selectedPhotos[f.id]}
                        onChange={() => togglePhoto(f.id)}
                        className="w-4 h-4 rounded border-line text-primary focus:ring-primary/30 bg-surface/80 backdrop-blur-sm shadow-sm"
                      />
                    </div>
                  )}

                  {/* ACC badge */}
                  {isApproved && (
                    <div className="absolute top-2.5 right-2.5 z-10">
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-500/20 backdrop-blur-sm border border-emerald-500/20 px-1.5 py-0.5 rounded-full shadow-sm">
                        <CheckCircle2 className="w-3 h-3" /> ACC
                      </span>
                    </div>
                  )}

                  {/* thumbnail */}
                  <div className="aspect-square bg-surface-2 flex items-center justify-center overflow-hidden">
                    {thumb ? (
                      <img src={thumb} alt={f.name} className="w-full h-full object-cover transition-transform duration-[300ms] group-hover:scale-105" loading="lazy" />
                    ) : (
                      <ImageIcon className="w-10 h-10 text-fg-subtle/30" />
                    )}
                  </div>

                  {/* info */}
                  <div className="p-2.5 sm:p-3">
                    <p className="text-xs font-semibold text-fg truncate">{f.name}</p>
                    <p className="text-[10px] text-fg-subtle mt-0.5">{fmtDate(f.created_at)}</p>
                  </div>

                  {/* hover actions (desktop) / tap actions (mobile) */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-surface via-surface/95 to-transparent pt-8 pb-2.5 px-2.5 opacity-0 group-hover:opacity-100 sm:translate-y-1 sm:group-hover:translate-y-0 transition-all duration-[200ms] flex items-end gap-1.5 flex-wrap">
                    <button
                      onClick={() => downloadPhotos([f])}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold bg-primary text-primary-fg hover:brightness-110 transition shadow-sm"
                    >
                      <Download className="w-3 h-3" /> Unduh
                    </button>
                    {canEdit && (
                      <button
                        onClick={() => deleteFile(f)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/15 transition"
                      >
                        <Trash2 className="w-3 h-3" /> Hapus
                      </button>
                    )}
                    {isKepalaOrAdmin && (
                      <button
                        onClick={() => toggleApproval(f)}
                        className={[
                          "inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition border",
                          isApproved
                            ? "text-amber-600 bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/15"
                            : "text-emerald-600 bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/15",
                        ].join(" ")}
                      >
                        <CheckCircle2 className="w-3 h-3" /> {isApproved ? "Batal ACC" : "ACC"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ── LIST VIEW ── */
          <div className="border border-line rounded-2xl overflow-hidden bg-surface shadow-[0_1px_2px_rgba(15,23,42,.03),0_6px_16px_-14px_rgba(15,23,42,.18)] dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_6px_16px_-14px_rgba(0,0,0,.5)]">
            <div className="divide-y divide-line">
              {files.map((f) => {
                const isPhoto = f.kind !== "note" && f.mime_type?.startsWith("image/");
                const isNote = f.kind === "note";
                const isApproved = f.approval_status === "approved";
                const thumb = isPhoto ? thumbUrls[f.id] : undefined;

                return (
                  <div
                    key={f.id}
                    className={`group flex items-center gap-3 px-3.5 sm:px-4 py-3 hover:bg-primary/[0.04] transition-colors${isNote ? " cursor-pointer" : ""}`}
                    onClick={isNote ? () => setNoteModal({ mode: "edit", id: f.id, name: f.name, content: f.content ?? "" }) : undefined}
                  >
                    {/* checkbox / thumb */}
                    <div className="shrink-0 relative w-11 h-11">
                      {isNote ? (
                        <div className="w-11 h-11 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
                          <FileTextIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        </div>
                      ) : thumb ? (
                        <img src={thumb} alt={f.name} className="w-11 h-11 rounded-xl object-cover border border-line" loading="lazy" />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-surface-2 border border-line flex items-center justify-center">
                          <ImageIcon className="w-5 h-5 text-fg-subtle/60" />
                        </div>
                      )}
                      {isPhoto && (
                        <input
                          type="checkbox"
                          checked={!!selectedPhotos[f.id]}
                          onChange={() => togglePhoto(f.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute -top-1 -left-1 w-3.5 h-3.5 rounded border-line text-primary focus:ring-primary/30 bg-surface shadow-sm"
                        />
                      )}
                    </div>

                    {/* name */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-semibold text-fg truncate group-hover:text-primary transition-colors">
                          {f.name}
                        </p>
                        {isNote && (
                          <span className="shrink-0 text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/15 px-1.5 py-0.5 rounded-full">
                            Catatan
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-fg-subtle mt-0.5">{fmtDate(f.created_at)}</p>
                    </div>

                    {/* status */}
                    {isApproved && (
                      <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/15 px-1.5 py-0.5 rounded-full">
                        <CheckCircle2 className="w-3 h-3" /> ACC
                      </span>
                    )}

                    {/* actions */}
                    <div className="shrink-0 flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      {isPhoto && (
                        <button
                          onClick={() => downloadPhotos([f])}
                          className="p-2 rounded-lg text-fg-muted hover:text-primary hover:bg-primary/10 transition-colors"
                          title="Unduh"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      )}
                      {isKepalaOrAdmin && isPhoto && (
                        <button
                          onClick={() => toggleApproval(f)}
                          className={`p-2 rounded-lg transition-colors ${isApproved ? "text-amber-500 hover:bg-amber-500/10" : "text-emerald-500 hover:bg-emerald-500/10"}`}
                          title={isApproved ? "Batal ACC" : "ACC"}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      )}
                      {canEdit && (
                        <button
                          onClick={() => deleteFile(f)}
                          className="p-2 rounded-lg text-fg-muted hover:text-red-500 hover:bg-red-500/10 transition-colors"
                          title="Hapus"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ── MODAL CATATAN ── */}
      {noteModal && (
        <NoteModal
          {...noteModal}
          canEdit={canEdit}
          onSave={saveDivNote}
          onClose={() => setNoteModal(null)}
        />
      )}

      {mascotModalOpen && divisionId && (
        <MascotSettingsModal
          divisionId={divisionId}
          pageKey="foto-produk-channel"
          initial={mascotSettings ?? { defaultPose: "wave", texts: {} }}
          onClose={() => setMascotModalOpen(false)}
          onSaved={(s) => setMascotSettings(s)}
        />
      )}
    </DashboardLayout>
  );
}

// ── Note Modal (reuse pola Drive Marketing) ──────────────────────────────────
function NoteModal({ mode, id, name, content, canEdit, onSave, onClose }: {
  mode: "create" | "edit"; id?: string; name: string; content: string; canEdit: boolean;
  onSave: (d: { mode: "create" | "edit"; id?: string; name: string; content: string }) => Promise<void>;
  onClose: () => void;
}) {
  const [nm, setNm] = useState(name);
  const [body, setBody] = useState(content);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!nm.trim()) { toast.error("Judul wajib diisi"); return; }
    setBusy(true);
    try { await onSave({ mode, id, name: nm.trim(), content: body }); onClose(); }
    catch { /* toast di handler */ } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(body); toast.success("Caption disalin"); }
    catch { toast.error("Gagal menyalin"); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-surface border border-line w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl shadow-[0_24px_60px_-20px_rgba(0,0,0,.45)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,.8)] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-line flex items-center justify-between bg-gradient-to-b from-amber-500/[0.06] to-transparent">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <FileTextIcon className="w-4 h-4" />
            </span>
            <h3 className="text-base font-bold text-fg">{mode === "create" ? "Catatan Baru" : (canEdit ? "Edit Catatan" : nm)}</h3>
          </div>
          <button onClick={onClose} className="p-1.5 text-fg-muted hover:text-fg hover:bg-surface-2 rounded-lg transition-colors" aria-label="Tutup">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
          <div>
            <label className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">Judul</label>
            <input value={nm} onChange={(e) => setNm(e.target.value)} readOnly={!canEdit} maxLength={120}
              className="w-full mt-1.5 px-3.5 py-2.5 border border-line rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary/50 outline-none text-sm bg-surface read-only:bg-surface-2 text-fg transition-all" />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">Isi (caption)</label>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} readOnly={!canEdit} rows={8}
              placeholder="Tulis caption di sini…"
              className="w-full mt-1.5 px-3.5 py-2.5 border border-line rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary/50 outline-none text-sm resize-y bg-surface read-only:bg-surface-2 text-fg transition-all leading-relaxed" />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={copy} className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 border border-line text-fg font-semibold rounded-xl hover:bg-surface-2 text-sm transition-colors">
              <Copy className="w-3.5 h-3.5" />
              Salin
            </button>
            {canEdit ? (
              <button type="button" onClick={save} disabled={busy} className="flex-1 py-2.5 bg-primary text-primary-fg font-bold rounded-xl hover:brightness-110 text-sm disabled:opacity-50 transition-all shadow-[0_6px_16px_-10px_rgb(var(--primary-glow)/0.7)]">{busy ? "Menyimpan…" : "Simpan"}</button>
            ) : (
              <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-line text-fg font-semibold rounded-xl hover:bg-surface-2 text-sm transition-colors">Tutup</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import type { DriveDivision } from "@/lib/drive";
import { createClient } from "@supabase/supabase-js";
import {
  Upload, Download, CheckCircle2, Clock, ImageIcon, FileIcon, X,
} from "lucide-react";
import { toast } from "sonner";

const storage = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

const CHANNEL_DISPLAY: Record<string, string> = {
  "Mentahan Bahan Posting": "Mentahan foto",
};

interface FileItem {
  id: string;
  name: string;
  mime_type: string | null;
  size_bytes: number;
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
  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [selectedPhotos, setSelectedPhotos] = useState<Record<string, boolean>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const userRoles: string[] = Array.isArray(user?.roles) && user.roles.length > 0
    ? user.roles : user?.role ? [user.role] : [];
  const isKepalaOrAdmin = userRoles.some((r) =>
    r === "KEPALA_MARKETING" || r === "ADMIN" || r === "PROGRAMMER",
  );

  const photoFiles = files.filter((f) => f.mime_type?.startsWith("image/"));
  const selectedCount = photoFiles.filter((f) => selectedPhotos[f.id]).length;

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
          approval_status: f.approval_status ?? null,
          approved_by_name: f.approved_by_name ?? null,
          approved_at: f.approved_at ?? null,
          created_at: f.created_at,
        })),
      );
      if (j.currentFolder?.name) {
        const raw = j.currentFolder.name as string;
        setChannelName(CHANNEL_DISPLAY[raw] ?? raw);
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

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => { if (divisionId) loadFiles(); }, [divisionId, loadFiles]);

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
      } else {
        toast.error(j.message ?? "Gagal");
      }
    } catch {
      toast.error("Gagal mengubah status ACC");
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

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-4 sm:py-6 space-y-5">
        {/* ── BREADCRUMB ── */}
        <div className="flex items-center gap-1.5 text-xs text-fg-muted">
          <span className="font-medium">{campaignName || "Produk"}</span>
          <span className="text-fg-subtle">/</span>
          <span className="font-semibold text-fg">{channelName || "Channel"}</span>
        </div>

        {/* ── TOOLBAR: Upload + Select + Download ── */}
        <div className="flex flex-wrap items-center gap-3">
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
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-primary-fg bg-primary rounded-lg hover:brightness-110 transition disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? `${uploading.done}/${uploading.total}...` : "Upload"}
              </button>
            </>
          )}

          {photoFiles.length > 0 && (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs text-fg-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={selectedCount === photoFiles.length && photoFiles.length > 0}
                  onChange={toggleSelectAll}
                  className="rounded border-line text-primary focus:ring-primary/30"
                />
                Pilih semua foto ({selectedCount}/{photoFiles.length})
              </label>
              <button
                disabled={selectedCount === 0}
                onClick={() => downloadPhotos(photoFiles.filter((f) => selectedPhotos[f.id]))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-primary-fg hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh foto ({selectedCount})
              </button>
            </>
          )}
        </div>

        {/* ── TABEL FILE ── */}
        <div className="border border-line rounded-xl overflow-hidden bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-2/50">
                {photoFiles.length > 0 && (
                  <th className="w-10 px-3 py-3" />
                )}
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider w-32">Tanggal</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider">Nama</th>
                <th className="text-center px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider w-36">ACC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    {photoFiles.length > 0 && <td className="px-3 py-3" />}
                    <td className="px-4 py-3"><div className="h-4 w-20 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-40 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-20 rounded bg-surface-2 animate-pulse mx-auto" /></td>
                  </tr>
                ))
              ) : files.length === 0 ? (
                <tr>
                  <td colSpan={photoFiles.length > 0 ? 4 : 3} className="px-4 py-10 text-center">
                    <ImageIcon className="w-8 h-8 text-fg-subtle mx-auto mb-2" />
                    <p className="text-sm text-fg-muted">Belum ada file di channel ini.</p>
                    {canEdit && (
                      <p className="text-xs text-fg-subtle mt-1">Klik &ldquo;Upload&rdquo; untuk menambahkan.</p>
                    )}
                  </td>
                </tr>
              ) : (
                files.map((f) => {
                  const isPhoto = f.mime_type?.startsWith("image/");
                  const isApproved = f.approval_status === "approved";

                  return (
                    <tr key={f.id} className="hover:bg-primary/[0.03] transition-colors">
                      {photoFiles.length > 0 && (
                        <td className="px-3 py-3">
                          {isPhoto && (
                            <input
                              type="checkbox"
                              checked={!!selectedPhotos[f.id]}
                              onChange={() =>
                                setSelectedPhotos((prev) => {
                                  const next = { ...prev };
                                  if (next[f.id]) delete next[f.id];
                                  else next[f.id] = true;
                                  return next;
                                })
                              }
                              className="rounded border-line text-primary focus:ring-primary/30"
                            />
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 text-xs text-fg-muted whitespace-nowrap">
                        {new Date(f.created_at).toLocaleDateString("id-ID", {
                          day: "numeric", month: "short", year: "numeric",
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {isPhoto ? (
                            <ImageIcon className="w-4 h-4 text-primary shrink-0" />
                          ) : (
                            <FileIcon className="w-4 h-4 text-fg-subtle shrink-0" />
                          )}
                          <span className="font-medium text-fg truncate">{f.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        {isKepalaOrAdmin ? (
                          <button
                            onClick={() => toggleApproval(f)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                              isApproved
                                ? "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20"
                                : "text-fg-muted bg-surface-2 hover:bg-primary/10 hover:text-primary"
                            }`}
                          >
                            {isApproved ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" /> ACC
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3" /> Pending
                              </>
                            )}
                          </button>
                        ) : isApproved ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg">
                            <CheckCircle2 className="w-3 h-3" /> ACC
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-muted bg-surface-2 px-2.5 py-1 rounded-lg">
                            <Clock className="w-3 h-3" /> Pending
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}

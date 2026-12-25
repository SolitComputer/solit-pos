"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@supabase/supabase-js";
import * as tus from "tus-js-client";
import { canAdminDrive, formatBytes, youtubeEmbedUrl, DRIVE_PIPELINE_STAGES, DRIVE_PIPELINE_CUSTOM_STAGES, type DriveFolder, type DriveFile, type DriveDivision, type DrivePipelineStage, type DrivePipelineOption, type DriveAwarenessAccount } from "@/lib/drive";
import { isPKLRole } from "@/lib/permissions";
import DashboardLayout from "@/components/layout/DashboardLayout";

// Client Storage (browser) — pakai env public; uploadToSignedUrl diotorisasi token.
const storage = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Upload resumable (TUS) — potong file jadi chunk 6MB.
// Tiap chunk < 100MB → lolos limit Cloudflare, + tahan putus koneksi.
function uploadViaTus(
  file: File,
  bucketPath: string,
  token: string,
  onProgress?: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${SUPABASE_ANON_KEY}`, // JWT valid utk lolos parser
        apikey: SUPABASE_ANON_KEY,
        "x-signature": token,                          // ini yg mengotorisasi path spesifik
        "x-upsert": "true",
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024, // WAJIB 6MB (syarat Supabase) & < 100MB (aman Cloudflare)
      metadata: {
        bucketName: "drive",
        objectName: bucketPath,
        contentType: file.type || "application/octet-stream",
        cacheControl: "3600",
      },
      onError: (err) => reject(err),
      onProgress: (sent, total) => { if (onProgress && total > 0) onProgress(Math.round((sent / total) * 100)); },
      onSuccess: () => resolve(),
    });
    upload.start();
  });
}

// Picu download ke device (bukan buka tab baru).
// URL harus signed URL dari API dengan ?download=1 (Content-Disposition: attachment).
function triggerDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

type Me = { id: string; name: string; roles: string[] };
type Crumb = { id: string; name: string };
type AdminUser = { id: string; name: string; role: string; max_bytes: number; used_bytes: number; percent: number };
type DetailTarget = { scope: "item"; type: "folder" | "file"; folder?: DriveFolder; file?: DriveFile } | { scope: "folder" };

export default function DriveClient() {
  const sp = useSearchParams();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const isAdmin = !!me && canAdminDrive(me.roles);

  const [entered, setEntered] = useState(false);        // false = BERANDA (kartu drive)
  const [viewOwnerId, setViewOwnerId] = useState<string>("");
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [breadcrumb, setBreadcrumb] = useState<Crumb[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [locked, setLocked] = useState<{ folderId: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const [quota, setQuota] = useState<{ max: number; used: number; percent: number } | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [sharedFolders, setSharedFolders] = useState<{ id: string; owner_id: string; owner_name: string; name: string; permission: string }[]>([]);
  const [sharedFiles, setSharedFiles] = useState<{ id: string; owner_id: string; owner_name: string; name: string; mime_type: string | null; size_bytes: number; permission: string }[]>([]);
  const [uploading, setUploading] = useState<{ done: number; total: number; pct?: number } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [homeSearch, setHomeSearch] = useState("");
  const [homeTab, setHomeTab] = useState<"drive" | "shared">("drive");

  // ── Toolbar Drive pribadi (ala Google Drive): filter jenis / urutkan / tampilan ──
  const [driveViewMode, setDriveViewMode] = useState<"grid" | "list">("grid");
  const [typeFilter, setTypeFilter] = useState<string>("");            // "" | folder | image | video | doc | sheet | pdf | other
  const [sortBy, setSortBy] = useState<"name" | "date" | "size">("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);

  // ── Drive Divisi ──
  const [divisions, setDivisions] = useState<DriveDivision[]>([]);
  const [divView, setDivView] = useState<{ id: string; name: string; canEdit: boolean; canManage: boolean } | null>(null);
  const [divFolderId, setDivFolderId] = useState<string | null>(null);
  const [divDate, setDivDate] = useState<string | null>(null); // YYYY-MM-DD, khusus Drive Marketing
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth() + 1); // 1-12
  const [divFolders, setDivFolders] = useState<DriveFolder[]>([]);
  const [divFiles, setDivFiles] = useState<DriveFile[]>([]);
  const [divBreadcrumb, setDivBreadcrumb] = useState<Crumb[]>([]);
  const [divLoading, setDivLoading] = useState(false);
  const [infoModal, setInfoModal] = useState<{ title: string; url: string | null; note: string | null; canManage: boolean; onSave: (d: { url: string | null; note: string | null }) => Promise<void> } | null>(null);
  const [accessDiv, setAccessDiv] = useState<{ id: string; name: string } | null>(null);
  const [divUploading, setDivUploading] = useState<{ done: number; total: number; pct?: number } | null>(null);
  const [divDragOver, setDivDragOver] = useState(false);
  const [noteModal, setNoteModal] = useState<{ mode: "create" | "edit"; id?: string; name: string; content: string; canEdit: boolean } | null>(null);
  const divFileRef = useRef<HTMLInputElement>(null);
  const divCamRef = useRef<HTMLInputElement>(null);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [divViewMode, setDivViewMode] = useState<"grid" | "pipeline" | "table">("grid");
  const [pipeStatus, setPipeStatusState] = useState<Record<string, { checked: boolean; value: string | null; value_ref: string | null }>>({});
  const [pipeOptions, setPipeOptions] = useState<DrivePipelineOption[]>([]);
  const [awAccounts, setAwAccounts] = useState<DriveAwarenessAccount[]>([]);
  const [optionsModalOpen, setOptionsModalOpen] = useState(false);
  const [folderCreateOpen, setFolderCreateOpen] = useState(false);
  const [groupsModalOpen, setGroupsModalOpen] = useState(false);
  const [postingGroups, setPostingGroups] = useState<{ id: string; name: string }[]>([]);
  const [fbAccounts, setFbAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [ecomAccounts, setEcomAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [threadsAccounts, setThreadsAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [columnInfo, setColumnInfo] = useState<Record<string, { note: string | null; youtube_url: string | null }>>({});
  const [linkModal, setLinkModal] = useState<{ folderId: string; name: string; current: { id: string; label: string } | null } | null>(null);

  const [prompt, setPrompt] = useState<{ title: string; label: string; value: string; onSubmit: (v: string) => void } | null>(null);
  const [pinModal, setPinModal] = useState<{ folderId: string; mode: "set" | "verify"; name: string } | null>(null);
  const [shareItem, setShareItem] = useState<{ type: "folder" | "file"; id: string; name: string } | null>(null);
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [quotaModal, setQuotaModal] = useState<{ userId: string; name: string; currentGb: number } | null>(null);
  const [preview, setPreview] = useState<{ name: string; url: string; mime: string | null; apiPath: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isOwnDrive = !!me && viewOwnerId === me.id;
  const canManage = isOwnDrive || isAdmin;
  const ownerName = isOwnDrive
    ? (me?.name ?? "Saya")
    : (adminUsers.find((u) => u.id === viewOwnerId)?.name ?? "Karyawan");

  // ── Init identitas + deep-link (dari "salin link") ─────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const mod = await import("@/hooks/useAuthUser");
        const u: any = await mod.getAuthUser();
        if (!u) return;
        const roles: string[] = Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role].filter(Boolean);
        setMe({ id: u.id, name: u.name ?? "Saya", roles });
        const urlOwner = sp.get("ownerId"); const urlFolder = sp.get("folderId");
        if (urlOwner) { setViewOwnerId(urlOwner); setCurrentFolderId(urlFolder || null); setEntered(true); }
      } catch { /* abaikan */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Fetchers ──────────────────────────────────────────────────────────────
  const loadList = useCallback(async () => {
    if (!viewOwnerId) return;
    setLoading(true); setLocked(null); setOpenMenuId(null);
    try {
      const qs = new URLSearchParams({ ownerId: viewOwnerId });
      if (currentFolderId) qs.set("folderId", currentFolderId);
      const r = await fetch(`/api/drive/folders?${qs.toString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal memuat"); return; }
      if (j.pinRequired) {
        setLocked({ folderId: j.lockedFolderId, name: j.lockedFolderName });
        setFolders([]); setFiles([]); setBreadcrumb([]); setCanEdit(false);
        return;
      }
      setFolders(j.folders ?? []); setFiles(j.files ?? []);
      setBreadcrumb(j.breadcrumb ?? []); setCanEdit(!!j.canEdit);
    } catch (e: any) {
      toast.error("Gagal memuat: " + (e?.message ?? "unknown"));
    } finally { setLoading(false); }
  }, [viewOwnerId, currentFolderId]);

  const loadQuota = useCallback(async () => {
    if (!viewOwnerId) return;
    try {
      const r = await fetch(`/api/drive/quota/${viewOwnerId}`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setQuota({ max: Number(j.max_bytes), used: Number(j.used_bytes), percent: Number(j.percent) });
    } catch { /* abaikan */ }
  }, [viewOwnerId]);

  const loadAdminUsers = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/admin/users", { cache: "no-store" });
      const j = await r.json();
      if (j.success) setAdminUsers(j.users ?? []);
    } catch { /* abaikan */ }
  }, []);

  const loadShared = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/shares/mine", { cache: "no-store" });
      const j = await r.json();
      if (j.success) { setSharedFolders(j.folders ?? []); setSharedFiles(j.files ?? []); }
    } catch { /* abaikan */ }
  }, []);

  useEffect(() => { if (entered && viewOwnerId) { loadList(); loadQuota(); } }, [entered, viewOwnerId, currentFolderId, loadList, loadQuota]);
  useEffect(() => { if (isAdmin) loadAdminUsers(); }, [isAdmin, loadAdminUsers]);
  useEffect(() => { if (me) loadShared(); }, [me, loadShared]);
  // ── Divisi: daftar kartu + isi folder ──
  const loadDivisions = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (j.success) setDivisions(j.divisions ?? []);
    } catch { /* abaikan */ }
  }, []);

  const loadDivContents = useCallback(async () => {
    if (!divView) return;
    setDivLoading(true); setOpenMenuId(null);
    try {
      const qs = new URLSearchParams();
      if (divFolderId) qs.set("folderId", divFolderId);
      else if (divDate) qs.set("date", divDate);
      const r = await fetch(`/api/drive/divisions/${divView.id}/contents?${qs.toString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal memuat"); return; }
      setDivFolders(j.folders ?? []); setDivFiles(j.files ?? []); setDivBreadcrumb(j.breadcrumb ?? []);
      setPostingGroups(j.groups ?? []);
      setFbAccounts(j.fbAccounts ?? []);
      setEcomAccounts(j.ecomAccounts ?? []);
      setThreadsAccounts(j.threadsAccounts ?? []);
      setColumnInfo(j.columnInfo ?? {});
    } catch (e: any) {
      toast.error("Gagal memuat: " + (e?.message ?? "unknown"));
    } finally { setDivLoading(false); }
  }, [divView, divFolderId, divDate]);

  useEffect(() => { loadDivisions(); }, [loadDivisions]);
  useEffect(() => { if (divView) loadDivContents(); }, [divView, divFolderId, loadDivContents]);

  const nearFull = quota && quota.max > 0 && quota.used / quota.max >= 0.9;
  const isMarketingDiv = !!divView && /marketing/i.test(divView.name);

  // ── Filter "Jenis" + urutkan isi Drive pribadi (ala Google Drive) ──
  const TYPE_OPTIONS: { id: string; label: string }[] = [
    { id: "folder", label: "Folder" },
    { id: "doc", label: "Dokumen" },
    { id: "sheet", label: "Spreadsheet" },
    { id: "image", label: "Gambar" },
    { id: "video", label: "Video" },
    { id: "pdf", label: "PDF" },
    { id: "other", label: "Lainnya" },
  ];
  const fileMatchesType = (mime: string | null) => {
    const m = (mime ?? "").toLowerCase();
    switch (typeFilter) {
      case "image": return m.startsWith("image/");
      case "video": return m.startsWith("video/");
      case "pdf": return m === "application/pdf";
      case "doc": return m.includes("word") || m.includes("document") || m.startsWith("text/") || m === "application/msword";
      case "sheet": return m.includes("sheet") || m.includes("excel") || m.includes("csv");
      case "other": return !(m.startsWith("image/") || m.startsWith("video/") || m === "application/pdf" || m.includes("word") || m.includes("document") || m.startsWith("text/") || m.includes("sheet") || m.includes("excel") || m.includes("csv"));
      default: return true; // "" (Semua)
    }
  };
  const { visFolders, visFiles } = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    const cmp = (a: any, b: any) => {
      if (sortBy === "size") return (Number(a.size_bytes || 0) - Number(b.size_bytes || 0)) * dir;
      if (sortBy === "date") return (new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()) * dir;
      return (a.name || "").localeCompare(b.name || "", "id", { numeric: true }) * dir;
    };
    const vf = (typeFilter && typeFilter !== "folder") ? [] : [...folders].sort(cmp);
    const vx = (typeFilter === "folder") ? [] : [...files].filter((f) => fileMatchesType(f.mime_type)).sort(cmp);
    return { visFolders: vf, visFiles: vx };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folders, files, typeFilter, sortBy, sortDir]);

  // ── Navigasi beranda <-> drive ─────────────────────────────────────────────
  const enterDrive = (ownerId: string) => { setViewOwnerId(ownerId); setCurrentFolderId(null); setEntered(true); };
  const openShared = (ownerId: string, folderId: string) => { setViewOwnerId(ownerId); setCurrentFolderId(folderId); setEntered(true); };
  // Unduh file ke device (link attachment dari API).
  const downloadFrom = async (apiPath: string) => {
    const r = await fetch(`${apiPath}?download=1`, { cache: "no-store" });
    const j = await r.json();
    if (j.success && j.url) triggerDownload(j.url);
    else toast.error(j.message ?? "Gagal mengunduh file");
  };
  // Buka file di popup dalam POS (foto/video/PDF). File lain → langsung unduh.
  const openPreview = async (apiPath: string, name: string, mime: string | null) => {
    const m = (mime ?? "").toLowerCase();
    const canPreview = m.startsWith("image/") || m.startsWith("video/") || m === "application/pdf";
    if (!canPreview) { await downloadFrom(apiPath); return; }
    const r = await fetch(`${apiPath}?preview=1`, { cache: "no-store" });
    const j = await r.json();
    if (j.success && j.url) setPreview({ name, url: j.url, mime, apiPath });
    else toast.error(j.message ?? "Gagal membuka file");
  };
  const openSharedFile = (s: { id: string; name: string; mime_type: string | null }) =>
    openPreview(`/api/drive/files/${s.id}`, s.name, s.mime_type);
  const goHome = () => {
    setEntered(false); setCurrentFolderId(null); setViewOwnerId("");
    setFolders([]); setFiles([]); setBreadcrumb([]); setLocked(null); setQuota(null);
  };
  const openFolder = (f: DriveFolder) => setCurrentFolderId(f.id);
  const goCrumb = (id: string | null) => setCurrentFolderId(id);

  // ── Divisi nav ──
  const enterDivision = (d: DriveDivision) => {
    setDivView({ id: d.id, name: d.name, canEdit: !!d.can_edit, canManage: !!d.can_manage });
    setDivFolderId(null); setDivFolders([]); setDivFiles([]); setDivBreadcrumb([]);
    setDivDate(null); setCalYear(new Date().getFullYear()); setCalMonth(new Date().getMonth() + 1);
  };
  const goHomeFromDiv = () => {
    setDivView(null); setDivFolderId(null);
    setDivFolders([]); setDivFiles([]); setDivBreadcrumb([]);
    loadDivisions();
  };
  const openDivInfo = (d: DriveDivision) => setInfoModal({
    title: `Info — ${d.name}`,
    url: d.info_youtube_url ?? null,
    note: d.info_note ?? null,
    canManage: !!d.can_manage,
    onSave: async ({ url, note }) => {
      const r = await fetch(`/api/drive/divisions/${d.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ infoYoutubeUrl: url, infoNote: note }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Info disimpan"); loadDivisions(); }
      else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    },
  });

  // ── Divisi: aksi (butuh canEdit) ──
  const reloadDiv = () => { loadDivContents(); };

  const createDivFolder = () => {
    // Folder ROOT (level 1) → modal + picker barang. Folder nested → prompt biasa.
    if (divFolderId === null) { setFolderCreateOpen(true); return; }
    setPrompt({
      title: "Folder Baru", label: "Nama folder", value: "",
      onSubmit: async (name) => {
        if (!divView) return;
        const r = await fetch(`/api/drive/divisions/${divView.id}/folders`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, parentId: divFolderId }),
        });
        const j = await r.json();
        if (j.success) { toast.success("Folder dibuat (+ folder channel)"); reloadDiv(); }
        else toast.error(j.message ?? "Gagal");
      },
    });
  };

  const submitDivRootFolder = async (name: string, laptop: { id: string; label: string } | null, categories: string[] = []) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, parentId: null, linkedLaptopId: laptop?.id ?? null, linkedLaptopLabel: laptop?.label ?? null, workDate: divDate, categories }),
    });
    const j = await r.json();
    if (j.success) { toast.success("Folder dibuat (+ folder channel)"); reloadDiv(); }
    else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
  };

  const openLaptopOfFolder = (f: DriveFolder) => {
    if (f.linked_laptop_id) router.push(`/dashboard/laptops/${f.linked_laptop_id}`);
  };

  const saveFolderLink = async (folderId: string, v: { id: string; label: string } | null) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${folderId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ linkedLaptopId: v?.id ?? null, linkedLaptopLabel: v?.label ?? null }),
    });
    const j = await r.json();
    if (j.success) { toast.success(v ? "Barang terhubung" : "Link barang dilepas"); reloadDiv(); }
    else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
  };

  const doDivUpload = async (fileList: FileList | null) => {
    if (!divView || !fileList || fileList.length === 0) return;
    const list = Array.from(fileList);
    setDivUploading({ done: 0, total: list.length, pct: 0 });
    let ok = 0;
    for (const file of list) {
      try {
        const ur = await fetch(`/api/drive/divisions/${divView.id}/files/upload-url`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folderId: divFolderId }),
        });
        const uj = await ur.json();
        if (!uj.success) { toast.error(`${file.name}: ${uj.message ?? "gagal"}`); continue; }
        try {
          await uploadViaTus(file, uj.path, uj.token, (pct) => setDivUploading((p) => (p ? { ...p, pct } : p)));
        } catch (e: any) { toast.error(`${file.name}: ${e?.message ?? "gagal upload"}`); continue; }
        const cr = await fetch(`/api/drive/divisions/${divView.id}/files`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileId: uj.fileId, folderId: divFolderId, name: file.name, mimeType: file.type, size: file.size }),
        });
        const cj = await cr.json();
        if (cj.success) ok++; else toast.error(`${file.name}: ${cj.message ?? "gagal"}`);
      } catch (e: any) {
        toast.error(`${file.name}: ${e?.message ?? "error"}`);
      } finally {
        setDivUploading((p) => (p ? { ...p, done: p.done + 1, pct: 0 } : p));
      }
    }
    setDivUploading(null);
    if (ok > 0) toast.success(`${ok} file terupload`);
    reloadDiv();
    if (divFileRef.current) divFileRef.current.value = "";
    if (divCamRef.current) divCamRef.current.value = "";
  };

  const onDivDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDivDragOver(false);
    if (divView?.canEdit) doDivUpload(e.dataTransfer.files);
  };

  const openDivFile = async (f: DriveFile) => {
    if (!divView) return;
    if (f.kind === "note") {
      setNoteModal({ mode: "edit", id: f.id, name: f.name, content: f.content ?? "", canEdit: divView.canEdit });
      return;
    }
    await openPreview(`/api/drive/divisions/${divView.id}/files/${f.id}`, f.name, f.mime_type);
  };

  // Unduh banyak foto sekaligus (khusus file gambar, bukan catatan)
  const downloadDivPhotos = async (filesToDl: DriveFile[]) => {
    if (!divView || filesToDl.length === 0) return;
    let ok = 0;
    for (const f of filesToDl) {
      try {
        const r = await fetch(`/api/drive/divisions/${divView.id}/files/${f.id}?download=1`, { cache: "no-store" });
        const j = await r.json();
        if (!j.success || !j.url) { toast.error(`${f.name}: gagal ambil link`); continue; }
        triggerDownload(j.url); // langsung ke device, tanpa tampung blob di memori
        ok++;
        await new Promise((res) => setTimeout(res, 400)); // jeda biar browser gak block multi-download
      } catch (e: any) {
        toast.error(`${f.name}: ${e?.message ?? "gagal unduh"}`);
      }
    }
    if (ok > 0) toast.success(`${ok} foto diunduh`);
  };

  const renameDivFolder = (id: string, current: string) => setPrompt({
    title: "Ganti Nama Folder", label: "Nama baru", value: current,
    onSubmit: async (name) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Nama diubah"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const renameDivFile = (id: string, current: string) => setPrompt({
    title: "Ganti Nama", label: "Nama baru", value: current,
    onSubmit: async (name) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/files/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Nama diubah"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const deleteDivFolder = async (id: string, name: string) => {
    if (!divView || !confirm(`Hapus folder "${name}" beserta isinya? Tidak bisa dibatalkan.`)) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("Dihapus"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const deleteDivFile = async (id: string, name: string, isNote: boolean) => {
    if (!divView || !confirm(`Hapus ${isNote ? "catatan" : "file"} "${name}"? Tidak bisa dibatalkan.`)) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/files/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("Dihapus"); reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const accDivFile = async (id: string, approve: boolean) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/files/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approve }),
    });
    const j = await r.json();
    if (j.success) { toast.success(approve ? "File di-ACC" : "ACC dibatalkan"); reloadDiv(); }
    else toast.error(j.message ?? "Gagal");
  };

  const toggleChecklist = async (f: DriveFolder, done: boolean) => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${f.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checklistDone: done }),
    });
    const j = await r.json();
    if (j.success) { reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const togglePosting = async (folderId: string, group: string, sent: boolean, kind: string = "internal") => {
    if (!divView) return;
    const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${folderId}/postings`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group, sent, kind }),
    });
    const j = await r.json();
    if (j.success) { reloadDiv(); } else toast.error(j.message ?? "Gagal");
  };

  const editDivFolderInfo = (f: DriveFolder) => setInfoModal({
    title: `Info — ${f.name}`,
    url: f.info_youtube_url ?? null,
    note: f.info_note ?? null,
    canManage: !!divView?.canManage,
    onSave: async ({ url, note }) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/folders/${f.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ infoYoutubeUrl: url, infoNote: note }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Info disimpan"); reloadDiv(); }
      else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    },
  });

  const editColumnInfo = (kind: string, label: string) => setInfoModal({
    title: `Info — ${label}`,
    url: columnInfo[kind]?.youtube_url ?? null,
    note: columnInfo[kind]?.note ?? null,
    canManage: !!divView?.canManage,
    onSave: async ({ url, note }) => {
      if (!divView) return;
      const r = await fetch(`/api/drive/divisions/${divView.id}/column-info`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, youtubeUrl: url, note }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Info disimpan"); reloadDiv(); }
      else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    },
  });

  const createDivNote = () => setNoteModal({ mode: "create", name: "", content: "", canEdit: true });

  const saveDivNote = async (data: { mode: "create" | "edit"; id?: string; name: string; content: string }) => {
    if (!divView) return;
    if (data.mode === "create") {
      const r = await fetch(`/api/drive/divisions/${divView.id}/notes`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name, content: data.content, folderId: divFolderId }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Catatan dibuat"); reloadDiv(); } else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    } else {
      const r = await fetch(`/api/drive/divisions/${divView.id}/files/${data.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name, content: data.content }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Catatan disimpan"); reloadDiv(); } else { toast.error(j.message ?? "Gagal"); throw new Error(j.message); }
    }
  };

  // ── Divisi: pipeline (status + opsi custom + akun Awareness) ──
  const loadPipeline = useCallback(async () => {
    if (!divView) return;
    try {
      const [sr, or, ar] = await Promise.all([
        fetch(`/api/drive/divisions/${divView.id}/pipeline`, { cache: "no-store" }),
        fetch(`/api/drive/divisions/${divView.id}/pipeline-options`, { cache: "no-store" }),
        fetch(`/api/drive/divisions/${divView.id}/awareness-accounts`, { cache: "no-store" }),
      ]);
      const sj = await sr.json(); const oj = await or.json(); const aj = await ar.json();
      if (sj.success) {
        const map: Record<string, { checked: boolean; value: string | null; value_ref: string | null }> = {};
        for (const s of sj.statuses ?? []) map[`${s.resource_type}:${s.resource_id}:${s.stage}`] = { checked: s.checked, value: s.value, value_ref: s.value_ref };
        setPipeStatusState(map);
      }
      if (oj.success) setPipeOptions(oj.options ?? []);
      if (aj.success) setAwAccounts(aj.accounts ?? []);
    } catch { /* abaikan */ }
  }, [divView]);

  const setPipeStatus = async (
    resourceType: "folder" | "file", resourceId: string, stage: DrivePipelineStage,
    patch: { checked?: boolean; value?: string | null; valueRef?: string | null }
  ) => {
    if (!divView) return;
    const key = `${resourceType}:${resourceId}:${stage}`;
    const cur = pipeStatus[key] ?? { checked: false, value: null, value_ref: null };
    const next = {
      checked: patch.checked ?? cur.checked,
      value: patch.value !== undefined ? patch.value : cur.value,
      value_ref: patch.valueRef !== undefined ? patch.valueRef : cur.value_ref,
    };
    setPipeStatusState((prev) => ({ ...prev, [key]: next }));
    const r = await fetch(`/api/drive/divisions/${divView.id}/pipeline`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType, resourceId, stage, checked: next.checked, value: next.value, valueRef: next.value_ref }),
    });
    const j = await r.json();
    if (!j.success) { toast.error(j.message ?? "Gagal simpan"); loadPipeline(); }
  };

  useEffect(() => { if (divView) loadPipeline(); }, [divView, loadPipeline]);

  // ── Aksi: buat folder / upload ─────────────────────────────────────────────
  const createFolder = () => setPrompt({
    title: "Folder Baru", label: "Nama folder", value: "",
    onSubmit: async (name) => {
      const r = await fetch("/api/drive/folders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parentId: currentFolderId }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Folder dibuat"); loadList(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const onPickFiles = () => fileInputRef.current?.click();

  const doUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const list = Array.from(fileList);
    setUploading({ done: 0, total: list.length, pct: 0 });
    let ok = 0;
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      try {
        const ur = await fetch("/api/drive/files/upload-url", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folderId: currentFolderId, name: file.name, size: file.size, mimeType: file.type }),
        });
        const uj = await ur.json();
        if (!uj.success) { toast.error(`${file.name}: ${uj.message ?? "gagal"}`); continue; }
        try {
          await uploadViaTus(file, uj.path, uj.token, (pct) => setUploading((p) => (p ? { ...p, pct } : p)));
        } catch (e: any) { toast.error(`${file.name}: ${e?.message ?? "gagal upload"}`); continue; }
        const cr = await fetch("/api/drive/files", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileId: uj.fileId, folderId: currentFolderId, name: file.name, mimeType: file.type }),
        });
        const cj = await cr.json();
        if (cj.success) ok++; else toast.error(`${file.name}: ${cj.message ?? "gagal"}`);
      } catch (e: any) {
        toast.error(`${file.name}: ${e?.message ?? "error"}`);
      } finally {
        setUploading((p) => (p ? { ...p, done: p.done + 1, pct: 0 } : p));
      }
    }
    setUploading(null);
    if (ok > 0) toast.success(`${ok} file terupload`);
    loadList(); loadQuota();
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ── Aksi item ──────────────────────────────────────────────────────────────
  const openFile = (f: DriveFile) => openPreview(`/api/drive/files/${f.id}`, f.name, f.mime_type);
  const downloadFile = (f: DriveFile) => downloadFrom(`/api/drive/files/${f.id}`);

  const renameItem = (type: "folder" | "file", id: string, current: string) => setPrompt({
    title: "Ganti Nama", label: "Nama baru", value: current,
    onSubmit: async (name) => {
      const r = await fetch(`/api/drive/${type === "folder" ? "folders" : "files"}/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Nama diubah"); loadList(); } else toast.error(j.message ?? "Gagal");
    },
  });

  const deleteItem = async (type: "folder" | "file", id: string, name: string) => {
    const msg = type === "folder"
      ? `Hapus folder "${name}" beserta semua isinya? Tidak bisa dibatalkan.`
      : `Hapus file "${name}"? Tidak bisa dibatalkan.`;
    if (!confirm(msg)) return;
    const r = await fetch(`/api/drive/${type === "folder" ? "folders" : "files"}/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("Dihapus"); loadList(); loadQuota(); } else toast.error(j.message ?? "Gagal");
  };

  const togglePublic = async (f: DriveFolder) => {
    const r = await fetch(`/api/drive/folders/${f.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isPublic: !f.is_public }),
    });
    const j = await r.json();
    if (j.success) { toast.success(f.is_public ? "Folder jadi privat" : "Folder jadi publik"); loadList(); } else toast.error(j.message ?? "Gagal");
  };

  const removePin = async (f: DriveFolder) => {
    const r = await fetch(`/api/drive/folders/${f.id}/pin`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) { toast.success("PIN dilepas"); loadList(); } else toast.error(j.message ?? "Gagal");
  };

  const copyLink = async (type: "folder" | "file", id: string) => {
    const r = await fetch("/api/drive/share-links", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType: type, resourceId: id, permission: "view" }),
    });
    const j = await r.json();
    if (!j.success) { toast.error(j.message ?? "Gagal buat link"); return; }
    const url = `${window.location.origin}${j.path}`;
    try { await navigator.clipboard.writeText(url); toast.success("Link disalin ke clipboard"); }
    catch { toast.success("Link: " + url); }
  };

  // ── Beranda: "Drive Kamu" (diri sendiri) vs "Drive Karyawan" + search ───────
  // Drive pribadi cuma buat karyawan non-PKL. PKL_MARKETING (PKL murni) tidak
  // punya "Drive Kamu" — dia cuma lihat Drive Divisi yang di-grant Kepala Marketing.
  const canUsePersonalDrive = !!me && me.roles.some((r) => !isPKLRole(r));
  const selfCard: AdminUser | null = (me && canUsePersonalDrive)
    ? (adminUsers.find((u) => u.id === me.id) ?? { id: me.id, name: me.name, role: "", max_bytes: 0, used_bytes: 0, percent: 0 })
    : null;
  const homeQuery = homeSearch.trim().toLowerCase();
  const otherFiltered = adminUsers
    .filter((u) => u.id !== me?.id)
    // ✅ Filter PKL — Drive cuma buat karyawan tetap
    .filter((u) => !isPKLRole(u.role))
    // ✅ Filter user arsip — hilangkan "(Ex PKL/Karyawan Solit)"
    .filter((u) => !u.name.includes("(Ex ") && !u.role?.startsWith("EX_"))
    .filter((u) => (homeQuery ? u.name.toLowerCase().includes(homeQuery) : true));

  const driveCard = (u: AdminUser, showUsage: boolean) => {
    const initial = u.name.charAt(0).toUpperCase();
    return (
      <button
        key={u.id}
        onClick={() => enterDrive(u.id)}
        className="group flex items-center gap-3.5 bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-500/10 transition-all duration-200 text-left"
      >
        <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center flex-shrink-0 text-white font-bold text-sm shadow-sm shadow-indigo-500/30 group-hover:scale-105 transition-transform duration-200">
          {initial}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-800 truncate group-hover:text-indigo-700 transition-colors">{u.name}</span>
          <span className="block text-[11px] text-slate-400 mt-0.5">
            {showUsage && u.max_bytes ? `${formatBytes(Number(u.used_bytes))} / ${formatBytes(Number(u.max_bytes))}` : "Folder pribadi"}
          </span>
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"><path d="M9 18l6-6-6-6" /></svg>
      </button>
    );
  };

  return (
    <DashboardLayout>
      <div className="pb-[calc(90px+env(safe-area-inset-bottom))] sm:pb-24 lg:pb-8">
        <div className="max-w-6xl mx-auto py-4 lg:py-8 space-y-3 sm:space-y-4 lg:space-y-6">
          <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => doUpload(e.target.files)} />

          {divView ? (
            (isMarketingDiv && !divDate) ? (
              <DivDateGate
                divisionName={divView.name}
                year={calYear}
                month={calMonth}
                onYear={setCalYear}
                onMonth={setCalMonth}
                onBack={goHomeFromDiv}
                onPick={(d) => { setDivFolderId(null); setDivDate(d); }}
              />
            ) : (
              /* ───────────────── ISI DRIVE DIVISI ───────────────── */
              <>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <button onClick={goHomeFromDiv} className="p-2 rounded-xl text-slate-500 hover:bg-violet-50 hover:text-violet-600 flex-shrink-0 transition-colors" title="Kembali ke beranda" aria-label="Kembali">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
                    </button>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">Drive {divView.name}</h1>
                    <button
                      onClick={() => { const d = divisions.find((x) => x.id === divView.id); if (d) openDivInfo(d); }}
                      title="Info / video divisi"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50 flex-shrink-0"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    {divView.canEdit && (
                      <>
                        <button onClick={createDivFolder} className="px-3 py-2 text-sm font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition whitespace-nowrap">+ Folder</button>
                        {/* + Catatan & Upload hanya muncul di DALAM folder channel (biar file gak nyasar ke campaign/root) */}
                        {(!isMarketingDiv || divBreadcrumb.length >= 2) && (<>
                          <button onClick={createDivNote} className="px-3 py-2 text-sm font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition whitespace-nowrap">+ Catatan</button>
                          <div className="relative">
                            <button onClick={() => setUploadMenuOpen((v) => !v)} className="px-4 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition shadow-sm shadow-indigo-500/20 whitespace-nowrap">Upload</button>
                            {uploadMenuOpen && (
                              <>
                                <div className="fixed inset-0 z-10" onClick={() => setUploadMenuOpen(false)} />
                                <div className="absolute right-0 top-full mt-1 z-20 w-44 bg-white rounded-xl shadow-lg border border-slate-100 py-1 overflow-hidden">
                                  <button onClick={() => { setUploadMenuOpen(false); divCamRef.current?.click(); }} className="w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
                                    Kamera
                                  </button>
                                  <button onClick={() => { setUploadMenuOpen(false); divFileRef.current?.click(); }} className="w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg>
                                    Dari Galeri
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </>)}
                        <button onClick={() => setGroupsModalOpen(true)} className="px-3 py-2 text-sm font-medium bg-white border border-indigo-200 text-indigo-700 rounded-lg hover:bg-indigo-50 transition whitespace-nowrap">Posting Internal</button>
                      </>
                    )}
                    {divView.canManage && (
                      <button onClick={() => setAccessDiv({ id: divView.id, name: divView.name })} className="px-3 py-2 text-sm font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition whitespace-nowrap">Atur Akses</button>
                    )}
                  </div>
                </div>
                {isMarketingDiv && divDate && (
                  <div className="flex items-center gap-2 text-sm bg-indigo-50/60 border border-indigo-100 rounded-xl px-3 py-2">
                    <span className="text-slate-500">Tanggal:</span>
                    <span className="font-semibold text-slate-800">{divDate.split("-").reverse().join("-")}</span>
                    <button onClick={() => setDivDate(null)} className="ml-auto text-xs font-semibold text-indigo-600 hover:underline">Ganti tanggal</button>
                  </div>
                )}
                <input ref={divFileRef} type="file" multiple hidden onChange={(e) => doDivUpload(e.target.files)} />
                <input ref={divCamRef} type="file" accept="image/*,video/*" hidden onChange={(e) => doDivUpload(e.target.files)} />

                <div className="flex items-center gap-1 text-sm flex-wrap bg-slate-50/80 rounded-xl px-3 py-2.5 border border-slate-100">
                  <button onClick={goHomeFromDiv} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-white hover:shadow-sm font-medium transition-all">Beranda</button>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
                  <button onClick={() => setDivFolderId(null)} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-white hover:shadow-sm font-medium truncate max-w-[40vw] transition-all">{divView.name}</button>
                  {divBreadcrumb.map((c) => (
                    <span key={c.id} className="flex items-center gap-1">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
                      <button onClick={() => setDivFolderId(c.id)} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-white hover:shadow-sm font-medium truncate max-w-[40vw] transition-all">{c.name}</button>
                    </span>
                  ))}
                </div>

                {divUploading && (
                  <div className="bg-gradient-to-r from-indigo-50 to-violet-50 border border-indigo-200/60 rounded-xl px-4 py-3 flex items-center gap-3">
                    <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                    <span className="text-sm text-indigo-700 font-medium">Mengupload {divUploading.done}/{divUploading.total}…{divUploading.pct ? ` (${divUploading.pct}%)` : ""}</span>
                    <div className="flex-1 h-1.5 bg-indigo-100 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-300" style={{ width: `${divUploading.total > 0 ? ((divUploading.done + (divUploading.pct ?? 0) / 100) / divUploading.total) * 100 : 0}%` }} />
                    </div>
                  </div>
                )}
                <div
                  onDragOver={(e) => { if (divView.canEdit) { e.preventDefault(); setDivDragOver(true); } }}
                  onDragLeave={() => setDivDragOver(false)}
                  onDrop={onDivDrop}
                  className={`rounded-2xl transition-all duration-200 ${divDragOver ? "ring-2 ring-indigo-300/40" : ""}`}
                >
                  <DivisionTable
                    folders={divFolders}
                    files={divFiles}
                    loading={divLoading}
                    canEdit={divView.canEdit}
                    canManage={divView.canManage}
                    divisionId={divView.id}
                    webAccount={awAccounts.find((a) => (a.platform ?? "").toLowerCase() === "web") ?? null}
                    groups={postingGroups}
                    fbAccounts={fbAccounts}
                    ecomAccounts={ecomAccounts}
                    threadsAccounts={threadsAccounts}
                    showPosting={divFolderId === null}
                    onOpenFolder={(f) => setDivFolderId(f.id)}
                    onOpenFile={(f) => openDivFile(f)}
                    onInfo={(f) => editDivFolderInfo(f)}
                    onColumnInfo={editColumnInfo}
                    onToggleChecklist={toggleChecklist}
                    onTogglePosting={togglePosting}
                    onAcc={accDivFile}
                    onDeleteFile={(f) => deleteDivFile(f.id, f.name, f.kind === "note")}
                    onRenameFolder={(f) => renameDivFolder(f.id, f.name)}
                    onDeleteFolder={(f) => deleteDivFolder(f.id, f.name)}
                    onLinkFolder={(f) => setLinkModal({ folderId: f.id, name: f.name, current: f.linked_laptop_id ? { id: f.linked_laptop_id, label: f.linked_laptop_label ?? "Barang" } : null })}
                    onOpenLaptop={(f) => openLaptopOfFolder(f)}
                    onDownloadPhotos={downloadDivPhotos}
                  />
                </div>
              </>
            )
          ) : !entered ? (
            /* ───────────────── BERANDA (kartu drive) ───────────────── */
            <>
              <div className="relative overflow-hidden bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 rounded-2xl p-6 sm:p-8 shadow-lg shadow-indigo-500/20">
                <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/3" />
                <div className="absolute bottom-0 left-0 w-32 h-32 bg-white/5 rounded-full translate-y-1/2 -translate-x-1/3" />
                <div className="relative flex items-center gap-4">
                  <span className="w-14 h-14 rounded-2xl bg-white/15 backdrop-blur-sm flex items-center justify-center flex-shrink-0 shadow-inner">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M13 2v7h7" /></svg>
                  </span>
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Drive Solit</h1>
                    <p className="text-indigo-200 text-sm mt-1">Kelola semua file &amp; dokumen di satu tempat</p>
                  </div>
                </div>
              </div>

              {/* Tab: Drive vs Dibagikan kepada saya */}
              <div className="flex gap-1.5 bg-slate-100/80 p-1 rounded-xl w-fit">
                <button onClick={() => setHomeTab("drive")} className={`px-4 py-2 text-sm font-semibold rounded-lg transition-all ${homeTab === "drive" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>Drive</button>
                <button onClick={() => setHomeTab("shared")} className={`px-4 py-2 text-sm font-semibold rounded-lg transition-all ${homeTab === "shared" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
                  Dibagikan kepada saya{sharedFolders.length + sharedFiles.length > 0 ? ` (${sharedFolders.length + sharedFiles.length})` : ""}
                </button>
              </div>

              {homeTab === "drive" && isAdmin && (
                <div className="relative max-w-md">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
                  </svg>
                  <input
                    value={homeSearch}
                    onChange={(e) => setHomeSearch(e.target.value)}
                    placeholder="Cari nama karyawan…"
                    className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200/80 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-300 shadow-sm transition-all"
                  />
                </div>
              )}

              {homeTab === "drive" && selfCard && (
                <div>
                  <div className="flex items-center gap-2.5 mb-3">
                    <span className="w-1 h-5 bg-gradient-to-b from-indigo-500 to-violet-500 rounded-full" />
                    <p className="text-sm font-bold text-slate-800">Drive Kamu</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {driveCard(selfCard, isAdmin)}
                  </div>
                </div>
              )}

              {homeTab === "shared" && (
                <div>
                  <div className="flex items-center gap-2.5 mb-3">
                    <span className="w-1 h-5 bg-gradient-to-b from-emerald-500 to-teal-500 rounded-full" />
                    <p className="text-sm font-bold text-slate-800">Dibagikan kepada saya</p>
                  </div>
                  {sharedFolders.length === 0 && sharedFiles.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-white/60 p-8 text-center">
                      <p className="text-sm font-medium text-slate-500">Belum ada yang dibagikan ke kamu.</p>
                      <p className="text-xs text-slate-400 mt-1">Folder atau file yang dibagikan rekan ke kamu bakal muncul di sini.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {sharedFolders.map((s) => (
                        <button key={`sf-${s.id}`} onClick={() => openShared(s.owner_id, s.id)}
                          className="group flex items-center gap-3.5 bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-emerald-300 hover:shadow-md hover:shadow-emerald-500/10 transition-all duration-200 text-left">
                          <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center flex-shrink-0 shadow-sm shadow-emerald-500/30 group-hover:scale-105 transition-transform duration-200">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-slate-800 truncate group-hover:text-emerald-700 transition-colors">{s.name}</span>
                            <span className="block text-[11px] text-slate-400 mt-0.5">dari {s.owner_name} · {s.permission === "edit" ? "Bisa edit" : "Bisa lihat"}</span>
                          </span>
                        </button>
                      ))}
                      {sharedFiles.map((s) => (
                        <button key={`sx-${s.id}`} onClick={() => openSharedFile(s)}
                          className="group flex items-center gap-3.5 bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-emerald-300 hover:shadow-md hover:shadow-emerald-500/10 transition-all duration-200 text-left">
                          <span className="w-11 h-11 rounded-xl bg-slate-50 flex items-center justify-center flex-shrink-0"><FileIcon mime={s.mime_type} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-slate-800 truncate">{s.name}</span>
                            <span className="block text-[11px] text-slate-400 mt-0.5">dari {s.owner_name} · {formatBytes(Number(s.size_bytes))}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {homeTab === "drive" && isAdmin && (
                <div>
                  <div className="flex items-center gap-2.5 mb-3">
                    <span className="w-1 h-5 bg-gradient-to-b from-indigo-500 to-violet-500 rounded-full" />
                    <p className="text-sm font-bold text-slate-800">Drive Karyawan</p>
                  </div>
                  {adminUsers.length === 0 ? (
                    <p className="text-sm text-slate-400">Memuat…</p>
                  ) : otherFiltered.length === 0 ? (
                    <p className="text-sm text-slate-400">Tidak ada karyawan yang cocok dengan "{homeSearch}".</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {otherFiltered.map((u) => driveCard(u, true))}
                    </div>
                  )}
                </div>
              )}

              {homeTab === "drive" && divisions.length > 0 && (
                <div>
                  <div className="flex items-center gap-2.5 mb-3">
                    <span className="w-1 h-5 bg-gradient-to-b from-violet-500 to-purple-500 rounded-full" />
                    <p className="text-sm font-bold text-slate-800">Drive Divisi</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {divisions.map((d) => (
                      <div key={d.id} className="group relative flex items-center gap-3 bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-violet-300 hover:shadow-md hover:shadow-violet-500/10 transition-all duration-200">
                        <button onClick={() => enterDivision(d)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                          <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-violet-500 to-purple-500 flex items-center justify-center flex-shrink-0 shadow-sm shadow-violet-500/30 group-hover:scale-105 transition-transform duration-200">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="2.5" /></svg>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-slate-800 truncate group-hover:text-violet-700 transition-colors">Drive {d.name}</span>
                            <span className="block text-[11px] text-slate-400 mt-0.5">Divisi{d.can_manage ? " · Kelola" : ""}</span>
                          </span>
                        </button>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button onClick={() => openDivInfo(d)} title="Info / video" className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                          </button>
                          {d.can_manage && (
                            <button onClick={() => setAccessDiv({ id: d.id, name: d.name })} title="Atur akses" className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {homeTab === "drive" && !selfCard && !isAdmin && divisions.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white/60 p-8 text-center">
                  <p className="text-sm font-medium text-slate-500">Belum ada Drive Divisi yang bisa kamu akses.</p>
                  <p className="text-xs text-slate-400 mt-1">Minta Kepala Marketing memberi akses lewat tombol &quot;Atur Akses&quot;.</p>
                </div>
              )}
            </>
          ) : (
            /* ───────────────── ISI DRIVE ───────────────── */
            <>
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <button onClick={goHome} className="p-2 rounded-xl text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 flex-shrink-0 transition-colors" title="Kembali ke beranda" aria-label="Kembali">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
                  </button>
                  <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                    {isOwnDrive ? "Drive Saya" : `Drive ${ownerName}`}
                  </h1>
                </div>
                {(isOwnDrive || canEdit) && (
                  <div className="flex gap-2">
                    <button onClick={createFolder} className="px-3 py-2 text-sm font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition whitespace-nowrap">+ Folder</button>
                    <button onClick={onPickFiles} className="px-4 py-2 text-sm font-semibold bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-lg hover:from-indigo-700 hover:to-violet-700 transition-all shadow-sm shadow-indigo-500/25 whitespace-nowrap">Upload</button>
                  </div>
                )}
              </div>

              {/* Storage bar */}
              {quota && (
                <div className="bg-gradient-to-r from-white to-indigo-50/40 rounded-2xl p-4 shadow-sm border border-slate-200/80">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /></svg>
                      <p className="text-sm font-semibold text-slate-900">Penyimpanan</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500">{formatBytes(quota.used)} / {formatBytes(quota.max)}</span>
                      {isAdmin && (
                        <button
                          onClick={() => setQuotaModal({ userId: viewOwnerId, name: ownerName, currentGb: Math.round(quota.max / 1024 ** 3) })}
                          className="text-xs font-semibold text-indigo-600 hover:underline"
                        >Atur Kuota</button>
                      )}
                    </div>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all duration-500 ${nearFull ? "bg-gradient-to-r from-rose-400 to-rose-600" : "bg-gradient-to-r from-indigo-500 to-violet-500"}`} style={{ width: `${Math.min(100, quota.percent)}%` }} />
                  </div>
                  {nearFull && (
                    <p className="text-[11px] text-rose-600 font-medium mt-2">
                      ⚠️ Penyimpanan hampir penuh ({quota.percent}% terpakai). Hapus file lama atau minta admin menambah kuota.
                    </p>
                  )}
                </div>
              )}

              {/* Toolbar: filter jenis + urutkan + tampilan (ala Google Drive) */}
              {!loading && !locked && (folders.length > 0 || files.length > 0) && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="relative">
                      <button onClick={() => setTypeMenuOpen((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm font-medium transition ${typeFilter ? "bg-indigo-50 border-indigo-200 text-indigo-700" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                        {typeFilter ? (TYPE_OPTIONS.find((t) => t.id === typeFilter)?.label ?? "Jenis") : "Jenis"}
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                      </button>
                      {typeMenuOpen && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setTypeMenuOpen(false)} />
                          <div className="absolute left-0 top-full mt-1 z-20 w-44 bg-white rounded-xl shadow-lg border border-slate-100 py-1 overflow-hidden">
                            {TYPE_OPTIONS.map((t) => (
                              <button key={t.id} onClick={() => { setTypeFilter(t.id); setTypeMenuOpen(false); }}
                                className={`w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 ${typeFilter === t.id ? "text-indigo-700 font-semibold bg-indigo-50/50" : "text-slate-700"}`}>
                                {t.label}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                    <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "name" | "date" | "size")}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 outline-none hover:bg-slate-50 cursor-pointer">
                      <option value="name">Nama</option>
                      <option value="date">Tanggal</option>
                      <option value="size">Ukuran</option>
                    </select>
                    <button onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))} title={sortDir === "asc" ? "Urutan naik" : "Urutan turun"}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={sortDir === "asc" ? "" : "rotate-180"}><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                    </button>
                    {typeFilter && (
                      <button onClick={() => setTypeFilter("")} className="px-2 py-1 text-xs font-semibold text-indigo-600 hover:underline">Hapus filter</button>
                    )}
                    <button onClick={() => setDetail({ scope: "folder" })} title="Aktivitas & detail folder" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 transition">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                      Aktivitas
                    </button>
                  </div>
                  <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-lg flex-shrink-0">
                    <button onClick={() => setDriveViewMode("list")} title="Tampilan daftar" aria-label="Tampilan daftar" className={`p-1.5 rounded-md transition ${driveViewMode === "list" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>
                    </button>
                    <button onClick={() => setDriveViewMode("grid")} title="Tampilan grid" aria-label="Tampilan grid" className={`p-1.5 rounded-md transition ${driveViewMode === "grid" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /></svg>
                    </button>
                  </div>
                </div>
              )}

              {/* Breadcrumb */}
              <div className="flex items-center gap-1 text-sm flex-wrap bg-slate-50/80 rounded-xl px-3 py-2.5 border border-slate-100">
                <button onClick={goHome} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-white hover:shadow-sm font-medium transition-all">Beranda</button>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
                <button onClick={() => goCrumb(null)} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-white hover:shadow-sm font-medium truncate max-w-[40vw] transition-all">
                  {isOwnDrive ? "Drive Saya" : ownerName}
                </button>
                {breadcrumb.map((c) => (
                  <span key={c.id} className="flex items-center gap-1">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
                    <button onClick={() => goCrumb(c.id)} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-white hover:shadow-sm font-medium truncate max-w-[40vw] transition-all">{c.name}</button>
                  </span>
                ))}
              </div>

              {/* Uploading */}
              {uploading && (
                <div className="bg-gradient-to-r from-indigo-50 to-violet-50 border border-indigo-200/60 rounded-xl px-4 py-3 flex items-center gap-3">
                  <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                  <span className="text-sm text-indigo-700 font-medium">Mengupload {uploading.done}/{uploading.total}…{uploading.pct ? ` (${uploading.pct}%)` : ""}</span>
                  <div className="flex-1 h-1.5 bg-indigo-100 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-300" style={{ width: `${uploading.total > 0 ? ((uploading.done + (uploading.pct ?? 0) / 100) / uploading.total) * 100 : 0}%` }} />
                  </div>
                </div>
              )}

              {/* Grid / List */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 min-h-[240px]">
                {loading ? (
                  <div className="p-10 text-center text-sm text-slate-500">Memuat…</div>
                ) : locked ? (
                  <div className="p-10 sm:p-14 text-center">
                    <div className="w-20 h-20 mx-auto bg-gradient-to-br from-amber-50 to-amber-100/80 rounded-2xl flex items-center justify-center mb-4 shadow-inner">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                    </div>
                    <p className="text-base text-slate-800 font-bold">Folder &ldquo;{locked.name}&rdquo; Terkunci</p>
                    <p className="text-sm text-slate-400 mt-1.5 mb-5">Masukkan PIN untuk membuka folder ini.</p>
                    <div className="flex gap-2.5 justify-center">
                      <button onClick={() => setPinModal({ folderId: locked.folderId, mode: "verify", name: locked.name })} className="px-5 py-2.5 text-sm font-semibold bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-lg hover:from-indigo-700 hover:to-violet-700 shadow-sm shadow-indigo-500/25 transition-all">Masukkan PIN</button>
                      <button onClick={() => goCrumb(null)} className="px-5 py-2.5 text-sm font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition-all">Kembali</button>
                    </div>
                  </div>
                ) : folders.length === 0 && files.length === 0 ? (
                  <div className="p-10 sm:p-14 text-center">
                    <div className="w-20 h-20 mx-auto bg-gradient-to-br from-slate-50 to-slate-100 rounded-2xl flex items-center justify-center mb-4 shadow-inner">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v4M10 13h4" /></svg>
                    </div>
                    <p className="text-sm text-slate-700 font-semibold">Folder ini masih kosong</p>
                    {isOwnDrive && <p className="text-xs text-slate-400 mt-1.5">Upload file atau buat folder baru untuk mulai mengelola dokumen.</p>}
                  </div>
                ) : visFolders.length === 0 && visFiles.length === 0 ? (
                  <div className="p-10 sm:p-14 text-center">
                    <p className="text-sm text-slate-600 font-semibold">Tidak ada item yang cocok dengan filter.</p>
                    <button onClick={() => setTypeFilter("")} className="mt-2 text-xs font-semibold text-indigo-600 hover:underline">Hapus filter</button>
                  </div>
                ) : driveViewMode === "list" ? (
                  <div className="divide-y divide-slate-100">
                    {visFolders.map((f) => (
                      <div key={f.id} className="relative group flex items-center gap-3 px-3 sm:px-4 py-2.5 hover:bg-slate-50/70 transition-colors">
                        <button onClick={() => openFolder(f)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                          <span className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-50 to-indigo-100/80 flex items-center justify-center flex-shrink-0">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                          </span>
                          <span className="min-w-0 flex-1 flex items-center gap-2">
                            <span className="text-sm font-medium text-slate-800 truncate">{f.name}</span>
                            {f.is_public && <span className="text-[9px] uppercase font-bold text-emerald-600 bg-emerald-50 px-1 rounded flex-shrink-0">Publik</span>}
                            {f.has_pin && <span className="text-[9px] uppercase font-bold text-amber-600 bg-amber-50 px-1 rounded flex-shrink-0">PIN</span>}
                          </span>
                        </button>
                        <ItemMenu
                          open={openMenuId === `f-${f.id}`}
                          onToggle={() => setOpenMenuId(openMenuId === `f-${f.id}` ? null : `f-${f.id}`)}
                          items={[
                            { label: "Buka", onClick: () => openFolder(f) },
                            ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("folder", f.id, f.name) }] : []),
                            ...(canManage ? [
                              { label: f.is_public ? "Jadikan Privat" : "Jadikan Publik", onClick: () => togglePublic(f) },
                              f.has_pin
                                ? { label: "Lepas PIN", onClick: () => removePin(f) }
                                : { label: "Kunci dengan PIN", onClick: () => setPinModal({ folderId: f.id, mode: "set", name: f.name }) },
                              { label: "Bagikan", onClick: () => setShareItem({ type: "folder", id: f.id, name: f.name }) },
                              { label: "Salin link", onClick: () => copyLink("folder", f.id) },
                            ] : []),
                            ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("folder", f.id, f.name) }] : []),
                          ]}
                        />
                      </div>
                    ))}
                    {visFiles.map((f) => (
                      <div key={f.id} className="relative group flex items-center gap-3 px-3 sm:px-4 py-2.5 hover:bg-slate-50/70 transition-colors">
                        <button onClick={() => openFile(f)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                          <span className="w-9 h-9 rounded-lg bg-slate-50 flex items-center justify-center flex-shrink-0"><FileIcon mime={f.mime_type} /></span>
                          <span className="text-sm font-medium text-slate-800 truncate flex-1 min-w-0">{f.name}</span>
                          <span className="text-[11px] text-slate-400 flex-shrink-0 hidden sm:block">{formatBytes(Number(f.size_bytes))}</span>
                        </button>
                        <ItemMenu
                          open={openMenuId === `x-${f.id}`}
                          onToggle={() => setOpenMenuId(openMenuId === `x-${f.id}` ? null : `x-${f.id}`)}
                          items={[
                           { label: "Buka", onClick: () => openFile(f) },
{ label: "Unduh", onClick: () => downloadFile(f) },
                            ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("file", f.id, f.name) }] : []),
                            ...(canManage ? [
                              { label: "Bagikan", onClick: () => setShareItem({ type: "file", id: f.id, name: f.name }) },
                              { label: "Salin link", onClick: () => copyLink("file", f.id) },
                            ] : []),
                            ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("file", f.id, f.name) }] : []),
                          ]}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 sm:p-4 space-y-5">
                    {visFolders.length > 0 && (
                      <section>
                        <div className="flex items-center gap-2.5 mb-3">
                          <span className="w-1 h-5 bg-gradient-to-b from-indigo-500 to-violet-500 rounded-full" />
                          <p className="text-sm font-bold text-slate-800">Folder</p>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
                          {visFolders.map((f) => (
                            <div key={f.id} className="relative group border border-slate-200/70 rounded-xl p-3 hover:border-indigo-300 hover:bg-gradient-to-br hover:from-indigo-50/50 hover:to-white hover:shadow-md hover:shadow-indigo-500/5 transition-all duration-200">
                              <button onClick={() => openFolder(f)} className="w-full flex items-center gap-2.5 text-left">
                                <span className="w-10 h-10 rounded-lg bg-gradient-to-br from-indigo-50 to-indigo-100/80 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-sm font-semibold text-slate-800 truncate">{f.name}</span>
                                  <span className="flex items-center gap-1 mt-0.5">
                                    {f.is_public && <span className="text-[9px] uppercase font-bold text-emerald-600 bg-emerald-50 px-1 rounded">Publik</span>}
                                    {f.has_pin && <span className="text-[9px] uppercase font-bold text-amber-600 bg-amber-50 px-1 rounded">PIN</span>}
                                  </span>
                                </span>
                              </button>
                              <ItemMenu
                                open={openMenuId === `f-${f.id}`}
                                onToggle={() => setOpenMenuId(openMenuId === `f-${f.id}` ? null : `f-${f.id}`)}
                                items={[
                                  { label: "Buka", onClick: () => openFolder(f) },
                                  { label: "Detail", onClick: () => setDetail({ scope: "item", type: "folder", folder: f }) },
                                  ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("folder", f.id, f.name) }] : []),
                                  ...(canManage ? [
                                    { label: f.is_public ? "Jadikan Privat" : "Jadikan Publik", onClick: () => togglePublic(f) },
                                    f.has_pin
                                      ? { label: "Lepas PIN", onClick: () => removePin(f) }
                                      : { label: "Kunci dengan PIN", onClick: () => setPinModal({ folderId: f.id, mode: "set", name: f.name }) },
                                    { label: "Bagikan", onClick: () => setShareItem({ type: "folder", id: f.id, name: f.name }) },
                                    { label: "Salin link", onClick: () => copyLink("folder", f.id) },
                                  ] : []),
                                  ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("folder", f.id, f.name) }] : []),
                                ]}
                              />
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {visFiles.length > 0 && (
                      <section>
                        <div className="flex items-center gap-2.5 mb-3">
                          <span className="w-1 h-5 bg-gradient-to-b from-indigo-500 to-violet-500 rounded-full" />
                          <p className="text-sm font-bold text-slate-800">File</p>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
                          {visFiles.map((f) => (
                            <div key={f.id} className="relative group bg-white border border-slate-200/70 rounded-xl hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-500/10 transition-all duration-200">
                              <div className="flex items-center gap-2 px-2.5 py-2 pr-9 border-b border-slate-100">
                                <span className="flex-shrink-0"><FileIcon mime={f.mime_type} size={16} /></span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-sm font-medium text-slate-800 truncate">{f.name}</span>
                                  <span className="block text-[11px] text-slate-400">{formatBytes(Number(f.size_bytes))}</span>
                                </span>
                              </div>
                              <button onClick={() => openFile(f)} title={f.name} className="relative block w-full aspect-[4/3] bg-slate-50 overflow-hidden rounded-b-xl">
                                <FileThumb file={f} />
                              </button>
                              <ItemMenu
                                open={openMenuId === `x-${f.id}`}
                                onToggle={() => setOpenMenuId(openMenuId === `x-${f.id}` ? null : `x-${f.id}`)}
                                items={[
                                  { label: "Buka / Unduh", onClick: () => openFile(f) },
                                  { label: "Detail", onClick: () => setDetail({ scope: "item", type: "file", file: f }) },
                                  ...(canEdit ? [{ label: "Ganti nama", onClick: () => renameItem("file", f.id, f.name) }] : []),
                                  ...(canManage ? [
                                    { label: "Bagikan", onClick: () => setShareItem({ type: "file", id: f.id, name: f.name }) },
                                    { label: "Salin link", onClick: () => copyLink("file", f.id) },
                                  ] : []),
                                  ...(canEdit ? [{ label: "Hapus", danger: true, onClick: () => deleteItem("file", f.id, f.name) }] : []),
                                ]}
                              />
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
        {prompt && <PromptModal {...prompt} onClose={() => setPrompt(null)} />}
        {pinModal && <PinModal {...pinModal} onClose={() => setPinModal(null)} onDone={() => { setPinModal(null); loadList(); }} />}
        {shareItem && <ShareModal item={shareItem} onClose={() => setShareItem(null)} />}
        {detail && (
          <DrivePanel
            target={detail}
            ownerName={ownerName}
            isOwnDrive={isOwnDrive}
            breadcrumb={breadcrumb}
            folders={folders}
            files={files}
            canManage={canManage}
            onClose={() => setDetail(null)}
            onManageAccess={(type, id, name) => { setDetail(null); setShareItem({ type, id, name }); }}
          />
        )}
        {quotaModal && <QuotaModal {...quotaModal} onClose={() => setQuotaModal(null)} onSaved={() => { setQuotaModal(null); loadQuota(); loadAdminUsers(); }} />}
        {infoModal && <InfoYoutubeModal {...infoModal} onClose={() => setInfoModal(null)} />}
        {accessDiv && <DivisionAccessModal division={accessDiv} onClose={() => setAccessDiv(null)} />}
        {noteModal && <NoteModal {...noteModal} onSave={saveDivNote} onClose={() => setNoteModal(null)} />}
        {optionsModalOpen && divView && <DivisionOptionsModal divisionId={divView.id} options={pipeOptions} onClose={() => setOptionsModalOpen(false)} onChanged={loadPipeline} />}
        {folderCreateOpen && divView && <DivFolderCreateModal divisionId={divView.id} onClose={() => setFolderCreateOpen(false)} onSubmit={submitDivRootFolder} />}
        {groupsModalOpen && divView && <PostingGroupsModal divisionId={divView.id} groups={postingGroups} canManage={divView.canManage} onClose={() => setGroupsModalOpen(false)} onChanged={reloadDiv} />}
        {linkModal && divView && <LaptopLinkModal divisionId={divView.id} folderName={linkModal.name} current={linkModal.current} onClose={() => setLinkModal(null)} onSave={(v) => saveFolderLink(linkModal.folderId, v)} />}
        {preview && <FilePreviewModal name={preview.name} url={preview.url} mime={preview.mime} onDownload={() => downloadFrom(preview.apiPath)} onClose={() => setPreview(null)} />}
      </div>
    </DashboardLayout>
  );
}

// ── Ikon file sederhana per MIME ──────────────────────────────────────────────
function FileIcon({ mime, size = 20 }: { mime: string | null; size?: number }) {
  const color = mime?.startsWith("image/") ? "#10b981" : mime?.startsWith("video/") ? "#8b5cf6" : mime === "application/pdf" ? "#ef4444" : "#64748b";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" />
    </svg>
  );
}
// ── Thumbnail preview file (gambar tampil preview asli, lazy-load) ─────────────
function FileThumb({ file }: { file: DriveFile }) {
  const isImage = (file.mime_type ?? "").startsWith("image/");
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Lazy: cuma fetch kalau kartunya mendekati layar (hemat request API)
  useEffect(() => {
    if (!isImage || visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [isImage, visible]);

  // Ambil signed URL via endpoint yang SUDAH ada (/api/drive/files/:id)
  useEffect(() => {
    if (!isImage || !visible || url || failed) return;
    let alive = true;
    (async () => {
      try {
        const r = await fetch(`/api/drive/files/${file.id}`, { cache: "no-store" });
        const j = await r.json();
        if (!alive) return;
        if (j.success && j.url) setUrl(j.url); else setFailed(true);
      } catch { if (alive) setFailed(true); }
    })();
    return () => { alive = false; };
  }, [isImage, visible, url, failed, file.id]);

  return (
    <div ref={ref} className="absolute inset-0 flex items-center justify-center">
      {isImage && url && !failed ? (
        <img src={url} alt={file.name} onError={() => setFailed(true)}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
      ) : isImage && !failed ? (
        <div className="w-6 h-6 border-2 border-slate-300 border-t-transparent rounded-full animate-spin" />
      ) : (
        <FileIcon mime={file.mime_type} size={44} />
      )}
    </div>
  );
}

// ── Format tanggal + jam (buat Detail & Aktivitas) ─────────────────────────────
function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  const bln = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${d.getDate()} ${bln[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function driveTypeLabel(mime: string | null | undefined, isFolder: boolean): string {
  if (isFolder) return "Folder";
  const m = (mime ?? "").toLowerCase();
  if (m.startsWith("image/")) return "Gambar";
  if (m.startsWith("video/")) return "Video";
  if (m === "application/pdf") return "PDF";
  if (m.includes("word") || m.includes("document")) return "Dokumen";
  if (m.includes("sheet") || m.includes("excel") || m.includes("csv")) return "Spreadsheet";
  if (m.startsWith("text/")) return "Teks";
  return "File";
}

// ── Panel Detail + Aktivitas (ala Google Drive) ────────────────────────────────
function DrivePanel({ target, ownerName, isOwnDrive, breadcrumb, folders, files, canManage, onClose, onManageAccess }: {
  target: DetailTarget;
  ownerName: string;
  isOwnDrive: boolean;
  breadcrumb: Crumb[];
  folders: DriveFolder[];
  files: DriveFile[];
  canManage: boolean;
  onClose: () => void;
  onManageAccess: (type: "folder" | "file", id: string, name: string) => void;
}) {
  const [tab, setTab] = useState<"detail" | "aktivitas">("detail");

  const isFolderScope = target.scope === "folder";
  const folder = target.scope === "item" ? target.folder : undefined;
  const file = target.scope === "item" ? target.file : undefined;

  const lokasi = [isOwnDrive ? "Drive Saya" : ownerName, ...breadcrumb.map((c) => c.name)].join(" › ");
  const title = isFolderScope
    ? (breadcrumb.length ? breadcrumb[breadcrumb.length - 1].name : (isOwnDrive ? "Drive Saya" : ownerName))
    : (folder?.name ?? file?.name ?? "-");

  // Aktivitas (derived dari data yang ada)
  const activity: { icon: "up" | "new" | "edit"; text: string; when: string }[] = [];
  if (isFolderScope) {
    const items = [
      ...folders.map((f) => ({ name: f.name, created: f.created_at, kind: "folder" as const })),
      ...files.map((f) => ({ name: f.name, created: f.created_at, kind: "file" as const })),
    ].sort((a, b) => new Date(b.created || 0).getTime() - new Date(a.created || 0).getTime());
    for (const it of items) {
      activity.push({
        icon: it.kind === "folder" ? "new" : "up",
        text: it.kind === "folder" ? `Folder "${it.name}" dibuat` : `"${it.name}" diupload`,
        when: fmtDateTime(it.created),
      });
    }
  } else if (folder) {
    activity.push({ icon: "new", text: `Folder dibuat oleh ${ownerName}`, when: fmtDateTime(folder.created_at) });
    if (folder.updated_at && folder.updated_at !== folder.created_at)
      activity.push({ icon: "edit", text: "Terakhir diubah", when: fmtDateTime(folder.updated_at) });
  } else if (file) {
    activity.push({ icon: "up", text: `Diupload oleh ${ownerName}`, when: fmtDateTime(file.created_at) });
    if (file.updated_at && file.updated_at !== file.created_at)
      activity.push({ icon: "edit", text: "Terakhir diubah", when: fmtDateTime(file.updated_at) });
  }

  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div className="flex items-start justify-between gap-3 py-2 border-b border-slate-100 last:border-0">
      <span className="text-xs text-slate-400 flex-shrink-0">{k}</span>
      <span className="text-xs font-medium text-slate-700 text-right break-words min-w-0">{v}</span>
    </div>
  );

  return (
    <>
      <div className="fixed inset-0 bg-slate-900/20 z-40" onClick={onClose} />
      <div className="fixed right-0 top-0 h-full w-full sm:w-96 bg-white z-50 shadow-2xl flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
          <span className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-50 to-indigo-100/80 flex items-center justify-center flex-shrink-0">
            {isFolderScope || folder ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
            ) : <FileIcon mime={file?.mime_type ?? null} size={18} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-800 truncate">{title}</p>
            <p className="text-[11px] text-slate-400">{isFolderScope ? "Aktivitas folder" : driveTypeLabel(file?.mime_type, !!folder)}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex-shrink-0">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="flex gap-1 px-4 pt-3">
          <button onClick={() => setTab("detail")} className={`px-3 py-1.5 text-sm font-semibold rounded-lg transition ${tab === "detail" ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:text-slate-700"}`}>Detail</button>
          <button onClick={() => setTab("aktivitas")} className={`px-3 py-1.5 text-sm font-semibold rounded-lg transition ${tab === "aktivitas" ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:text-slate-700"}`}>Aktivitas</button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {tab === "detail" ? (
            <div className="space-y-1">
              {!isFolderScope ? (
                <>
                  <Row k="Jenis" v={driveTypeLabel(file?.mime_type, !!folder)} />
                  {file && <Row k="Ukuran" v={formatBytes(Number(file.size_bytes))} />}
                  {folder && <Row k="Status" v={<span className="inline-flex gap-1"><span>{folder.is_public ? "Publik" : "Privat"}</span>{folder.has_pin && <span className="text-amber-600">· PIN</span>}</span>} />}
                  <Row k="Lokasi" v={lokasi} />
                  <Row k="Pemilik" v={ownerName} />
                  <Row k="Dibuat" v={fmtDateTime(folder?.created_at ?? file?.created_at)} />
                  <Row k="Terakhir diubah" v={fmtDateTime(folder?.updated_at ?? file?.updated_at)} />
                  {canManage && (
                    <button onClick={() => onManageAccess(folder ? "folder" : "file", (folder?.id ?? file?.id)!, (folder?.name ?? file?.name)!)}
                      className="mt-3 w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                      Kelola akses
                    </button>
                  )}
                </>
              ) : (
                <>
                  <Row k="Lokasi" v={lokasi} />
                  <Row k="Pemilik" v={ownerName} />
                  <Row k="Isi" v={`${folders.length} folder · ${files.length} file`} />
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {activity.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-8">Belum ada aktivitas.</p>
              ) : activity.map((a, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${a.icon === "up" ? "bg-emerald-50 text-emerald-600" : a.icon === "new" ? "bg-indigo-50 text-indigo-600" : "bg-amber-50 text-amber-600"}`}>
                    {a.icon === "up" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                    ) : a.icon === "new" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-700 break-words">{a.text}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{a.when}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
// ── Tabel folder/file divisi (Tanggal / Nama / Info / Status) ──────────────────
function fmtTanggal(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  const m = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${String(d.getDate()).padStart(2, "0")}-${m[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`;
}

function DivDateGate({ divisionName, year, month, onYear, onMonth, onBack, onPick }: {
  divisionName: string;
  year: number;
  month: number;
  onYear: (y: number) => void;
  onMonth: (m: number) => void;
  onBack: () => void;
  onPick: (date: string) => void;
}) {
  const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const dowNames = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const daysInMonth = new Date(year, month, 0).getDate();
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const prev = () => { if (month === 1) { onMonth(12); onYear(year - 1); } else onMonth(month - 1); };
  const next = () => { if (month === 12) { onMonth(1); onYear(year + 1); } else onMonth(month + 1); };
  return (
    <>
      <div className="flex items-center gap-2 min-w-0">
        <button onClick={onBack} className="p-2 rounded-xl text-slate-500 hover:bg-violet-50 hover:text-violet-600 flex-shrink-0 transition-colors" title="Kembali" aria-label="Kembali">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-violet-500">Pilih Tanggal</p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">Drive {divisionName}</h1>
        </div>
      </div>

      <div className="flex items-center justify-center gap-3 bg-white border border-slate-200/80 rounded-2xl px-4 py-3 shadow-sm">
        <button onClick={prev} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Bulan sebelumnya">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <span className="text-base sm:text-lg font-bold text-slate-800 min-w-[170px] text-center">{monthNames[month - 1]} {year}</span>
        <button onClick={next} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Bulan berikutnya">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
        </button>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-2.5 sm:gap-3">
        {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
          const date = `${year}-${pad(month)}-${pad(d)}`;
          const isToday = today.getFullYear() === year && today.getMonth() + 1 === month && today.getDate() === d;
          const dow = dowNames[new Date(year, month - 1, d).getDay()];
          return (
            <button key={d} onClick={() => onPick(date)}
              className={`group relative flex flex-col items-center justify-center aspect-square rounded-2xl border transition-all duration-200 hover:shadow-md hover:shadow-indigo-500/10 ${isToday ? "border-indigo-400 bg-indigo-50" : "border-slate-200/80 bg-white hover:border-indigo-300 hover:bg-indigo-50/50"}`}>
              <span className="text-[11px] font-medium text-slate-400">{dow}</span>
              <span className="text-2xl sm:text-3xl font-bold text-slate-800 group-hover:text-indigo-700 transition-colors">{pad(d)}</span>
              {isToday && <span className="absolute top-2 right-2 text-[8px] font-bold uppercase text-indigo-600 bg-indigo-100 rounded px-1 py-0.5">Hari ini</span>}
            </button>
          );
        })}
      </div>

      <p className="text-xs text-slate-400 text-center">Data folder dipisah per tanggal. Pilih tanggal untuk masuk ke Drive {divisionName}.</p>
    </>
  );
}

type PostItem = { id: string; name: string; sub?: string; warn?: boolean; warnTitle?: string };
type ChannelPostings = { internal: string[]; fb: string[]; ecom: string[]; sosmed: string[] };
type ChannelState = { id?: string; name: string; state: string; postings?: ChannelPostings };

function workLabel(s: string): { text: string; cls: string } {
  if (s === "selesai") return { text: "Selesai dicek", cls: "text-emerald-600" };
  if (s === "dikerjakan") return { text: "Sudah dikerjakan", cls: "text-amber-600" };
  return { text: "Tidak dikerjakan", cls: "text-slate-400" };
}

function StateIcon({ state, size = 14 }: { state: string; size?: number }) {
  if (state === "selesai")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-600"><path d="M20 6L9 17l-5-5" /></svg>;
  if (state === "dikerjakan")
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-500"><path d="M5 2h14M5 22h14M7 2v5l5 5 5-5V2M7 22v-5l5-5 5 5v5" /></svg>;
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-300"><circle cx="12" cy="12" r="9" /></svg>;
}

function ChannelStatusDropdown({ channels }: { channels: ChannelState[] }) {
  const done = channels.filter((c) => c.state === "selesai").length;
  return (
    <details className="group/st inline-block">
      <summary className="list-none [&::-webkit-details-marker]:hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer select-none">
        Status ({done}/{channels.length})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="transition-transform group-open/st:rotate-180"><path d="M6 9l6 6 6-6" /></svg>
      </summary>
      <div className="mt-1.5 w-56 bg-white rounded-lg border border-slate-100 shadow-sm py-1">
        {channels.length === 0 ? (
          <div className="px-3 py-1.5 text-xs text-slate-400">Belum ada folder channel.</div>
        ) : channels.map((c, i) => {
          const l = workLabel(c.state);
          return (
            <div key={i} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="text-xs text-slate-700 truncate">{c.name}</span>
              <span title={l.text} className="flex-shrink-0 inline-flex"><StateIcon state={c.state} /></span>
            </div>
          );
        })}
      </div>
    </details>
  );
}

function RowMenu({ items, open, onToggle }: {
  items: { label: string; onClick: () => void; danger?: boolean }[];
  open: boolean;
  onToggle: (next: boolean) => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  if (items.length === 0) return null;

  const handleOpen = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const est = items.length * 40 + 12;                 // perkiraan tinggi menu
      const openUp = r.bottom + est > window.innerHeight - 8; // mepet bawah → buka ke atas
      setPos({
        top: openUp ? Math.max(8, r.top - est - 4) : r.bottom + 4,
        left: Math.max(8, r.right - 192),                 // 192 = w-48, rata kanan
      });
    }
    onToggle(true);
  };

  return (
    <>
      <button ref={btnRef} type="button" onClick={() => (open ? onToggle(false) : handleOpen())}
        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
      </button>
      {open && pos && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => onToggle(false)} />
          <div className="fixed z-50 w-48 bg-white rounded-xl border border-slate-200/80 shadow-lg py-1.5"
            style={{ top: pos.top, left: pos.left }}>
            {items.map((it, i) => (
              <button key={i}
                onClick={() => { onToggle(false); it.onClick(); }}
                className={`w-full text-left px-3.5 py-2 text-sm transition-colors ${it.danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"}`}>
                {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function PostingPopout({ channels, items, kind, label, allowAll, canEdit, onToggle, title, divisionId, campaignFolderId }: {
  channels: ChannelState[];
  items: PostItem[];
  kind: string;
  label: string;
  allowAll: boolean;
  canEdit: boolean;
  onToggle: (folderId: string, itemId: string, sent: boolean, kind: string) => void;
  title: string;
  divisionId?: string;
  campaignFolderId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [webCats, setWebCats] = useState<string[]>([]);
  const [webCatsLoading, setWebCatsLoading] = useState(false);

  const isWeb = target === "web";

  // Load kategori katalog (dari campaign root) saat Web dipilih
  useEffect(() => {
    if (!isWeb || !divisionId || !campaignFolderId) return;
    setWebCatsLoading(true);
    (async () => {
      try {
        const r = await fetch(`/api/drive/divisions/${divisionId}/folders/${campaignFolderId}/categories`, { cache: "no-store" });
        const j = await r.json();
        if (j.success) setWebCats(Array.isArray(j.categories) ? j.categories : []);
      } catch { /* abaikan */ } finally { setWebCatsLoading(false); }
    })();
  }, [isWeb, divisionId, campaignFolderId]);

  const readyAll = channels.filter((c) => c.state === "selesai" && c.id);
  const postingsOf = (c: ChannelState) => (((c.postings as any)?.[kind]) ?? []) as string[];
  // Hitung PER-AKUN (tujuan), bukan per-folder-channel.
  const total = items.length;
  const postedItemIds = new Set<string>();
  for (const c of channels) for (const id of postingsOf(c)) postedItemIds.add(id);
  const postedCount = items.filter((it) => postedItemIds.has(it.id)).length;

  // Web: folder HANYA Mentahan Bahan Posting. Target lain: semua channel ACC.
  const ready = isWeb ? readyAll.filter((c) => (c.name ?? "").toLowerCase().includes("mentahan")) : readyAll;
  const toggleCat = (slug: string) =>
    setWebCats((prev) => prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]);

  if (readyAll.length === 0) {
    return <span className="text-[11px] text-slate-300" title="Belum ada channel yang selesai di-ACC">—</span>;
  }

  const isAll = target === "__all__";
  // Web dikecualikan dari "Semua" (butuh folder + kategori khusus).
  const targets = isAll ? items.filter((i) => i.id !== "web").map((i) => i.id) : (target ? [target] : []);
  const isSent = (c: ChannelState) => targets.length > 0 && targets.every((id) => postingsOf(c).includes(id));
  const pilihan = ready.filter((c) => sel[c.id!] && !isSent(c)).length;
  const kirim = async () => {
    // Web: simpan kategori ke campaign root dulu (dibaca pas publish ke solit03)
    if (isWeb && divisionId && campaignFolderId) {
      try {
        await fetch(`/api/drive/divisions/${divisionId}/folders/${campaignFolderId}/categories`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ categories: webCats }),
        });
      } catch { /* abaikan — posting tetap jalan */ }
    }
    for (const c of ready) {
      if (!sel[c.id!]) continue;
      for (const id of targets) if (!postingsOf(c).includes(id)) onToggle(c.id!, id, true, kind);
    }
    setSel({});
  };
  const batalkan = (c: ChannelState) => {
    for (const id of targets) if (postingsOf(c).includes(id)) onToggle(c.id!, id, false, kind);
  };
  const close = () => { setOpen(false); setTarget(null); setSel({}); };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer select-none whitespace-nowrap">
        {label} ({postedCount}/{total})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={close}>
          <div className="bg-white w-full sm:max-w-2xl sm:rounded-2xl rounded-t-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">{title}</h3>
              <button onClick={close} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg" aria-label="Tutup">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 max-h-[70vh] overflow-y-auto">
              {/* 1 · Tujuan */}
              <div className="p-3 sm:p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">1 · Pilih tujuan</p>
                <div className="space-y-1">
                  {allowAll && items.length > 1 && (
                    <button type="button" onClick={() => { setTarget("__all__"); setSel({}); }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold border ${isAll ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50"}`}>
                      Semua
                    </button>
                  )}
                  {items.length === 0 ? (
                    <p className="px-2 py-2 text-xs text-slate-400">Belum ada data.</p>
                  ) : items.map((it) => {
                    const active = target === it.id;
                    const posted = postedItemIds.has(it.id); // sudah diposting ke min. 1 folder ACC
                    return (
                      <button key={it.id} type="button" onClick={() => { setTarget(it.id); setSel({}); }}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs border ${active ? "bg-indigo-600 text-white border-indigo-600" : posted ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}`}>
                        <span className="flex items-center gap-1.5 text-left min-w-0">
                          {posted && (
                            <span className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded flex-shrink-0 ${active ? "bg-white/25 text-white" : "bg-emerald-100 text-emerald-600"}`} title="Sudah diposting">
                              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                            </span>
                          )}
                          <span className="truncate min-w-0">{it.name}
                            {it.sub && <span className={`block text-[10px] truncate ${active ? "text-indigo-100" : "text-slate-400"}`}>{it.sub}</span>}
                          </span>
                        </span>
                        {it.warn && <span title={it.warnTitle ?? "Belum dirawat"} className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
              {/* 2 · Folder */}
              <div className="p-3 sm:p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">2 · Pilih folder (ACC)</p>
                {!target ? (
                  <p className="px-1 py-2 text-xs text-slate-400">Pilih tujuan dulu di kiri.</p>
                ) : ready.length === 0 ? (
                  <p className="px-1 py-2 text-xs text-slate-400">{isWeb ? "Channel Mentahan Bahan Posting belum di-ACC." : "Belum ada folder ACC."}</p>
                ) : (
                  <div className="space-y-0.5">
                    {ready.map((c) => {
                      const ok = isSent(c);
                      return (
                        <label key={c.id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-slate-50">
                          <span className="flex items-center gap-2 text-xs text-slate-700 truncate">
                            {ok ? (
                              <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-emerald-100 text-emerald-600 flex-shrink-0">
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                              </span>
                            ) : (
                              <input type="checkbox" disabled={!canEdit} checked={!!sel[c.id!]} onChange={(e) => setSel((s) => ({ ...s, [c.id!]: e.target.checked }))} className="flex-shrink-0" />
                            )}
                            <span className="truncate">{c.name}</span>
                          </span>
                          {ok && canEdit && (
                            <button type="button" onClick={(e) => { e.preventDefault(); batalkan(c); }} title="Batalkan" className="text-[10px] text-slate-300 hover:text-rose-500 flex-shrink-0">✕</button>
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
              {/* 3 · Kategori (web) + Cara kirim */}
              <div className="p-3 sm:p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">{isWeb ? "3 · Kategori & kirim" : "3 · Cara kirim"}</p>
                {!target ? (
                  <p className="px-1 py-2 text-xs text-slate-400">—</p>
                ) : canEdit ? (
                  <div className="space-y-2">
                    {isWeb && (
                      <div className="pb-2 mb-1 border-b border-slate-100">
                        <p className="text-[10px] font-semibold text-slate-500 mb-1.5">Kategori Katalog solit03</p>
                        {webCatsLoading ? (
                          <p className="text-[11px] text-slate-400">Memuat…</p>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {CATALOG_CATEGORIES.map((c) => {
                              const on = webCats.includes(c.slug);
                              return (
                                <button type="button" key={c.slug} onClick={() => toggleCat(c.slug)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition ${on ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}>
                                  {c.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    <button type="button" onClick={kirim} disabled={pilihan === 0}
                      className="w-full py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40">
                      Manual{pilihan > 0 ? ` (${pilihan})` : ""}
                    </button>
                    <button type="button" disabled title="Segera hadir"
                      className="w-full py-2 text-xs font-semibold rounded-lg bg-slate-100 text-slate-400 cursor-not-allowed">
                      Otomatis
                    </button>
                    <p className="text-[10px] text-slate-400 text-center">Otomatis — segera hadir.</p>
                  </div>
                ) : (
                  <p className="px-1 py-2 text-xs text-slate-400">Tidak punya akses edit.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function RawatPopout({ folderId, accounts, rawat, canEdit, onToggle, title }: {
  folderId: string;
  accounts: PostItem[];
  rawat: string[];
  canEdit: boolean;
  onToggle: (folderId: string, itemId: string, sent: boolean, kind: string) => void;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  if (accounts.length === 0) return <span className="text-[11px] text-slate-300" title="Belum ada akun Facebook">—</span>;
  const done = rawat.length;
  const total = accounts.length;
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-violet-200 bg-violet-50 text-xs font-medium text-violet-700 hover:bg-violet-100 cursor-pointer select-none whitespace-nowrap">
        Rawat ({done}/{total})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={close}>
          <div className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">{title}</h3>
              <button onClick={close} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg" aria-label="Tutup">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
            </div>
            <div className="p-3 sm:p-4 max-h-[70vh] overflow-y-auto">
              <p className="text-[11px] text-slate-500 mb-2">Klik <b>Manual</b> untuk menandai akun sudah dirawat.</p>
              <div className="space-y-1">
                {accounts.map((a) => {
                  const ok = rawat.includes(a.id);
                  return (
                    <div key={a.id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50">
                      <span className="text-xs text-slate-700 truncate min-w-0">{a.name}
                        {a.sub && <span className="block text-[10px] text-slate-400 truncate">{a.sub}</span>}
                      </span>
                      {ok ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 font-medium flex-shrink-0">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                          Dirawat
                          {canEdit && <button onClick={() => onToggle(folderId, a.id, false, "rawat")} title="Batalkan" className="ml-1 text-slate-300 hover:text-rose-500">✕</button>}
                        </span>
                      ) : canEdit ? (
                        <button onClick={() => onToggle(folderId, a.id, true, "rawat")} className="px-2.5 py-1 text-[10px] font-semibold rounded bg-violet-600 text-white hover:bg-violet-700 flex-shrink-0">Manual</button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Belum</span>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-400 mt-2 pt-2 border-t border-slate-100">Otomatis — segera hadir.</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function PostingInternalUnified({ folders, groups, canEdit, onToggle }: {
  folders: DriveFolder[];
  groups: { id: string; name: string }[];
  canEdit: boolean;
  onToggle: (folderId: string, itemId: string, sent: boolean, kind: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selFolders, setSelFolders] = useState<Record<string, boolean>>({});
  const [selGroups, setSelGroups] = useState<Record<string, boolean>>({});

  // Kumpulin semua channel folder yang SELESAI (ACC) dari semua campaign → label "channel - campaign"
  const targets: { channelId: string; label: string; posted: string[] }[] = [];
  // Channel yang masuk Posting Internal: Story WhatsApp + Mentahan Bahan Posting + E-Commerce
  const isInternalChannel = (name: string) => {
    const n = (name ?? "").trim().toLowerCase();
    // "whatsapp" sengaja DIPERTAHANKAN supaya folder campaign LAMA (yang channel-nya
    // terlanjur bernama "Story WhatsApp" di DB) tetap kebaca di Posting Internal.
    return n.includes("whatsapp") || n.includes("mentahan") || n.includes("story toko") || n.includes("commerce");
  };
  for (const f of folders) {
    const chs = (f as DriveFolder & { channels?: ChannelState[] | null }).channels;
    if (!Array.isArray(chs)) continue;
    for (const c of chs) {
      if (c.state === "selesai" && c.id && isInternalChannel(c.name)) {
        targets.push({ channelId: c.id, label: `${c.name} - ${f.name}`, posted: ((c.postings as any)?.internal ?? []) as string[] });
      }
    }
  }
  const totalFolders = targets.length;
  const postedFolders = targets.filter((t) => t.posted.length > 0).length;

  const chosenFolders = targets.filter((t) => selFolders[t.channelId]);
  const chosenGroups = groups.filter((g) => selGroups[g.id]);
  const toSend = chosenFolders.reduce((n, t) => n + chosenGroups.filter((g) => !t.posted.includes(g.id)).length, 0);
  const toCancel = chosenFolders.reduce((n, t) => n + chosenGroups.filter((g) => t.posted.includes(g.id)).length, 0);

  const kirim = () => {
    for (const t of chosenFolders) for (const g of chosenGroups) if (!t.posted.includes(g.id)) onToggle(t.channelId, g.id, true, "internal");
    setSelFolders({}); setSelGroups({});
  };
  const batalkan = () => {
    for (const t of chosenFolders) for (const g of chosenGroups) if (t.posted.includes(g.id)) onToggle(t.channelId, g.id, false, "internal");
    setSelFolders({}); setSelGroups({});
  };
  const close = () => { setOpen(false); setSelFolders({}); setSelGroups({}); };
  const allGroupsChosen = groups.length > 0 && groups.every((g) => selGroups[g.id]);
  const toggleAllGroups = () => {
    if (allGroupsChosen) { setSelGroups({}); return; }
    const m: Record<string, boolean> = {}; for (const g of groups) m[g.id] = true; setSelGroups(m);
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer select-none whitespace-nowrap">
        Posting Internal ({postedFolders}/{totalFolders})
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={close}>
          <div className="bg-white w-full sm:max-w-2xl sm:rounded-2xl rounded-t-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">Posting Internal</h3>
              <button onClick={close} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg" aria-label="Tutup">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
            </div>
            {targets.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">Belum ada folder channel yang <b>Selesai dicek</b> (ACC) di campaign mana pun.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 max-h-[70vh] overflow-y-auto">
                {/* 1 · Folder */}
                <div className="p-3 sm:p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">1 · Pilih folder (ACC)</p>
                  <div className="space-y-0.5 max-h-72 overflow-y-auto">
                    {targets.map((t) => (
                      <label key={t.channelId} className="flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-slate-50 text-xs text-slate-700">
                        <input type="checkbox" disabled={!canEdit} checked={!!selFolders[t.channelId]} onChange={(e) => setSelFolders((s) => ({ ...s, [t.channelId]: e.target.checked }))} className="flex-shrink-0" />
                        <span className="truncate">{t.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
                {/* 2 · Grup tujuan */}
                <div className="p-3 sm:p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">2 · Pilih grup tujuan</p>
                  {groups.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-slate-400">Belum ada grup. Kelola lewat tombol "Posting Internal" di atas.</p>
                  ) : (
                    <div className="space-y-0.5 max-h-72 overflow-y-auto">
                      <button type="button" onClick={toggleAllGroups} className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 hover:bg-indigo-50 border-b border-slate-100 mb-1">
                        {allGroupsChosen ? "Hapus semua" : "Pilih semua"}
                      </button>
                      {groups.map((g) => {
                        // Folder (ACC) yang lagi dicentang di kolom 1
                        const chosen = targets.filter((t) => selFolders[t.channelId]);
                        const postedIn = chosen.filter((t) => t.posted.includes(g.id));
                        const fullyPosted = chosen.length > 0 && postedIn.length === chosen.length;
                        if (fullyPosted) {
                          // Sudah terkirim → ceklis + tombol X buat batalin
                          return (
                            <div key={g.id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs text-slate-700">
                              <span className="flex items-center gap-2 min-w-0">
                                <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-emerald-100 text-emerald-600 flex-shrink-0">
                                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                                </span>
                                <span className="truncate">{g.name}</span>
                              </span>
                              {canEdit && (
                                <button type="button" title="Batalkan"
                                  onClick={() => {
                                    for (const t of chosen) if (t.posted.includes(g.id)) onToggle(t.channelId, g.id, false, "internal");
                                    setSelGroups((s) => ({ ...s, [g.id]: false }));
                                  }}
                                  className="text-slate-300 hover:text-rose-500 flex-shrink-0 text-sm leading-none">✕</button>
                              )}
                            </div>
                          );
                        }
                        return (
                          <label key={g.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-slate-50 text-xs text-slate-700">
                            <input type="checkbox" disabled={!canEdit} checked={!!selGroups[g.id]} onChange={(e) => setSelGroups((s) => ({ ...s, [g.id]: e.target.checked }))} className="flex-shrink-0" />
                            <span className="truncate">{g.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
                {/* 3 · Kirim */}
                <div className="p-3 sm:p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">3 · Cara kirim</p>
                  {canEdit ? (
                    <div className="space-y-2">
                      <button type="button" onClick={kirim} disabled={toSend === 0}
                        className="w-full py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40">
                        Kirim manual{toSend > 0 ? ` (${toSend})` : ""}
                      </button>
                      {toCancel > 0 && (
                        <button type="button" onClick={batalkan}
                          className="w-full py-2 text-xs font-semibold rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50">
                          Batalkan ({toCancel})
                        </button>
                      )}
                      <button type="button" disabled title="Segera hadir" className="w-full py-2 text-xs font-semibold rounded-lg bg-slate-100 text-slate-400 cursor-not-allowed">Otomatis</button>
                      <p className="text-[10px] text-slate-400 text-center">Pilih folder + grup (boleh banyak), lalu Kirim.</p>
                    </div>
                  ) : (
                    <p className="px-1 py-2 text-xs text-slate-400">Tidak punya akses edit.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function PostingGroupsModal({ divisionId, groups, canManage, onClose, onChanged }: {
  divisionId: string;
  groups: { id: string; name: string }[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/posting-groups`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n }),
      });
      const j = await r.json();
      if (j.success) { setName(""); onChanged(); } else toast.error(j.message ?? "Gagal");
    } finally { setBusy(false); }
  };
  const saveEdit = async (id: string) => {
    const n = editName.trim();
    if (!n) return;
    const r = await fetch(`/api/drive/divisions/${divisionId}/posting-groups/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n }),
    });
    const j = await r.json();
    if (j.success) { setEditId(null); onChanged(); } else toast.error(j.message ?? "Gagal");
  };
  const del = async (id: string, nm: string) => {
    if (!confirm(`Hapus grup "${nm}"? Semua catatan posting ke grup ini ikut terhapus.`)) return;
    const r = await fetch(`/api/drive/divisions/${divisionId}/posting-groups/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) onChanged(); else toast.error(j.message ?? "Gagal");
  };

  return (
    <ModalShell title="Posting Internal — Kelola Grup" onClose={onClose}>
      <div className="space-y-4">
        {canManage && (
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") create(); }}
              placeholder="Nama grup baru…" maxLength={60}
              className="flex-1 px-3 py-2 border border-slate-200 rounded-lg outline-none text-sm focus:ring-2 focus:ring-indigo-500/20" />
            <button onClick={create} disabled={busy} className="px-3 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50">Tambah</button>
          </div>
        )}
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Daftar Grup ({groups.length})</p>
          {groups.length === 0 ? (
            <p className="text-xs text-slate-400">Belum ada grup.</p>
          ) : (
            <ul className="space-y-1.5">
              {groups.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-2 bg-slate-50 rounded-lg px-3 py-2">
                  {editId === g.id ? (
                    <>
                      <input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveEdit(g.id); }}
                        maxLength={60} className="flex-1 px-2 py-1 border border-slate-200 rounded text-sm outline-none" />
                      <button onClick={() => saveEdit(g.id)} className="text-xs font-semibold text-indigo-600 hover:underline">Simpan</button>
                      <button onClick={() => setEditId(null)} className="text-xs text-slate-400 hover:underline">Batal</button>
                    </>
                  ) : (
                    <>
                      <span className="text-sm text-slate-700 truncate">{g.name}</span>
                      {canManage && (
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <button onClick={() => { setEditId(g.id); setEditName(g.name); }} className="text-xs text-slate-500 hover:text-indigo-600">Edit</button>
                          <button onClick={() => del(g.id, g.name)} className="text-xs text-rose-600 hover:underline">Hapus</button>
                        </div>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

function ColInfo({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="Cara pakai kolom posting" className="text-slate-400 hover:text-indigo-600 flex-shrink-0">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
    </button>
  );
}

function DivisionTable({ folders, files, loading, canEdit, canManage, groups, fbAccounts, ecomAccounts, threadsAccounts, showPosting, divisionId, webAccount, onOpenFolder, onOpenFile, onInfo, onColumnInfo, onToggleChecklist, onTogglePosting, onAcc, onDeleteFile, onRenameFolder, onDeleteFolder, onLinkFolder, onOpenLaptop, onDownloadPhotos }: {
  folders: DriveFolder[];
  files: DriveFile[];
  loading: boolean;
  canEdit: boolean;
  canManage: boolean;
  groups: { id: string; name: string }[];
  fbAccounts: { id: string; name: string; brand: string | null }[];
  ecomAccounts: { id: string; name: string; brand: string | null }[];
  threadsAccounts: { id: string; name: string; brand: string | null }[];
  showPosting: boolean;
  divisionId: string;
  webAccount: DriveAwarenessAccount | null;
  onOpenFolder: (f: DriveFolder) => void;
  onOpenFile: (f: DriveFile) => void;
  onInfo: (f: DriveFolder) => void;
  onColumnInfo: (kind: string, label: string) => void;
  onToggleChecklist: (f: DriveFolder, done: boolean) => void;
  onTogglePosting: (folderId: string, group: string, sent: boolean, kind: string) => void;
  onAcc: (id: string, approve: boolean) => void;
  onDeleteFile: (f: DriveFile) => void;
  onRenameFolder: (f: DriveFolder) => void;
  onDeleteFolder: (f: DriveFolder) => void;
  onLinkFolder: (f: DriveFolder) => void;
  onOpenLaptop: (f: DriveFolder) => void;
  onDownloadPhotos: (files: DriveFile[]) => void;
}) {
  const [openRowMenu, setOpenRowMenu] = useState<string | null>(null);
  const [selectedPhotos, setSelectedPhotos] = useState<Record<string, boolean>>({});
  if (loading) return <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-sm text-slate-500">Memuat…</div>;
  if (folders.length === 0 && files.length === 0) return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-10 sm:p-14 text-center">
      <p className="text-sm text-slate-600 font-medium">Masih kosong</p>
      {canEdit && <p className="text-xs text-slate-400 mt-1">Buat folder, atau tarik / upload file ke sini.</p>}
    </div>
  );
  const campaignFolders = folders.filter((cf) => Array.isArray((cf as DriveFolder & { channels?: ChannelState[] | null }).channels));
  const campaignCount = campaignFolders.length;
  const firstCampaignId = campaignFolders[0]?.id;
  const photoFiles = files.filter((f) => f.kind !== "note" && (f.mime_type ?? "").startsWith("image/"));
  const selectedPhotoCount = photoFiles.filter((f) => selectedPhotos[f.id]).length;
  return (
    <>
      {photoFiles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input type="checkbox"
              checked={selectedPhotoCount === photoFiles.length && photoFiles.length > 0}
              onChange={(e) => {
                setSelectedPhotos((prev) => {
                  const next = { ...prev };
                  for (const f of photoFiles) next[f.id] = e.target.checked;
                  return next;
                });
              }} />
            Pilih semua foto ({selectedPhotoCount}/{photoFiles.length})
          </label>
          <button type="button" disabled={selectedPhotoCount === 0}
            onClick={() => onDownloadPhotos(photoFiles.filter((f) => selectedPhotos[f.id]))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
            Unduh foto ({selectedPhotoCount})
          </button>
        </div>
      )}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
        <table className="w-full min-w-[1120px] text-sm border-collapse [&_th]:border-r [&_th]:border-slate-100 [&_td]:border-r [&_td]:border-slate-100 [&_tr>*:last-child]:border-r-0">        <thead>
          <tr className="bg-slate-50/80 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500 border-b-2 border-slate-200/70">
            <th className="px-4 py-3 whitespace-nowrap rounded-tl-2xl">Tanggal</th>
            <th className="px-4 py-3">Nama Folder</th>
            <th className="px-4 py-3 text-center w-14">Info</th>
            <th className="px-4 py-3">Status</th>
            {showPosting && (<>
              <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting Internal <ColInfo onClick={() => onColumnInfo("internal", "Posting Internal")} /></span></th>
              <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Rawat Akun <ColInfo onClick={() => onColumnInfo("rawat", "Rawat Akun")} /></span></th>
              <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting FB <ColInfo onClick={() => onColumnInfo("fb", "Posting FB")} /></span></th>
              <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting Ecommerce <ColInfo onClick={() => onColumnInfo("ecom", "Posting Ecommerce")} /></span></th>
              <th className="px-4 py-3 whitespace-nowrap"><span className="inline-flex items-center gap-1">Posting Sosmed <ColInfo onClick={() => onColumnInfo("sosmed", "Posting Sosmed")} /></span></th>
            </>)}
            <th className="px-4 py-3 text-right rounded-tr-2xl">Aksi</th>
          </tr>
        </thead>
          <tbody className="divide-y divide-slate-100">
            {folders.map((f) => {
              const row = f as DriveFolder & { channels?: ChannelState[] | null; checklist_done?: boolean; state?: string; postings?: string[] };
              const isCampaign = Array.isArray(row.channels);
              const st = row.state ?? "belum";
              const l = workLabel(st);
              const chs = row.channels ?? [];
              const selesai = chs.length > 0 && chs.every((c) => c.state === "selesai");
              const rawat = ((row as any).rawat ?? []) as string[];
              const fbItems: PostItem[] = fbAccounts.map((a) => ({ id: a.id, name: a.name, sub: a.brand ?? undefined }));
              const fbItemsWarn: PostItem[] = fbAccounts.map((a) => ({ id: a.id, name: a.name, sub: a.brand ?? undefined, warn: !rawat.includes(a.id), warnTitle: "Akun ini belum di Rawat Akun" }));
              const ecomItems: PostItem[] = ecomAccounts.map((a) => ({ id: a.id, name: a.name }));
              const sosmedItems: PostItem[] = [
                ...threadsAccounts.map((a) => ({ id: a.id, name: a.name })),
                { id: "x", name: "X" },
                { id: "web", name: webAccount ? `web - ${webAccount.name}` : "Web" },
              ];
              return (
                <tr key={`f-${f.id}`} className="even:bg-slate-50/50 hover:bg-slate-50/60 transition-colors align-middle">
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtTanggal(f.created_at)}</td>
                  <td className="px-4 py-3 min-w-[300px]">
                    <button onClick={() => onOpenFolder(f)} className="text-left group/row block w-full">
                      <span className="flex items-center gap-2 font-semibold text-slate-800 group-hover/row:text-violet-700 transition-colors">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                        <span>{f.name}</span>
                      </span>
                      {f.linked_laptop_label && (
                        <span className="block text-[11px] text-slate-400 mt-0.5 pl-6 break-words">Sumber Stok : {f.linked_laptop_label}</span>
                      )}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button onClick={() => onInfo(f)} title="Info / video" className="p-1 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    {isCampaign ? (
                      <ChannelStatusDropdown channels={chs} />
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${l.cls}`}>
                        <StateIcon state={st} />
                        {l.text}
                      </span>
                    )}
                  </td>
                  {showPosting && (<>
                    {isCampaign ? (
                      f.id === firstCampaignId ? (
                        <td rowSpan={campaignCount} className="px-4 py-3 align-middle text-center border-l-2 border-indigo-300 bg-indigo-50/20">
                          <PostingInternalUnified folders={folders} groups={groups} canEdit={canEdit} onToggle={onTogglePosting} />
                        </td>
                      ) : null
                    ) : (
                      <td className="px-4 py-3"><span className="text-[11px] text-slate-300">—</span></td>
                    )}
                    <td className="px-4 py-3">
                      {isCampaign ? (
                        <RawatPopout folderId={f.id} accounts={fbItems} rawat={rawat} canEdit={canEdit} onToggle={onTogglePosting} title={`Rawat Akun — ${f.name}`} />
                      ) : (<span className="text-[11px] text-slate-300">—</span>)}
                    </td>
                    <td className="px-4 py-3">
                      {isCampaign ? (
                        <PostingPopout channels={chs} items={fbItemsWarn} kind="fb" label="Posting" allowAll={false} canEdit={canEdit} onToggle={onTogglePosting} title={`Posting FB — ${f.name}`} />
                      ) : (<span className="text-[11px] text-slate-300">—</span>)}
                    </td>
                    <td className="px-4 py-3">
                      {isCampaign ? (
                        <PostingPopout channels={chs} items={ecomItems} kind="ecom" label="Posting" allowAll={false} canEdit={canEdit} onToggle={onTogglePosting} title={`Posting Ecommerce — ${f.name}`} />
                      ) : (<span className="text-[11px] text-slate-300">—</span>)}
                    </td>
                    <td className="px-4 py-3">
                      {isCampaign ? (
                        <PostingPopout channels={chs} items={sosmedItems} kind="sosmed" label="Posting" allowAll canEdit={canEdit} onToggle={onTogglePosting} title={`Posting Sosmed — ${f.name}`} divisionId={divisionId} campaignFolderId={f.id} />
                      ) : (<span className="text-[11px] text-slate-300">—</span>)}
                    </td>
                  </>)}
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {!isCampaign && canEdit && (
                        <label className={`inline-flex items-center gap-1 text-[11px] select-none ${st === "belum" ? "text-slate-300 cursor-not-allowed" : "text-slate-500 cursor-pointer"}`} title={st === "belum" ? "Belum ada isi — belum bisa ditandai selesai" : "Tandai selesai (ACC)"}>
                          <input type="checkbox" disabled={st === "belum"} checked={!!row.checklist_done} onChange={(e) => onToggleChecklist(f, e.target.checked)} />
                          Selesai
                        </label>
                      )}
                      <RowMenu
                        open={openRowMenu === f.id}
                        onToggle={(next) => setOpenRowMenu(next ? f.id : null)}
                        items={[
                          ...(isCampaign && canEdit ? [{ label: f.linked_laptop_id ? "Ubah Barang Terhubung" : "Hubungkan ke Barang", onClick: () => onLinkFolder(f) }] : []),
                          ...(canEdit ? [
                            { label: "Ganti nama", onClick: () => onRenameFolder(f) },
                            { label: "Hapus", danger: true, onClick: () => onDeleteFolder(f) },
                          ] : []),
                        ]} />
                    </div>
                  </td>
                </tr>
              );
            })}
            {files.map((f) => {
              const af = f as DriveFile & { approval_status?: string | null; approved_by_name?: string | null };
              const isNote = f.kind === "note";
              const isPhoto = !isNote && (f.mime_type ?? "").startsWith("image/");
              const approved = af.approval_status === "approved";
              return (
                <tr key={`x-${f.id}`} className="even:bg-slate-50/50 hover:bg-slate-50/60 transition-colors align-middle">
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtTanggal(f.created_at)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {isPhoto && (
                        <input type="checkbox" className="flex-shrink-0" title="Pilih foto"
                          checked={!!selectedPhotos[f.id]}
                          onChange={(e) => setSelectedPhotos((s) => ({ ...s, [f.id]: e.target.checked }))} />
                      )}
                      <button onClick={() => onOpenFile(f)} className="flex items-center gap-2 text-left font-medium text-slate-800 hover:text-indigo-700 transition-colors">
                        <span className="flex-shrink-0">
                          {isNote ? (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
                          ) : <FileIcon mime={f.mime_type} />}
                        </span>
                        <span className="truncate">{f.name}</span>
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center text-slate-300">—</td>
                  <td className="px-4 py-3">
                    {isNote ? (
                      <span className="text-xs text-slate-400">Catatan</span>
                    ) : approved ? (
                      <span title={`Sudah di ACC oleh ${af.approved_by_name ?? "-"}`} className="inline-flex items-center gap-1 text-[11px] text-emerald-600 font-medium">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                        ACC: {af.approved_by_name ?? "-"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 font-medium">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 2h14M5 22h14M7 2v5l5 5 5-5V2M7 22v-5l5-5 5 5v5" /></svg>
                        Pending
                      </span>
                    )}
                  </td>
                  {showPosting && (<>
                    <td className="px-4 py-3 text-[11px] text-slate-300">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300">—</td>
                    <td className="px-4 py-3 text-[11px] text-slate-300">—</td>
                  </>)}
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      {canEdit && (
                        <button onClick={() => onDeleteFile(f)} title="Hapus" className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></svg>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Preview file di dalam POS (foto / video / PDF) — tanpa pindah ke tab Supabase ──
function FilePreviewModal({ name, url, mime, onDownload, onClose }: {
  name: string; url: string; mime: string | null; onDownload: () => void; onClose: () => void;
}) {
  const m = (mime ?? "").toLowerCase();
  const isImage = m.startsWith("image/");
  const isVideo = m.startsWith("video/");
  const isPdf = m === "application/pdf";
  const [failed, setFailed] = useState(false);

  // Tutup pakai tombol Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col" onClick={onClose}>
      {/* Header: nama file + Unduh + Tutup */}
      <div onClick={stop} className="flex items-center gap-2 px-3 sm:px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 text-white">
        <p className="flex-1 min-w-0 text-sm font-semibold truncate">{name}</p>
        <button type="button" onClick={onDownload} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-medium transition">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
          Unduh
        </button>
        <button type="button" onClick={onClose} aria-label="Tutup" className="p-2 rounded-lg hover:bg-white/10 transition">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        </button>
      </div>

      {/* Isi preview */}
      <div className="flex-1 min-h-0 flex items-center justify-center px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
        {failed || !(isImage || isVideo || isPdf) ? (
          <div onClick={stop} className="text-center text-white/80 text-sm space-y-3">
            <p>File ini tidak bisa ditampilkan di browser.</p>
            <button type="button" onClick={onDownload} className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700">Unduh file</button>
          </div>
        ) : isImage ? (
          <img src={url} alt={name} onClick={stop} onError={() => setFailed(true)}
            className="max-w-full max-h-full object-contain rounded-lg select-none" />
        ) : isVideo ? (
          <video src={url} controls autoPlay playsInline onClick={stop} onError={() => setFailed(true)}
            className="max-w-full max-h-full rounded-lg bg-black" />
        ) : (
          <iframe src={url} title={name} className="w-full h-full max-w-5xl bg-white rounded-lg" />
        )}
      </div>
    </div>
  );
}

// ── Dropdown menu per item ────────────────────────────────────────────────────
function ItemMenu({ open, onToggle, items }: {
  open: boolean; onToggle: () => void;
  items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  return (
    <>
      <button onClick={onToggle} className="absolute top-2 right-2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition" aria-label="Menu">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={onToggle} />
          <div className="absolute top-9 right-2 z-20 w-48 bg-white rounded-xl shadow-xl shadow-slate-200/50 border border-slate-200/80 py-1.5 overflow-hidden backdrop-blur-sm">
            {items.map((it, i) => (
              <button
                key={i}
                onClick={() => { onToggle(); it.onClick(); }}
                className={`w-full text-left px-3.5 py-2 text-sm transition-colors ${it.danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"}`}
              >
                {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// ── Modal shell ───────────────────────────────────────────────────────────────
function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg" aria-label="Tutup">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5">{children}</div>
      </div>
    </div>
  );
}

// ── Prompt (New Folder / Rename) ──────────────────────────────────────────────
function PromptModal({ title, label, value, onSubmit, onClose }: {
  title: string; label: string; value: string; onSubmit: (v: string) => void; onClose: () => void;
}) {
  const [v, setV] = useState(value);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (v.trim().length < 1) { toast.error("Tidak boleh kosong"); return; }
    onSubmit(v.trim()); onClose();
  };
  return (
    <ModalShell title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">{label}</label>
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} maxLength={120}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="submit" className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm">Simpan</button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── PIN (set / verify) ────────────────────────────────────────────────────────
function PinModal({ folderId, mode, name, onClose, onDone }: {
  folderId: string; mode: "set" | "verify"; name: string; onClose: () => void; onDone: () => void;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(pin)) { toast.error("PIN 4–8 digit angka"); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/folders/${folderId}/pin`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, pin }),
      });
      const j = await r.json();
      if (j.success) { toast.success(mode === "set" ? "Folder dikunci" : "Terbuka"); onDone(); }
      else toast.error(j.message ?? "Gagal");
    } finally { setBusy(false); }
  };
  return (
    <ModalShell title={mode === "set" ? `Kunci "${name}"` : `PIN untuk "${name}"`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">PIN (4–8 digit)</label>
          <input autoFocus type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, ""))} maxLength={8}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-lg tracking-[0.3em] text-center" />
          {mode === "set" && <p className="text-[11px] text-slate-400 mt-1.5">Mengunci folder akan otomatis mematikan status Publik.</p>}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="submit" disabled={busy} className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : (mode === "set" ? "Kunci" : "Buka")}</button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── Share (tambah orang + salin link) ─────────────────────────────────────────
function ShareModal({ item, onClose }: { item: { type: "folder" | "file"; id: string; name: string }; onClose: () => void }) {
  const [shares, setShares] = useState<{ id: string; shared_with_user_id: string; permission: string; user_name: string }[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string }[]>([]);
  const [perm, setPerm] = useState<"view" | "edit">("view");

  const loadShares = useCallback(async () => {
    const r = await fetch(`/api/drive/shares?resourceType=${item.type}&resourceId=${item.id}`, { cache: "no-store" });
    const j = await r.json();
    if (j.success) setShares(j.shares ?? []);
  }, [item]);
  useEffect(() => { loadShares(); }, [loadShares]);

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!q.trim()) { setResults([]); return; }
      const r = await fetch(`/api/drive/users?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setResults(j.users ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const addPerson = async (userId: string) => {
    const r = await fetch("/api/drive/shares", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType: item.type, resourceId: item.id, userId, permission: perm }),
    });
    const j = await r.json();
    if (j.success) { toast.success("Ditambahkan"); setQ(""); setResults([]); loadShares(); } else toast.error(j.message ?? "Gagal");
  };
  const removeShare = async (id: string) => {
    const r = await fetch(`/api/drive/shares/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) loadShares(); else toast.error(j.message ?? "Gagal");
  };
  const copyLink = async () => {
    const r = await fetch("/api/drive/share-links", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resourceType: item.type, resourceId: item.id, permission: perm }),
    });
    const j = await r.json();
    if (!j.success) { toast.error(j.message ?? "Gagal"); return; }
    const url = `${window.location.origin}${j.path}`;
    try { await navigator.clipboard.writeText(url); toast.success("Link disalin"); } catch { toast.success("Link: " + url); }
  };

  return (
    <ModalShell title={`Bagikan "${item.name}"`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <select value={perm} onChange={(e) => setPerm(e.target.value as "view" | "edit")} className="px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none">
            <option value="view">Boleh lihat</option>
            <option value="edit">Boleh edit</option>
          </select>
          <button onClick={copyLink} className="flex-1 px-3 py-2 text-sm font-semibold bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200">Salin link</button>
        </div>

        <div className="relative">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama karyawan…"
            className="w-full px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
          {results.length > 0 && (
            <div className="absolute z-10 mt-1 w-full bg-white border border-slate-100 rounded-lg shadow-lg max-h-48 overflow-auto">
              {results.map((u) => (
                <button key={u.id} onClick={() => addPerson(u.id)} className="w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 text-slate-700">{u.name}</button>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Punya akses ({shares.length})</p>
          {shares.length === 0 ? (
            <p className="text-xs text-slate-400">Belum dibagikan ke siapa pun.</p>
          ) : (
            <ul className="space-y-1.5">
              {shares.map((s) => (
                <li key={s.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2">
                  <span className="text-sm text-slate-700">{s.user_name} <span className="text-[10px] uppercase font-semibold text-slate-400 ml-1">{s.permission}</span></span>
                  <button onClick={() => removeShare(s.id)} className="text-xs text-rose-600 hover:underline">Hapus</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

// ── Atur Kuota (admin) ────────────────────────────────────────────────────────
function QuotaModal({ userId, name, currentGb, onClose, onSaved }: {
  userId: string; name: string; currentGb: number; onClose: () => void; onSaved: () => void;
}) {
  const [gb, setGb] = useState(String(currentGb || 10));
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(gb);
    if (!Number.isFinite(n) || n <= 0 || n > 1024) { toast.error("Maks GB 1–1024"); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/quota/${userId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ maxGb: n }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Kuota diperbarui"); onSaved(); } else toast.error(j.message ?? "Gagal");
    } finally { setBusy(false); }
  };
  return (
    <ModalShell title={`Kuota — ${name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Maksimal (GB)</label>
          <input autoFocus type="number" min={1} max={1024} value={gb} onChange={(e) => setGb(e.target.value)}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="submit" disabled={busy} className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── Info Divisi/Folder: popup video YouTube (embed) + edit link (canManage) ───
function InfoYoutubeModal({ title, url, note, canManage, onSave, onClose }: {
  title: string; url: string | null; note: string | null; canManage: boolean;
  onSave: (d: { url: string | null; note: string | null }) => Promise<void>; onClose: () => void;
}) {
  const [val, setVal] = useState(url ?? "");
  const [noteVal, setNoteVal] = useState(note ?? "");
  const [busy, setBusy] = useState(false);
  const embed = youtubeEmbedUrl(url);
  const save = async () => {
    setBusy(true);
    try { await onSave({ url: val.trim() ? val.trim() : null, note: noteVal.trim() ? noteVal : null }); onClose(); }
    catch { } finally { setBusy(false); }
  };
  return (
    <ModalShell title={title} onClose={onClose}>
      <div className="space-y-4">
        {embed ? (
          <div className="relative w-full rounded-xl overflow-hidden bg-black" style={{ paddingTop: "56.25%" }}>
            <iframe src={embed} title="YouTube" className="absolute inset-0 w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
          </div>
        ) : (
          <p className="text-sm text-slate-400 text-center py-4">
            {url ? "Link bukan URL YouTube yang valid." : "Belum ada video info."}
          </p>
        )}

        {canManage ? (
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Catatan / Info</label>
            <textarea value={noteVal} onChange={(e) => setNoteVal(e.target.value)} rows={4}
              placeholder="Tulis info atau catatan tambahan di sini…"
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm resize-y" />
          </div>
        ) : note ? (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Catatan / Info</p>
            <p className="text-sm text-slate-700 whitespace-pre-wrap bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">{note}</p>
          </div>
        ) : null}

        {canManage && (
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Link YouTube <span className="text-slate-400 normal-case font-normal">(opsional)</span></label>
            <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="https://youtube.com/watch?v=…"
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
            <button type="button" onClick={save} disabled={busy} className="w-full py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}

// ── Atur Akses Divisi (Kepala Divisi/Admin: "kasih akses siapa saja") ─────────
function DivisionAccessModal({ division, onClose }: {
  division: { id: string; name: string }; onClose: () => void;
}) {
  const [members, setMembers] = useState<{ id: string; user_id: string; user_name: string; permission: string }[]>([]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; role?: string }[]>([]);
  const [perm, setPerm] = useState<"view" | "edit">("view");

  const loadMembers = useCallback(async () => {
    const r = await fetch(`/api/drive/divisions/${division.id}/access`, { cache: "no-store" });
    const j = await r.json();
    if (j.success) setMembers(j.members ?? []);
  }, [division.id]);
  useEffect(() => { loadMembers(); }, [loadMembers]);

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!q.trim()) { setResults([]); return; }
      // includePkl=1 → bisa cari PKL (mis. PKL Marketing). Bisa cari by nama ATAU role.
      const r = await fetch(`/api/drive/users?q=${encodeURIComponent(q.trim())}&includePkl=1`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setResults(j.users ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const grant = async (userId: string, permission: "view" | "edit") => {
    const r = await fetch(`/api/drive/divisions/${division.id}/access`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, permission }),
    });
    const j = await r.json();
    return !!j.success;
  };
  const addPerson = async (userId: string) => {
    if (await grant(userId, perm)) { toast.success("Ditambahkan"); setQ(""); setResults([]); loadMembers(); }
    else toast.error("Gagal menambah akses");
  };
  const addAll = async () => {
    if (results.length === 0) return;
    let ok = 0;
    for (const u of results) if (await grant(u.id, perm)) ok++;
    toast.success(`${ok} akun ditambahkan`);
    setQ(""); setResults([]); loadMembers();
  };
  const changePerm = async (userId: string, next: "view" | "edit") => {
    if (await grant(userId, next)) loadMembers();
    else toast.error("Gagal ubah akses");
  };
  const removePerson = async (userId: string) => {
    const r = await fetch(`/api/drive/divisions/${division.id}/access/${userId}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) loadMembers(); else toast.error(j.message ?? "Gagal");
  };

  return (
    <ModalShell title={`Atur Akses — Drive ${division.name}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <select value={perm} onChange={(e) => setPerm(e.target.value as "view" | "edit")} className="px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none">
            <option value="view">Boleh lihat</option>
            <option value="edit">Boleh edit</option>
          </select>
          <div className="relative flex-1">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / role (mis. pkl marketing)…"
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
            {results.length > 0 && (
              <div className="absolute z-10 mt-1 w-full bg-white border border-slate-100 rounded-lg shadow-lg max-h-56 overflow-auto">
                <button type="button" onClick={addAll}
                  className="w-full text-left px-3 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50/60 hover:bg-indigo-100 border-b border-slate-100 sticky top-0">
                  + Tambah semua ({results.length}) sebagai {perm === "edit" ? "Edit" : "Lihat"}
                </button>
                {results.map((u) => (
                  <button key={u.id} type="button" onClick={() => addPerson(u.id)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 text-slate-700 flex items-center justify-between gap-2">
                    <span className="truncate">{u.name}</span>
                    {u.role && <span className="text-[9px] uppercase font-bold text-slate-400 flex-shrink-0">{u.role.replace(/_/g, " ")}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Punya akses ({members.length})</p>
          {members.length === 0 ? (
            <p className="text-xs text-slate-400">Belum ada yang diberi akses. Kepala divisi &amp; admin otomatis bisa akses.</p>
          ) : (
            <ul className="space-y-1.5">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2 gap-2">
                  <span className="text-sm text-slate-700 truncate min-w-0">{m.user_name}
                    <span className="text-[10px] uppercase font-semibold text-slate-400 ml-1">{m.permission}</span>
                  </span>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      onClick={() => changePerm(m.user_id, m.permission === "edit" ? "view" : "edit")}
                      title={m.permission === "edit" ? "Jadikan Boleh lihat" : "Jadikan Boleh edit"}
                      className="text-xs font-semibold text-indigo-600 hover:underline">
                      {m.permission === "edit" ? "Jadikan Lihat" : "Jadikan Edit"}
                    </button>
                    <button onClick={() => removePerson(m.user_id)} className="text-xs text-rose-600 hover:underline">Hapus</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

// ── Note (catatan teks / caption) — buat, edit, salin ─────────────────────────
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
    <ModalShell title={mode === "create" ? "Catatan Baru" : (canEdit ? "Edit Catatan" : nm)} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Judul</label>
          <input value={nm} onChange={(e) => setNm(e.target.value)} readOnly={!canEdit} maxLength={120}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm read-only:bg-slate-50" />
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Isi (caption)</label>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} readOnly={!canEdit} rows={8}
            placeholder="Tulis caption di sini…"
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm resize-y read-only:bg-slate-50" />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={copy} className="py-2.5 px-3 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Salin</button>
          {canEdit ? (
            <button type="button" onClick={save} disabled={busy} className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
          ) : (
            <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Tutup</button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}


// ── Pipeline: daftar item memanjang ke samping + rantai checklist/aksi ─────────
function DivisionPipeline({ items, loading, canEdit, statuses, options, accounts, onOpen, onSet }: {
  items: { type: "folder" | "file"; id: string; name: string; isNote: boolean; mime: string | null; raw: any }[];
  loading: boolean; canEdit: boolean;
  statuses: Record<string, { checked: boolean; value: string | null; value_ref: string | null }>;
  options: DrivePipelineOption[];
  accounts: DriveAwarenessAccount[];
  onOpen: (it: any) => void;
  onSet: (type: "folder" | "file", id: string, stage: DrivePipelineStage, patch: { checked?: boolean; value?: string | null; valueRef?: string | null }) => void;
}) {
  const optionsByStage = (stage: string) => options.filter((o) => o.stage === stage);
  if (loading) return <div className="bg-white rounded-2xl border border-slate-100 p-10 text-center text-sm text-slate-500">Memuat…</div>;
  if (items.length === 0) return (
    <div className="bg-white rounded-2xl border border-slate-100 p-10 sm:p-14 text-center">
      <p className="text-sm text-slate-600 font-medium">Belum ada item</p>
      <p className="text-xs text-slate-400 mt-1">Buat folder/catatan atau upload dulu di tampilan Grid.</p>
    </div>
  );
  return (
    <div className="bg-white rounded-2xl border border-slate-100 divide-y divide-slate-100 overflow-hidden">
      {items.map((it) => (
        <PipelineRow key={`${it.type}-${it.id}`} item={it} canEdit={canEdit}
          statuses={statuses} optionsByStage={optionsByStage} accounts={accounts}
          onOpen={() => onOpen(it)} onSet={(stage, patch) => onSet(it.type, it.id, stage, patch)} />
      ))}
    </div>
  );
}

function PipelineRow({ item, canEdit, statuses, optionsByStage, accounts, onOpen, onSet }: {
  item: { type: "folder" | "file"; id: string; name: string; isNote: boolean; mime: string | null };
  canEdit: boolean;
  statuses: Record<string, { checked: boolean; value: string | null; value_ref: string | null }>;
  optionsByStage: (stage: string) => DrivePipelineOption[];
  accounts: DriveAwarenessAccount[];
  onOpen: () => void;
  onSet: (stage: DrivePipelineStage, patch: { checked?: boolean; value?: string | null; valueRef?: string | null }) => void;
}) {
  const st = (stage: string) => statuses[`${item.type}:${item.id}:${stage}`] ?? { checked: false, value: null, value_ref: null };
  return (
    <div className="flex items-stretch gap-3 p-3 overflow-x-auto">
      <button onClick={onOpen} className="flex items-center gap-2.5 min-w-[170px] max-w-[200px] text-left flex-shrink-0">
        <span className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${item.type === "folder" ? "bg-violet-50" : item.isNote ? "bg-amber-50" : "bg-slate-100"}`}>
          {item.type === "folder" ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
          ) : item.isNote ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></svg>
          ) : <FileIcon mime={item.mime} />}
        </span>
        <span className="text-sm font-semibold text-slate-800 truncate">{item.name}</span>
      </button>

      <div className="flex items-stretch gap-2 flex-shrink-0">
        {DRIVE_PIPELINE_STAGES.map((stageDef, i) => {
          const prevChecked = i === 0 ? true : st(DRIVE_PIPELINE_STAGES[i - 1].key).checked;
          if (!prevChecked) return null;
          const cur = st(stageDef.key);

          if (stageDef.source === "none") {
            return (
              <label key={stageDef.key} className={`flex items-center gap-1.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer select-none ${cur.checked ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-white border-slate-200 text-slate-600"}`}>
                <input type="checkbox" checked={cur.checked} disabled={!canEdit} onChange={(e) => onSet(stageDef.key, { checked: e.target.checked })} />
                {stageDef.label}
              </label>
            );
          }

          const opts = stageDef.source === "awareness"
            ? accounts.map((a) => ({ value: a.name, ref: a.id as string | null, label: a.platform ? `${a.name} · ${a.platform}` : a.name }))
            : optionsByStage(stageDef.key).map((o) => ({ value: o.label, ref: null as string | null, label: o.label }));

          return (
            <div key={stageDef.key} className={`flex flex-col gap-1 px-2.5 py-2 rounded-lg border min-w-[170px] ${cur.checked ? "bg-emerald-50/50 border-emerald-200" : "bg-slate-50 border-slate-200"}`}>
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{stageDef.label}</span>
              <select
                value={cur.value ?? ""}
                disabled={!canEdit}
                onChange={(e) => {
                  const sel = opts.find((o) => o.value === e.target.value);
                  onSet(stageDef.key, { value: e.target.value || null, valueRef: sel?.ref ?? null });
                }}
                className="text-xs bg-white border border-slate-200 rounded-md px-2 py-1 outline-none"
              >
                <option value="">— pilih —</option>
                {opts.map((o, idx) => <option key={idx} value={o.value}>{o.label}</option>)}
              </select>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer select-none">
                <input type="checkbox" checked={cur.checked} disabled={!canEdit} onChange={(e) => onSet(stageDef.key, { checked: e.target.checked })} />
                Selesai
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Kelola opsi dropdown custom (Promo WA / E-commerce / Sosmed) ──────────────
function DivisionOptionsModal({ divisionId, options, onClose, onChanged }: {
  divisionId: string; options: DrivePipelineOption[]; onClose: () => void; onChanged: () => void;
}) {
  const labelOf: Record<string, string> = { promo_wa: "Promo WA Internal", promosi_ecom: "Promosi E-commerce", promosi_sosmed: "Promosi Sosmed" };
  const [draft, setDraft] = useState<Record<string, string>>({});
  const add = async (stage: string) => {
    const label = (draft[stage] ?? "").trim();
    if (!label) return;
    const r = await fetch(`/api/drive/divisions/${divisionId}/pipeline-options`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage, label }),
    });
    const j = await r.json();
    if (j.success) { setDraft((d) => ({ ...d, [stage]: "" })); onChanged(); } else toast.error(j.message ?? "Gagal");
  };
  const remove = async (id: string) => {
    const r = await fetch(`/api/drive/divisions/${divisionId}/pipeline-options/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (j.success) onChanged(); else toast.error(j.message ?? "Gagal");
  };
  return (
    <ModalShell title="Kelola Opsi Dropdown" onClose={onClose}>
      <div className="space-y-5">
        {DRIVE_PIPELINE_CUSTOM_STAGES.map((stage) => (
          <div key={stage}>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">{labelOf[stage]}</p>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {options.filter((o) => o.stage === stage).map((o) => (
                <span key={o.id} className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 text-xs rounded-full pl-3 pr-1.5 py-1">
                  {o.label}
                  <button onClick={() => remove(o.id)} className="w-4 h-4 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50">×</button>
                </span>
              ))}
              {options.filter((o) => o.stage === stage).length === 0 && <span className="text-xs text-slate-400">Belum ada opsi.</span>}
            </div>
            <div className="flex gap-2">
              <input value={draft[stage] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [stage]: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter") add(stage); }} placeholder="Tambah opsi…"
                className="flex-1 px-3 py-2 border border-slate-200 rounded-lg outline-none text-sm focus:ring-2 focus:ring-indigo-500/20" />
              <button onClick={() => add(stage)} className="px-3 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">Tambah</button>
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

// ── Picker Barang Siap Jual (buat link folder Marketing) ──────────────────────
function LaptopPickerField({ divisionId, selected, onChange }: {
  divisionId: string;
  selected: { id: string; label: string } | null;
  onChange: (v: { id: string; label: string } | null) => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; meta: string; siap_count: number }[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/drive/divisions/${divisionId}/laptops?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" });
        const j = await r.json();
        if (j.success) setResults(j.laptops ?? []);
      } catch { /* abaikan */ }
    }, 250);
    return () => clearTimeout(t);
  }, [q, divisionId]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
        <span className="text-sm text-emerald-800 truncate">{selected.label}</span>
        <button type="button" onClick={() => onChange(null)} className="text-xs text-rose-600 hover:underline flex-shrink-0">Lepas</button>
      </div>
    );
  }
  return (
    <div>
      <input
        value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        placeholder="Cari model laptop siap jual…"
        className="w-full px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm"
      />
      {open && results.length > 0 && (
        <div className="mt-1.5 w-full bg-white border border-slate-200 rounded-lg max-h-48 overflow-y-auto divide-y divide-slate-50">
          {results.map((l) => (
            <button key={l.id} type="button"
              onClick={() => { onChange({ id: l.id, label: l.meta ? `${l.name} · ${l.meta}` : l.name }); setOpen(false); setQ(""); }}
              className="w-full text-left px-3 py-2 hover:bg-indigo-50">
              <span className="block text-sm text-slate-800 truncate">{l.name}</span>
              <span className="block text-[11px] text-slate-400 truncate">{l.meta}{l.meta ? " · " : ""}{l.siap_count} siap jual</span>
            </button>
          ))}
        </div>
      )}
      {open && results.length === 0 && q.trim() && (
        <div className="mt-1.5 px-3 py-2 text-xs text-slate-400 border border-slate-200 rounded-lg">Tidak ada barang siap jual yang cocok.</div>
      )}
    </div>
  );
}

// Kategori Katalog solit03 (slug HARUS sama persis dgn tabel categories di DB katalog)
const CATALOG_CATEGORIES: { slug: string; label: string }[] = [
  { slug: "design", label: "Design" },
  { slug: "gaming", label: "Gaming" },
  { slug: "Kantor", label: "Kantor" },
  { slug: "kuliah", label: "Kuliah" },
  { slug: "pelajar", label: "Pelajar" },
  { slug: "premium", label: "Premium" },
];

// ── Modal bikin folder root Marketing (nama + link barang + kategori katalog) ──
function DivFolderCreateModal({ divisionId, onClose, onSubmit }: {
  divisionId: string; onClose: () => void;
  onSubmit: (name: string, laptop: { id: string; label: string } | null, categories: string[]) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [laptop, setLaptop] = useState<{ id: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) { toast.error("Nama folder wajib diisi"); return; }
    setBusy(true);
    try { await onSubmit(name.trim(), laptop, []); onClose(); } catch { } finally { setBusy(false); }
  };
  return (
    <ModalShell title="Folder Baru" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Nama folder</label>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120}
            className="w-full mt-1.5 px-3 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 outline-none text-sm" />
          <p className="text-[11px] text-slate-400 mt-1">Otomatis dibuatkan 6 folder channel (Mentahan Bahan Posting, WhatsApp, Instagram, dll) di dalamnya.</p>
        </div>
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Hubungkan ke Barang Siap Jual <span className="text-slate-400 normal-case font-normal">(opsional)</span></label>
          <div className="mt-1.5"><LaptopPickerField divisionId={divisionId} selected={laptop} onChange={setLaptop} /></div>
          <p className="text-[11px] text-slate-400 mt-1">Cuma model yang masih ada unit <b>Siap Jual</b> yang muncul.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="button" onClick={submit} disabled={busy} className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : "Buat Folder"}</button>
        </div>
      </div>
    </ModalShell>
  );
}



// ── Modal hubungkan / ubah barang pada folder yang sudah ada ───────────────────
function LaptopLinkModal({ divisionId, folderName, current, onClose, onSave }: {
  divisionId: string; folderName: string; current: { id: string; label: string } | null;
  onClose: () => void; onSave: (v: { id: string; label: string } | null) => Promise<void>;
}) {
  const [laptop, setLaptop] = useState<{ id: string; label: string } | null>(current);
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await onSave(laptop); onClose(); } catch { } finally { setBusy(false); } };
  return (
    <ModalShell title={`Hubungkan Barang — ${folderName}`} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Barang Siap Jual</label>
          <div className="mt-1.5"><LaptopPickerField divisionId={divisionId} selected={laptop} onChange={setLaptop} /></div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-medium rounded-lg hover:bg-slate-50 text-sm">Batal</button>
          <button type="button" onClick={save} disabled={busy} className="flex-1 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 text-sm disabled:opacity-50">{busy ? "…" : "Simpan"}</button>
        </div>
      </div>
    </ModalShell>
  );
}
"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@supabase/supabase-js";
import { canAdminDrive, formatBytes, type DriveFolder, type DriveFile } from "@/lib/drive";
import { isPKLRole } from "@/lib/permissions";
import DashboardLayout from "@/components/layout/DashboardLayout";

// Client Storage (browser) — pakai env public; uploadToSignedUrl diotorisasi token.
const storage = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

type Me = { id: string; name: string; roles: string[] };
type Crumb = { id: string; name: string };
type AdminUser = { id: string; name: string; role: string; max_bytes: number; used_bytes: number; percent: number };

export default function DriveClient() {
  const sp = useSearchParams();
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

  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [homeSearch, setHomeSearch] = useState("");

  const [prompt, setPrompt] = useState<{ title: string; label: string; value: string; onSubmit: (v: string) => void } | null>(null);
  const [pinModal, setPinModal] = useState<{ folderId: string; mode: "set" | "verify"; name: string } | null>(null);
  const [shareItem, setShareItem] = useState<{ type: "folder" | "file"; id: string; name: string } | null>(null);
  const [quotaModal, setQuotaModal] = useState<{ userId: string; name: string; currentGb: number } | null>(null);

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

  useEffect(() => { if (entered && viewOwnerId) { loadList(); loadQuota(); } }, [entered, viewOwnerId, currentFolderId, loadList, loadQuota]);
  useEffect(() => { if (isAdmin) loadAdminUsers(); }, [isAdmin, loadAdminUsers]);

  const nearFull = quota && quota.max > 0 && quota.used / quota.max >= 0.9;

  // ── Navigasi beranda <-> drive ─────────────────────────────────────────────
  const enterDrive = (ownerId: string) => { setViewOwnerId(ownerId); setCurrentFolderId(null); setEntered(true); };
  const goHome = () => {
    setEntered(false); setCurrentFolderId(null); setViewOwnerId("");
    setFolders([]); setFiles([]); setBreadcrumb([]); setLocked(null); setQuota(null);
  };
  const openFolder = (f: DriveFolder) => setCurrentFolderId(f.id);
  const goCrumb = (id: string | null) => setCurrentFolderId(id);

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
    setUploading({ done: 0, total: list.length });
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
        const up = await storage.storage.from("drive")
          .uploadToSignedUrl(uj.path, uj.token, file, { contentType: file.type || undefined });
        if (up.error) { toast.error(`${file.name}: ${up.error.message}`); continue; }
        const cr = await fetch("/api/drive/files", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileId: uj.fileId, folderId: currentFolderId, name: file.name, mimeType: file.type }),
        });
        const cj = await cr.json();
        if (cj.success) ok++; else toast.error(`${file.name}: ${cj.message ?? "gagal"}`);
      } catch (e: any) {
        toast.error(`${file.name}: ${e?.message ?? "error"}`);
      } finally {
        setUploading((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
    }
    setUploading(null);
    if (ok > 0) toast.success(`${ok} file terupload`);
    loadList(); loadQuota();
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ── Aksi item ──────────────────────────────────────────────────────────────
  const openFile = async (f: DriveFile) => {
    const r = await fetch(`/api/drive/files/${f.id}`, { cache: "no-store" });
    const j = await r.json();
    if (j.success && j.url) window.open(j.url, "_blank");
    else toast.error(j.message ?? "Gagal membuka file");
  };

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
  const selfCard: AdminUser | null = me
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

  const driveCard = (u: AdminUser, showUsage: boolean) => (
    <button
      key={u.id}
      onClick={() => enterDrive(u.id)}
      className="flex items-center gap-3 bg-white border border-slate-100 rounded-2xl p-4 hover:border-indigo-200 hover:bg-indigo-50/30 transition text-left shadow-sm"
    >
      <span className="w-11 h-11 rounded-xl bg-indigo-50 flex items-center justify-center flex-shrink-0">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-800 truncate">{u.name}</span>
        <span className="block text-[11px] text-slate-400 mt-0.5">
          {showUsage && u.max_bytes ? `${formatBytes(Number(u.used_bytes))} / ${formatBytes(Number(u.max_bytes))}` : "Folder pribadi"}
        </span>
      </span>
    </button>
  );

  return (
    <DashboardLayout>
    <div className="pb-[calc(90px+env(safe-area-inset-bottom))] sm:pb-24 lg:pb-8">
      <div className="max-w-6xl mx-auto py-4 lg:py-8 space-y-3 sm:space-y-4 lg:space-y-6">
        <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => doUpload(e.target.files)} />

        {!entered ? (
          /* ───────────────── BERANDA (kartu drive) ───────────────── */
              <>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">Selamat Datang di Drive Solit</h1>

            {isAdmin && (
              <div className="relative max-w-md">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                  <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
                </svg>
                <input
                  value={homeSearch}
                  onChange={(e) => setHomeSearch(e.target.value)}
                  placeholder="Cari nama karyawan…"
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            )}

            {selfCard && (
              <div>
                <p className="text-sm font-semibold text-slate-700 mb-3">Drive Kamu</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {driveCard(selfCard, isAdmin)}
                </div>
              </div>
            )}

            {isAdmin && (
              <div>
                <p className="text-sm font-semibold text-slate-700 mb-3">Drive Karyawan</p>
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
          </>
        ) : (
          /* ───────────────── ISI DRIVE ───────────────── */
          <>
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <button onClick={goHome} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 flex-shrink-0" title="Kembali ke beranda" aria-label="Kembali">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
                </button>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                  {isOwnDrive ? "Drive Saya" : `Drive ${ownerName}`}
                </h1>
              </div>
              {isOwnDrive && (
                <div className="flex gap-2">
                  <button onClick={createFolder} className="px-3 py-2 text-sm font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition whitespace-nowrap">+ Folder</button>
                  <button onClick={onPickFiles} className="px-4 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition shadow-sm shadow-indigo-500/20 whitespace-nowrap">Upload</button>
                </div>
              )}
            </div>

            {/* Storage bar */}
            {quota && (
              <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-semibold text-slate-900">Penyimpanan</p>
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
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${nearFull ? "bg-rose-500" : "bg-indigo-600"}`} style={{ width: `${Math.min(100, quota.percent)}%` }} />
                </div>
                {nearFull && (
                  <p className="text-[11px] text-rose-600 font-medium mt-2">
                    ⚠️ Penyimpanan hampir penuh ({quota.percent}% terpakai). Hapus file lama atau minta admin menambah kuota.
                  </p>
                )}
              </div>
            )}

            {/* Breadcrumb */}
            <div className="flex items-center gap-1 text-sm flex-wrap">
              <button onClick={goHome} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-slate-100 font-medium">Beranda</button>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
              <button onClick={() => goCrumb(null)} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-slate-100 font-medium truncate max-w-[40vw]">
                {isOwnDrive ? "Drive Saya" : ownerName}
              </button>
              {breadcrumb.map((c) => (
                <span key={c.id} className="flex items-center gap-1">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
                  <button onClick={() => goCrumb(c.id)} className="px-2 py-1 rounded-lg text-slate-600 hover:bg-slate-100 font-medium truncate max-w-[40vw]">{c.name}</button>
                </span>
              ))}
            </div>

            {/* Uploading */}
            {uploading && (
              <div className="bg-indigo-50 border border-indigo-100 rounded-xl px-4 py-2.5 text-sm text-indigo-700 font-medium">
                Mengupload {uploading.done}/{uploading.total}…
              </div>
            )}

            {/* Grid */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 min-h-[240px]">
              {loading ? (
                <div className="p-10 text-center text-sm text-slate-500">Memuat…</div>
              ) : locked ? (
                <div className="p-10 sm:p-14 text-center">
                  <div className="w-16 h-16 mx-auto bg-amber-50 rounded-full flex items-center justify-center mb-3">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                  </div>
                  <p className="text-sm text-slate-700 font-semibold">Folder "{locked.name}" terkunci</p>
                  <p className="text-xs text-slate-400 mt-1 mb-4">Masukkan PIN untuk membuka.</p>
                  <div className="flex gap-2 justify-center">
                    <button onClick={() => setPinModal({ folderId: locked.folderId, mode: "verify", name: locked.name })} className="px-4 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">Masukkan PIN</button>
                    <button onClick={() => goCrumb(null)} className="px-4 py-2 text-sm font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50">Kembali</button>
                  </div>
                </div>
              ) : folders.length === 0 && files.length === 0 ? (
                <div className="p-10 sm:p-14 text-center">
                  <div className="w-16 h-16 mx-auto bg-slate-100 rounded-full flex items-center justify-center mb-3">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                  </div>
                  <p className="text-sm text-slate-600 font-medium">Folder kosong</p>
                  {isOwnDrive && <p className="text-xs text-slate-400 mt-1">Upload file atau buat folder baru untuk mulai.</p>}
                </div>
              ) : (
                <div className="p-3 sm:p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  {folders.map((f) => (
                    <div key={f.id} className="relative group border border-slate-100 rounded-xl p-3 hover:border-indigo-200 hover:bg-indigo-50/30 transition">
                      <button onClick={() => openFolder(f)} className="w-full flex items-center gap-2.5 text-left">
                        <span className="w-10 h-10 rounded-lg bg-indigo-50 flex items-center justify-center flex-shrink-0">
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
                  {files.map((f) => (
                    <div key={f.id} className="relative group border border-slate-100 rounded-xl p-3 hover:border-indigo-200 hover:bg-indigo-50/30 transition">
                      <button onClick={() => openFile(f)} className="w-full flex items-center gap-2.5 text-left">
                        <span className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
                          <FileIcon mime={f.mime_type} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-800 truncate">{f.name}</span>
                          <span className="block text-[11px] text-slate-400 mt-0.5">{formatBytes(Number(f.size_bytes))}</span>
                        </span>
                      </button>
                      <ItemMenu
                        open={openMenuId === `x-${f.id}`}
                        onToggle={() => setOpenMenuId(openMenuId === `x-${f.id}` ? null : `x-${f.id}`)}
                        items={[
                          { label: "Buka / Unduh", onClick: () => openFile(f) },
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
              )}
            </div>
          </>
        )}
      </div>

      {/* MODALS */}
      {prompt && <PromptModal {...prompt} onClose={() => setPrompt(null)} />}
      {pinModal && <PinModal {...pinModal} onClose={() => setPinModal(null)} onDone={() => { setPinModal(null); loadList(); }} />}
      {shareItem && <ShareModal item={shareItem} onClose={() => setShareItem(null)} />}
      {quotaModal && <QuotaModal {...quotaModal} onClose={() => setQuotaModal(null)} onSaved={() => { setQuotaModal(null); loadQuota(); loadAdminUsers(); }} />}
    </div>
    </DashboardLayout>
  );
}

// ── Ikon file sederhana per MIME ──────────────────────────────────────────────
function FileIcon({ mime }: { mime: string | null }) {
  const color = mime?.startsWith("image/") ? "#10b981" : mime?.startsWith("video/") ? "#8b5cf6" : mime === "application/pdf" ? "#ef4444" : "#64748b";
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" />
    </svg>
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
          <div className="absolute top-9 right-2 z-20 w-44 bg-white rounded-xl shadow-lg border border-slate-100 py-1 overflow-hidden">
            {items.map((it, i) => (
              <button
                key={i}
                onClick={() => { onToggle(); it.onClick(); }}
                className={`w-full text-left px-3 py-2 text-sm hover:bg-slate-50 ${it.danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700"}`}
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
// src/app/dashboard/cc-reports/laporan/page.tsx
"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  type CCReport, type CCStatus, type CCBrand, type BrandFilter, type CCReportListResponse,
  type CCContentType,
  CC_STATUS_META, CC_BRANDS, BRAND_META, BRAND_TABS, DEFAULT_BRAND,
  CC_CONTENT_TYPES, DEFAULT_CONTENT_TYPE,
  computeStatus, fmtDateTime,
} from "@/lib/ccReports"; import { hasAnyRole, CC_REPORT_MANAGE_ROLES, CC_REPORT_DELETE_ROLES } from "@/lib/permissions";
import type { UserRole } from "@/lib/auth";
import CCReportModal from "@/components/cc/CCReportModal";
import MerkSelect from "@/components/cc/MerkSelect";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { getAuthUser } from "@/hooks/useAuthUser";
import { exportCCReportsExcel } from "@/lib/ccReportsExport";

type Filter = "ALL" | CCStatus;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "ALL", label: "Semua" },
  { key: "BELUM_SELESAI", label: "Belum Mulai" },
  { key: "PROSES", label: "Menunggu Edit" },
  { key: "REVISI", label: "Revisi" },
  { key: "SIAP_POSTING", label: "Siap Posting" },
  { key: "POSTED", label: "Sudah Posting" },
  { key: "SELESAI", label: "Selesai" },
  { key: "BATAL", label: "Batal" },
];

const LIMIT = 20;

export default function CCLaporanPage() {
  const [reports, setReports] = useState<CCReport[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [newBrands, setNewBrands] = useState<CCBrand[]>([DEFAULT_BRAND]);
  const [newType, setNewType] = useState<CCContentType>(DEFAULT_CONTENT_TYPE);
  // ── Merk laptop yang diposting (ambil dari Data Barang, dedupe) ──
  const [newMerk, setNewMerk] = useState("");
  const [merkOptions, setMerkOptions] = useState<string[]>([]);
  const [merkLoading, setMerkLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [brand, setBrand] = useState<BrandFilter>("ALL");
  const [exporting, setExporting] = useState(false);

  // ── Debounce pencarian: hindari 1 request per ketikan ──────────────────────
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  // Ganti filter → balik ke halaman 1
  useEffect(() => {
    setPage(1);
  }, [debouncedQ, filter, brand]);

  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    try {
      const sp = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
      if (brand !== "ALL") sp.set("brand", brand);
      if (filter !== "ALL") sp.set("status", filter);
      if (debouncedQ) sp.set("q", debouncedQ);

      const res = await fetch(`/api/cc-reports?${sp.toString()}`, { signal: ctrl.signal });
      const json: CCReportListResponse = await res.json();
      if (json.success) {
        setReports(json.reports);
        setTotal(json.total);
        setTotalPages(json.totalPages);
      }
    } catch {
      /* aborted */
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [page, brand, filter, debouncedQ]);

  useEffect(() => {
    load();
  }, [load]);

  // Ambil daftar MERK laptop dari Data Barang sekali saat mount.
  // Sumber: GET /api/cc-reports/laptop-brands (sudah dedupe + laptop only).
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/cc-reports/laptop-brands");
        const json = await res.json();
        if (json.success) setMerkOptions(json.brands ?? []);
      } catch {
        /* ignore */
      } finally {
        setMerkLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const me = await getAuthUser().then(u => ({ ok: true, json: () => Promise.resolve({ success: true, user: u }) })).then((r) => r.json());
        const roles: string[] = me?.user?.roles ?? (me?.user?.role ? [me.user.role] : []);
        setCanManage(hasAnyRole(roles, CC_REPORT_MANAGE_ROLES as UserRole[]));
        setCanDelete(hasAnyRole(roles, CC_REPORT_DELETE_ROLES as UserRole[]));
      } catch {
        /* ignore */
      }
    })();
  }, []);
  // toggle pilih/batal toko di form multi-select
  const toggleNewBrand = (b: CCBrand) =>
    setNewBrands((prev) =>
      prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]
    );

  const handleCreate = async () => {
    const t = title.trim();
    if (!t || creating) return;
    if (newBrands.length === 0) {
      alert("Pilih minimal 1 toko");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/cc-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: t, brands: newBrands, content_type: newType, posting_merk: newMerk || null }),
      });
      const json = await res.json();
      if (json.success) {
        setTitle("");
        setNewMerk("");
        setPage(1);
        await load();
      } else {
        alert(json.error ?? "Gagal membuat konten");
      }
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string, judul: string) => {
    if (!canDelete) return;        // role selain Admin & Kepala CC tidak boleh trigger hapus
    if (deletingId) return;
    const ok = window.confirm(`Apakah Anda yakin ingin menghapus laporan "${judul}"?`);
    if (!ok) return;

    setDeletingId(id);
    try {
      const res = await fetch(`/api/cc-reports/${id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({ success: false }));
      if (res.ok && json.success) {
        if (activeId === id) setActiveId(null); // tutup modal kalau yg dihapus sedang dibuka
        await load();                            // refresh tabel otomatis, tanpa reload halaman
      } else {
        alert(json.error ?? "Gagal menghapus laporan");
      }
    } catch {
      alert("Terjadi kesalahan jaringan saat menghapus laporan");
    } finally {
      setDeletingId(null);
    }
  };

  // Export Excel — ikut tab BRAND yang aktif (Semua = semua konten, SOLIT = hanya SOLIT, dst)
  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const brandLabel = BRAND_TABS.find((b) => b.key === brand)?.label ?? "Semua";
      const count = await exportCCReportsExcel(
        { brand: brand === "ALL" ? null : brand },
        brandLabel
      );
      if (count === 0) alert(`Tidak ada konten untuk brand ${brandLabel}.`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Gagal export Excel");
    } finally {
      setExporting(false);
    }
  };

  const withStatus = useMemo(
    () => reports.map((r) => ({ ...r, status: r.status ?? computeStatus(r) })),
    [reports]
  );

  const activeReport = reports.find((r) => r.id === activeId) ?? null;

  const showing = reports.length;
  const startIdx = total === 0 ? 0 : (page - 1) * LIMIT + 1;

  return (
    <DashboardLayout>
      <div className="min-h-screen bg-white px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Header */}
          <div className="mb-6 flex items-center gap-3">
            <div>
              <h1 className="text-xl font-black tracking-tight text-gray-900 sm:text-2xl">Laporan Kerja</h1>
              <p className="text-sm text-gray-500">
                Tambah judul konten + pilih brand tujuannya — take, editing, lalu posting.
              </p>
            </div>
          </div>

          {/* Buat konten baru */}
          <div className="mb-5 rounded-3xl border border-gray-100 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400">
                  Judul Konten Baru
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleCreate()}
                  placeholder="cth: Review ThinkPad X1 Carbon Gen 9"
                  className="mt-2 w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm outline-none transition focus:ring-4 focus:ring-gray-900/5"
                />
              </div>

              {/* Type konten */}
              <div className="sm:w-44">
                <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400">
                  Type Konten
                </label>
                <div className="relative mt-2">
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as CCContentType)}
                    className="w-full appearance-none rounded-xl border border-gray-200 bg-white py-2.5 pl-3 pr-8 text-sm font-bold text-gray-800 outline-none transition focus:ring-4 focus:ring-gray-900/5"
                  >
                    {CC_CONTENT_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  <svg
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
                    width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
              </div>

              {/* Merk laptop yang diposting — ambil dari Data Barang (laptop only, dedupe) */}
              <div className="sm:w-44">
                <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400">
                  Merk Laptop
                </label>
                <div className="mt-2">
                  <MerkSelect
                    value={newMerk}
                    options={merkOptions}
                    loading={merkLoading}
                    onChange={setNewMerk}
                  />
                </div>
              </div>

              {/* Brand tujuan konten — bisa pilih > 1 toko */}
              <div className="sm:w-52">
                <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400">
                  Brand Toko
                </label>
                <BrandMultiSelect selected={newBrands} onToggle={toggleNewBrand} />
              </div>

              <button
                onClick={handleCreate}
                disabled={!title.trim() || newBrands.length === 0 || creating}
                className="rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-gray-800 disabled:opacity-40 sm:flex-shrink-0"
              >
                {creating ? "Menyimpan…" : "+ Tambah"}
              </button>
            </div>
          </div>

          {/* ── Tab brand ── */}
          <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {BRAND_TABS.map((b) => {
              const active = brand === b.key;
              return (
                <button
                  key={b.key}
                  onClick={() => setBrand(b.key)}
                  className={`flex items-center justify-center gap-1.5 rounded-2xl border px-2 py-2.5 text-xs font-bold transition ${active
                    ? "border-gray-900 bg-gray-900 text-white shadow-sm"
                    : "border-gray-200 bg-white text-gray-500 hover:border-gray-300 hover:text-gray-800"
                    }`}
                >
                  <span
                    className="h-2 w-2 flex-shrink-0 rounded-full ring-1 ring-white/40"
                    style={{ background: b.color }}
                  />
                  <span className="truncate">{b.label}</span>
                </button>
              );
            })}
          </div>

          {/* Toolbar status + search */}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 rounded-xl border border-gray-200 p-1">
              {FILTERS.map((f) => (
                <button key={f.key} onClick={() => setFilter(f.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${filter === f.key ? "bg-gray-900 text-white" : "text-gray-500 hover:bg-gray-50"
                    }`}>
                  {f.label}
                </button>
              ))}
            </div>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari judul konten…"
              className="ml-auto w-full rounded-xl border border-gray-200 px-4 py-2 text-sm outline-none transition focus:ring-4 focus:ring-gray-900/5 sm:w-64"
            />
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50 sm:w-auto"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              {exporting ? "Menyiapkan…" : "Export Excel"}
            </button>
          </div>

          {/* Info hasil */}
          <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-gray-400">
            {loading
              ? "Memuat…"
              : total === 0
                ? "Tidak ada konten"
                : `Menampilkan ${startIdx}–${startIdx + showing - 1} dari ${total} konten`}
          </p>

          {/* Tabel */}
          <div className="overflow-hidden rounded-3xl border border-gray-100 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/60 text-left text-[11px] font-bold uppercase tracking-wide text-gray-400">
                    <th className="px-5 py-3">Judul Konten</th>
                    <th className="px-4 py-3">Brand</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Merk</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Device</th>
                    <th className="px-4 py-3 text-center">Take</th>
                    <th className="px-4 py-3 text-center">Edit</th>
                    <th className="px-4 py-3 text-center">Platform</th>
                    <th className="px-4 py-3 text-center">Selesai</th>
                    <th className="px-5 py-3">Dibuat</th>
                    <th className="px-5 py-3">Tgl Posting</th>
                    {canDelete && <th className="px-4 py-3 text-center">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [...Array(5)].map((_, i) => (
                      <tr key={i} className="border-b border-gray-50">
                        <td colSpan={canDelete ? 13 : 12} className="px-5 py-4">
                          <div className="h-4 animate-pulse rounded bg-gray-100" />
                        </td>
                      </tr>
                    ))
                  ) : withStatus.length === 0 ? (
                    <tr>
                      <td colSpan={canDelete ? 12 : 11} className="px-5 py-16 text-center text-sm text-gray-400">
                        {debouncedQ || filter !== "ALL" || brand !== "ALL"
                          ? "Tidak ada konten yang cocok dengan filter."
                          : "Belum ada konten. Tambah judul di atas untuk mulai."}
                      </td>
                    </tr>
                  ) : (
                    withStatus.map((r) => {
                      const meta = CC_STATUS_META[r.status as CCStatus];
                      const brandList = (r.brands?.length ? r.brands : [r.brand]).filter(Boolean) as CCBrand[];
                      // tanggal posting = posting PALING AKHIR yang punya posted_at (null kalau belum posting)
                      const lastPosted = (r.postings ?? [])
                        .map((p) => p.posted_at)
                        .filter((d): d is string => !!d)
                        .sort()
                        .at(-1) ?? null;
                      return (
                        <tr
                          key={r.id}
                          onClick={() => setActiveId(r.id)}
                          className="cursor-pointer border-b border-gray-50 transition last:border-0 hover:bg-gray-50/70"
                        >
                          <td className="px-5 py-3.5 font-bold text-gray-800">{r.title}</td>
                          <td className="px-4 py-3.5">
                            <span className="flex flex-wrap gap-1">
                              {brandList.map((b) => {
                                const bm = BRAND_META[b] ?? BRAND_META[DEFAULT_BRAND];
                                return (
                                  <span key={b} className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${bm.className}`}>
                                    {bm.label}
                                  </span>
                                );
                              })}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            {r.content_type?.trim()
                              ? <span className="inline-block rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-600 ring-1 ring-gray-200">{r.content_type}</span>
                              : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-4 py-3.5">
                            {r.posting_merk?.trim()
                              ? <span className="inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200">{r.posting_merk}</span>
                              : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${meta.className}`}>
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-gray-600">
                            {r.device?.trim() ? r.device : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-4 py-3.5 text-center"><Dot done={r.take_done} /></td>
                          <td className="px-4 py-3.5 text-center"><Dot done={r.edit_done} /></td>
                          <td className="px-4 py-3.5 text-center font-bold tabular-nums text-gray-700">
                            {r.posting_count ?? r.postings?.length ?? 0}
                          </td>
                          <td className="px-4 py-3.5 text-center"><Dot done={Boolean(r.posting_done)} /></td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-gray-400">{fmtDateTime(r.created_at)}</td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-gray-600">
                            {lastPosted ? fmtDateTime(lastPosted) : <span className="text-gray-300">—</span>}
                          </td>
                          {canDelete && (
                            <td className="px-4 py-3.5 text-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDelete(r.id, r.title);
                                }}
                                disabled={deletingId === r.id}
                                title="Hapus laporan"
                                aria-label="Hapus laporan"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                              >
                                <TrashIcon />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Pagination ── */}
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
                className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-600 transition hover:bg-gray-50 disabled:opacity-30"
              >
                ← Sebelumnya
              </button>
              <span className="text-xs font-bold text-gray-500">
                Halaman {page} / {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || loading}
                className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-600 transition hover:bg-gray-50 disabled:opacity-30"
              >
                Berikutnya →
              </button>
            </div>
          )}
        </div>

        {activeReport && (
          <CCReportModal
            report={activeReport}
            canManage={canManage}
            onClose={() => setActiveId(null)}
            onChanged={load}
          />
        )}
      </div>
    </DashboardLayout>
  );
}

function Dot({ done }: { done: boolean }) {
  return done ? (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm ring-1 ring-emerald-600">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    </span>
  ) : (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-gray-50 text-xs font-black text-gray-300">
      —
    </span>
  );
}

function TrashIcon() {
  return (
    <svg
      width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
}

function BrandMultiSelect({
  selected,
  onToggle,
}: {
  selected: CCBrand[];
  onToggle: (b: CCBrand) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // klik di luar → tutup panel
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const label =
    selected.length === 0
      ? "Pilih toko…"
      : selected.length === 1
        ? BRAND_META[selected[0]].label
        : `${selected.length} toko dipilih`;

  return (
    <div className="relative mt-2" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-xl border border-gray-200 bg-white py-2.5 pl-3 pr-3 text-sm font-bold text-gray-800 outline-none transition focus:ring-4 focus:ring-gray-900/5"
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected.length > 0 && (
            <span className="flex flex-shrink-0 -space-x-1">
              {selected.slice(0, 3).map((b) => (
                <span
                  key={b}
                  className="h-2.5 w-2.5 rounded-full ring-1 ring-white"
                  style={{ background: BRAND_META[b].color }}
                />
              ))}
            </span>
          )}
          <span className="truncate">{label}</span>
        </span>
        <svg
          className="flex-shrink-0 text-gray-400"
          width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
          {CC_BRANDS.map((b) => {
            const checked = selected.includes(b);
            return (
              <button
                key={b}
                type="button"
                onClick={() => onToggle(b)}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition hover:bg-gray-50"
              >
                <span
                  className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border transition ${checked ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white"
                    }`}
                >
                  {checked && (
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </span>
                <span
                  className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                  style={{ background: BRAND_META[b].color }}
                />
                <span className="font-bold text-gray-700">{BRAND_META[b].label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
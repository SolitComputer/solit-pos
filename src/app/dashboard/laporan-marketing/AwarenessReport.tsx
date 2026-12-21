"use client";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, Calendar, Eye,
  Plus, RefreshCw, Trash2, Image as ImageIcon, Settings, Pencil, History, X,
} from "lucide-react";
import { todayWibDate } from "@/lib/marketing-report";
import { hasAnyRole, MARKETING_PLATFORM_MANAGE_ROLES } from "@/lib/permissions";
import AwarenessFormModal from "./AwarenessFormModal";
import AwarenessEditModal from "./AwarenessEditModal";
import TambahTokoModal from "./TambahTokoModal";
import TambahPlatformModal from "./TambahPlatformModal";
import TambahAkunModal from "./TambahAkunModal";
import KelolaPlatform from "./KelolaPlatform";
import InlineDateRange from "@/components/common/InlineDateRange";

interface AwarenessRow {
  id: string;
  jangkauan: number;
  foto_bukti_url: string | null;
  tanggal: string;
  tanggal_selesai?: string | null;
  merk?: string | null;
  source?: string | null;
  created_by_name?: string | null;
  created_at: string;
  edited_by_name?: string | null;
  edited_at?: string | null;
  edit_reason?: string | null;
  deleted_at?: string | null;
  deleted_by_name?: string | null;
  account: {
    id: string;
    name: string;
    platform: {
      id: string;
      name: string;
      brand: { id: string; name: string } | null;
    } | null;
  } | null;
}

function parseFotoUrls(val: string | null): string[] {
  if (!val) return [];
  if (val.startsWith("[")) {
    try { return JSON.parse(val); } catch { return []; }
  }
  return [val];
}

function fmtTanggalShort(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("id-ID", {
    day: "2-digit", month: "2-digit", year: "2-digit",
  });
}

// Tampilkan rentang kalau tanggal_selesai ada & beda dari tanggal mulai.
function fmtTanggalCell(from: string, to?: string | null): string {
  if (to && to !== from) return `${fmtTanggalShort(from)} – ${fmtTanggalShort(to)}`;
  return fmtTanggalShort(from);
}

// Label periode — format sama dengan Laporan Barang ("1 Des 2026 — 17 Des 2026").
function fmtTanggalLong(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("id-ID", {
    day: "numeric", month: "short", year: "numeric",
  });
}

function getPeriodLabel(from: string, to: string): string {
  if (!from && !to) return "Semua Waktu";
  return `${from ? fmtTanggalLong(from) : "..."} — ${to ? fmtTanggalLong(to) : "..."}`;
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
  }) + " " + d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function getYesterday(): string {
  const today = todayWibDate();
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(y, m - 1, d - 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function getWeekStart(): string {
  const today = todayWibDate();
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay();
  const diff = day === 0 ? 6 : day - 1;
  dt.setDate(dt.getDate() - diff);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function useUserRoles(): string[] {
  const [roles, setRoles] = useState<string[]>([]);
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const r = j?.data?.roles ?? j?.user?.roles ?? (j?.user?.role ? [j.user.role] : []);
        setRoles(Array.isArray(r) ? r : []);
      })
      .catch(() => setRoles([]));
  }, []);
  return roles;
}

interface JangkauanSummary {
  totalJangkauan: number;
  totalReports: number;
}

export default function AwarenessReport() {
  const today = todayWibDate();
  const yesterday = getYesterday();
  const weekStart = getWeekStart();
  const monthStart = today.slice(0, 8) + "01";

  // Filter tanggal untuk tabel riwayat — sama seperti Laporan Barang.
  // Default: awal bulan ini s/d hari ini. Klik "Semua" di kalender = tanpa batas.
  const [customFrom, setCustomFrom] = useState(() => todayWibDate().slice(0, 8) + "01");
  const [customTo, setCustomTo] = useState(() => todayWibDate());

  const [rows, setRows] = useState<AwarenessRow[]>([]);
  const [summary, setSummary] = useState<JangkauanSummary>({ totalJangkauan: 0, totalReports: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showFormModal, setShowFormModal] = useState(false);
  const [editRow, setEditRow] = useState<AwarenessRow | null>(null);
  const [showBrandModal, setShowBrandModal] = useState(false);
  const [platformModalCtx, setPlatformModalCtx] = useState<{ brandId: string; brandName: string } | null>(null);
  const [accountModalCtx, setAccountModalCtx] = useState<{ brandPlatformId: string; platformName: string; brandName: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [previewFoto, setPreviewFoto] = useState<string | null>(null);
  const [view, setView] = useState<"laporan" | "platform">("laporan");
  const [showDeletedHistory, setShowDeletedHistory] = useState(false);

  const [summaryYesterday, setSummaryYesterday] = useState<JangkauanSummary>({ totalJangkauan: 0, totalReports: 0 });
  const [summaryWeek, setSummaryWeek] = useState<JangkauanSummary>({ totalJangkauan: 0, totalReports: 0 });
  const [summaryMonth, setSummaryMonth] = useState<JangkauanSummary>({ totalJangkauan: 0, totalReports: 0 });

  const [deletedRows, setDeletedRows] = useState<AwarenessRow[]>([]);
  const [deletedLoading, setDeletedLoading] = useState(false);

  const userRoles = useUserRoles();
  const canManagePlatform = hasAnyRole(userRoles, MARKETING_PLATFORM_MANAGE_ROLES);

  const fetchSummaries = useCallback(async () => {
    const fetchOne = async (from: string, to: string): Promise<JangkauanSummary> => {
      try {
        const params = new URLSearchParams({ from, to });
        const res = await fetch(`/api/marketing-awareness?${params.toString()}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.success) return { totalJangkauan: 0, totalReports: 0 };
        return json.summary ?? { totalJangkauan: 0, totalReports: 0 };
      } catch {
        return { totalJangkauan: 0, totalReports: 0 };
      }
    };
    const [sy, sw, sm] = await Promise.all([
      fetchOne(yesterday, yesterday),
      fetchOne(weekStart, today),
      fetchOne(monthStart, today),
    ]);
    setSummaryYesterday(sy);
    setSummaryWeek(sw);
    setSummaryMonth(sm);
  }, [yesterday, weekStart, today, monthStart]);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      // from/to kosong tidak dikirim → API anggap sisi itu tidak dibatasi
      // (kosong dua-duanya = semua waktu), sama seperti Laporan Barang.
      const params = new URLSearchParams();
      if (customFrom) params.set("from", customFrom);
      if (customTo) params.set("to", customTo);
      const res = await fetch(`/api/marketing-awareness?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Gagal memuat laporan");
      setRows(json.data as AwarenessRow[]);
      setSummary(json.summary ?? { totalJangkauan: 0, totalReports: 0 });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [customFrom, customTo]);

  const fetchDeletedHistory = useCallback(async () => {
    try {
      setDeletedLoading(true);
      const res = await fetch("/api/marketing-awareness?deleted=true", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) return;
      setDeletedRows(json.data as AwarenessRow[]);
    } catch { /* silent */ } finally {
      setDeletedLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    fetchSummaries();
  }, [fetchSummaries]);

  useEffect(() => {
    if (showDeletedHistory) fetchDeletedHistory();
  }, [showDeletedHistory, fetchDeletedHistory]);

  const refreshAll = useCallback(() => {
    fetchData();
    fetchSummaries();
  }, [fetchData, fetchSummaries]);

  // Sama seperti handleDateRangeChange di Laporan Barang.
  const handleDateRangeChange = (from: string, to: string) => {
    setCustomFrom(from);
    setCustomTo(to);
  };

  const deleteRow = async (id: string) => {
    if (!window.confirm("Hapus laporan ini?")) return;
    try {
      const res = await fetch(`/api/marketing-awareness/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Gagal menghapus");
      setRows((prev) => prev.filter((r) => r.id !== id));
      fetchSummaries();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Sub-tab switcher */}
      <div className="flex items-center gap-1 bg-white border border-gray-100 shadow-sm ring-1 ring-gray-50 rounded-full p-1 w-fit max-w-full overflow-x-auto">
        {([
          { key: "laporan" as const, label: "Laporan Awareness", icon: Eye },
          { key: "platform" as const, label: "Kelola Platform", icon: Settings },
        ]).map((t) => {
          const Icon = t.icon;
          const isActive = view === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setView(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 h-9 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap focus:outline-none ${isActive
                  ? "bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow-sm shadow-violet-300/40"
                  : "text-gray-500 hover:text-gray-800 hover:bg-gray-50"
                }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {view === "platform" ? (
        <KelolaPlatform
          canManagePlatform={canManagePlatform}
          refreshKey={refreshKey}
          onRefresh={() => setRefreshKey((k) => k + 1)}
          onRequestAddBrand={() => setShowBrandModal(true)}
          onRequestAddPlatform={(brandId, brandName) => setPlatformModalCtx({ brandId, brandName })}
          onRequestAddAccount={(brandPlatformId, platformName, brandName) => setAccountModalCtx({ brandPlatformId, platformName, brandName })}
        />
      ) : (
        <>
          {/* Header actions */}
          <div className="rounded-3xl bg-white border border-gray-100 shadow-sm ring-1 ring-gray-50 px-4 py-4 sm:px-6 sm:py-5">
            <div className="flex flex-col-reverse lg:flex-row gap-4 lg:items-center lg:justify-between">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-700 bg-violet-50 border border-violet-100 px-2.5 py-1 rounded-full">
                  <Calendar className="w-3 h-3" />
                  {getPeriodLabel(customFrom, customTo)}
                </span>
                {customFrom && !customTo && (
                  <span className="text-[11px] text-gray-400">Klik tanggal akhir di kalender untuk menutup rentang</span>
                )}
                <button
                  onClick={refreshAll}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 bg-white border border-gray-200 px-2.5 py-1 rounded-full hover:bg-gray-50"
                >
                  <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} /> Refresh
                </button>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 bg-gray-50 border border-gray-100 px-2.5 py-1 rounded-full">
                  {summary.totalReports} laporan
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <InlineDateRange from={customFrom} to={customTo} onChange={handleDateRangeChange} />
                <button
                  onClick={() => setShowFormModal(true)}
                  className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full text-sm font-semibold bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white shadow-sm hover:opacity-95"
                >
                  <Plus className="w-4 h-4" /> Tambah Laporan
                </button>
              </div>
            </div>
          </div>

          {/* Jangkauan summary cards — display only */}
          <div className="grid grid-cols-3 gap-3">
            <div className="text-left bg-white rounded-2xl border border-gray-100 shadow-sm px-3 py-3 sm:px-4 sm:py-3.5">
              <p className="text-[10px] font-semibold tracking-wide text-gray-500 uppercase truncate">Kemarin</p>
              <p className="text-xl sm:text-2xl font-bold text-gray-900 mt-1 tabular-nums">
                {summaryYesterday.totalJangkauan.toLocaleString("id-ID")}
              </p>
              <p className="text-[11px] text-gray-400 mt-1 truncate">
                {summaryYesterday.totalReports} laporan · {fmtTanggalShort(yesterday)}
              </p>
            </div>
            <div className="text-left bg-white rounded-2xl border border-gray-100 shadow-sm px-3 py-3 sm:px-4 sm:py-3.5">
              <p className="text-[10px] font-semibold tracking-wide text-gray-500 uppercase truncate">Minggu Ini</p>
              <p className="text-xl sm:text-2xl font-bold text-gray-900 mt-1 tabular-nums">
                {summaryWeek.totalJangkauan.toLocaleString("id-ID")}
              </p>
              <p className="text-[11px] text-gray-400 mt-1 truncate">
                {summaryWeek.totalReports} laporan · {fmtTanggalShort(weekStart)} — {fmtTanggalShort(today)}
              </p>
            </div>
            <div className="text-left bg-white rounded-2xl border border-gray-100 shadow-sm px-3 py-3 sm:px-4 sm:py-3.5">
              <p className="text-[10px] font-semibold tracking-wide text-gray-500 uppercase truncate">Bulan Ini</p>
              <p className="text-xl sm:text-2xl font-bold text-gray-900 mt-1 tabular-nums">
                {summaryMonth.totalJangkauan.toLocaleString("id-ID")}
              </p>
              <p className="text-[11px] text-gray-400 mt-1 truncate">
                {summaryMonth.totalReports} laporan
              </p>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-gray-50 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100">
              <h2 className="text-sm font-bold text-gray-900">Riwayat Laporan Awareness</h2>
              <p className="text-[11px] text-gray-500 mt-0.5">Total jangkauan dari semua platform — {getPeriodLabel(customFrom, customTo)}</p>
            </div>

            {error && (
              <p className="flex items-center gap-1.5 text-xs text-red-600 bg-red-50 px-4 sm:px-5 py-3">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
              </p>
            )}

            {loading && rows.length === 0 ? (
              <div className="p-4 sm:p-5 space-y-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="animate-pulse flex gap-3 px-4 sm:px-5 py-3">
                    {[56, 80, 72, 72, 72, 64, 44, 32].map((w, j) => (
                      <div key={j} className="h-3 rounded-full bg-gray-100" style={{ width: w }} />
                    ))}
                  </div>
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="py-12 flex flex-col items-center text-center px-6">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-50 to-fuchsia-50 flex items-center justify-center mb-3 ring-1 ring-violet-100/60">
                  <Eye className="w-6 h-6 text-violet-300" />
                </div>
                <p className="text-sm font-medium text-gray-700">Belum ada laporan pada periode ini</p>
                <p className="text-xs text-gray-400 mt-1 max-w-[280px]">
                  Klik &quot;Tambah Laporan&quot; untuk input jangkauan konten per platform.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile cards */}
                <div className="sm:hidden divide-y divide-gray-50">
                  {rows.map((row) => {
                    const fotos = parseFotoUrls(row.foto_bukti_url);
                    return (
                      <div key={row.id} className="relative p-4 pl-5 space-y-2">
                        <span className="absolute left-0 top-0 h-full w-1 bg-violet-400" />
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 border border-violet-100">
                              {row.account?.platform?.name ?? "—"}
                            </span>
                            <span className="text-[10px] font-mono text-gray-400">{fmtTanggalCell(row.tanggal, row.tanggal_selesai)}</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-gray-900 truncate">{row.account?.name ?? "—"}</p>
                            <span className="inline-flex mt-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600">
                              {row.account?.platform?.brand?.name ?? "—"}
                            </span>
                            {row.merk && (
                              <span className="inline-flex mt-0.5 ml-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-600 border border-indigo-100">
                                {row.merk}
                              </span>
                            )}
                            {row.source === "drive" && (
                              <span className="inline-flex mt-0.5 ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-600 border border-sky-100">
                                ⬇ Drive
                              </span>
                            )}
                          </div>
                          <p className="font-mono font-black text-base tabular-nums text-violet-700 shrink-0">
                            {Number(row.jangkauan).toLocaleString("id-ID")}
                          </p>
                        </div>
                        {row.edited_by_name && (
                          <p className="text-[9px] text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-2 py-1">
                            <Pencil className="w-2.5 h-2.5 inline mr-0.5" />
                            Diedit oleh <span className="font-bold">{row.edited_by_name}</span>
                            {row.edit_reason && <> — {row.edit_reason}</>}
                          </p>
                        )}
                        {fotos.length > 0 && (
                          <div className="flex gap-1.5">
                            {fotos.map((url, fi) => (
                              <button key={fi} onClick={() => setPreviewFoto(url)}>
                                <img src={url} alt={`foto-${fi}`} className="w-10 h-10 object-cover rounded-lg border border-gray-200 hover:scale-110 transition-transform" />
                              </button>
                            ))}
                          </div>
                        )}
                        {row.created_by_name && (
                          <p className="text-[9px] text-gray-400">Input: <span className="font-semibold text-gray-500">{row.created_by_name}</span></p>
                        )}
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button onClick={() => setEditRow(row)}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 hover:text-amber-700">
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                          <button onClick={() => deleteRow(row.id)}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-400 hover:text-red-500">
                            <Trash2 className="w-3 h-3" /> Hapus
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-sm" style={{ minWidth: 940 }}>
                    <thead>
                      <tr className="bg-gray-50/80 border-b-2 border-gray-100">
                        {[
                          { label: "No", align: "center" },
                          { label: "Tanggal", align: "left" },
                          { label: "Platform", align: "left" },
                          { label: "Brand Toko", align: "left" },
                          { label: "Daftar Akun", align: "left" },
                          { label: "Merk", align: "left" },
                          { label: "Jangkauan", align: "right" },
                          { label: "Foto", align: "center" },
                          { label: "Penginput", align: "left" },
                          { label: "Aksi", align: "center" },
                        ].map((h, i) => (
                          <th key={i} className={`px-3.5 py-3.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap text-${h.align} first:pl-5 last:pr-5`}>
                            {h.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {rows.map((row, idx) => {
                        const fotos = parseFotoUrls(row.foto_bukti_url);
                        return (
                          <tr key={row.id} className={`transition-colors hover:bg-violet-50/40 ${idx % 2 === 1 ? "bg-gray-50/40" : ""}`}>
                            <td className="pl-5 pr-3 py-3 text-center">
                              <span className="text-[11px] font-semibold text-gray-400">{idx + 1}</span>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <span className="text-[11px] font-semibold text-gray-600">{fmtTanggalCell(row.tanggal, row.tanggal_selesai)}</span>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 border border-violet-100">
                                {row.account?.platform?.name ?? "—"}
                              </span>
                            </td>
                            <td className="px-3.5 py-3">
                              <span className="text-[12px] font-semibold text-gray-800">{row.account?.platform?.brand?.name ?? "—"}</span>
                            </td>
                            <td className="px-3.5 py-3">
                              <div>
                                <span className="text-[12px] text-gray-700">{row.account?.name ?? "—"}</span>
                                {row.source === "drive" && (
                                  <span className="inline-flex items-center gap-0.5 ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-600 border border-sky-100 align-middle">
                                    ⬇ Drive
                                  </span>
                                )}
                                {row.edited_by_name && (
                                  <div className="mt-1 text-[9px] text-amber-600 bg-amber-50 border border-amber-100 rounded-md px-1.5 py-1">
                                    <p className="flex items-center gap-0.5">
                                      <Pencil className="w-2.5 h-2.5 shrink-0" />
                                      Diedit oleh <span className="font-bold">{row.edited_by_name}</span>
                                      {row.edited_at && <span className="text-amber-400 ml-1">· {fmtDateTime(row.edited_at)}</span>}
                                    </p>
                                    {row.edit_reason && (
                                      <p className="mt-0.5 text-amber-700 italic">&quot;{row.edit_reason}&quot;</p>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="px-3.5 py-3">
                              <span className="text-[12px] text-gray-700">{row.merk ?? "—"}</span>
                            </td>
                            <td className="px-3.5 py-3 text-right">
                              <span className="font-mono font-bold text-[13px] tabular-nums text-violet-700">
                                {Number(row.jangkauan).toLocaleString("id-ID")}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 text-center">
                              {fotos.length > 0 ? (
                                <div className="inline-flex gap-1 justify-center">
                                  {fotos.map((url, fi) => (
                                    <button key={fi} onClick={() => setPreviewFoto(url)} className="inline-flex">
                                      <img
                                        src={url}
                                        alt={`bukti-${fi}`}
                                        className="w-9 h-9 object-cover rounded-lg border border-gray-200 cursor-pointer hover:scale-110 transition-transform"
                                      />
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <ImageIcon className="w-4 h-4 text-gray-200 inline" />
                              )}
                            </td>
                            <td className="px-3.5 py-3">
                              <span className="text-[11px] text-gray-600">{row.created_by_name ?? "—"}</span>
                            </td>
                            <td className="px-3 pr-5 py-3 text-center">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  onClick={() => setEditRow(row)}
                                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-gray-300 hover:text-amber-500 hover:bg-amber-50 transition-colors"
                                  title="Edit"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => deleteRow(row.id)}
                                  className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                                  title="Hapus"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Footer total */}
                <div className="px-4 sm:px-5 py-3.5 border-t border-gray-100 bg-gray-50/40 flex items-center justify-between">
                  <p className="text-[11px] text-gray-400 font-medium">
                    Menampilkan <span className="font-bold text-gray-600">{rows.length}</span> laporan
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Total Jangkauan</span>
                    <span className="font-mono font-black text-sm tabular-nums text-violet-700">
                      {summary.totalJangkauan.toLocaleString("id-ID")}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* History Hapus — collapsible section */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-gray-50 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDeletedHistory((v) => !v)}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between hover:bg-gray-50/50 transition-colors"
            >
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-gray-400" />
                <span className="text-sm font-bold text-gray-700">History Hapus</span>
                {deletedRows.length > 0 && (
                  <span className="text-[10px] font-bold bg-red-50 text-red-600 border border-red-100 px-1.5 py-0.5 rounded-full">
                    {deletedRows.length}
                  </span>
                )}
              </div>
              <svg className={`w-4 h-4 text-gray-400 transition-transform ${showDeletedHistory ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {showDeletedHistory && (
              <DeletedHistoryView rows={deletedRows} loading={deletedLoading} onPreviewFoto={setPreviewFoto} />
            )}
          </div>
        </>
      )}

      {/* Modals */}
      {showFormModal && (
        <AwarenessFormModal
          refreshKey={refreshKey}
          onClose={() => setShowFormModal(false)}
          onSuccess={refreshAll}
        />
      )}
      {editRow && (
        <AwarenessEditModal
          row={editRow}
          onClose={() => setEditRow(null)}
          onSuccess={() => { setEditRow(null); refreshAll(); }}
        />
      )}
      {showBrandModal && (
        <TambahTokoModal
          onClose={() => setShowBrandModal(false)}
          onSuccess={() => {
            setShowBrandModal(false);
            setRefreshKey((k) => k + 1);
            if (view === "laporan") setShowFormModal(true);
          }}
        />
      )}
      {platformModalCtx && (
        <TambahPlatformModal
          brandId={platformModalCtx.brandId}
          brandName={platformModalCtx.brandName}
          onClose={() => setPlatformModalCtx(null)}
          onSuccess={() => {
            setPlatformModalCtx(null);
            setRefreshKey((k) => k + 1);
            if (view === "laporan") setShowFormModal(true);
          }}
        />
      )}
      {accountModalCtx && (
        <TambahAkunModal
          brandPlatformId={accountModalCtx.brandPlatformId}
          platformName={accountModalCtx.platformName}
          brandName={accountModalCtx.brandName}
          onClose={() => setAccountModalCtx(null)}
          onSuccess={() => {
            setAccountModalCtx(null);
            setRefreshKey((k) => k + 1);
            if (view === "laporan") setShowFormModal(true);
          }}
        />
      )}

      {/* Preview foto fullscreen */}
      {previewFoto && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-gray-900/70" onClick={() => setPreviewFoto(null)}>
          <button className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/20 text-white flex items-center justify-center hover:bg-white/30"
            onClick={() => setPreviewFoto(null)}>
            <X className="w-5 h-5" />
          </button>
          <img src={previewFoto} alt="preview" className="max-w-full max-h-[85vh] rounded-xl shadow-2xl" />
        </div>
      )}
    </div>
  );
}

function DeletedHistoryView({
  rows, loading, onPreviewFoto,
}: {
  rows: AwarenessRow[];
  loading: boolean;
  onPreviewFoto: (url: string) => void;
}) {
  return (
    <div className="border-t border-gray-100">

      {loading ? (
        <div className="p-4 sm:p-5 space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse flex gap-3 px-4 py-3">
              {[56, 80, 72, 72, 64, 44].map((w, j) => (
                <div key={j} className="h-3 rounded-full bg-gray-100" style={{ width: w }} />
              ))}
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-12 flex flex-col items-center text-center px-6">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center mb-3 ring-1 ring-gray-100">
            <History className="w-6 h-6 text-gray-300" />
          </div>
          <p className="text-sm font-medium text-gray-700">Belum ada data yang dihapus</p>
        </div>
      ) : (
        <>
          {/* Mobile */}
          <div className="sm:hidden divide-y divide-gray-50">
            {rows.map((row) => {
              const fotos = parseFotoUrls(row.foto_bukti_url);
              return (
                <div key={row.id} className="relative p-4 pl-5 space-y-2 opacity-70">
                  <span className="absolute left-0 top-0 h-full w-1 bg-red-300" />
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-100">
                      DIHAPUS
                    </span>
                    <span className="text-[10px] font-mono text-gray-400">{fmtTanggalShort(row.tanggal)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-gray-900 truncate">{row.account?.name ?? "—"}</p>
                      <span className="inline-flex text-[10px] text-gray-500">
                        {row.account?.platform?.name ?? "—"} · {row.account?.platform?.brand?.name ?? "—"}
                      </span>
                    </div>
                    <p className="font-mono font-bold text-base tabular-nums text-gray-500 line-through shrink-0">
                      {Number(row.jangkauan).toLocaleString("id-ID")}
                    </p>
                  </div>
                  <p className="text-[9px] text-red-600 bg-red-50 border border-red-100 rounded-lg px-2 py-1">
                    <Trash2 className="w-2.5 h-2.5 inline mr-0.5" />
                    Dihapus oleh <span className="font-bold">{row.deleted_by_name ?? "Tidak diketahui"}</span>
                    {row.deleted_at && <> · {fmtDateTime(row.deleted_at)}</>}
                  </p>
                  {fotos.length > 0 && (
                    <div className="flex gap-1.5">
                      {fotos.map((url, fi) => (
                        <button key={fi} onClick={() => onPreviewFoto(url)}>
                          <img src={url} alt={`foto-${fi}`} className="w-8 h-8 object-cover rounded-lg border border-gray-200 opacity-60" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: 760 }}>
              <thead>
                <tr className="bg-gray-50/80 border-b-2 border-gray-100">
                  {["No", "Tanggal", "Platform", "Brand", "Akun", "Jangkauan", "Dihapus Oleh", "Waktu Hapus"].map((label, i) => (
                    <th key={i} className="px-3.5 py-3.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap text-left first:pl-5 last:pr-5">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map((row, idx) => {
                  const fotos = parseFotoUrls(row.foto_bukti_url);
                  return (
                    <tr key={row.id} className={`opacity-70 ${idx % 2 === 1 ? "bg-gray-50/40" : ""}`}>
                      <td className="pl-5 pr-3 py-3">
                        <span className="text-[11px] font-semibold text-gray-400">{idx + 1}</span>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span className="text-[11px] font-semibold text-gray-600">{fmtTanggalShort(row.tanggal)}</span>
                      </td>
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 border border-violet-100">
                          {row.account?.platform?.name ?? "—"}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <span className="text-[12px] text-gray-700">{row.account?.platform?.brand?.name ?? "—"}</span>
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex items-center gap-2">
                          <span className="text-[12px] text-gray-700">{row.account?.name ?? "—"}</span>
                          {fotos.length > 0 && (
                            <div className="inline-flex gap-0.5">
                              {fotos.map((url, fi) => (
                                <button key={fi} onClick={() => onPreviewFoto(url)}>
                                  <img src={url} alt="" className="w-6 h-6 object-cover rounded border border-gray-200 opacity-60" />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-3">
                        <span className="font-mono font-bold text-[12px] tabular-nums text-gray-500 line-through">
                          {Number(row.jangkauan).toLocaleString("id-ID")}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <span className="text-[11px] font-semibold text-red-600">
                          {row.deleted_by_name ?? "Tidak diketahui"}
                        </span>
                      </td>
                      <td className="px-3.5 pr-5 py-3 whitespace-nowrap">
                        <span className="text-[10px] text-gray-400 font-mono">
                          {row.deleted_at ? fmtDateTime(row.deleted_at) : "—"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 sm:px-5 py-3.5 border-t border-gray-100 bg-gray-50/40">
            <p className="text-[11px] text-gray-400 font-medium">
              Total <span className="font-bold text-gray-600">{rows.length}</span> laporan dihapus
            </p>
          </div>
        </>
      )}
    </div>
  );
}

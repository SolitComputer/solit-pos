// src/app/dashboard/cc-reports/analisa/page.tsx
"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { isStale, AUTO_SYNC_STALE_MINUTES, SYNC_STATUS_META } from "@/lib/ccMetrics";
import {
  ANALISA_FILTERS, PLATFORM_COLOR, BRAND_TABS, BRAND_META, CC_BRANDS, DEFAULT_BRAND,
  fmtCompact, fmtDateTime, fmtMinutes, matchFilter, wibDateStr, isDateStr,
  type AnalisaFilter, type BrandFilter, type CCAnalytics,
} from "@/lib/ccReports";

const AnalisaProcessChart = dynamic(() => import("./AnalisaProcessChart"), {
  ssr: false,
  loading: () => <div className="h-[300px] animate-pulse rounded-2xl bg-gray-50" />,
});

const PROCESS_SEGMENTS = [
  { key: "takeMinutes", label: "Take", color: "#7c3aed" },
  { key: "handoffMinutes", label: "Serah ke Editor", color: "#f59e0b" },
  { key: "editMinutes", label: "Editing", color: "#10b981" },
] as const;

const DETAIL_PAGE_SIZE = 10;

const SELECT =
  "mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-bold text-gray-800 outline-none transition focus:ring-4 focus:ring-gray-900/5 sm:w-auto";
const DATEINPUT =
  "mt-1 block rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-bold text-gray-800 outline-none transition focus:ring-4 focus:ring-gray-900/5";
const LABEL = "text-[10px] font-bold uppercase tracking-widest text-gray-400";

type ConnHealth = {
  connected: boolean;
  accountName: string | null;
  daysLeft: number | null;
  level: "OK" | "WARN" | "DEAD";
  error: string | null;
};

export default function CCAnalisaPage() {
  const [data, setData] = useState<CCAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [live, setLive] = useState(false);
  const [lastPulse, setLastPulse] = useState<Date | null>(null);

  const [filter, setFilter] = useState<AnalisaFilter>("ALL");
  const [brand, setBrand] = useState<BrandFilter>("ALL");

  // Rentang tanggal (preset dihapus — hanya pilih tanggal)
  const today = useMemo(() => wibDateStr(), []);
  const [from, setFrom] = useState<string>(today);
  const [to, setTo] = useState<string>(today);

  const [visible, setVisible] = useState(DETAIL_PAGE_SIZE);

  const [ttBrands, setTtBrands] = useState<Record<string, ConnHealth>>({});
  const [igBrands, setIgBrands] = useState<Record<string, ConnHealth>>({});
  const [ttFlash, setTtFlash] = useState<{ ok: boolean; msg: string } | null>(null);

  const [igForm, setIgForm] = useState<string | null>(null);
  const [igInput, setIgInput] = useState<{ token: string; igUserId: string }>({ token: "", igUserId: "" });
  const [igSaving, setIgSaving] = useState(false);

  useEffect(() => {
    fetch("/api/cc-reports/tiktok/status")
      .then((r) => r.json())
      .then((j) => j.success && j.brands && setTtBrands(j.brands))
      .catch(() => { });

    fetch("/api/cc-reports/instagram/status")
      .then((r) => r.json())
      .then((j) => j.success && j.brands && setIgBrands(j.brands))
      .catch(() => { });

    const sp = new URLSearchParams(window.location.search);
    const tiktok = sp.get("tiktok");
    if (tiktok) {
      setTtFlash({ ok: tiktok === "ok", msg: sp.get("msg") ?? "" });
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // ── Query string analytics (selalu custom date) ───────────────────────────
  const query = useMemo(() => {
    const sp = new URLSearchParams({ range: "custom" });
    if (brand !== "ALL") sp.set("brand", brand);
    if (isDateStr(from)) {
      sp.set("from", from);
      sp.set("to", isDateStr(to) ? to : from);
    }
    return sp.toString();
  }, [brand, from, to]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/cc-reports/analytics?${query}&_cb=${Date.now()}`, {
        signal,
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) setData(json as CCAnalytics);
    } catch {
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const c = new AbortController();
    load(c.signal);
    setVisible(DETAIL_PAGE_SIZE);
    return () => c.abort();
  }, [load]);

  // ── Auto-sync kalau metrik basi ───────────────────────────────────────────
  const autoSynced = useRef(false);
  useEffect(() => {
    if (!data || autoSynced.current || syncing) return;
    if (!isStale(data.lastSyncedAt, AUTO_SYNC_STALE_MINUTES)) return;
    autoSynced.current = true;
    (async () => {
      setSyncing(true);
      try {
        await fetch(`/api/cc-reports/sync?stale=${AUTO_SYNC_STALE_MINUTES}`, { method: "POST" });
        await load();
      } catch { /* diamkan */ } finally {
        setSyncing(false);
      }
    })();
  }, [data, syncing, load]);

  useEffect(() => {
    if (!live) return;
    let stop = false;
    const pulse = async () => {
      if (stop) return;
      try {
        await fetch("/api/cc-reports/sync?force=1", { method: "POST", cache: "no-store" });
        if (stop) return;
        await load();
        setLastPulse(new Date());
      } catch { /* diamkan */ }
    };
    pulse();
    const t = setInterval(pulse, 60_000);
    return () => { stop = true; clearInterval(t); };
  }, [live, load]);

  const reloadIgStatus = async () => {
    try {
      const j = await (await fetch("/api/cc-reports/instagram/status")).json();
      if (j.success && j.brands) setIgBrands(j.brands);
    } catch { /* diamkan */ }
  };

  const submitIgSeed = async (brand: string) => {
    if (!igInput.token.trim() || !igInput.igUserId.trim()) {
      alert("Token dan IG User ID wajib diisi");
      return;
    }
    setIgSaving(true);
    try {
      const res = await fetch("/api/cc-reports/instagram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand, token: igInput.token.trim(), igUserId: igInput.igUserId.trim() }),
      });
      const j = await res.json();
      if (!j.success) {
        alert(j.error ?? "Gagal menghubungkan Instagram");
        return;
      }
      alert(`Instagram brand ${brand} terhubung${j.accountName ? ` · @${j.accountName}` : ""}`);
      setIgForm(null);
      setIgInput({ token: "", igUserId: "" });
      await reloadIgStatus();
    } finally {
      setIgSaving(false);
    }
  };

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/cc-reports/sync?force=1", { method: "POST", cache: "no-store" });
      const json = await res.json();
      if (!json.success) {
        alert(json.error ?? "Gagal sync");
        return;
      }
      await load();
      setLastPulse(new Date());
      if (json.failed > 0) {
        alert(
          `Sync selesai — OK: ${json.ok}, sebagian: ${json.partial ?? 0}, gagal: ${json.failed}.\n` +
          `Cek banner kuning untuk posting yang bermasalah.`
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  const processData = useMemo(() => {
    if (!data) return [];
    return data.process.rows
      .filter((r) => r.takeMinutes || r.handoffMinutes || r.editMinutes)
      .slice(0, 8)
      .map((r) => ({
        name: r.title,
        takeMinutes: r.takeMinutes ?? 0,
        handoffMinutes: r.handoffMinutes ?? 0,
        editMinutes: r.editMinutes ?? 0,
      }));
  }, [data]);

  const summary = data?.process.summary;

  // Rincian per konten — urut terbaru → terlama dari API, difilter platform
  const detailRows = useMemo(() => {
    if (!data) return [];
    return data.contents.filter((c) =>
      Object.keys(c.perPlatform).some((p) => matchFilter(p, filter))
    );
  }, [data, filter]);

  return (
    <DashboardLayout>
      <div className="min-h-screen bg-white px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">

          {/* ── Hasil connect TikTok (flash dari callback) ── */}
          {ttFlash && (
            <div className={`mb-4 flex items-center justify-between gap-2 rounded-2xl border p-3 text-xs font-medium ${
              ttFlash.ok ? "border-emerald-100 bg-emerald-50 text-emerald-800"
                         : "border-red-100 bg-red-50 text-red-800"}`}>
              <span className="min-w-0">
                {ttFlash.msg || (ttFlash.ok ? "Berhasil terhubung" : "Gagal menghubungkan")}
              </span>
              <button onClick={() => setTtFlash(null)}
                className="flex-shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold opacity-70 hover:opacity-100">
                Tutup
              </button>
            </div>
          )}

          {/* ── Koneksi TikTok per Brand ── */}
          <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
              <p className="text-xs font-black text-gray-700">Koneksi TikTok per Brand</p>
              <span className="text-[10px] text-gray-400">
                Metrik TikTok otomatis hanya untuk konten dari akun brand yang terhubung.
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {CC_BRANDS.map((b) => {
                const h = ttBrands[b];
                const level = h?.level ?? "DEAD";
                const statusDot =
                  level === "OK" ? "bg-emerald-500" : level === "WARN" ? "bg-amber-500" : "bg-red-400";
                return (
                  <div key={b}
                    className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50/60 px-2.5 py-2">
                    <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                      style={{ background: BRAND_META[b].color }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-gray-800">{BRAND_META[b].label}</p>
                      <p className="truncate text-[10px] text-gray-400">
                        {level === "OK"
                          ? `@${h?.accountName ?? "?"}${h?.daysLeft != null ? ` · aman ${h.daysLeft} hr` : ""}`
                          : level === "WARN"
                            ? (h?.error ?? "perlu perhatian")
                            : "belum terhubung"}
                      </p>
                    </div>
                    <span className={`h-2 w-2 flex-shrink-0 rounded-full ${statusDot}`} />
                    {level !== "OK" && (
                      <a href={`/api/cc-reports/tiktok/connect?brand=${encodeURIComponent(b)}`}
                        className="flex-shrink-0 rounded-lg bg-gray-900 px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-gray-800">
                        {level === "DEAD" ? "Hubungkan" : "Perbarui"}
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── Koneksi Instagram per Brand ── */}
          <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
              <p className="text-xs font-black text-gray-700">Koneksi Instagram per Brand</p>
              <span className="text-[10px] text-gray-400">
                Tempel long-lived token + IG User ID tiap brand. Token diperbarui otomatis.
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {CC_BRANDS.map((b) => {
                const h = igBrands[b];
                const level = h?.level ?? "DEAD";
                const statusDot =
                  level === "OK" ? "bg-emerald-500" : level === "WARN" ? "bg-amber-500" : "bg-red-400";
                const open = igForm === b;
                return (
                  <div key={b} className="rounded-xl border border-gray-100 bg-gray-50/60 px-2.5 py-2">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                        style={{ background: BRAND_META[b].color }} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-gray-800">{BRAND_META[b].label}</p>
                        <p className="truncate text-[10px] text-gray-400">
                          {level === "OK"
                            ? `@${h?.accountName ?? "?"}${h?.daysLeft != null ? ` · aman ${h.daysLeft} hr` : ""}`
                            : level === "WARN"
                              ? (h?.error ?? "perlu perhatian")
                              : "belum terhubung"}
                        </p>
                      </div>
                      <span className={`h-2 w-2 flex-shrink-0 rounded-full ${statusDot}`} />
                      <button
                        onClick={() => { setIgForm(open ? null : b); setIgInput({ token: "", igUserId: "" }); }}
                        className="flex-shrink-0 rounded-lg bg-gray-900 px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-gray-800"
                      >
                        {open ? "Tutup" : level === "OK" ? "Ganti" : "Hubungkan"}
                      </button>
                    </div>

                    {open && (
                      <div className="mt-2 space-y-1.5 border-t border-gray-100 pt-2">
                        <input
                          value={igInput.igUserId}
                          onChange={(e) => setIgInput((s) => ({ ...s, igUserId: e.target.value }))}
                          placeholder="IG User ID (angka)"
                          className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:ring-4 focus:ring-gray-900/5"
                        />
                        <textarea
                          value={igInput.token}
                          onChange={(e) => setIgInput((s) => ({ ...s, token: e.target.value }))}
                          placeholder="Long-lived access token"
                          rows={2}
                          className="w-full resize-none rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:ring-4 focus:ring-gray-900/5"
                        />
                        <button
                          onClick={() => submitIgSeed(b)}
                          disabled={igSaving}
                          className="w-full rounded-lg bg-emerald-600 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40"
                        >
                          {igSaving ? "Menyimpan…" : "Simpan & Hubungkan"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── Posting bermasalah ── */}
          {data && data.problems.length > 0 && (
            <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
              <p className="text-xs font-black text-amber-900">
                 {data.problems.length} posting metriknya belum akurat
                {data.issues.partial > 0 && ` · ${data.issues.partial} sebagian`}
                {data.issues.error > 0 && ` · ${data.issues.error} gagal`}
              </p>
              <ul className="mt-2 space-y-1">
                {data.problems.slice(0, 5).map((p) => (
                  <li key={`${p.report_id}-${p.platform}-${p.post_url ?? ""}`}
                    className="truncate text-[11px] font-medium text-amber-800">
                    <b>{p.title}</b> · {p.platform} — {p.sync_error ?? SYNC_STATUS_META[p.sync_status].label}
                  </li>
                ))}
              </ul>
              <Link href="/dashboard/cc-reports/laporan"
                className="mt-2 inline-block rounded-lg bg-amber-900 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-amber-800">
                Lengkapi di Laporan Kerja →
              </Link>
            </div>
          )}

          {/* ── Header ── */}
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="min-w-0">
              <h1 className="text-xl font-black tracking-tight text-gray-900 sm:text-2xl">Analisa Konten</h1>
              <p className="text-sm text-gray-500">
                {data?.rangeLabel ?? "Memuat…"}
                {lastPulse ? (
                  <span className="ml-1 font-bold text-emerald-600">
                    · diperbarui {lastPulse.toLocaleTimeString("id-ID", {
                      hour: "2-digit", minute: "2-digit", second: "2-digit",
                    })}
                  </span>
                ) : (
                  data?.lastSyncedAt && (
                    <span className="ml-1 text-gray-400">
                      · sync terakhir {new Date(data.lastSyncedAt).toLocaleString("id-ID", {
                        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
                      })}
                    </span>
                  )
                )}
              </p>
            </div>

            <div className="ml-auto flex flex-shrink-0 items-center gap-2">
              <button
                onClick={() => setLive((v) => !v)}
                title="Tarik ulang metrik otomatis tiap 60 detik"
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  live
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-gray-200 bg-white text-gray-500 hover:border-gray-300 hover:text-gray-800"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${live ? "animate-pulse bg-emerald-500" : "bg-gray-300"}`} />
                {live ? "Realtime ON" : "Realtime"}
              </button>

              <button
                onClick={handleSyncAll}
                disabled={syncing}
                className="rounded-xl bg-gray-900 px-4 py-2 text-sm font-bold text-white transition hover:bg-gray-800 disabled:opacity-40"
              >
                {syncing ? "Menarik data…" : "↻ Sync Metrik"}
              </button>
            </div>
          </div>

          {/* ── Filter: Brand + Platform (dropdown) + Rentang tanggal ── */}
          <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-gray-50/70 p-3.5">
            <div>
              <label className={LABEL}>Brand Toko</label>
              <select value={brand} onChange={(e) => setBrand(e.target.value as BrandFilter)} className={SELECT}>
                {BRAND_TABS.map((b) => (<option key={b.key} value={b.key}>{b.label}</option>))}
              </select>
            </div>
            <div>
              <label className={LABEL}>Platform</label>
              <select value={filter} onChange={(e) => setFilter(e.target.value as AnalisaFilter)} className={SELECT}>
                {ANALISA_FILTERS.map((f) => (<option key={f.key} value={f.key}>{f.label}</option>))}
              </select>
            </div>
            <div>
              <label className={LABEL}>Dari Tanggal</label>
              <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className={DATEINPUT} />
            </div>
            <div>
              <label className={LABEL}>Sampai Tanggal</label>
              <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={DATEINPUT} />
            </div>
            <button
              onClick={() => { setFrom(today); setTo(today); }}
              className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-600 transition hover:bg-gray-50"
            >
              Reset ke hari ini
            </button>
            <p className="ml-auto text-[11px] text-gray-400">Isi tanggal yang sama untuk melihat 1 hari saja.</p>
          </div>

          {/* ── Rincian per konten × platform ── */}
          <div className="mb-5 rounded-3xl border border-gray-100 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-black text-gray-900">Rincian per Konten &amp; Platform</h2>
              {detailRows.length > 0 && (
                <span className="text-[11px] font-bold text-gray-400">
                  {Math.min(visible, detailRows.length)} / {detailRows.length} konten · terbaru dulu
                </span>
              )}
            </div>

            {loading ? (
              <div className="h-48 animate-pulse rounded-2xl bg-gray-50" />
            ) : detailRows.length === 0 ? (
              <EmptyState text="Belum ada konten terposting pada filter ini." compact />
            ) : (
              <>
                <div className="space-y-3">
                  {detailRows.slice(0, visible).map((c) => {
                    const stats = Object.values(c.perPlatform).filter((s) => matchFilter(s.platform, filter));
                    const brandList = (c.brands?.length ? c.brands : [c.brand]).filter(Boolean);
                    return (
                      <div key={c.report_id} className="rounded-2xl border border-gray-100 p-3.5">
                        <div className="mb-2.5 flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex flex-shrink-0 flex-wrap gap-1">
                              {brandList.map((b) => {
                                const bm = BRAND_META[b] ?? BRAND_META[DEFAULT_BRAND];
                                return (
                                  <span key={b} className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${bm.className}`}>
                                    {bm.label}
                                  </span>
                                );
                              })}
                            </span>
                            <p className="truncate text-sm font-black text-gray-900">{c.title}</p>
                          </div>
                          <div className="flex flex-shrink-0 flex-col items-end gap-0.5">
                            <span className="text-[11px] font-bold text-gray-500">{fmtDateTime(c.created_at)}</span>
                            <span className="text-[10px] font-bold text-gray-400">{stats.length} platform</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {stats.map((s) => {
                            const hasInterest = (s.reposts || 0) > 0 || (s.shares || 0) > 0 || (s.saves || 0) > 0;
                            return (
                              <div key={s.platform}
                                className="rounded-xl bg-gray-50/70 p-3 ring-1 ring-gray-100"
                                style={{ borderLeft: `3px solid ${PLATFORM_COLOR[s.platform] ?? "#6b7280"}` }}>
                                <div className="mb-2 flex items-center justify-between">
                                  <span className="text-xs font-black text-gray-800">{s.platform}</span>
                                  {s.post_url && (
                                    <a href={s.post_url} target="_blank" rel="noopener noreferrer"
                                      className="text-[10px] font-bold text-violet-600 hover:underline">
                                      Buka ↗
                                    </a>
                                  )}
                                </div>
                                <div className="grid grid-cols-3 gap-1 text-center">
                                  <MicroStat label="View" value={s.views} />
                                  <MicroStat label="Like" value={s.likes} />
                                  <MicroStat label="Komen" value={s.comments} />
                                </div>
                                {hasInterest && (
                                  <div className="mt-2 grid grid-cols-3 gap-1 border-t border-gray-100 pt-2 text-center">
                                    <MicroStat label="Repost" value={s.reposts} />
                                    <MicroStat label="Share" value={s.shares} />
                                    <MicroStat label="Simpan" value={s.saves} />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {visible < detailRows.length && (
                  <button
                    onClick={() => setVisible((v) => v + DETAIL_PAGE_SIZE)}
                    className="mt-4 w-full rounded-xl border border-gray-200 py-2.5 text-xs font-bold text-gray-600 transition hover:bg-gray-50"
                  >
                    Muat {Math.min(DETAIL_PAGE_SIZE, detailRows.length - visible)} konten lagi ↓
                  </button>
                )}
              </>
            )}
          </div>

          {/* ── Analisa proses pengerjaan ── */}
          <div className="rounded-3xl border border-gray-100 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-gray-900">Analisa Proses Pengerjaan</h2>
                <p className="text-xs text-gray-400">
                  Durasi take → serah ke editor → editing, per konten (menit).
                </p>
              </div>
              <div className="flex flex-wrap gap-4 text-right">
                <MiniStat label="Rata Take" value={fmtMinutes(summary?.avgTake)} />
                <MiniStat label="Rata Serah" value={fmtMinutes(summary?.avgHandoff)} />
                <MiniStat label="Rata Edit" value={fmtMinutes(summary?.avgEdit)} />
                <MiniStat label="Rata Total" value={fmtMinutes(summary?.avgTotal)} />
              </div>
            </div>

            <div className="mb-3 flex flex-wrap gap-3">
              {PROCESS_SEGMENTS.map((s) => (
                <span key={s.key} className="flex items-center gap-1.5 text-[11px] font-bold text-gray-500">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
                  {s.label}
                </span>
              ))}
            </div>

            {loading ? (
              <div className="h-[300px] animate-pulse rounded-2xl bg-gray-50" />
            ) : processData.length === 0 ? (
              <EmptyState text="Belum ada konten dengan jam take / edit terisi." compact />
            ) : (
              <AnalisaProcessChart processData={processData} />
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

/* ── Sub-komponen ─────────────────────────────────────────────────────────── */

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">{label}</p>
      <p className="text-lg font-black tabular-nums text-gray-900">{value}</p>
    </div>
  );
}

function MicroStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-[9px] font-bold uppercase tracking-wide text-gray-400">{label}</p>
      <p className="text-sm font-black tabular-nums text-gray-900">{fmtCompact(value)}</p>
    </div>
  );
}

function EmptyState({ text, compact }: { text: string; compact?: boolean }) {
  return <p className={`text-center text-sm text-gray-400 ${compact ? "py-12" : "py-24"}`}>{text}</p>;
}
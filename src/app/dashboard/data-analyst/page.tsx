"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BarChart3, RefreshCw, Calendar, Layers, Store, Globe, X, ChevronDown } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { todayWibDate } from "@/lib/marketing-report";
import MarketingFunnel, { type FunnelStage } from "./MarketingFunnel";
import AwarenessTree from "./AwarenessTree";
import MerkTree from "./MerkTree";

interface FunnelData {
  awareness: number;
  interest: number;
  decision: number;
  action: number;
}

const DIVISIONS = [
  { key: "marketing" as const, label: "Marketing", icon: BarChart3 },
] as const;
type DivisionKey = (typeof DIVISIONS)[number]["key"];

function fmtTanggalShort(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("id-ID", {
    day: "2-digit", month: "2-digit", year: "2-digit",
  });
}

export default function DataAnalystPage() {
  const [division, setDivision] = useState<DivisionKey>("marketing");
  const [period, setPeriod] = useState<"today" | "week" | "month">("month");
  // bulan spesifik yang dipilih user (format "YYYY-MM"). null = pakai preset di atas.
  const [monthValue, setMonthValue] = useState<string | null>(null);
  const [funnel, setFunnel] = useState<FunnelData>({
    awareness: 0, interest: 0, decision: 0, action: 0,
  });
  const [activeStage, setActiveStage] = useState<FunnelStage | null>(null);
  const [treeView, setTreeView] = useState<"brand" | "platform">("brand");
  const [merkStage, setMerkStage] = useState<"awareness" | "interest">("awareness");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const { customFrom, customTo } = useMemo(() => {
    const today = todayWibDate();
    const pad = (n: number) => String(n).padStart(2, "0");

    // ── user pilih bulan spesifik → full bulan itu (tapi gak lewat hari ini) ──
    if (monthValue) {
      const [y, m] = monthValue.split("-").map(Number);
      const lastDay = new Date(y, m, 0).getDate(); // hari terakhir bulan m
      let to = `${monthValue}-${pad(lastDay)}`;
      if (to > today) to = today; // bulan berjalan: cap di hari ini
      return { customFrom: `${monthValue}-01`, customTo: to };
    }

    if (period === "today") return { customFrom: today, customTo: today };
    if (period === "week") {
      const [y, m, d] = today.split("-").map(Number);
      const dt = new Date(y, m - 1, d - 6);
      return {
        customFrom: `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`,
        customTo: today,
      };
    }
    return { customFrom: today.slice(0, 8) + "01", customTo: today };
  }, [period, monthValue]);

  const fetchFunnel = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const params = new URLSearchParams();
      if (customFrom) params.set("from", customFrom);
      if (customTo) params.set("to", customTo);
      const endpoint =
        division === "marketing"
          ? `/api/data-analyst/marketing-funnel?${params.toString()}`
          : "";
      if (!endpoint) {
        setFunnel({ awareness: 0, interest: 0, decision: 0, action: 0 });
        return;
      }
      const res = await fetch(endpoint, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Gagal memuat");
      setFunnel(json.data as FunnelData);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [customFrom, customTo, division]);

  useEffect(() => {
    fetchFunnel();
  }, [fetchFunnel]);

  const periodLabel = monthValue
    ? new Date(Number(monthValue.slice(0, 4)), Number(monthValue.slice(5, 7)) - 1, 1)
      .toLocaleDateString("id-ID", { month: "long", year: "numeric" })
    : `${fmtTanggalShort(customFrom)} — ${fmtTanggalShort(customTo)}`;

  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-5 p-3 sm:p-6 pb-16">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3.5">
          <div className="min-w-0 flex items-start gap-3">
            <span className="mt-0.5 w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center shrink-0 shadow-lg shadow-indigo-300/40 ring-1 ring-white/40">
              <Layers className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">Data Analyst</h1>
              <p className="text-gray-400 text-xs sm:text-sm mt-1 max-w-lg leading-relaxed">
                Dashboard analitik lintas divisi — Lihat performa Marketing, Sales, Service, dan lainnya
                dalam satu tempat (read-only).
              </p>
            </div>
          </div>
          <button
            onClick={fetchFunnel}
            className="flex items-center justify-center gap-1.5 h-10 px-3 sm:px-4 rounded-full text-xs sm:text-sm font-medium bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>

        {/* Division switcher */}
        <div className="flex items-center gap-1 bg-white border border-gray-100 shadow-sm ring-1 ring-gray-50 rounded-full p-1 w-fit max-w-full overflow-x-auto">
          {DIVISIONS.map((d) => {
            const Icon = d.icon;
            const isActive = division === d.key;
            return (
              <button
                key={d.key}
                onClick={() => setDivision(d.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 h-9 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap focus:outline-none ${isActive
                    ? "bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-sm shadow-indigo-300/40"
                    : "text-gray-500 hover:text-gray-800 hover:bg-gray-50"
                  }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {d.label}
              </button>
            );
          })}
          <span className="inline-flex items-center gap-1 px-3 text-[11px] text-gray-300 italic">
            + divisi lain segera
          </span>
        </div>

        {/* Period filter */}
        <div className="rounded-3xl bg-white border border-gray-100 shadow-sm ring-1 ring-gray-50 px-4 py-3.5 sm:px-6 sm:py-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="relative inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-full cursor-pointer transition-colors hover:bg-indigo-100" title="Klik untuk pilih bulan">
              <Calendar className="w-3 h-3" />
              {periodLabel}
              <ChevronDown className="w-3 h-3 opacity-60" />
              <input
                type="month"
                value={monthValue ?? ""}
                max={todayWibDate().slice(0, 7)}
                onChange={(e) => setMonthValue(e.target.value || null)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                aria-label="Pilih bulan"
              />
            </label>
          </div>
          <div className="inline-flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-full p-1">
            {([
              { key: "today" as const, label: "Hari Ini" },
              { key: "week" as const, label: "Mingguan" },
              { key: "month" as const, label: "Bulanan" },
            ]).map((t) => (
              <button
                key={t.key}
                onClick={() => { setPeriod(t.key); setMonthValue(null); }}
                className={`px-3 h-8 rounded-full text-[11px] font-semibold transition-colors ${period === t.key && !monthValue
                    ? "bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-sm"
                    : "text-gray-500 hover:text-gray-800 hover:bg-white"
                  }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p className="flex items-center gap-1.5 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
          </p>
        )}

        {/* Marketing Funnel + Panel Merk */}
        {division === "marketing" && (
          <div className="rounded-3xl bg-white border border-gray-100 shadow-sm ring-1 ring-gray-50 overflow-hidden">
            {/* Card header */}
            <div className="px-5 sm:px-6 py-4 border-b border-gray-100">
              <h2 className="text-base font-bold text-gray-900">Marketing Funnel</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Atas: funnel Marketing. Bawah: funnel Merk → Toko → Platform. Klik bagian funnel untuk detail per toko/platform.
              </p>
            </div>

            {/* Funnel Marketing (atas) */}
            <div className="p-4 sm:p-6 flex items-center justify-center">
              <MarketingFunnel
                data={funnel}
                loading={loading}
                onStageClick={(stage) =>
                  setActiveStage((prev) => (prev === stage ? null : stage))
                }
                activeStage={activeStage}
              />
            </div>

            {/* Funnel Merk (bawah) */}
            <div className="border-t border-gray-100 bg-gradient-to-br from-gray-50 via-indigo-50/30 to-violet-50/20">
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-gray-800">Funnel Merk</h3>
                    <p className="text-[11px] text-gray-400">Merk → Toko → Platform</p>
                  </div>
                  <div className="inline-flex items-center gap-1 bg-gray-100 rounded-full p-1 border border-gray-200">
                    <button
                      onClick={() => setMerkStage("awareness")}
                      className={`px-3 h-7 rounded-full text-[11px] font-semibold transition-all ${merkStage === "awareness"
                          ? "bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-sm"
                          : "text-gray-500 hover:text-gray-800 hover:bg-white"
                        }`}
                    >
                      Awareness
                    </button>
                    <button
                      onClick={() => setMerkStage("interest")}
                      className={`px-3 h-7 rounded-full text-[11px] font-semibold transition-all ${merkStage === "interest"
                          ? "bg-gradient-to-br from-pink-600 to-rose-500 text-white shadow-sm"
                          : "text-gray-500 hover:text-gray-800 hover:bg-white"
                        }`}
                    >
                      Interest
                    </button>
                  </div>
                </div>
                <div className="max-w-xl mx-auto">
                  <MerkTree from={customFrom} to={customTo} stage={merkStage} />
                </div>
              </div>
            </div>

            {/* Drill per toko/platform (muncul saat klik funnel) */}
            {activeStage && (
              <div className="border-t border-gray-100 bg-gradient-to-br from-gray-50 via-indigo-50/30 to-violet-50/20 animate-[fadeIn_0.35s_ease-out]">
                <div className="px-5 sm:px-6 py-3.5 flex items-center justify-between flex-wrap gap-3 border-b border-gray-100">
                  <h3 className="text-sm font-bold text-gray-800 capitalize">Detail {activeStage} per toko/platform</h3>
                  <div className="flex items-center gap-2">
                    {(activeStage === "awareness" || activeStage === "interest") && (
                      <div className="inline-flex items-center gap-1 bg-gray-100 rounded-full p-1 border border-gray-200">
                        <button
                          onClick={() => setTreeView("brand")}
                          className={`inline-flex items-center gap-1.5 px-3 h-7 rounded-full text-[11px] font-semibold transition-all ${treeView === "brand"
                              ? "bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-sm"
                              : "text-gray-500 hover:text-gray-800 hover:bg-white"
                            }`}
                        >
                          <Store className="w-3 h-3" /> Toko
                        </button>
                        <button
                          onClick={() => setTreeView("platform")}
                          className={`inline-flex items-center gap-1.5 px-3 h-7 rounded-full text-[11px] font-semibold transition-all ${treeView === "platform"
                              ? "bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-sm"
                              : "text-gray-500 hover:text-gray-800 hover:bg-white"
                            }`}
                        >
                          <Globe className="w-3 h-3" /> Platform
                        </button>
                      </div>
                    )}
                    <button
                      onClick={() => setActiveStage(null)}
                      className="w-7 h-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-200 hover:text-gray-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="p-4 sm:p-6 min-h-[300px]">
                  <AwarenessTree
                    from={customFrom}
                    to={customTo}
                    view={treeView}
                    stage={activeStage}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Hint */}
        <p className="text-[11px] text-gray-400 text-center italic">
          Panel Merk & funnel terhubung otomatis dengan tab Awareness di Laporan Marketing.
        </p>
      </div>
    </DashboardLayout>
  );
}
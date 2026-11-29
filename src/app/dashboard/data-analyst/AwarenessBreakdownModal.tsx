"use client";
import { useEffect, useMemo, useState } from "react";
import { X, Eye, Store, Layers, Loader2, AlertTriangle, Megaphone, Clapperboard } from "lucide-react";

type Source = "marketing" | "konten";

interface BreakdownRow {
  source: Source;
  brand: string;
  platform: string;
  account: string;
  total: number;
}

interface Props {
  from: string;
  to: string;
  periodLabel: string;
  onClose: () => void;
}

const SOURCE_META: Record<Source, { label: string; icon: typeof Megaphone; cls: string }> = {
  marketing: { label: "Dari Marketing", icon: Megaphone, cls: "bg-violet-50 text-violet-700 border-violet-100" },
  konten: { label: "Dari Konten", icon: Clapperboard, cls: "bg-rose-50 text-rose-700 border-rose-100" },
};

// root → source → child → { total, accounts }
type Grouped = Map<string, Map<Source, Map<string, { total: number; accounts: { name: string; total: number }[] }>>>;

function groupRows(rows: BreakdownRow[], rootKey: "brand" | "platform", childKey: "brand" | "platform"): Grouped {
  const map: Grouped = new Map();
  for (const r of rows) {
    const root = r[rootKey];
    const child = r[childKey];
    if (!map.has(root)) map.set(root, new Map());
    const sm = map.get(root)!;
    if (!sm.has(r.source)) sm.set(r.source, new Map());
    const cm = sm.get(r.source)!;
    if (!cm.has(child)) cm.set(child, { total: 0, accounts: [] });
    const e = cm.get(child)!;
    e.total += r.total;
    e.accounts.push({ name: r.account, total: r.total });
  }
  return map;
}

function sumRoot(sources: Map<Source, Map<string, { total: number }>>): number {
  let s = 0;
  for (const children of sources.values())
    for (const v of children.values()) s += v.total;
  return s;
}

export default function AwarenessBreakdownModal({ from, to, periodLabel, onClose }: Props) {
  const [view, setView] = useState<"brand" | "platform">("brand");
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        setLoading(true); setError("");
        const params = new URLSearchParams();
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const res = await fetch(`/api/data-analyst/awareness-breakdown?${params}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal");
        setRows(json.data.breakdown as BreakdownRow[]);
        setTotal(json.data.total);
      } catch (err: any) { setError(err.message); } finally { setLoading(false); }
    })();
  }, [from, to]);

  const byBrand = useMemo(() => groupRows(rows, "brand", "platform"), [rows]);
  const byPlatform = useMemo(() => groupRows(rows, "platform", "brand"), [rows]);

  const activeGroup = view === "brand" ? byBrand : byPlatform;
  const childLabel = view === "brand" ? "Platform" : "Toko";
  const RootIcon = view === "brand" ? Store : Layers;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] sm:mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-500 flex items-center justify-center">
              <Eye className="w-4 h-4 text-white" />
            </span>
            <div>
              <h2 className="font-bold text-gray-900 text-base">Awareness Breakdown</h2>
              <p className="text-xs text-gray-400 mt-0.5">{periodLabel} · Total {total.toLocaleString("id-ID")}</p>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2 tab view */}
        <div className="px-5 pt-3 flex-shrink-0">
          <div className="inline-flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-full p-1">
            <button onClick={() => setView("brand")}
              className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-semibold ${view === "brand" ? "bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white" : "text-gray-500 hover:bg-white"}`}>
              <Store className="w-3.5 h-3.5" /> Group by Toko
            </button>
            <button onClick={() => setView("platform")}
              className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-semibold ${view === "platform" ? "bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white" : "text-gray-500 hover:bg-white"}`}>
              <Layers className="w-3.5 h-3.5" /> Group by Platform
            </button>
          </div>
        </div>

        {/* Legend pembeda sumber */}
        <div className="px-5 pt-2 flex items-center gap-3 flex-shrink-0 text-[10px] text-gray-400">
          <span className="inline-flex items-center gap-1"><Megaphone className="w-3 h-3 text-violet-500" /> Marketing (jangkauan)</span>
          <span className="inline-flex items-center gap-1"><Clapperboard className="w-3 h-3 text-rose-500" /> Konten (views)</span>
        </div>

        <div className="overflow-y-auto flex-1 p-5">
          {error && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-3">
              <AlertTriangle className="w-3.5 h-3.5" /> {error}
            </p>
          )}
          {loading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-violet-500" />
            </div>
          ) : activeGroup.size === 0 ? (
            <p className="text-center text-sm text-gray-400 py-10">Belum ada data awareness pada periode ini.</p>
          ) : (
            <div className="space-y-3">
              {Array.from(activeGroup.entries())
                .map(([rootName, sources]) => ({ rootName, sources, rootTotal: sumRoot(sources) }))
                .sort((a, b) => b.rootTotal - a.rootTotal)
                .map(({ rootName, sources, rootTotal }) => {
                  const pct = total > 0 ? ((rootTotal / total) * 100).toFixed(1) : "0.0";
                  return (
                    <div key={rootName} className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
                      {/* Root header */}
                      <div className="px-4 py-3 bg-gradient-to-r from-violet-50 to-fuchsia-50 flex items-center justify-between border-b border-violet-100">
                        <div className="flex items-center gap-2 min-w-0">
                          <RootIcon className="w-4 h-4 text-violet-600 flex-shrink-0" />
                          <p className="text-sm font-bold text-gray-900 truncate">{rootName}</p>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="text-[10px] text-violet-700 font-semibold bg-white/70 px-2 py-0.5 rounded-full">{pct}%</span>
                          <span className="text-sm font-bold text-violet-800 tabular-nums">{rootTotal.toLocaleString("id-ID")}</span>
                        </div>
                      </div>

                      {/* Section per sumber: Marketing dulu, lalu Konten */}
                      {(["marketing", "konten"] as Source[])
                        .filter((src) => sources.has(src))
                        .map((src) => {
                          const children = sources.get(src)!;
                          const srcTotal = Array.from(children.values()).reduce((s, v) => s + v.total, 0);
                          const sm = SOURCE_META[src];
                          const SrcIcon = sm.icon;
                          return (
                            <div key={src}>
                              <div className={`flex items-center justify-between px-4 py-1.5 border-b ${sm.cls}`}>
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                                  <SrcIcon className="w-3.5 h-3.5" /> {sm.label}
                                </span>
                                <span className="text-[11px] font-bold tabular-nums">{srcTotal.toLocaleString("id-ID")}</span>
                              </div>
                              <div className="divide-y divide-gray-100">
                                {Array.from(children.entries())
                                  .sort((a, b) => b[1].total - a[1].total)
                                  .map(([childName, { total: childTotal, accounts }]) => (
                                    <div key={childName} className="px-4 py-2.5">
                                      <div className="flex items-center justify-between mb-1">
                                        <span className="text-xs font-semibold text-gray-700">{childLabel}: {childName}</span>
                                        <span className="text-xs font-bold text-gray-900 tabular-nums">{childTotal.toLocaleString("id-ID")}</span>
                                      </div>
                                      <ul className="pl-3 space-y-0.5">
                                        {accounts.sort((a, b) => b.total - a.total).map((a, i) => (
                                          <li key={i} className="flex items-center justify-between text-[11px] text-gray-500">
                                            <span className="truncate"><span className="text-gray-300 mr-1">└</span>{a.name}</span>
                                            <span className="tabular-nums font-semibold text-gray-600">{a.total.toLocaleString("id-ID")}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  ))}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
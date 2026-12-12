"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, AlertTriangle, ChevronRight, ChevronLeft, Store, Globe, X } from "lucide-react";
import AwarenessTree from "./AwarenessTree";

interface BreakdownRow {
  merk?: string | null;
  brand: string;
  platform: string;
  account: string;
  total: number;
}

type FunnelStage = "awareness" | "interest" | "decision" | "action";
interface Item { name: string; awareness: number; interest: number; decision: number; action: number }

const fmt = (n: number) => Number(n).toLocaleString("id-ID");
const merksOf = (r: BreakdownRow): string[] =>
  r.merk ? r.merk.split(",").map((s) => s.trim()).filter(Boolean) : [];

const STAGES: FunnelStage[] = ["awareness", "interest", "decision", "action"];

// ── Geometri funnel (sama persis dengan Marketing Funnel) ─────────────────────
const VB_W = 800, VB_H = 540;
const F_TOP = 20, F_BOT = 20, F_GAP = 6;
const F_TOPW = 720, F_BOTW = 150;
const F_MINFRAC = 0.15;
const F_CORNER = 16;
const ROOT_GAP = 18;

function roundedPolygonPath(pts: [number, number][], r: number): string {
  const n = pts.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const dx1 = prev[0] - curr[0], dy1 = prev[1] - curr[1];
    const l1 = Math.hypot(dx1, dy1);
    const dx2 = next[0] - curr[0], dy2 = next[1] - curr[1];
    const l2 = Math.hypot(dx2, dy2);
    const cr = Math.min(r, l1 / 2, l2 / 2);
    const p1x = curr[0] + (cr * dx1) / l1;
    const p1y = curr[1] + (cr * dy1) / l1;
    const p2x = curr[0] + (cr * dx2) / l2;
    const p2y = curr[1] + (cr * dy2) / l2;
    d += i === 0 ? `M${p1x},${p1y}` : `L${p1x},${p1y}`;
    d += `Q${curr[0]},${curr[1]} ${p2x},${p2y}`;
  }
  return d + "Z";
}

function buildFunnel(values: Record<FunnelStage, number>) {
  const cx = VB_W / 2;
  const vals = STAGES.map((s) => Math.max(0, Number(values[s]) || 0));
  const sumV = vals.reduce((a, b) => a + b, 0);
  const rest = 1 - F_MINFRAC * STAGES.length;
  const raw = vals.map((v) => F_MINFRAC + rest * (sumV > 0 ? v / sumV : 0));
  const sumRaw = raw.reduce((a, b) => a + b, 0) || 1;
  const fracs = raw.map((f) => f / sumRaw);
  const totalH = VB_H - F_TOP - F_BOT - F_GAP * (STAGES.length - 1);
  const widthAt = (y: number) =>
    F_TOPW + (F_BOTW - F_TOPW) * ((y - F_TOP) / (VB_H - F_TOP - F_BOT));

  let y = F_TOP;
  return STAGES.map((stage, i) => {
    const h = fracs[i] * totalH;
    const yTop = y, yBot = y + h;
    const wTop = widthAt(yTop), wBot = widthAt(yBot);
    const pts: [number, number][] = [
      [cx - wTop / 2, yTop],
      [cx + wTop / 2, yTop],
      [cx + wBot / 2, yBot],
      [cx - wBot / 2, yBot],
    ];
    y = yBot + F_GAP;
    const textY = yTop + h / 2;
    const edgeX = cx - widthAt(textY) / 2;
    return { stage, path: roundedPolygonPath(pts, F_CORNER), textY, edgeX, value: vals[i] };
  });
}

const STAGE_META: Record<FunnelStage, { label: string; from: string; to: string }> = {
  awareness: { label: "Awareness", from: "#6366F1", to: "#818CF8" },
  interest:  { label: "Interest",  from: "#EC4899", to: "#F472B6" },
  decision:  { label: "Decision",  from: "#F59E0B", to: "#FBBF24" },
  action:    { label: "Action",    from: "#10B981", to: "#34D399" },
};

function MiniFunnel({ uid, title, data, clickable, onClick }: {
  uid: string; title: string; data: Item; clickable: boolean; onClick?: () => void;
}) {
  const bands = buildFunnel(data);
  return (
    <div className="flex flex-col items-center w-full">
      <p className="text-xs font-bold text-gray-800 mb-1 text-center truncate max-w-full px-1" title={title}>{title}</p>
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        className={`w-full h-auto max-w-[280px] ${clickable ? "cursor-pointer group" : ""}`}
        onClick={clickable ? onClick : undefined}
        role={clickable ? "button" : "img"}
        aria-label={title}
      >
        <defs>
          {(Object.entries(STAGE_META) as [FunnelStage, typeof STAGE_META.awareness][]).map(([k, m]) => (
            <linearGradient key={k} id={`${uid}-${k}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={m.from} />
              <stop offset="100%" stopColor={m.to} />
            </linearGradient>
          ))}
        </defs>

        {/* Band */}
        {bands.map((band) => {
          const meta = STAGE_META[band.stage];
          const value = data[band.stage];
          return (
            <g key={band.stage} className={clickable ? "transition-all duration-300 group-hover:brightness-110" : ""}>
              <path d={band.path} fill={`url(#${uid}-${band.stage})`} />
              <text x={VB_W / 2} y={band.textY - 6} textAnchor="middle" fill="white" fontSize="15" fontWeight="700" letterSpacing="1" style={{ pointerEvents: "none" }}>
                {meta.label.toUpperCase()}
              </text>
              <text x={VB_W / 2} y={band.textY + 22} textAnchor="middle" fill="white" fontSize="26" fontWeight="800" style={{ pointerEvents: "none" }}>
                {fmt(value)}
              </text>
            </g>
          );
        })}

        {/* "Akar": konversi antar tahap */}
        {bands.slice(0, -1).map((b, i) => {
          const next = bands[i + 1];
          if (b.value <= 0) return null;
          const convStep = (next.value / b.value) * 100;
          const xBr = Math.max(44, Math.min(b.edgeX, next.edgeX) - ROOT_GAP);
          const midY = (b.textY + next.textY) / 2;
          return (
            <g key={`root-${b.stage}`} style={{ pointerEvents: "none" }}>
              <path
                d={`M${b.edgeX - 2},${b.textY} H${xBr} V${next.textY} H${next.edgeX - 2}`}
                fill="none" className="stroke-slate-400 dark:stroke-slate-500"
                strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
              />
              <text x={xBr - 6} y={midY} textAnchor="end" dominantBaseline="middle"
                className="fill-slate-600 dark:fill-slate-300" fontSize="15" fontWeight="700">
                {convStep.toFixed(1)}%
              </text>
            </g>
          );
        })}
      </svg>
      {clickable && (
        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-gray-400 mt-0.5">
          Klik untuk detail <ChevronRight className="w-3 h-3" />
        </span>
      )}
    </div>
  );
}

export default function MerkTree({ from, to }: { from: string; to: string }) {
  const [awRows, setAwRows] = useState<BreakdownRow[]>([]);
  const [inRows, setInRows] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [merkSel, setMerkSel] = useState<string | null>(null);
  const [view, setView] = useState<"toko" | "platform">("toko");

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setError("");
        const url = (st: string) => {
          const p = new URLSearchParams();
          p.set("stage", st);
          if (from) p.set("from", from);
          if (to) p.set("to", to);
          return `/api/data-analyst/funnel-breakdown?${p}`;
        };
        const [aw, inr] = await Promise.all([
          fetch(url("awareness"), { cache: "no-store" }).then((r) => r.json()),
          fetch(url("interest"), { cache: "no-store" }).then((r) => r.json()),
        ]);
        if (!aw.success) throw new Error(aw.message || "Gagal");
        setAwRows(aw.data.breakdown as BreakdownRow[]);
        setInRows(inr.success ? (inr.data.breakdown as BreakdownRow[]) : []);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Gagal memuat");
      } finally {
        setLoading(false);
      }
    })();
  }, [from, to]);

  useEffect(() => { setMerkSel(null); }, [from, to]);

  const merkItems = useMemo<Item[]>(() => {
    // Gabung merk yang namanya sama walau beda huruf besar/kecil ("Hp" & "HP" → 1).
    const aw = new Map<string, number>();
    const inr = new Map<string, number>();
    const display = new Map<string, string>(); // key(UPPERCASE) → nama tampil
    const norm = (s: string) => s.trim().toUpperCase();
    const add = (map: Map<string, number>, raw: string, val: number) => {
      const key = norm(raw);
      if (!display.has(key)) display.set(key, raw.trim());
      map.set(key, (map.get(key) ?? 0) + val);
    };
    for (const r of awRows) for (const k of merksOf(r)) add(aw, k, r.total);
    for (const r of inRows) for (const k of merksOf(r)) add(inr, k, r.total);
    const keys = new Set<string>([...aw.keys(), ...inr.keys()]);
    return [...keys]
      .map((key) => ({ name: display.get(key) ?? key, awareness: aw.get(key) ?? 0, interest: inr.get(key) ?? 0, decision: 0, action: 0 }))
      .sort((a, b) => b.awareness - a.awareness || b.interest - a.interest);
  }, [awRows, inRows]);

  const selected = merkItems.find((m) => m.name === merkSel) ?? null;

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-indigo-500" /></div>;
  if (error) return <div className="flex items-center gap-1.5 text-xs text-red-500 px-3 py-6"><AlertTriangle className="w-3.5 h-3.5" /> {error}</div>;

  // ── Klik 1 merk → segitiga (kiri) + tree detail AwarenessTree (kanan) ──
  if (merkSel && selected) {
    return (
      <div className="flex flex-col lg:flex-row gap-6 lg:items-start">
        <div className="lg:w-[260px] shrink-0 flex flex-col items-center">
          <MiniFunnel uid="mk-sel" title={selected.name} data={selected} clickable={false} />
          <button onClick={() => setMerkSel(null)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500 hover:text-gray-800 mt-2">
            <ChevronLeft className="w-3 h-3" /> Kembali ke semua merk
          </button>
        </div>

        <div className="flex-1 min-w-0 border-t lg:border-t-0 lg:border-l border-gray-100 pt-4 lg:pt-0 lg:pl-6">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
            <h3 className="text-sm font-bold text-gray-800">Detail {selected.name} per toko/platform</h3>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1 bg-gray-100 rounded-full p-1 border border-gray-200">
                <button onClick={() => setView("toko")} className={`inline-flex items-center gap-1.5 px-3 h-7 rounded-full text-[11px] font-semibold transition-all ${view === "toko" ? "bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-sm" : "text-gray-500 hover:text-gray-800 hover:bg-white"}`}>
                  <Store className="w-3 h-3" /> Toko
                </button>
                <button onClick={() => setView("platform")} className={`inline-flex items-center gap-1.5 px-3 h-7 rounded-full text-[11px] font-semibold transition-all ${view === "platform" ? "bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-sm" : "text-gray-500 hover:text-gray-800 hover:bg-white"}`}>
                  <Globe className="w-3 h-3" /> Platform
                </button>
              </div>
              <button onClick={() => setMerkSel(null)} className="w-7 h-7 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-200 hover:text-gray-600">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <AwarenessTree from={from} to={to} view={view === "toko" ? "brand" : "platform"} merk={merkSel} />
        </div>
      </div>
    );
  }

  // ── Grid semua merk ──
  return (
    <div>
      <div className="mb-3 text-[11px]"><span className="font-semibold text-indigo-600">Merk</span></div>
      {merkItems.length === 0 ? (
        <p className="text-center text-sm text-gray-400 py-10">Belum ada data ber-merk pada periode ini.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 justify-items-center py-2">
          {merkItems.map((it, i) => (
            <MiniFunnel key={it.name} uid={`mk-${i}`} title={it.name} data={it} clickable onClick={() => setMerkSel(it.name)} />
          ))}
        </div>
      )}
    </div>
  );
}
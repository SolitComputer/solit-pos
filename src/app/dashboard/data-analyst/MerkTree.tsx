"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, AlertTriangle, ChevronRight, ChevronLeft } from "lucide-react";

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

// ── Bentuk segitiga: sama persis dengan Marketing Funnel ──────────────────────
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

const BANDS: { pts: [number, number][]; stage: FunnelStage; textY: number }[] = [
  { pts: [[40, 40], [760, 40], [678, 147], [122, 147]], stage: "awareness", textY: 88 },
  { pts: [[125, 151], [675, 151], [593, 258], [207, 258]], stage: "interest", textY: 199 },
  { pts: [[210, 262], [590, 262], [508, 369], [292, 369]], stage: "decision", textY: 310 },
  { pts: [[295, 373], [505, 373], [400, 505]], stage: "action", textY: 428 },
];

const STAGE_META: Record<FunnelStage, { label: string; from: string; to: string }> = {
  awareness: { label: "Awareness", from: "#6366F1", to: "#818CF8" },
  interest:  { label: "Interest",  from: "#EC4899", to: "#F472B6" },
  decision:  { label: "Decision",  from: "#F59E0B", to: "#FBBF24" },
  action:    { label: "Action",    from: "#10B981", to: "#34D399" },
};

function MiniFunnel({ uid, title, data, clickable, onClick }: {
  uid: string; title: string; data: Item; clickable: boolean; onClick?: () => void;
}) {
  return (
    <div className="flex flex-col items-center w-full">
      <p className="text-xs font-bold text-gray-800 mb-1 text-center truncate max-w-full px-1" title={title}>{title}</p>
      <svg
        viewBox="0 0 800 540"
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
        {BANDS.map((band) => {
          const meta = STAGE_META[band.stage];
          const value = data[band.stage];
          const path = roundedPolygonPath(band.pts, 10);
          return (
            <g key={band.stage} className={clickable ? "transition-all duration-300 group-hover:brightness-110" : ""}>
              <path d={path} fill={`url(#${uid}-${band.stage})`} />
              <text x="400" y={band.textY - 6} textAnchor="middle" fill="white" fontSize="17" fontWeight="700" letterSpacing="1" style={{ pointerEvents: "none" }}>
                {meta.label.toUpperCase()}
              </text>
              <text x="400" y={band.textY + 24} textAnchor="middle" fill="white" fontSize="30" fontWeight="800" style={{ pointerEvents: "none" }}>
                {fmt(value)}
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
  const [tokoSel, setTokoSel] = useState<string | null>(null);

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
        // Ambil Awareness + Interest sekaligus (buat 2 tahap teratas tiap segitiga)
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

  useEffect(() => { setMerkSel(null); setTokoSel(null); }, [from, to]);

  const { level, items, back } = useMemo(() => {
    const sumBy = (
      keysOf: (r: BreakdownRow) => string[],
      pred: (r: BreakdownRow) => boolean
    ): Item[] => {
      const aw = new Map<string, number>();
      const inr = new Map<string, number>();
      for (const r of awRows) if (pred(r)) for (const k of keysOf(r)) aw.set(k, (aw.get(k) ?? 0) + r.total);
      for (const r of inRows) if (pred(r)) for (const k of keysOf(r)) inr.set(k, (inr.get(k) ?? 0) + r.total);
      const keys = new Set<string>([...aw.keys(), ...inr.keys()]);
      return [...keys]
        .map((name) => ({ name, awareness: aw.get(name) ?? 0, interest: inr.get(name) ?? 0, decision: 0, action: 0 }))
        .sort((a, b) => b.awareness - a.awareness || b.interest - a.interest);
    };

    if (!merkSel) {
      // Level 1: per merk (1 baris bisa banyak merk → di-split; tanpa merk di-skip otomatis)
      return { level: 1 as const, items: sumBy(merksOf, () => true), back: null };
    }
    if (!tokoSel) {
      // Level 2: Toko di dalam merk terpilih
      return {
        level: 2 as const,
        items: sumBy((r) => [r.brand || "—"], (r) => merksOf(r).includes(merkSel)),
        back: () => setMerkSel(null),
      };
    }
    // Level 3: Platform di dalam merk + toko terpilih
    return {
      level: 3 as const,
      items: sumBy((r) => [r.platform || "—"], (r) => merksOf(r).includes(merkSel) && (r.brand || "—") === tokoSel),
      back: () => setTokoSel(null),
    };
  }, [awRows, inRows, merkSel, tokoSel]);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-indigo-500" /></div>;
  if (error) return <div className="flex items-center gap-1.5 text-xs text-red-500 px-3 py-6"><AlertTriangle className="w-3.5 h-3.5" /> {error}</div>;

  const clickable = level < 3;
  const onPick = (name: string) => {
    if (level === 1) setMerkSel(name);
    else if (level === 2) setTokoSel(name);
  };

  return (
    <div>
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 mb-3 text-[11px] flex-wrap">
        <button onClick={() => { setMerkSel(null); setTokoSel(null); }} className={`font-semibold ${!merkSel ? "text-indigo-600" : "text-gray-400 hover:text-indigo-600"}`}>Merk</button>
        {merkSel && (<><ChevronRight className="w-3 h-3 text-gray-300" /><button onClick={() => setTokoSel(null)} className={`font-semibold ${merkSel && !tokoSel ? "text-violet-600" : "text-gray-400 hover:text-violet-600"}`}>{merkSel}</button></>)}
        {tokoSel && (<><ChevronRight className="w-3 h-3 text-gray-300" /><span className="font-semibold text-emerald-600">{tokoSel}</span></>)}
      </div>

      {back && (
        <button onClick={back} className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500 hover:text-gray-800 mb-3">
          <ChevronLeft className="w-3 h-3" /> Kembali
        </button>
      )}

      {items.length === 0 ? (
        <p className="text-center text-sm text-gray-400 py-10">Belum ada data ber-merk pada periode ini.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 justify-items-center py-2">
          {items.map((it, i) => (
            <MiniFunnel
              key={it.name}
              uid={`mk-${level}-${i}`}
              title={it.name}
              data={it}
              clickable={clickable}
              onClick={() => onPick(it.name)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
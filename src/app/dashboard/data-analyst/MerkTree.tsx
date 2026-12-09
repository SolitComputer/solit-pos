"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, AlertTriangle, ChevronRight, ChevronLeft, Package, Store, Globe } from "lucide-react";

interface BreakdownRow {
  merk?: string | null;
  brand: string;
  platform: string;
  account: string;
  total: number;
  likes?: number;
  comments?: number;
  reposts?: number;
  shares?: number;
  saves?: number;
  views?: number;
}

type M = { total: number; likes: number; comments: number; reposts: number; shares: number; saves: number; views: number };
const emptyM = (): M => ({ total: 0, likes: 0, comments: 0, reposts: 0, shares: 0, saves: 0, views: 0 });
function addM(m: M, r: BreakdownRow) {
  m.total += r.total;
  m.likes += r.likes ?? 0;
  m.comments += r.comments ?? 0;
  m.reposts += r.reposts ?? 0;
  m.shares += r.shares ?? 0;
  m.saves += r.saves ?? 0;
  m.views += r.views ?? 0;
}

const COLORS = [
  "from-indigo-500 to-blue-600",
  "from-pink-500 to-rose-500",
  "from-amber-500 to-orange-500",
  "from-emerald-500 to-teal-500",
  "from-violet-500 to-purple-600",
  "from-sky-500 to-cyan-600",
  "from-fuchsia-500 to-pink-600",
  "from-lime-500 to-green-600",
];
const fmt = (n: number) => Number(n).toLocaleString("id-ID");
const merkOf = (r: { merk?: string | null }): string | null => (r.merk && r.merk.trim() ? r.merk.trim() : null);
const norm = (s: string | null | undefined) => (s && s.trim() ? s.trim() : "Tanpa Merk");

export default function MerkTree({ from, to, stage = "awareness" }: { from: string; to: string; stage?: string }) {
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [merkSel, setMerkSel] = useState<string | null>(null);
  const [tokoSel, setTokoSel] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        setError("");
        const p = new URLSearchParams();
        p.set("stage", stage);
        if (from) p.set("from", from);
        if (to) p.set("to", to);
        const res = await fetch(`/api/data-analyst/funnel-breakdown?${p}`, { cache: "no-store" });
        const j = await res.json();
        if (!res.ok || !j.success) throw new Error(j.message || "Gagal");
        setRows(j.data.breakdown as BreakdownRow[]);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Gagal memuat");
      } finally {
        setLoading(false);
      }
    })();
  }, [from, to, stage]);

  useEffect(() => {
    setMerkSel(null);
    setTokoSel(null);
  }, [stage, from, to]);

  const isInterest = stage === "interest";

   const { level, segs, back } = useMemo(() => {
    // 1 baris bisa punya banyak merk ("Acer, Asus") → dipisah koma
    const merksOf = (r: BreakdownRow): string[] =>
      (r.merk ? r.merk.split(",").map((s) => s.trim()).filter(Boolean) : []);

    if (!merkSel) {
      // Level 1: tiap baris dihitung ke SETIAP merk-nya; tanpa merk di-skip
      const map = new Map<string, M>();
      for (const r of rows) {
        for (const mk of merksOf(r)) {
          if (!map.has(mk)) map.set(mk, emptyM());
          addM(map.get(mk)!, r);
        }
      }
      const segs = [...map].map(([name, m]) => ({ name, m })).sort((a, b) => b.m.total - a.m.total);
      return { level: 1 as const, segs, back: null };
    }

    const groupBy = (predicate: (r: BreakdownRow) => boolean, keyOf: (r: BreakdownRow) => string) => {
      const map = new Map<string, M>();
      for (const r of rows) {
        if (!predicate(r)) continue;
        const k = keyOf(r);
        if (!map.has(k)) map.set(k, emptyM());
        addM(map.get(k)!, r);
      }
      return [...map].map(([name, m]) => ({ name, m })).sort((a, b) => b.m.total - a.m.total);
    };

    if (!tokoSel) {
      return { level: 2 as const, segs: groupBy((r) => merksOf(r).includes(merkSel), (r) => r.brand || "—"), back: () => setMerkSel(null) };
    }
    return {
      level: 3 as const,
      segs: groupBy((r) => merksOf(r).includes(merkSel) && (r.brand || "—") === tokoSel, (r) => r.platform || "—"),
    back: () => setTokoSel(null),
    };
  }, [rows, merkSel, tokoSel]);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-indigo-500" /></div>;
  if (error) return <div className="flex items-center gap-1.5 text-xs text-red-500 px-3 py-6"><AlertTriangle className="w-3.5 h-3.5" /> {error}</div>;

  const Icon = level === 1 ? Package : level === 2 ? Store : Globe;
  const clickable = level < 3;
  const onSeg = (name: string) => {
    if (level === 1) setMerkSel(name);
    else if (level === 2) setTokoSel(name);
  };
  const n = segs.length;
  const widthFor = (i: number) => (n <= 1 ? 100 : 100 - i * (58 / (n - 1)));

  return (
    <div>
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 mb-2 text-[11px] flex-wrap">
        <button onClick={() => { setMerkSel(null); setTokoSel(null); }} className={`font-semibold ${!merkSel ? "text-indigo-600" : "text-gray-400 hover:text-indigo-600"}`}>Merk</button>
        {merkSel && (<><ChevronRight className="w-3 h-3 text-gray-300" /><button onClick={() => setTokoSel(null)} className={`font-semibold ${merkSel && !tokoSel ? "text-violet-600" : "text-gray-400 hover:text-violet-600"}`}>{merkSel}</button></>)}
        {tokoSel && (<><ChevronRight className="w-3 h-3 text-gray-300" /><span className="font-semibold text-emerald-600">{tokoSel}</span></>)}
      </div>

      {back && (
        <button onClick={back} className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500 hover:text-gray-800 mb-2">
          <ChevronLeft className="w-3 h-3" /> Kembali
        </button>
      )}

      {segs.length === 0 ? (
        <p className="text-center text-sm text-gray-400 py-10">Belum ada data ber-merk pada periode ini.</p>
      ) : (
        <div className="flex flex-col items-center gap-1.5 py-2">
          {segs.map((s, i) => (
            <button
              key={s.name}
              onClick={() => clickable && onSeg(s.name)}
              style={{ width: `${widthFor(i)}%` }}
              title={s.name}
              className={`relative mx-auto rounded-lg bg-gradient-to-br ${COLORS[i % COLORS.length]} text-white px-3 py-2.5 shadow-sm transition-all min-w-[160px] ${clickable ? "hover:brightness-110 hover:shadow-md cursor-pointer" : "cursor-default"}`}
            >
              <div className="flex items-center justify-center gap-1.5">
                <Icon className="w-3 h-3 opacity-90 shrink-0" />
                <span className="text-[11px] font-bold truncate">{s.name}</span>
                {clickable && <ChevronRight className="w-3 h-3 opacity-80 shrink-0" />}
              </div>
              <div className="text-center text-[13px] font-black tabular-nums mt-0.5">
                {fmt(s.m.total)}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Interest: metrik per platform */}
      {isInterest && level === 3 && segs.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {segs.map((s) => (
            <div key={`met-${s.name}`} className="rounded-lg border border-gray-100 bg-gray-50/60 px-3 py-2">
              <p className="text-[11px] font-semibold text-gray-600 mb-1.5">{s.name}</p>
              <div className="grid grid-cols-5 gap-1">
                <Metric label="Like" value={s.m.likes} color="text-rose-500" bg="bg-rose-50" />
                <Metric label="Komentar" value={s.m.comments} color="text-amber-500" bg="bg-amber-50" />
                <Metric label="Repost" value={s.m.reposts} color="text-sky-500" bg="bg-sky-50" />
                <Metric label="Share" value={s.m.shares} color="text-violet-500" bg="bg-violet-50" />
                <Metric label="Simpan" value={s.m.saves} color="text-emerald-500" bg="bg-emerald-50" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, color, bg }: { label: string; value: number; color: string; bg: string }) {
  return (
    <div className={`rounded-md ${bg} p-1.5 text-center`}>
      <p className={`text-xs font-bold tabular-nums ${color}`}>{fmt(value)}</p>
      <p className="text-[8px] font-bold uppercase tracking-wider text-gray-400 mt-0.5">{label}</p>
    </div>
  );
}
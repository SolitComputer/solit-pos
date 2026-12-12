"use client";

export type FunnelStage = "awareness" | "interest" | "decision" | "action";

interface FunnelData {
  awareness: number;
  interest: number;
  decision: number;
  action: number;
}

interface Props {
  data: FunnelData;
  loading?: boolean;
  onStageClick?: (stage: FunnelStage) => void;
  activeStage?: FunnelStage | null;
}

const STAGES: FunnelStage[] = ["awareness", "interest", "decision", "action"];

// ── Geometri funnel ───────────────────────────────────────────────────────────
// Tinggi tiap band PROPORSIONAL ke nilainya, alas TUMPUL, sudut MEMBULAT.
const VB_W = 800, VB_H = 540;
const F_TOP = 20, F_BOT = 20, F_GAP = 6;
const F_TOPW = 720, F_BOTW = 150;
const F_MINFRAC = 0.15;
const F_CORNER = 16;
const ROOT_GAP = 18; // jarak garis "akar" dari tepi band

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
    const edgeX = cx - widthAt(textY) / 2; // tepi kiri band di tengah band
    return { stage, path: roundedPolygonPath(pts, F_CORNER), textY, edgeX, value: vals[i] };
  });
}

const INSTANCE = `mf-${Math.random().toString(36).slice(2, 8)}`;

const STAGE_META: Record<FunnelStage, { label: string; from: string; to: string }> = {
  awareness: { label: "Awareness", from: "#6366F1", to: "#818CF8" },
  interest:  { label: "Interest",  from: "#EC4899", to: "#F472B6" },
  decision:  { label: "Decision",  from: "#F59E0B", to: "#FBBF24" },
  action:    { label: "Action",    from: "#10B981", to: "#34D399" },
};

function pct(part: number, whole: number): string {
  if (!whole) return "—";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

export default function MarketingFunnel({ data, loading, onStageClick, activeStage }: Props) {
  const conv = pct(data.action, data.awareness);
  const isOpen = !!activeStage;
  const bands = buildFunnel(data);

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        className={`w-full h-auto transition-all duration-500 ${isOpen ? "max-w-[280px]" : "max-w-md"} ${loading ? "opacity-50" : ""}`}
        role="img"
        aria-label="Marketing funnel visualization"
      >
        <defs>
          {(Object.entries(STAGE_META) as [FunnelStage, typeof STAGE_META.awareness][]).map(([k, m]) => (
            <linearGradient key={k} id={`${INSTANCE}-${k}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={m.from} />
              <stop offset="100%" stopColor={m.to} />
            </linearGradient>
          ))}
          <filter id={`${INSTANCE}-shadow`} x="-4%" y="-4%" width="108%" height="112%">
            <feDropShadow dx="0" dy="2" stdDeviation="4" floodColor="#000" floodOpacity="0.08" />
          </filter>
        </defs>

        {/* ── Band funnel ── */}
        {bands.map((band) => {
          const meta = STAGE_META[band.stage];
          const value = data[band.stage];
          const clickable = !!onStageClick;
          const isActive = activeStage === band.stage;
          const dim = isOpen && !isActive;

          return (
            <g
              key={band.stage}
              onClick={clickable ? () => onStageClick(band.stage) : undefined}
              style={clickable ? { cursor: "pointer" } : undefined}
              className={clickable ? "group" : ""}
            >
              <path
                d={band.path}
                fill={`url(#${INSTANCE}-${band.stage})`}
                filter={`url(#${INSTANCE}-shadow)`}
                className={`transition-all duration-300 ${dim ? "opacity-40" : ""} ${clickable ? "group-hover:brightness-110" : ""}`}
              />
              {isActive && (
                <path d={band.path} fill="transparent" stroke="white" strokeWidth="3" strokeDasharray="7 4" className="opacity-80" />
              )}

              <text x={VB_W / 2} y={band.textY - 6} textAnchor="middle" fill="white" fontSize="13" fontWeight="700" letterSpacing="1.5" className={dim ? "opacity-60" : ""} style={{ pointerEvents: "none" }}>
                {meta.label.toUpperCase()}
              </text>
              <text x={VB_W / 2} y={band.textY + 20} textAnchor="middle" fill="white" fontSize="26" fontWeight="800" className={dim ? "opacity-60" : ""} style={{ pointerEvents: "none" }}>
                {Number(value).toLocaleString("id-ID")}
              </text>
            </g>
          );
        })}

        {/* ── "Akar": konversi antar tahap, di kiri funnel ── */}
        {!isOpen && bands.slice(0, -1).map((b, i) => {
          const next = bands[i + 1];
          const vCur = b.value;
          if (vCur <= 0) return null;
          const convStep = (next.value / vCur) * 100;
          const xBr = Math.max(44, Math.min(b.edgeX, next.edgeX) - ROOT_GAP);
          const midY = (b.textY + next.textY) / 2;
          return (
            <g key={`root-${b.stage}`} style={{ pointerEvents: "none" }}>
              <path
                d={`M${b.edgeX - 2},${b.textY} H${xBr} V${next.textY} H${next.edgeX - 2}`}
                fill="none"
                className="stroke-slate-400 dark:stroke-slate-500"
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

      {!isOpen && (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 px-3 py-1.5 rounded-full">
          Overall Conversion {conv}
        </span>
      )}
    </div>
  );
}
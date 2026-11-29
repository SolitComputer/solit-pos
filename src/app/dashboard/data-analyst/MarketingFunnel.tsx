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

function roundedPolygonPath(pts: [number, number][], r: number): string {
  const n = pts.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const dx1 = prev[0] - curr[0],
      dy1 = prev[1] - curr[1];
    const l1 = Math.hypot(dx1, dy1);
    const dx2 = next[0] - curr[0],
      dy2 = next[1] - curr[1];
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

const BANDS: {
  pts: [number, number][];
  stage: FunnelStage;
  textY: number;
}[] = [
  { pts: [[40, 40], [760, 40], [678, 147], [122, 147]], stage: "awareness", textY: 88 },
  { pts: [[125, 151], [675, 151], [593, 258], [207, 258]], stage: "interest", textY: 199 },
  { pts: [[210, 262], [590, 262], [508, 369], [292, 369]], stage: "decision", textY: 310 },
  { pts: [[295, 373], [505, 373], [400, 505]], stage: "action", textY: 428 },
];

const INSTANCE = `mf-${Math.random().toString(36).slice(2, 8)}`;

const STAGE_META: Record<FunnelStage, { label: string; from: string; to: string; emoji: string }> = {
  awareness: { label: "Awareness", from: "#6366F1", to: "#818CF8", emoji: "👁" },
  interest:  { label: "Interest",  from: "#EC4899", to: "#F472B6", emoji: "💜" },
  decision:  { label: "Decision",  from: "#F59E0B", to: "#FBBF24", emoji: "🎯" },
  action:    { label: "Action",    from: "#10B981", to: "#34D399", emoji: "🛒" },
};

function pct(part: number, whole: number): string {
  if (!whole) return "—";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

const SOLO_TRI: [number, number][] = [[40, 30], [360, 30], [200, 320]];
const SOLO_PATH = roundedPolygonPath(SOLO_TRI, 16);
const SOLO_RING = roundedPolygonPath([[25, 18], [375, 18], [200, 335]], 20);

function SoloTriangle({
  stage,
  value,
  onClick,
  loading,
}: {
  stage: FunnelStage;
  value: number;
  onClick?: () => void;
  loading?: boolean;
}) {
  const meta = STAGE_META[stage];

  return (
    <>
      <style>{`
        @keyframes soloTriEnter {
          0%   { opacity: 0; transform: scale(0.4) rotate(-6deg); }
          60%  { opacity: 1; transform: scale(1.06) rotate(1deg); }
          100% { opacity: 1; transform: scale(1) rotate(0deg); }
        }
        @keyframes soloGlow {
          0%, 100% { opacity: 0.25; }
          50%      { opacity: 0.5; }
        }
        @keyframes soloRing {
          from { stroke-dashoffset: 0; }
          to   { stroke-dashoffset: -40; }
        }
        @keyframes soloFloat {
          0%, 100% { transform: translateY(0); }
          50%      { transform: translateY(-4px); }
        }
        .solo-tri-wrap { animation: soloTriEnter 0.7s cubic-bezier(0.16,1,0.3,1) both; }
        .solo-float    { animation: soloFloat 4s ease-in-out infinite; }
        .solo-glow-pulse { animation: soloGlow 3s ease-in-out infinite; }
        .solo-ring-spin  { animation: soloRing 4s linear infinite; }
      `}</style>
      <div className={`solo-tri-wrap flex flex-col items-center gap-3 ${loading ? "opacity-50" : ""}`}>
        <div className="solo-float">
          <svg
            viewBox="0 0 400 360"
            className="w-full h-auto max-w-[260px] cursor-pointer group"
            onClick={onClick}
            role="button"
            aria-label={`${meta.label} — klik untuk kembali`}
          >
            <defs>
              <linearGradient id={`${INSTANCE}-solo-g1`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={meta.from} />
                <stop offset="100%" stopColor={meta.to} />
              </linearGradient>
              <linearGradient id={`${INSTANCE}-solo-g2`} x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor={meta.to} />
                <stop offset="100%" stopColor={meta.from} />
              </linearGradient>
              <filter id={`${INSTANCE}-solo-sh`} x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="4" stdDeviation="8" floodColor={meta.from} floodOpacity="0.3" />
              </filter>
              <filter id={`${INSTANCE}-solo-gl`} x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="18" result="blur" />
                <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>

            <path d={SOLO_RING} fill="none" stroke={`url(#${INSTANCE}-solo-g2)`} strokeWidth="1.5" strokeDasharray="8 6" className="solo-ring-spin opacity-30 group-hover:opacity-60 transition-opacity duration-500" />
            <path d={SOLO_PATH} fill={meta.from} className="solo-glow-pulse" filter={`url(#${INSTANCE}-solo-gl)`} />
            <path d={SOLO_PATH} fill={`url(#${INSTANCE}-solo-g1)`} filter={`url(#${INSTANCE}-solo-sh)`} className="transition-all duration-300 group-hover:brightness-110" />
            <path d={SOLO_PATH} fill="none" stroke="white" strokeWidth="2" strokeDasharray="6 4" className="opacity-0 group-hover:opacity-40 transition-opacity duration-300" />

            <circle cx="200" cy="110" r="22" fill="rgba(255,255,255,0.15)" />
            <text x="200" y="118" textAnchor="middle" fontSize="22" fill="white" style={{ pointerEvents: "none" }}>{meta.emoji}</text>

            <text x="200" y="162" textAnchor="middle" fill="white" fontSize="13" fontWeight="700" letterSpacing="2.5" style={{ pointerEvents: "none" }}>
              {meta.label.toUpperCase()}
            </text>
            <text x="200" y="200" textAnchor="middle" fill="white" fontSize="36" fontWeight="800" style={{ pointerEvents: "none" }}>
              {Number(value).toLocaleString("id-ID")}
            </text>
            <text x="200" y="240" textAnchor="middle" fill="white" fontSize="10" fontWeight="500" className="opacity-0 group-hover:opacity-70 transition-opacity duration-300" style={{ pointerEvents: "none" }}>
              Klik untuk kembali {"◂"}
            </text>
          </svg>
        </div>
      </div>
    </>
  );
}

export default function MarketingFunnel({ data, loading, onStageClick, activeStage }: Props) {
  const conv = pct(data.action, data.awareness);
  const isOpen = !!activeStage;

  if (activeStage) {
    return (
      <SoloTriangle
        stage={activeStage}
        value={data[activeStage]}
        onClick={() => onStageClick?.(activeStage)}
        loading={loading}
      />
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <svg
        viewBox="0 0 800 540"
        className={`w-full h-auto transition-all duration-500 ${isOpen ? "max-w-[300px]" : "max-w-md"} ${loading ? "opacity-50" : ""}`}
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
          <filter id={`${INSTANCE}-glow`} x="-8%" y="-8%" width="116%" height="120%">
            <feDropShadow dx="0" dy="0" stdDeviation="10" floodColor="#6366F1" floodOpacity="0.3" />
          </filter>
        </defs>

        {BANDS.map((band) => {
          const meta = STAGE_META[band.stage];
          const value = data[band.stage];
          const clickable = !!onStageClick;
          const path = roundedPolygonPath(band.pts, 10);

          return (
            <g
              key={band.stage}
              onClick={clickable ? () => onStageClick(band.stage) : undefined}
              style={clickable ? { cursor: "pointer" } : undefined}
              className={clickable ? "group" : ""}
            >
              <path
                d={path}
                fill={`url(#${INSTANCE}-${band.stage})`}
                filter={`url(#${INSTANCE}-shadow)`}
                className={clickable ? "transition-all duration-300 group-hover:brightness-110" : ""}
              />
              {clickable && (
                <path
                  d={path}
                  fill="transparent"
                  stroke="white"
                  strokeWidth="2.5"
                  strokeDasharray="6 4"
                  className="opacity-0 group-hover:opacity-50 transition-opacity duration-300"
                />
              )}

              <text x="400" y={band.textY - 8} textAnchor="middle" fill="white" fontSize="13" fontWeight="700" letterSpacing="1.5" style={{ pointerEvents: "none" }}>
                {meta.label.toUpperCase()}
              </text>
              <text x="400" y={band.textY + 20} textAnchor="middle" fill="white" fontSize="26" fontWeight="800" style={{ pointerEvents: "none" }}>
                {Number(value).toLocaleString("id-ID")}
              </text>
              {clickable && (
                <text x="400" y={band.textY + 42} textAnchor="middle" fill="white" fontSize="10" fontWeight="500" className="opacity-0 group-hover:opacity-70 transition-opacity duration-300" style={{ pointerEvents: "none" }}>
                  Klik untuk lihat detail {"▸"}
                </text>
              )}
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

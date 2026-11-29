"use client";

import { Eye, Heart, Target, ShoppingCart } from "lucide-react";

interface FunnelData {
  awareness: number;
  interest: number;
  decision: number;
  action: number;
}

interface Props {
  data: FunnelData;
  loading?: boolean;
  onAwarenessClick?: () => void;
  compact?: boolean;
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
  stage: "awareness" | "interest" | "decision" | "action";
  textY: number;
}[] = [
  { pts: [[40, 40], [760, 40], [678, 147], [122, 147]], stage: "awareness", textY: 88 },
  { pts: [[125, 151], [675, 151], [593, 258], [207, 258]], stage: "interest", textY: 199 },
  { pts: [[210, 262], [590, 262], [508, 369], [292, 369]], stage: "decision", textY: 310 },
  { pts: [[295, 373], [505, 373], [400, 505]], stage: "action", textY: 428 },
];

const INSTANCE = `mf-${Math.random().toString(36).slice(2, 8)}`;

const STAGE_META = {
  awareness: {
    label: "Awareness",
    icon: Eye,
    from: "#6366F1",
    to: "#818CF8",
    iconBg: "#4F46E5",
  },
  interest: {
    label: "Interest",
    icon: Heart,
    from: "#EC4899",
    to: "#F472B6",
    iconBg: "#DB2777",
  },
  decision: {
    label: "Decision",
    icon: Target,
    from: "#F59E0B",
    to: "#FBBF24",
    iconBg: "#D97706",
  },
  action: {
    label: "Action",
    icon: ShoppingCart,
    from: "#10B981",
    to: "#34D399",
    iconBg: "#059669",
  },
};

function pct(part: number, whole: number): string {
  if (!whole) return "—";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

export default function MarketingFunnel({ data, loading, onAwarenessClick, compact }: Props) {
  const conv = pct(data.action, data.awareness);

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <svg
        viewBox="0 0 800 540"
        className={`w-full h-auto transition-all duration-500 ${compact ? "max-w-[300px]" : "max-w-md"} ${loading ? "opacity-50" : ""}`}
        role="img"
        aria-label="Marketing funnel visualization"
      >
        <defs>
          {Object.entries(STAGE_META).map(([k, m]) => (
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
          const clickable = band.stage === "awareness" && !!onAwarenessClick;
          const path = roundedPolygonPath(band.pts, 10);

          return (
            <g
              key={band.stage}
              onClick={clickable ? onAwarenessClick : undefined}
              style={clickable ? { cursor: "pointer" } : undefined}
              className={clickable ? "group" : ""}
            >
              <path
                d={path}
                fill={`url(#${INSTANCE}-${band.stage})`}
                filter={clickable ? `url(#${INSTANCE}-glow)` : `url(#${INSTANCE}-shadow)`}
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

              {/* Stage label */}
              <text
                x="400"
                y={band.textY - 8}
                textAnchor="middle"
                fill="white"
                fontSize="13"
                fontWeight="700"
                letterSpacing="1.5"
                style={{ pointerEvents: "none" }}
              >
                {meta.label.toUpperCase()}
              </text>

              {/* Value */}
              <text
                x="400"
                y={band.textY + 20}
                textAnchor="middle"
                fill="white"
                fontSize="26"
                fontWeight="800"
                style={{ pointerEvents: "none" }}
              >
                {Number(value).toLocaleString("id-ID")}
              </text>

              {/* Hover hint for clickable */}
              {clickable && (
                <text
                  x="400"
                  y={band.textY + 42}
                  textAnchor="middle"
                  fill="white"
                  fontSize="10"
                  fontWeight="500"
                  className="opacity-0 group-hover:opacity-70 transition-opacity duration-300"
                  style={{ pointerEvents: "none" }}
                >
                  Klik untuk lihat detail ▸
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Conversion badge */}
      {!compact && (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 px-3 py-1.5 rounded-full">
          Overall Conversion {conv}
        </span>
      )}
    </div>
  );
}

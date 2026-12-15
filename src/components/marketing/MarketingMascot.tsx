'use client';

import { useState, useEffect, useRef } from 'react';

export const MASCOT_POSES = [
  { key: 'wave',    src: '/mascot/wave.png',    name: 'Dadah',     defaultText: 'Hai! Siap gas kerjaan hari ini?' },
  { key: 'point',   src: '/mascot/point.png',   name: 'Semangat',  defaultText: 'Ayo gas! Target hari ini nungguin nih.' },
  { key: 'cheer',   src: '/mascot/cheer.png',   name: 'Mantap!',   defaultText: 'Kerja bagus, tim. Lanjut terus!' },
  { key: 'idea',    src: '/mascot/idea.png',     name: 'Ide!',      defaultText: 'Punya ide konten keren? Gaskeun!' },
  { key: 'warning', src: '/mascot/warning.png', name: 'Hati-hati', defaultText: 'Eits, jangan lupa di-ACC dulu sebelum posting ya!' },
] as const;

export type PoseKey = typeof MASCOT_POSES[number]['key'];

export interface MascotSettings {
  defaultPose: PoseKey;
  texts: Partial<Record<PoseKey, string | null>>;
}

export default function MarketingMascot({
  withBubble = true,
  size = 190,
  className = '',
  settings,
}: {
  withBubble?: boolean;
  size?: number;
  className?: string;
  settings?: MascotSettings | null;
}) {
  const [i, setI] = useState(0);
  const settingsApplied = useRef(false);
  useEffect(() => {
    if (settings && !settingsApplied.current) {
      const idx = MASCOT_POSES.findIndex((p) => p.key === settings.defaultPose);
      if (idx >= 0) setI(idx);
      settingsApplied.current = true;
    }
  }, [settings]);
  const cur = MASCOT_POSES[i];
  const text = settings?.texts[cur.key] || cur.defaultText;
  const cycle = () => setI((p) => (p + 1) % MASCOT_POSES.length);

  // Bubble auto-scale mengikuti size maskot
  const isLarge = size >= 170;   // maskot super gede → bubble gede
  const isMedium = size >= 130;  // maskot sedang → bubble sedang
  const bubbleMaxW = Math.max(200, Math.round(size * 1.75));

  return (
    <div className={`flex items-center gap-3 sm:gap-4 ${className}`}>
      {withBubble && (
        <div
          className={[
            "relative rounded-2xl border border-line bg-surface shadow-md",
            isLarge ? "px-5 py-4" : isMedium ? "px-4 py-3.5" : "px-4 py-3",
          ].join(" ")}
          style={{ maxWidth: bubbleMaxW }}
        >
          <span
            className={[
              "mb-1.5 inline-block rounded-full bg-primary/10 px-2.5 py-0.5 font-bold text-primary",
              isLarge ? "text-xs" : "text-[11px]",
            ].join(" ")}
          >
            {cur.name}
          </span>
          <p
            className={[
              "text-fg font-bold leading-snug",
              isLarge ? "text-lg" : isMedium ? "text-[15px]" : "text-sm",
            ].join(" ")}
          >
            {text}
          </p>
          <div className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 rotate-45 border-r border-t border-line bg-surface" />
        </div>
      )}
      <button
        type="button"
        onClick={cycle}
        aria-label="Ganti ekspresi maskot"
        className="relative shrink-0 cursor-pointer transition-transform active:scale-95"
        style={{ width: size, height: size * 1.08, animation: 'mascotBob 3.2s ease-in-out infinite' }}
      >
        {MASCOT_POSES.map((m, idx) => (
          <img
            key={m.src}
            src={m.src}
            alt={m.name}
            draggable={false}
            className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${idx === i ? 'opacity-100' : 'opacity-0'}`}
          />
        ))}
      </button>
      <style>{`@keyframes mascotBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}`}</style>
    </div>
  );
}

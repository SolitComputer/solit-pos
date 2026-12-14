'use client';

import { useState } from 'react';

const MASCOTS = [
  { src: '/mascot/wave.png',    name: 'Dadah',     text: 'Hai! Siap gas kerjaan hari ini?' },
  { src: '/mascot/point.png',   name: 'Semangat',  text: 'Ayo gas! Target hari ini nungguin nih.' },
  { src: '/mascot/cheer.png',   name: 'Mantap!',   text: 'Kerja bagus, tim. Lanjut terus!' },
  { src: '/mascot/idea.png',    name: 'Ide!',      text: 'Punya ide konten keren? Gaskeun!' },
  { src: '/mascot/warning.png', name: 'Hati-hati', text: 'Eits, jangan lupa di-ACC dulu sebelum posting ya!' },
];

export default function MarketingMascot({
  withBubble = true,
  size = 190,
  className = '',
}: {
  withBubble?: boolean;
  size?: number;
  className?: string;
}) {
  const [i, setI] = useState(0);
  const cur = MASCOTS[i];
  const cycle = () => setI((p) => (p + 1) % MASCOTS.length);

  return (
    <div className={`flex items-center gap-4 ${className}`}>
      {withBubble && (
        <div className="relative max-w-[260px] rounded-2xl border border-line bg-surface px-4 py-3 shadow-md">
          <span className="mb-1 inline-block rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
            {cur.name}
          </span>
          <p className="text-fg text-base font-bold leading-snug">{cur.text}</p>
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
        {MASCOTS.map((m, idx) => (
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
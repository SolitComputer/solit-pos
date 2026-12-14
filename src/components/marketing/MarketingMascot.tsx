'use client';

import { useState } from 'react';

const EXPRESSIONS = [
  { name: 'Semangat!', text: 'Ayo team, kita bikin hari ini produktif!' },
  { name: 'Bangga', text: 'Tim ini selalu deliver, gue bangga!' },
  { name: 'Fokus', text: 'Target hari ini pasti bisa kita capai!' },
  { name: 'On Fire!', text: 'GAS TERUS! Marketing terbaik itu kita!' },
];

function Face({ i }: { i: number }) {
  if (i === 1)
    return (
      <g>
        <path d="M90 104 L118 99" stroke="#5f4026" strokeWidth="7" strokeLinecap="round" />
        <path d="M170 104 L142 99" stroke="#5f4026" strokeWidth="7" strokeLinecap="round" />
        <path d="M92 130 Q104 118 116 130" fill="none" stroke="#2e2218" strokeWidth="6" strokeLinecap="round" />
        <path d="M144 130 Q156 118 168 130" fill="none" stroke="#2e2218" strokeWidth="6" strokeLinecap="round" />
        <path d="M100 202 Q130 192 160 202 Q156 232 130 234 Q104 232 100 202 Z" fill="#5a2f2a" />
        <path d="M100 202 Q130 194 160 202 Q130 210 100 202 Z" fill="#fff" />
        <path d="M114 206 L111 218 L120 208 Z" fill="#fff" />
        <path d="M146 206 L149 218 L140 208 Z" fill="#fff" />
        <ellipse cx="130" cy="226" rx="15" ry="8.5" fill="#e8847c" />
      </g>
    );
  if (i === 2)
    return (
      <g>
        <path d="M88 100 L120 106" stroke="#5f4026" strokeWidth="7" strokeLinecap="round" />
        <path d="M172 112 L142 118" stroke="#5f4026" strokeWidth="7" strokeLinecap="round" />
        <path d="M92 128 Q104 119 116 128 Q104 134 92 128 Z" fill="#f2b134" />
        <circle cx="99" cy="128" r="4.6" fill="#2e2218" />
        <path d="M144 128 Q156 119 168 128 Q156 134 144 128 Z" fill="#f2b134" />
        <circle cx="151" cy="128" r="4.6" fill="#2e2218" />
        <path d="M116 209 Q132 212 150 206" fill="none" stroke="#5a2f2a" strokeWidth="4.5" strokeLinecap="round" />
        <path d="M121 208 L119 216 L126 210 Z" fill="#fff" />
      </g>
    );
  if (i === 3)
    return (
      <g>
        <path d="M84 102 L122 120" stroke="#4a3320" strokeWidth="8" strokeLinecap="round" />
        <path d="M176 102 L138 120" stroke="#4a3320" strokeWidth="8" strokeLinecap="round" />
        <ellipse cx="105" cy="130" rx="10" ry="11" fill="#f2b134" />
        <circle cx="106" cy="131" r="4.2" fill="#2e2218" />
        <circle cx="103" cy="127" r="1.6" fill="#fff" />
        <ellipse cx="157" cy="130" rx="10" ry="11" fill="#f2b134" />
        <circle cx="156" cy="131" r="4.2" fill="#2e2218" />
        <circle cx="153" cy="127" r="1.6" fill="#fff" />
        <path d="M104 203 Q130 196 156 203 Q152 224 130 226 Q108 224 104 203 Z" fill="#5a2f2a" />
        <path d="M104 203 Q130 197 156 203 Q130 209 104 203 Z" fill="#fff" />
        <path d="M116 207 L113 219 L122 209 Z" fill="#fff" />
        <path d="M144 207 L147 219 L138 209 Z" fill="#fff" />
      </g>
    );
  return (
    <g>
      <path d="M86 108 L120 118" stroke="#5f4026" strokeWidth="7" strokeLinecap="round" />
      <path d="M174 108 L140 118" stroke="#5f4026" strokeWidth="7" strokeLinecap="round" />
      <path d="M92 128 Q104 117 116 128 Q104 134 92 128 Z" fill="#f2b134" />
      <circle cx="105" cy="127" r="4.6" fill="#2e2218" />
      <circle cx="103" cy="124" r="1.6" fill="#fff" />
      <path d="M144 128 Q156 117 168 128 Q156 134 144 128 Z" fill="#f2b134" />
      <circle cx="157" cy="127" r="4.6" fill="#2e2218" />
      <circle cx="155" cy="124" r="1.6" fill="#fff" />
      <path d="M112 210 Q130 216 152 206" fill="none" stroke="#5a2f2a" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M118 209 L116 217 L123 211 Z" fill="#fff" />
    </g>
  );
}

export default function MarketingMascot({
  withBubble = true,
  size = 170,
  className = '',
}: {
  withBubble?: boolean;
  size?: number;
  className?: string;
}) {
  const [i, setI] = useState(0);
  const cur = EXPRESSIONS[i];
  const cycle = () => setI((p) => (p + 1) % EXPRESSIONS.length);

  return (
    <div className={`flex items-center gap-4 ${className}`}>
      {withBubble && (
        <div onClick={cycle} className="relative max-w-[260px] rounded-2xl border border-line bg-surface px-4 py-3 shadow-md cursor-pointer transition-shadow hover:shadow-lg active:scale-[0.98]">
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
        className="shrink-0 cursor-pointer transition-transform active:scale-95"
        style={{ width: size, height: size * (370 / 260), animation: 'mascotBob 3.2s ease-in-out infinite' }}
      >
        <svg viewBox="0 0 260 370" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="bodyShine" cx="38%" cy="28%"><stop offset="0%" stopColor="#f5e8d0" stopOpacity="0.7"/><stop offset="100%" stopColor="#d8c29c" stopOpacity="0"/></radialGradient>
            <radialGradient id="cheekL" cx="50%" cy="50%"><stop offset="0%" stopColor="#f4a6b0" stopOpacity="0.6"/><stop offset="100%" stopColor="#f4a6b0" stopOpacity="0"/></radialGradient>
            <radialGradient id="cheekR" cx="50%" cy="50%"><stop offset="0%" stopColor="#f4a6b0" stopOpacity="0.6"/><stop offset="100%" stopColor="#f4a6b0" stopOpacity="0"/></radialGradient>
            <linearGradient id="scarfGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#06b6d4"/><stop offset="100%" stopColor="#0891b2"/></linearGradient>
            <linearGradient id="hairGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8a6035"/><stop offset="100%" stopColor="#5f4026"/></linearGradient>
            <filter id="softShadow"><feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#000" floodOpacity="0.12"/></filter>
          </defs>
          <path d="M176 286 Q220 282 230 240 Q232 222 216 224 Q204 226 202 244 Q198 270 182 280 Z" fill="#c4a87a" stroke="#a8906a" strokeWidth="2" />
          <path d="M230 236 Q236 224 232 214" stroke="#5f4026" strokeWidth="5" strokeLinecap="round" fill="none" />
          <rect x="100" y="330" width="20" height="28" rx="10" fill="#c4a87a" stroke="#a8906a" strokeWidth="2.5" />
          <rect x="140" y="330" width="20" height="28" rx="10" fill="#c4a87a" stroke="#a8906a" strokeWidth="2.5" />
          <ellipse cx="102" cy="360" rx="18" ry="9" fill="#c4a87a" stroke="#a8906a" strokeWidth="2" />
          <ellipse cx="158" cy="360" rx="18" ry="9" fill="#c4a87a" stroke="#a8906a" strokeWidth="2" />
          <circle cx="92" cy="357" r="3" fill="#b89b6f" /><circle cx="102" cy="355" r="3" fill="#b89b6f" /><circle cx="112" cy="357" r="3" fill="#b89b6f" />
          <circle cx="148" cy="357" r="3" fill="#b89b6f" /><circle cx="158" cy="355" r="3" fill="#b89b6f" /><circle cx="168" cy="357" r="3" fill="#b89b6f" />
          <ellipse cx="130" cy="292" rx="56" ry="58" fill="#d8c29c" stroke="#a8906a" strokeWidth="3" filter="url(#softShadow)" />
          <ellipse cx="130" cy="292" rx="56" ry="58" fill="url(#bodyShine)" />
          <ellipse cx="130" cy="306" rx="36" ry="36" fill="#ead8b8" />
          <ellipse cx="96" cy="292" rx="6" ry="5" fill="#4a3a2b" opacity="0.5" />
          <ellipse cx="166" cy="286" rx="5.5" ry="4.5" fill="#4a3a2b" opacity="0.5" />
          <path d="M86 276 Q72 300 68 322" fill="none" stroke="#a8906a" strokeWidth="22" strokeLinecap="round" />
          <path d="M86 276 Q72 300 68 322" fill="none" stroke="#d8c29c" strokeWidth="18" strokeLinecap="round" />
          <ellipse cx="66" cy="324" rx="12" ry="14" fill="#c4a87a" stroke="#a8906a" strokeWidth="2" />
          <circle cx="62" cy="319" r="2.6" fill="#b89b6f" /><circle cx="70" cy="319" r="2.6" fill="#b89b6f" />
          <path d="M86 78 L80 20 L100 58 L110 14 L124 52 L132 8 L144 52 L156 16 L166 56 L178 22 L184 78 Z" fill="url(#hairGrad)" />
          <path d="M94 74 L90 36 L106 62 L116 28 L126 58 L136 26 L148 58 L158 30 L170 62 L176 38 L178 76 Z" fill="#7a5433" />
          <ellipse cx="82" cy="70" rx="24" ry="32" fill="#d8c29c" transform="rotate(-24 82 70)" stroke="#a8906a" strokeWidth="3" filter="url(#softShadow)" />
          <ellipse cx="84" cy="72" rx="12" ry="17" fill="#b89b6f" transform="rotate(-24 84 72)" />
          <ellipse cx="84" cy="72" rx="7" ry="11" fill="#e8a0a8" opacity="0.5" transform="rotate(-24 84 72)" />
          <ellipse cx="178" cy="70" rx="24" ry="32" fill="#d8c29c" transform="rotate(24 178 70)" stroke="#a8906a" strokeWidth="3" filter="url(#softShadow)" />
          <ellipse cx="176" cy="72" rx="12" ry="17" fill="#b89b6f" transform="rotate(24 176 72)" />
          <ellipse cx="176" cy="72" rx="7" ry="11" fill="#e8a0a8" opacity="0.5" transform="rotate(24 176 72)" />
          <ellipse cx="130" cy="134" rx="86" ry="72" fill="#d8c29c" stroke="#a8906a" strokeWidth="3" filter="url(#softShadow)" />
          <ellipse cx="130" cy="134" rx="86" ry="72" fill="url(#bodyShine)" />
          <path d="M86 162 C84 206 108 232 130 232 C152 232 176 206 174 162 C152 180 108 180 86 162 Z" fill="#ead8b8" />
          <ellipse cx="94" cy="104" rx="7" ry="6" fill="#4a3a2b" opacity="0.7" />
          <ellipse cx="172" cy="100" rx="6" ry="5" fill="#4a3a2b" opacity="0.7" />
          <ellipse cx="110" cy="86" rx="5" ry="4" fill="#4a3a2b" opacity="0.6" />
          <ellipse cx="182" cy="130" rx="5.5" ry="4.5" fill="#4a3a2b" opacity="0.6" />
          <ellipse cx="82" cy="138" rx="5" ry="4" fill="#4a3a2b" opacity="0.55" />
          <ellipse cx="86" cy="164" rx="17" ry="11" fill="url(#cheekL)" />
          <ellipse cx="174" cy="164" rx="17" ry="11" fill="url(#cheekR)" />
          <path d="M130 202 q18 -2 15 -14 q-3 -10 -15 -10 q-12 0 -15 10 q-3 12 15 14 Z" fill="#2e2620" />
          <ellipse cx="126" cy="194" rx="3.5" ry="2.2" fill="#fff" opacity="0.22" />
          <Face i={i} />
          <path d="M96 236 Q130 252 164 236 Q160 262 130 268 Q100 262 96 236 Z" fill="url(#scarfGrad)" opacity="0.92" />
          <path d="M150 260 L158 284 L144 278 Z" fill="#0891b2" opacity="0.8" />
          <circle cx="130" cy="246" r="5" fill="#06b6d4" stroke="#0e7490" strokeWidth="1" />
          <g style={{ transformOrigin: '176px 274px', animation: 'mascotWave 1.4s ease-in-out infinite' }}>
            <path d="M176 274 Q202 242 212 202" fill="none" stroke="#a8906a" strokeWidth="22" strokeLinecap="round" />
            <path d="M176 274 Q202 242 212 202" fill="none" stroke="#d8c29c" strokeWidth="18" strokeLinecap="round" />
            <ellipse cx="214" cy="198" rx="14" ry="16" fill="#c4a87a" stroke="#a8906a" strokeWidth="2.5" />
            <ellipse cx="214" cy="198" rx="14" ry="16" fill="url(#bodyShine)" />
            <ellipse cx="209" cy="190" rx="3.2" ry="2.8" fill="#b89b6f" /><ellipse cx="218" cy="189" rx="3.2" ry="2.8" fill="#b89b6f" />
            <ellipse cx="214" cy="201" rx="5" ry="4" fill="#c4a87a" />
          </g>
        </svg>
      </button>

      <style>{`@keyframes mascotBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}@keyframes mascotWave{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(16deg)}}`}</style>
    </div>
  );
}
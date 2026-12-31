// src/app/(auth)/login/PosLoginBrand.tsx
// Elemen tampilan halaman login Solit POS (murni tampilan, tanpa logic login)
"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";

// Warna disimpan sebagai token khusus halaman login (--pl-*), jadi tidak
// tertimpa remap dark mode di globals.css
const LOGIN_CSS = `
.pl-root {
  --pl-from: #0e7490; --pl-to: #0b3b57; --pl-band: #818cf8;
  --pl-bg: #ffffff; --pl-field: #f8fafc; --pl-line: #dbe3ea;
  --pl-fg: #0f172a; --pl-label: #334155; --pl-muted: #64748b; --pl-hint: #94a3b8;
  --pl-accent: #0e7490; --pl-ring: rgba(14,116,144,.18);
  --pl-paper: #ffffff; --pl-rule: #dbe3ea; --pl-body: #cfe9f1; --pl-key: #ffffff; --pl-shade: #9fcfdd;
  --pl-amber-bg: #fffbeb; --pl-amber-bd: #fde68a; --pl-amber: #b45309;
  --pl-blue-bg: #eff6ff; --pl-blue-bd: #bfdbfe; --pl-blue: #1d4ed8;
  --pl-red-bg: #fff1f2; --pl-red-bd: #fecdd3; --pl-red: #be123c;
  --pl-green-bg: #ecfdf5; --pl-green-bd: #a7f3d0; --pl-green: #047857;
}
.dark .pl-root {
  --pl-from: #0b4455; --pl-to: #04121c; --pl-band: #4f46e5;
  --pl-bg: #0c151d; --pl-field: #060d13; --pl-line: #223240;
  --pl-fg: #f8fafc; --pl-label: #cbd5e1; --pl-muted: #94a3b8; --pl-hint: #64748b;
  --pl-accent: #67d3ea; --pl-ring: rgba(103,211,234,.2);
  --pl-paper: #dfe8ee; --pl-rule: #a9bac6; --pl-body: #1f7a92; --pl-key: #bfe6f0; --pl-shade: #155e73;
  --pl-amber-bg: rgba(245,158,11,.1); --pl-amber-bd: rgba(245,158,11,.3); --pl-amber: #fcd34d;
  --pl-blue-bg: rgba(59,130,246,.12); --pl-blue-bd: rgba(59,130,246,.3); --pl-blue: #bfdbfe;
  --pl-red-bg: rgba(244,63,94,.12); --pl-red-bd: rgba(244,63,94,.3); --pl-red: #fecdd3;
  --pl-green-bg: rgba(16,185,129,.12); --pl-green-bd: rgba(16,185,129,.3); --pl-green: #a7f3d0;
}
.pl-panel { background: radial-gradient(circle at 12% 0%, rgba(103,211,234,.28), transparent 50%), linear-gradient(135deg, var(--pl-from), var(--pl-to)); }
.pl-input {
  height: 52px; width: 100%; border-radius: 12px; font-size: 16px;
  color: var(--pl-fg); background: var(--pl-field); border: 1px solid var(--pl-line);
  transition: border-color .15s, box-shadow .15s;
}
.pl-input::placeholder { color: var(--pl-hint); }
.pl-input:focus { outline: none; border-color: var(--pl-accent); box-shadow: 0 0 0 4px var(--pl-ring); }
.pl-submit {
  color: #fff; background: linear-gradient(90deg, #0e7490, #0369a1);
  box-shadow: 0 12px 24px -12px rgba(3,105,161,.8);
  transition: filter .15s, transform .15s;
}
.pl-submit:hover:not(:disabled) { filter: brightness(1.12); }
.pl-submit:active:not(:disabled) { transform: scale(.99); }
.pl-root button:focus-visible { outline: 2px solid var(--pl-accent); outline-offset: 2px; }
.pl-item { animation: pl-rise .8s cubic-bezier(.2,.9,.3,1.15) both; }
.pl-item-2 { animation-delay: .1s; }
.pl-item-3 { animation-delay: .2s; }
.pl-shake { animation: pl-shake .4s ease-in-out; }
@keyframes pl-rise { from { transform: translateY(170px); } to { transform: none; } }
@keyframes pl-shake {
  0%, 100% { transform: none; } 20% { transform: translateX(-5px); } 40% { transform: translateX(5px); }
  60% { transform: translateX(-3px); } 80% { transform: translateX(3px); }
}
/* Laptop & label: muncul, lalu mengambang pelan */
.pl-item { animation: pl-show .8s cubic-bezier(.2,.9,.3,1.15) both, pl-float 5s ease-in-out 1.4s infinite; }
.pl-item-2 { animation-delay: .15s, 2.4s; }
/* Struk tercetak bertahap, lalu centangnya muncul */
.pl-receipt { animation: pl-print 1.5s ease-out .3s both; }
.pl-check { transform-box: fill-box; transform-origin: center; animation: pl-pop .45s cubic-bezier(.2,.9,.3,1.6) 1.7s both; }
.pl-tick { stroke-dasharray: 1; animation: pl-draw .35s ease-out 1.95s both; }
.pl-screen { animation: pl-blink 2.4s ease-in-out infinite; }
.pl-ring { transform-box: fill-box; transform-origin: center; animation: pl-pulse 6s ease-in-out infinite; }
.pl-ring-2 { animation-delay: -3s; }
/* Garis lengkung bergelombang */
.pl-root svg { overflow: visible; }
.pl-wave { animation: pl-wave-y 5s ease-in-out infinite; }
@media (min-width: 1024px) { .pl-wave { animation-name: pl-wave-x; } }
/* Form muncul berurutan */
.pl-root h1, .pl-root h1 + p, .pl-root .space-y-5 > * { animation: pl-in .5s ease-out both; }
.pl-root h1 + p { animation-delay: .06s; }
.pl-root .space-y-5 > :nth-child(1) { animation-delay: .14s; }
.pl-root .space-y-5 > :nth-child(2) { animation-delay: .22s; }
.pl-root .space-y-5 > :nth-child(3) { animation-delay: .3s; }
.pl-root .space-y-5 > :nth-child(4) { animation-delay: .38s; }
/* Kilau tombol saat disentuh kursor */
.pl-submit { position: relative; overflow: hidden; }
.pl-submit::after {
  content: ""; position: absolute; inset: 0; transform: translateX(-100%);
  background: linear-gradient(100deg, transparent 30%, rgba(255,255,255,.35), transparent 70%);
}
.pl-submit:hover:not(:disabled)::after { transform: translateX(100%); transition: transform .7s ease-out; }
@keyframes pl-show { 0% { opacity: 0; transform: translateY(170px); } 40% { opacity: 1; } 100% { transform: none; } }
@keyframes pl-float { 50% { transform: translateY(-7px); } }
@keyframes pl-print {
  0% { transform: translateY(210px); } 28%, 36% { transform: translateY(140px); }
  62%, 70% { transform: translateY(64px); } 100% { transform: none; }
}
@keyframes pl-pop { from { transform: scale(0); } }
@keyframes pl-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes pl-blink { 50% { opacity: .35; } }
@keyframes pl-pulse { 50% { transform: scale(1.06); } }
@keyframes pl-wave-y { 50% { transform: translateY(-6px); } }
@keyframes pl-wave-x { 50% { transform: translateX(-9px); } }
@keyframes pl-in { from { opacity: 0; transform: translateY(14px); } }
@media (prefers-reduced-motion: reduce) {
  .pl-item, .pl-shake, .pl-receipt, .pl-check, .pl-tick, .pl-screen, .pl-ring, .pl-wave,
  .pl-root h1, .pl-root h1 + p, .pl-root .space-y-5 > * { animation: none; }
}
`;

// Ilustrasi mesin kasir: laptop, struk, dan label barcode
function RegisterArt({ className }: { className?: string }) {
  return (
    <svg viewBox="26 0 348 348" fill="none" className={className} aria-hidden="true">
      {/* Lingkaran latar + bayangan */}
      <circle cx="200" cy="186" r="250" className="pl-ring" fill="#ffffff" fillOpacity=".05" />
      <circle cx="200" cy="186" r="192" className="pl-ring pl-ring-2" fill="#ffffff" fillOpacity=".08" />
      <ellipse cx="200" cy="350" rx="190" ry="12" fill="#04121c" fillOpacity=".3" className="hidden lg:block" />

      <clipPath id="pl-clip">
        <rect x="-80" y="-80" width="560" height="420" />
      </clipPath>
      <g clipPath="url(#pl-clip)">
      {/* Laptop */}
      <g className="pl-item">
        <g transform="rotate(-9 100 150)">
          <rect x="40" y="62" width="124" height="240" rx="14" fill="#fcd34d" />
          <rect x="60" y="92" width="84" height="56" rx="6" fill="#0f172a" />
          <rect x="66" y="98" width="72" height="44" rx="2" fill="#38bdf8" />
          <path d="M48 152h108l-6 9a5 5 0 0 1-4.2 2.2H58.2a5 5 0 0 1-4.2-2.2z" fill="#334155" />
        </g>
      </g>

      {/* Label barcode */}
      <g className="pl-item pl-item-2">
        <g transform="rotate(10 304 150)">
          <rect x="246" y="66" width="112" height="240" rx="14" fill="#818cf8" />
          <rect x="260" y="94" width="84" height="66" rx="6" fill="#ffffff" />
          <path d="M270 104v46M291 104v46M312 104v46M334 104v46" stroke="#0f172a" strokeWidth="5" />
          <path d="M279 104v46M301 104v46M322 104v46" stroke="#0f172a" strokeWidth="2.5" />
          <circle cx="302" cy="80" r="5" fill="#ffffff" />
        </g>
      </g>

      {/* Struk */}
      <g className="pl-receipt">
        <path
          d="M138 24l10.3-10 10.3 10L169 14l10.3 10 10.3-10L200 24l10.3-10 10.3 10L231 14l10.3 10 10.3-10L262 24v286H138z"
          fill="var(--pl-paper)"
        />
       <circle className="pl-check" cx="200" cy="60" r="19" fill="#10b981" />
        <path className="pl-tick" pathLength={1} d="M191 60l6.5 6.5L210 54" stroke="#ffffff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        <path
          d="M156 100h50M232 100h12M156 118h38M226 118h18M156 136h44M232 136h12"
          stroke="var(--pl-rule)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path d="M156 156h88" stroke="var(--pl-rule)" strokeWidth="2" strokeDasharray="5 5" />
        <path d="M156 174h28M212 174h32" stroke="#334155" strokeWidth="7" strokeLinecap="round" />
      </g>

      </g>

      {/* Mesin kasir — di HP perannya diganti lengkungan halaman */}
      <g className="hidden lg:block">
        <path d="M62 204h276a16 16 0 0 1 15.7 13L366 290H34l12.3-73A16 16 0 0 1 62 204z" fill="var(--pl-body)" />
        <rect x="116" y="198" width="168" height="12" rx="6" fill="#0f172a" />
        <rect x="70" y="224" width="112" height="46" rx="8" fill="#0f172a" />
       <path className="pl-screen" d="M84 240h34M84 254h62" stroke="#67e8f9" strokeWidth="6" strokeLinecap="round" />
        <g fill="var(--pl-key)">
          <rect x="204" y="224" width="28" height="19" rx="5" />
          <rect x="239" y="224" width="28" height="19" rx="5" />
          <rect x="274" y="224" width="28" height="19" rx="5" />
          <rect x="204" y="251" width="28" height="19" rx="5" />
          <rect x="239" y="251" width="28" height="19" rx="5" />
          <rect x="274" y="251" width="28" height="19" rx="5" />
        </g>
        <rect x="309" y="224" width="24" height="46" rx="6" fill="#10b981" />
        <path d="M30 290h340v40a16 16 0 0 1-16 16H46a16 16 0 0 1-16-16z" fill="var(--pl-shade)" />
        <rect x="168" y="310" width="64" height="10" rx="5" fill="#0f172a" fillOpacity=".55" />
      </g>
    </svg>
  );
}

// Lengkungan pemisah brand dan form — mendatar di HP, tegak di laptop
function WaveDivider() {
  return (
    <>
      <svg
        viewBox="0 0 400 72"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-px h-[72px] w-full lg:hidden"
      >
        <path d="M0 14C70 58 140 60 200 30S330-10 400 22V72H0z" className="pl-wave" fill="var(--pl-band)" />
        <path d="M0 26C70 70 140 72 200 42S330 2 400 34V72H0z" fill="var(--pl-bg)" />
      </svg>
      <svg
        viewBox="0 0 140 800"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute -right-px -top-px hidden h-[calc(100%+2px)] w-36 lg:block"
      >
        <path d="M40 0C120 140 116 280 66 390S10 630 84 800H140V0z" fill="var(--pl-band)" />
        <path d="M60 0C140 140 136 280 86 390S30 630 104 800H140V0z" fill="var(--pl-bg)" />
      </svg>
    </>git 
  );
}

// Kerangka halaman: panel brand + area form
export function PosLoginShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <main className="pl-root pl-panel flex min-h-[100dvh] flex-col lg:grid lg:grid-cols-[1.15fr_1fr]">
      <style>{LOGIN_CSS}</style>

      {/* Brand — header di HP, panel kiri di laptop */}
      <div
        className="relative h-[36svh] max-h-[330px] min-h-[220px] overflow-hidden px-6 lg:flex lg:h-auto lg:max-h-none lg:flex-col lg:justify-between lg:px-12 lg:pb-12 xl:px-16 xl:pb-14"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 1.75rem)" }}
      >
        <div className="relative z-10 flex items-center gap-3">
          <img
            src="/assets/solit03.jpeg"
            alt=""
            className="h-11 w-11 shrink-0 rounded-xl object-cover"
            style={{ background: "#fff" }}
          />
          <span className="text-xl font-bold tracking-tight" style={{ color: "#fff" }}>
            Solit POS
          </span>
        </div>
        <RegisterArt className="absolute inset-x-0 -bottom-16 mx-auto h-[85%] lg:static lg:mx-0 overflow-visible lg:my-6 lg:ml-[12%] lg:h-[50vh] lg:max-h-[520px] lg:w-auto lg:self-start" />
        <div className="hidden pr-36 lg:block">
          <p className="max-w-md text-3xl font-bold leading-tight tracking-tight xl:text-4xl" style={{ color: "#fff" }}>
            Kasir, stok, dan absensi dalam satu sistem
          </p>
          <p className="mt-3 max-w-sm text-base leading-relaxed" style={{ color: "#cfe9f1" }}>
            Sistem manajemen point of sale terintegrasi untuk tim Solit.
          </p>
        </div>
        <WaveDivider />
      </div>

      {/* Form — di bawah lengkungan (HP), panel kanan (laptop) */}
      <div
        className="flex flex-1 flex-col px-6 pt-3 lg:justify-center lg:px-12 lg:pt-12"
        style={{ background: "var(--pl-bg)", paddingBottom: "calc(env(safe-area-inset-bottom) + 1.5rem)" }}
      >
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col lg:max-w-sm lg:flex-none">
          <div className="mb-6 lg:mb-8 lg:mt-auto">
            <h1
              className="text-[28px] font-bold leading-tight tracking-tight lg:text-4xl"
              style={{ color: "var(--pl-fg)" }}
            >
              {title}
            </h1>
            <p className="mt-1.5 text-base" style={{ color: "var(--pl-muted)" }}>
              {subtitle}
            </p>
          </div>

          {children}

        </div>
      </div>
    </main>
  );
}

// Kotak pesan (info sesi, error, sukses)
export function LoginNotice({
  tone,
  icon,
  shake,
  children,
}: {
  tone: "amber" | "blue" | "red" | "green";
  icon?: ReactNode;
  shake?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "red" ? "alert" : "status"}
      className={`mb-4 flex items-start gap-3 rounded-xl px-4 py-3 text-sm leading-relaxed ${shake ? "pl-shake" : ""}`}
      style={{
        color: `var(--pl-${tone})`,
        background: `var(--pl-${tone}-bg)`,
        border: `1px solid var(--pl-${tone}-bd)`,
      }}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <p>{children}</p>
    </div>
  );
}

export function LoginLabel({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 block text-sm font-semibold" style={{ color: "var(--pl-label)" }}>
      {children}
    </label>
  );
}

// Input password; tombol mata muncul kalau onToggle diisi
export function PasswordField({
  id,
  label,
  value,
  onChange,
  onKeyDown,
  placeholder,
  autoComplete,
  visible = false,
  onToggle,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (e: KeyboardEvent) => void;
  placeholder: string;
  autoComplete: string;
  visible?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div>
      <LoginLabel htmlFor={id}>{label}</LoginLabel>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          placeholder={placeholder}
          className="pl-input"
          style={{ paddingLeft: 16, paddingRight: onToggle ? 56 : 16 }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={visible ? "Sembunyikan password" : "Tampilkan password"}
            aria-pressed={visible}
            className="absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-lg"
            style={{ color: "var(--pl-muted)" }}
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
    </div>
  );
}

export function SubmitButton({
  onClick,
  loading,
  loadingText,
  children,
}: {
  onClick: () => void;
  loading: boolean;
  loadingText: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="pl-submit inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? (
        <>
          <span
            aria-hidden="true"
            className="h-4 w-4 animate-spin rounded-full border-2"
            style={{ borderColor: "rgba(255,255,255,.4)", borderTopColor: "#fff" }}
          />
          {loadingText}
        </>
      ) : (
        children
      )}
    </button>
  );
}

// Layar loading, warnanya sama dengan panel brand
export function PosLoginSplash() {
  return (
    <main className="pl-root pl-panel grid min-h-[100dvh] place-items-center">
      <style>{LOGIN_CSS}</style>
      <span
        role="status"
        aria-label="Memuat"
        className="h-10 w-10 animate-spin rounded-full border-[3px]"
        style={{ borderColor: "rgba(255,255,255,.25)", borderTopColor: "#fff" }}
      />
    </main>
  );
}
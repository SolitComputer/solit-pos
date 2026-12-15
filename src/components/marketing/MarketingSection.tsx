"use client";

import { ReactNode } from "react";

/* ─────────────────────────────────────────────────────────────
   DESIGN LANGUAGE — Marketing Area (Solit POS)
   Semua halaman marketing WAJIB pakai primitives di file ini biar
   konsisten. Pakai token: bg-surface, bg-surface-2, text-fg,
   text-fg-muted, text-fg-subtle, border-line, bg-primary, text-primary.
   Jangan hardcode warna. Jangan ubah fungsi/handler.
   ──────────────────────────────────────────────────────────── */

/* ============================================================
   SectionCard — kartu permukaan standar (rounded-2xl + shadow halus)
   ============================================================ */
export function SectionCard({
  children,
  className = "",
  as: Tag = "div",
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article";
  padded?: boolean;
}) {
  return (
    <Tag
      className={[
        "relative rounded-2xl bg-surface border border-line",
        "shadow-[0_1px_2px_rgba(15,23,42,.04),0_12px_32px_-22px_rgba(15,23,42,.16)]",
        "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_12px_32px_-22px_rgba(0,0,0,.45)]",
        padded ? "p-5 sm:p-6" : "",
        className,
      ].join(" ")}
    >
      {children}
    </Tag>
  );
}

/* ============================================================
   SectionHeader — judul section yang konsisten
   Props:
     - title     : judul utama
     - subtitle  : baris kecil di bawah judul (opsional)
     - count     : chip angka di kanan judul (opsional)
     - icon      : icon di kiri judul dalam tile cyan (opsional)
     - action    : node tombol di kanan (opsional)
   ============================================================ */
export function SectionHeader({
  title,
  subtitle,
  count,
  icon,
  action,
  className = "",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  count?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={["flex items-center justify-between gap-3", className].join(" ")}>
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {icon && (
          <span className="shrink-0 w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] sm:text-base font-bold text-fg tracking-tight leading-tight truncate">
            {title}
          </h3>
          {subtitle && (
            <p className="text-[11px] sm:text-xs text-fg-muted mt-0.5 truncate">{subtitle}</p>
          )}
        </div>
        {count !== undefined && count !== null && (
          <span className="shrink-0 text-[11px] font-semibold text-fg-muted bg-surface-2 border border-line px-2.5 py-0.5 rounded-full">
            {count}
          </span>
        )}
      </div>
      {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
    </div>
  );
}

/* ============================================================
   EmptyState — kondisi kosong konsisten
   ============================================================ */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className = "",
}: {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={[
        "flex flex-col items-center text-center px-6 py-14",
        className,
      ].join(" ")}
    >
      <span className="w-14 h-14 rounded-2xl bg-surface-2 border border-line flex items-center justify-center text-fg-subtle mb-3.5">
        {icon}
      </span>
      <p className="text-sm font-semibold text-fg">{title}</p>
      {description && (
        <p className="text-xs text-fg-muted mt-1 max-w-xs leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ============================================================
   StatusBadge — badge status konsisten (foto produk dsb)
   ============================================================ */
export function StatusBadge({
  tone = "muted",
  icon,
  children,
  className = "",
}: {
  tone?: "success" | "warning" | "info" | "muted";
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const palette: Record<string, string> = {
    success:
      "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/15",
    warning:
      "text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/15",
    info: "text-primary bg-primary/10 border border-primary/15",
    muted:
      "text-fg-subtle bg-surface-2 border border-line",
  };
  return (
    <span
      className={[
        "inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap",
        palette[tone],
        className,
      ].join(" ")}
    >
      {icon}
      {children}
    </span>
  );
}

/* ============================================================
   Class presets untuk tombol (dipakai langsung agar fleksibel)
   ============================================================ */
export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-primary-fg bg-primary rounded-lg " +
  "shadow-[0_6px_16px_-10px_rgb(var(--primary-glow)/0.7)] " +
  "hover:brightness-110 hover:-translate-y-px active:translate-y-0 " +
  "transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

export const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-fg bg-surface border border-line rounded-lg " +
  "hover:bg-surface-2 hover:border-line-strong transition-all duration-150 " +
  "disabled:opacity-50 disabled:pointer-events-none " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

export const btnGhost =
  "inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-fg-muted rounded-lg " +
  "hover:text-fg hover:bg-surface-2 transition-colors duration-150 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

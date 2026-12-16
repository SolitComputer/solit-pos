import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export interface MenuCardProps {
  title: string;
  description: string;
  /** URL tujuan. Kalau nggak ada href, pakai onClick (jadi tombol). */
  href?: string;
  /** Alternatif href untuk kartu yang trigger modal/aksi (bukan navigasi). */
  onClick?: () => void;
  icon: React.ReactNode;
  disabled?: boolean;
  badge?: string;
  iconGradient?: string;
  iconGlow?: string;
  glowColor?: string;
  accentBorder?: string;
  arrowAccent?: string;
}

export default function MenuCard({
  title,
  description,
  href,
  onClick,
  icon,
  disabled,
  badge,
  iconGradient = "bg-gradient-to-br from-cyan-400 to-cyan-600",
  iconGlow = "shadow-[0_12px_24px_-10px_rgba(8,145,178,.55)]",
  glowColor = "bg-cyan-400",
  accentBorder = "hover:border-cyan-400/60 dark:hover:border-cyan-400/40",
  arrowAccent = "group-hover:bg-cyan-500 group-hover:dark:bg-cyan-500",
}: MenuCardProps) {
  if (disabled) {
    return (
      <div
        className={[
          "group relative flex flex-col gap-5 lg:gap-2.5 rounded-[22px] lg:rounded-2xl",
          "bg-surface p-6 sm:p-7 lg:p-4",
          "border border-line",
          "opacity-50 cursor-not-allowed select-none overflow-hidden",
        ].join(" ")}
      >
        {badge && (
          <span className="absolute top-5 right-5 lg:top-3 lg:right-3 text-[10px] font-bold text-fg-muted bg-surface-2 border border-line px-2.5 py-0.5 rounded-full">
            {badge}
          </span>
        )}
        <div className="w-[60px] h-[60px] lg:w-10 lg:h-10 rounded-[18px] lg:rounded-xl flex items-center justify-center shrink-0 bg-surface-2 border border-line text-fg-subtle">
          {icon}
        </div>
        <div>
          <h3 className="text-lg sm:text-xl lg:text-sm font-extrabold text-fg leading-snug">{title}</h3>
          <p className="text-sm lg:text-xs text-fg-muted mt-2 lg:mt-0.5 leading-relaxed">{description}</p>
        </div>
      </div>
    );
  }

  const cardClass = [
    "group relative flex flex-col gap-5 lg:gap-2.5 rounded-[22px] lg:rounded-2xl w-full text-left",
    "bg-surface p-6 sm:p-7 lg:p-4",
    "border border-line",
    "shadow-[0_1px_2px_rgba(15,23,42,.04),0_18px_40px_-26px_rgba(15,23,42,.22)]",
    "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_18px_40px_-26px_rgba(0,0,0,.5)]",
    "overflow-hidden",
    "transition-all duration-[220ms] ease-out",
    accentBorder,
    "hover:-translate-y-1",
    "hover:shadow-[0_1px_2px_rgba(15,23,42,.04),0_28px_56px_-20px_rgba(15,23,42,.28)]",
    "dark:hover:shadow-[0_1px_2px_rgba(0,0,0,.25),0_28px_56px_-20px_rgba(0,0,0,.6)]",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-app",
  ].join(" ");

  const cardInner = (
    <>
      {/* ACCENT TOP BAR — mulai dari kiri, lebar penuh di hover */}
      <span
        className={`absolute top-0 left-0 h-[3px] w-14 rounded-b-full ${iconGradient} opacity-80 transition-all duration-[300ms] group-hover:w-full group-hover:opacity-100`}
      />

      {/* GLOW BLOB */}
      <div
        className={`absolute -bottom-12 -right-10 w-44 h-44 rounded-full ${glowColor} opacity-[0.10] dark:opacity-[0.08] blur-3xl pointer-events-none transition-opacity duration-[220ms] group-hover:opacity-[0.22] dark:group-hover:opacity-[0.16]`}
      />

      {/* ARROW CHIP */}
      {badge ? (
        <span className="absolute top-5 right-5 lg:top-3 lg:right-3 text-[10px] font-bold text-primary bg-primary/10 border border-primary/15 px-2.5 py-0.5 rounded-full z-10">
          {badge}
        </span>
      ) : (
        <div
          className={`absolute top-5 right-5 lg:top-3 lg:right-3 z-10 w-9 h-9 lg:w-7 lg:h-7 rounded-full border border-line flex items-center justify-center transition-all duration-[220ms] bg-surface ${arrowAccent} group-hover:border-transparent group-hover:scale-105`}
        >
          <ArrowUpRight className="w-4 h-4 text-fg-subtle transition-all duration-[220ms] group-hover:text-white group-hover:-translate-y-px group-hover:translate-x-px" />
        </div>
      )}

      {/* ICON TILE */}
      <div
        className={`relative w-[60px] h-[60px] lg:w-10 lg:h-10 rounded-[18px] lg:rounded-xl flex items-center justify-center shrink-0 ${iconGradient} ${iconGlow} text-white transition-transform duration-[220ms] group-hover:scale-105 group-hover:rotate-[-3deg]`}
      >
        {icon}
      </div>

      {/* TEXT */}
      <div className="relative z-10">
        <h3 className="text-lg sm:text-xl lg:text-sm font-extrabold text-fg leading-snug">{title}</h3>
        <p className="text-sm lg:text-xs text-fg-muted mt-2 lg:mt-0.5 leading-relaxed">{description}</p>
      </div>
    </>
  );

  // Kalau onClick di-set tapi nggak ada href → render sebagai <button> (trigger modal/aksi)
  if (onClick && !href) {
    return (
      <button type="button" onClick={onClick} className={cardClass}>
        {cardInner}
      </button>
    );
  }

  return (
    <Link href={href ?? "#"} className={cardClass}>
      {cardInner}
    </Link>
  );
}

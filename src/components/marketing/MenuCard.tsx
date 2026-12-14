import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export interface MenuCardProps {
  title: string;
  description: string;
  href: string;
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
        className="group relative flex flex-col gap-5 rounded-[22px] bg-white dark:bg-surface p-7 sm:p-8 border border-slate-200/80 dark:border-line opacity-50 cursor-not-allowed select-none overflow-hidden"
      >
        {badge && (
          <span className="absolute top-5 right-5 text-[10px] font-bold text-fg-muted bg-surface-2 px-2.5 py-0.5 rounded-full">
            {badge}
          </span>
        )}
        <div className="w-[62px] h-[62px] rounded-[18px] flex items-center justify-center shrink-0 bg-slate-200 dark:bg-surface-2 text-slate-400 dark:text-fg-subtle">
          {icon}
        </div>
        <div>
          <h3 className="text-xl font-extrabold text-fg leading-snug">{title}</h3>
          <p className="text-[15px] text-slate-500 dark:text-fg-muted mt-2 leading-relaxed">{description}</p>
        </div>
      </div>
    );
  }

  return (
    <Link
      href={href}
      className={[
        "group relative flex flex-col gap-5 rounded-[22px] bg-white dark:bg-surface p-7 sm:p-8",
        "border border-slate-200/80 dark:border-line",
        "shadow-[0_1px_2px_rgba(15,23,42,.04),0_18px_40px_-24px_rgba(15,23,42,.18)]",
        "dark:shadow-[0_1px_2px_rgba(0,0,0,.2),0_18px_40px_-24px_rgba(0,0,0,.45)]",
        "overflow-hidden",
        "transition-all duration-[180ms] ease-out",
        accentBorder,
        "hover:-translate-y-1.5",
        "hover:shadow-[0_1px_2px_rgba(15,23,42,.04),0_24px_52px_-20px_rgba(15,23,42,.28)]",
        "dark:hover:shadow-[0_1px_2px_rgba(0,0,0,.2),0_24px_52px_-20px_rgba(0,0,0,.55)]",
      ].join(" ")}
    >
      {/* GLOW BLOB */}
      <div className={`absolute -bottom-10 -right-10 w-40 h-40 rounded-full ${glowColor} opacity-[0.10] dark:opacity-[0.08] blur-3xl pointer-events-none transition-opacity duration-[180ms] group-hover:opacity-[0.22] dark:group-hover:opacity-[0.16]`} />

      {/* ARROW CHIP */}
      {badge ? (
        <span className="absolute top-5 right-5 text-[10px] font-bold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full z-10">
          {badge}
        </span>
      ) : (
        <div className={`absolute top-5 right-5 z-10 w-9 h-9 rounded-full border border-slate-200/80 dark:border-line flex items-center justify-center transition-all duration-[180ms] bg-white dark:bg-surface ${arrowAccent} group-hover:border-transparent`}>
          <ArrowUpRight className="w-4 h-4 text-slate-400 dark:text-fg-subtle transition-colors duration-[180ms] group-hover:text-white" />
        </div>
      )}

      {/* ICON TILE */}
      <div className={`relative w-[62px] h-[62px] rounded-[18px] flex items-center justify-center shrink-0 ${iconGradient} ${iconGlow} text-white transition-transform duration-[180ms] group-hover:scale-105 group-hover:rotate-[-2deg]`}>
        {icon}
      </div>

      {/* TEXT */}
      <div className="relative z-10">
        <h3 className="text-xl font-extrabold text-slate-800 dark:text-fg leading-snug">{title}</h3>
        <p className="text-[15px] text-slate-500 dark:text-fg-muted mt-2 leading-relaxed">{description}</p>
      </div>
    </Link>
  );
}

"use client";

import DashboardLayout from "@/components/layout/DashboardLayout";
import MenuCard from "@/components/marketing/MenuCard";
import { useAuthUser } from "@/hooks/useAuthUser";
import { Camera, Send } from "lucide-react";
import MarketingMascot from "@/components/marketing/MarketingMascot";

const GRID_ITEMS = [
  {
    title: "Foto Produk & Edit Poster",
    description: "Kelola foto produk dan edit poster per channel.",
    href: "/dashboard/foto-produk",
    icon: <Camera className="w-6 h-6" />,
    iconGradient: "bg-gradient-to-br from-cyan-400 to-cyan-600",
    iconGlow: "shadow-[0_12px_24px_-10px_rgba(8,145,178,.55)]",
    glowColor: "bg-cyan-400",
    accentBorder: "hover:border-cyan-400/60 dark:hover:border-cyan-400/40",
    arrowAccent: "group-hover:bg-cyan-500 dark:group-hover:bg-cyan-500",
  },
  {
    title: "Posting Produk",
    description: "Posting konten ke semua platform.",
    href: "/dashboard/posting-produk",
    icon: <Send className="w-6 h-6" />,
    iconGradient: "bg-gradient-to-br from-indigo-400 to-indigo-600",
    iconGlow: "shadow-[0_12px_24px_-10px_rgba(99,102,241,.6)]",
    glowColor: "bg-indigo-400",
    accentBorder: "hover:border-indigo-400/60 dark:hover:border-indigo-400/40",
    arrowAccent: "group-hover:bg-indigo-500 dark:group-hover:bg-indigo-500",
  },
];

export default function MarketingDashboardPage() {
  const { user, loading } = useAuthUser();
  const displayName = user?.name?.split(" ")[0] || "User";

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-8 space-y-7 sm:space-y-9">
        {/* ── GREETING ── */}
        <div>
          {loading ? (
            <div className="h-9 sm:h-10 w-56 rounded-lg bg-surface-2 animate-pulse" />
          ) : (
            <h1 className="text-2xl sm:text-3xl font-extrabold text-fg tracking-tight">
              Hello, {displayName}!
            </h1>
          )}
          <p className="text-slate-500 dark:text-fg-muted text-sm mt-1.5">
            Selamat datang kembali! Mau kerjain apa hari ini?
          </p>
        </div>

        {/* ── HERO BANNER ── */}
        <div className="relative rounded-[26px] bg-gradient-to-br from-cyan-50 via-sky-50 to-indigo-50 dark:from-cyan-950/40 dark:via-slate-900/60 dark:to-indigo-950/40 border border-cyan-200/60 dark:border-cyan-500/15 shadow-[0_10px_40px_-18px_rgba(8,145,178,.3)] dark:shadow-[0_10px_40px_-18px_rgba(8,145,178,.15)]">
          {/* BG GLOW (overflow hidden on this inner layer only) */}
          <div className="absolute inset-0 rounded-[26px] overflow-hidden pointer-events-none">
            <div className="absolute -left-16 -top-16 w-56 h-56 rounded-full bg-cyan-400/15 dark:bg-cyan-400/8 blur-3xl" />
            <div className="absolute right-32 -bottom-12 w-44 h-44 rounded-full bg-indigo-400/10 dark:bg-indigo-400/6 blur-3xl" />
          </div>

          {/* RIGHT: Mascot absolute di pojok kanan */}
          <div className="hidden md:flex absolute right-3 lg:right-5 top-1/2 -translate-y-1/2 z-20 items-center">
            <MarketingMascot size={160} />
          </div>

          <div className="relative z-10 p-8 sm:p-10 lg:p-12 md:pr-[380px] lg:pr-[400px]">
            <span className="inline-flex items-center text-xs font-bold text-white bg-cyan-600 dark:bg-cyan-500 px-3 py-1 rounded-full uppercase tracking-wide shadow-[0_4px_12px_-4px_rgba(8,145,178,.5)] mb-4">
              Divisi Marketing
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-800 dark:text-fg leading-tight">
              Kelola semua aktivitas
              <br className="hidden sm:inline" /> marketing dari sini.
            </h2>
            <p className="text-sm sm:text-[15px] text-slate-500 dark:text-fg-muted mt-3 leading-relaxed max-w-sm">
              Pantau laporan, audit leads, dan kelola konten divisi.
            </p>
          </div>
        </div>

        {/* ── SECTION HEADER ── */}
        <div className="flex items-center justify-between">
          <h3 className="text-sm sm:text-base font-bold text-fg">
            Menu Utama
          </h3>
          <span className="text-[11px] sm:text-xs font-semibold text-slate-400 dark:text-fg-muted bg-slate-100 dark:bg-surface-2 px-2.5 py-1 rounded-full">
            {GRID_ITEMS.length} menu
          </span>
        </div>

        {/* ── GRID 2 KARTU ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6">
          {GRID_ITEMS.map((item) => (
            <MenuCard key={item.href} {...item} />
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}

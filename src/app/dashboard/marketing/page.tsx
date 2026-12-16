"use client";

import { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import MenuCard from "@/components/marketing/MenuCard";
import { useAuthUser } from "@/hooks/useAuthUser";
import { Camera, Send, Settings, Sparkles, PackageCheck, BarChart3, ClipboardCheck, Target } from "lucide-react";
import MarketingMascot, { type MascotSettings } from "@/components/marketing/MarketingMascot";
import MascotSettingsModal from "@/components/marketing/MascotSettingsModal";
import { SectionHeader } from "@/components/marketing/MarketingSection";
import type { DriveDivision } from "@/lib/drive";

interface GridItem {
  title: string;
  description: string;
  href: string;
  icon: React.ReactNode;
  iconGradient: string;
  iconGlow: string;
  glowColor: string;
  accentBorder: string;
  arrowAccent: string;
}

const GRID_ITEMS: GridItem[] = [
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
  {
    title: "Barang Siap Jual",
    description: "Lihat stok barang yang siap jual di semua kategori.",
    href: "/dashboard/laptops/ready",
    icon: <PackageCheck className="w-6 h-6" />,
    iconGradient: "bg-gradient-to-br from-emerald-400 to-emerald-600",
    iconGlow: "shadow-[0_12px_24px_-10px_rgba(16,185,129,.55)]",
    glowColor: "bg-emerald-400",
    accentBorder: "hover:border-emerald-400/60 dark:hover:border-emerald-400/40",
    arrowAccent: "group-hover:bg-emerald-500 dark:group-hover:bg-emerald-500",
  },
  {
    title: "Laporan Marketing",
    description: "Pantau performa penjualan & range harga tiap periode.",
    href: "/dashboard/laporan-marketing",
    icon: <BarChart3 className="w-6 h-6" />,
    iconGradient: "bg-gradient-to-br from-amber-400 to-amber-600",
    iconGlow: "shadow-[0_12px_24px_-10px_rgba(245,158,11,.55)]",
    glowColor: "bg-amber-400",
    accentBorder: "hover:border-amber-400/60 dark:hover:border-amber-400/40",
    arrowAccent: "group-hover:bg-amber-500 dark:group-hover:bg-amber-500",
  },
  {
    title: "Audit Marketing",
    description: "Audit leads per channel: WhatsApp, Facebook, IG, TikTok, dll.",
    href: "/dashboard/audit-marketing",
    icon: <ClipboardCheck className="w-6 h-6" />,
    iconGradient: "bg-gradient-to-br from-violet-400 to-violet-600",
    iconGlow: "shadow-[0_12px_24px_-10px_rgba(139,92,246,.55)]",
    glowColor: "bg-violet-400",
    accentBorder: "hover:border-violet-400/60 dark:hover:border-violet-400/40",
    arrowAccent: "group-hover:bg-violet-500 dark:group-hover:bg-violet-500",
  },
];

const MISSION_CARD: GridItem = {
  title: "Dashboard Misi",
  description: "Pantau & kelola misi tim marketing.",
  href: "/dashboard/missions",
  icon: <Target className="w-6 h-6" />,
  iconGradient: "bg-gradient-to-br from-rose-400 to-rose-600",
  iconGlow: "shadow-[0_12px_24px_-10px_rgba(244,63,94,.55)]",
  glowColor: "bg-rose-400",
  accentBorder: "hover:border-rose-400/60 dark:hover:border-rose-400/40",
  arrowAccent: "group-hover:bg-rose-500 dark:group-hover:bg-rose-500",
};

export default function MarketingDashboardPage() {
  const { user, loading } = useAuthUser();
  const displayName = user?.name?.split(" ")[0] || "User";

  const userRoles: string[] = Array.isArray(user?.roles) && user.roles.length > 0
    ? user.roles
    : user?.role ? [user.role] : [];
  const isKepalaMarketing = userRoles.includes("KEPALA_MARKETING");
  const allItems = isKepalaMarketing ? [MISSION_CARD, ...GRID_ITEMS] : GRID_ITEMS;

  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [mascotSettings, setMascotSettings] = useState<MascotSettings | null>(null);
  const [mascotModalOpen, setMascotModalOpen] = useState(false);

  const loadDivision = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const mkt = (j.divisions as (DriveDivision & { can_manage?: boolean })[]).find((d) =>
        /marketing/i.test(d.name),
      );
      if (mkt) {
        setDivisionId(mkt.id);
        setCanManage(!!mkt.can_manage);
      }
    } catch { /* abaikan */ }
  }, []);

  const loadMascotSettings = useCallback(async () => {
    if (!divisionId) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/mascot-settings?pageKey=marketing`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setMascotSettings(j.settings);
    } catch { /* fallback default */ }
  }, [divisionId]);

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => { if (divisionId) loadMascotSettings(); }, [divisionId, loadMascotSettings]);

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-8 lg:py-2 space-y-6 sm:space-y-8 lg:space-y-3">
        {/* ── GREETING ── */}
        <div>
          {loading ? (
            <div className="h-9 sm:h-10 w-56 rounded-xl bg-surface-2 animate-pulse" />
          ) : (
            <h1 className="text-2xl sm:text-[32px] lg:text-[22px] font-extrabold text-fg tracking-tight leading-tight">
              Hai, {displayName}
              <span className="text-primary">!</span>
            </h1>
          )}
          <p className="text-fg-muted text-sm lg:text-xs mt-1.5 lg:mt-0.5">
            Selamat datang kembali — mau kerjain apa hari ini?
          </p>
        </div>

        {/* ── HERO BANNER ── */}
        <div
          className={[
            "relative isolate rounded-[28px] lg:rounded-[20px] overflow-hidden",
            "bg-surface border border-line",
            "shadow-[0_1px_2px_rgba(15,23,42,.04),0_24px_60px_-28px_rgba(8,145,178,.35)]",
            "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_24px_60px_-24px_rgba(6,182,212,.22)]",
          ].join(" ")}
        >
          {/* Lapisan gradient halus — pakai primary token, bukan hardcode */}
          <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.09] via-primary/[0.04] to-transparent pointer-events-none" />

          {/* BG GLOW blobs */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -left-20 -top-20 w-72 h-72 rounded-full bg-primary/15 dark:bg-primary/[0.12] blur-[80px]" />
            <div className="absolute right-20 -bottom-24 w-64 h-64 rounded-full bg-primary/10 dark:bg-primary/[0.08] blur-[80px]" />
          </div>

          {/* Grid pattern halus */}
          <div
            className="absolute inset-0 opacity-[0.025] dark:opacity-[0.04] pointer-events-none"
            style={{
              backgroundImage:
                "linear-gradient(rgb(var(--fg)) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--fg)) 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />

          {/* RIGHT: Mascot absolute di pojok kanan (desktop only) */}
          <div className="hidden md:flex absolute right-4 lg:right-6 top-1/2 -translate-y-1/2 z-20 items-center">
            <div className="relative">
              <MarketingMascot size={120} settings={mascotSettings} />
              {canManage && (
                <button
                  type="button"
                  onClick={() => setMascotModalOpen(true)}
                  className="absolute -bottom-1 right-0 p-1.5 rounded-full bg-surface border border-line shadow-md text-fg-muted hover:text-primary hover:border-primary/40 hover:shadow-lg transition-all z-30"
                  title="Atur Maskot"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="relative z-10 p-7 sm:p-10 lg:p-5 md:pr-[360px] lg:pr-[200px]">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary-fg bg-primary px-3 py-1 rounded-full uppercase tracking-wider shadow-[0_6px_18px_-6px_rgb(var(--primary-glow)/0.8)] mb-4 lg:mb-1.5">
              <Sparkles className="w-3 h-3" />
              Divisi Marketing
            </span>
            <h2 className="text-[22px] sm:text-3xl lg:text-[22px] font-extrabold text-fg leading-[1.15] tracking-tight">
              Kelola semua aktivitas
              <br className="hidden sm:inline lg:hidden" />{" "}
              <span className="bg-gradient-to-r from-primary to-primary-hover bg-clip-text text-transparent">
                marketing dari sini.
              </span>
            </h2>
            <p className="text-sm sm:text-[15px] lg:text-xs text-fg-muted mt-3 lg:mt-1.5 leading-relaxed max-w-md">
              Pantau laporan, audit leads, dan kelola konten divisi dalam satu workspace.
            </p>
          </div>
        </div>

        {/* ── SECTION HEADER ── */}
        <SectionHeader
          title="Menu Utama"
          subtitle="Pilih area kerja untuk mulai"
          count={`${allItems.length} menu`}
        />

        {/* ── GRID KARTU MENU — layout adaptif: 5 item → 2+3, 6 item → 3+3 ── */}
        <div className="space-y-5 sm:space-y-6 lg:space-y-3">
          <div className={`grid grid-cols-1 ${allItems.length <= 5 ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-5 sm:gap-6 lg:gap-3`}>
            {allItems.slice(0, allItems.length <= 5 ? 2 : 3).map((item) => (
              <MenuCard key={item.href} {...item} />
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-6 lg:gap-3">
            {allItems.slice(allItems.length <= 5 ? 2 : 3).map((item) => (
              <MenuCard key={item.href} {...item} />
            ))}
          </div>
        </div>
      </div>

      {mascotModalOpen && divisionId && (
        <MascotSettingsModal
          divisionId={divisionId}
          pageKey="marketing"
          initial={mascotSettings ?? { defaultPose: "wave", texts: {} }}
          onClose={() => setMascotModalOpen(false)}
          onSaved={(s) => setMascotSettings(s)}
        />
      )}
    </DashboardLayout>
  );
}

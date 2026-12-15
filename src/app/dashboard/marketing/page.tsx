"use client";

import { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import MenuCard from "@/components/marketing/MenuCard";
import { useAuthUser } from "@/hooks/useAuthUser";
import Link from "next/link";
import { Camera, Send, Settings, Sparkles, PackageCheck, BarChart3, ClipboardCheck, X } from "lucide-react";
import MarketingMascot, { type MascotSettings } from "@/components/marketing/MarketingMascot";
import MascotSettingsModal from "@/components/marketing/MascotSettingsModal";
import { SectionHeader } from "@/components/marketing/MarketingSection";
import { AUDIT_LEADS_MENU } from "@/components/layout/Sidebar";
import type { DriveDivision } from "@/lib/drive";

interface GridItem {
  title: string;
  description: string;
  href?: string;
  onClick?: "openAuditModal";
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
    onClick: "openAuditModal",
    icon: <ClipboardCheck className="w-6 h-6" />,
    iconGradient: "bg-gradient-to-br from-violet-400 to-violet-600",
    iconGlow: "shadow-[0_12px_24px_-10px_rgba(139,92,246,.55)]",
    glowColor: "bg-violet-400",
    accentBorder: "hover:border-violet-400/60 dark:hover:border-violet-400/40",
    arrowAccent: "group-hover:bg-violet-500 dark:group-hover:bg-violet-500",
  },
];

export default function MarketingDashboardPage() {
  const { user, loading } = useAuthUser();
  const displayName = user?.name?.split(" ")[0] || "User";

  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [mascotSettings, setMascotSettings] = useState<MascotSettings | null>(null);
  const [mascotModalOpen, setMascotModalOpen] = useState(false);
  const [auditModalOpen, setAuditModalOpen] = useState(false);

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
      <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-8 space-y-6 sm:space-y-8">
        {/* ── GREETING ── */}
        <div>
          {loading ? (
            <div className="h-9 sm:h-10 w-56 rounded-xl bg-surface-2 animate-pulse" />
          ) : (
            <h1 className="text-2xl sm:text-[32px] font-extrabold text-fg tracking-tight leading-tight">
              Hai, {displayName}
              <span className="text-primary">!</span>
            </h1>
          )}
          <p className="text-fg-muted text-sm mt-1.5">
            Selamat datang kembali — mau kerjain apa hari ini?
          </p>
        </div>

        {/* ── HERO BANNER ── */}
        <div
          className={[
            "relative isolate rounded-[28px] overflow-hidden",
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
              <MarketingMascot size={160} settings={mascotSettings} />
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

          <div className="relative z-10 p-7 sm:p-10 lg:p-12 md:pr-[360px] lg:pr-[400px]">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary-fg bg-primary px-3 py-1 rounded-full uppercase tracking-wider shadow-[0_6px_18px_-6px_rgb(var(--primary-glow)/0.8)] mb-4">
              <Sparkles className="w-3 h-3" />
              Divisi Marketing
            </span>
            <h2 className="text-[22px] sm:text-3xl lg:text-4xl font-extrabold text-fg leading-[1.15] tracking-tight">
              Kelola semua aktivitas
              <br className="hidden sm:inline" />{" "}
              <span className="bg-gradient-to-r from-primary to-primary-hover bg-clip-text text-transparent">
                marketing dari sini.
              </span>
            </h2>
            <p className="text-sm sm:text-[15px] text-fg-muted mt-3 leading-relaxed max-w-md">
              Pantau laporan, audit leads, dan kelola konten divisi dalam satu workspace.
            </p>
          </div>
        </div>

        {/* ── SECTION HEADER ── */}
        <SectionHeader
          title="Menu Utama"
          subtitle="Pilih area kerja untuk mulai"
          count={`${GRID_ITEMS.length} menu`}
        />

        {/* ── GRID KARTU MENU — baris atas 2 kolom, bawah 3 kolom (HP stack 1 kolom) ── */}
        <div className="space-y-5 sm:space-y-6">
          {/* Baris atas: 2 kartu */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6">
            {GRID_ITEMS.slice(0, 2).map((item) => {
              const { onClick, ...rest } = item;
              return (
                <MenuCard
                  key={item.href ?? item.title}
                  {...rest}
                  onClick={onClick === "openAuditModal" ? () => setAuditModalOpen(true) : undefined}
                />
              );
            })}
          </div>

          {/* Baris bawah: 3 kartu */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-6">
            {GRID_ITEMS.slice(2).map((item) => {
              const { onClick, ...rest } = item;
              return (
                <MenuCard
                  key={item.href ?? item.title}
                  {...rest}
                  onClick={onClick === "openAuditModal" ? () => setAuditModalOpen(true) : undefined}
                />
              );
            })}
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

      {auditModalOpen && (
        <AuditChannelModal onClose={() => setAuditModalOpen(false)} />
      )}
    </DashboardLayout>
  );
}

/* ============================================================
   AuditChannelModal — popup pilih channel Audit Marketing.
   Daftar channel di-reuse dari AUDIT_LEADS_MENU di Sidebar.tsx,
   jadi ketika sidebar menambah/mengubah channel, modal ini
   otomatis sinkron.
   ============================================================ */
function AuditChannelModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface border border-line w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl shadow-[0_24px_60px_-20px_rgba(0,0,0,.45)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,.8)] overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between bg-gradient-to-b from-violet-500/[0.06] to-transparent shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-400 to-violet-600 text-white flex items-center justify-center shadow-[0_8px_18px_-8px_rgba(139,92,246,.55)]">
              <ClipboardCheck className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-fg leading-tight">Audit Marketing</h3>
              <p className="text-[11px] text-fg-muted mt-0.5">Pilih channel untuk audit</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 rounded-lg text-fg-muted hover:text-fg hover:bg-surface-2 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Channel grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {AUDIT_LEADS_MENU.items.map((ch) => (
              <Link
                key={ch.href}
                href={ch.href}
                onClick={onClose}
                className={[
                  "group flex items-center gap-2.5 rounded-xl px-3 py-2.5",
                  "bg-surface border border-line",
                  "hover:border-violet-400/50 hover:bg-violet-500/[0.06]",
                  "transition-all duration-150",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/40",
                ].join(" ")}
              >
                <span className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0 group-hover:bg-violet-500 group-hover:text-white group-hover:shadow-[0_6px_14px_-8px_rgba(139,92,246,.7)] group-hover:scale-105 transition-all duration-150">
                  {ch.icon}
                </span>
                <span className="text-xs font-bold text-fg truncate group-hover:text-violet-700 dark:group-hover:text-violet-300 transition-colors">
                  {ch.name}
                </span>
              </Link>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-surface-2/40 shrink-0 flex items-center justify-between gap-3">
          <p className="text-[11px] text-fg-muted">
            {AUDIT_LEADS_MENU.items.length} channel tersedia
          </p>
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-fg-muted hover:text-fg rounded-lg hover:bg-surface transition-colors"
          >
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}

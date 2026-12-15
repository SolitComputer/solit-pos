"use client";

import Link from "next/link";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { ClipboardCheck, Sparkles, ArrowRight } from "lucide-react";
import {
  FaWhatsapp,
  FaFacebook,
  FaInstagram,
  FaTiktok,
  FaThreads,
  FaHandshake,
  FaUsers,
} from "react-icons/fa6";
import { SiShopee } from "react-icons/si";
import type { IconType } from "react-icons";
import { SectionHeader } from "@/components/marketing/MarketingSection";
import MarketingBackButton from "@/components/marketing/MarketingBackButton";
import { AUDIT_LEADS_MENU } from "@/components/layout/Sidebar";

/* ============================================================
   CHANNEL_LOGOS — mapping NAMA channel → logo brand + warna.
   KEY-nya WAJIB sama dengan `ch.name` di AUDIT_LEADS_MENU.items
   biar selalu sinkron (kalau sidebar nambah channel baru yang
   belum ada di sini, auto-fallback ke inisial netral).
   ============================================================ */
interface ChannelLogo {
  Icon?: IconType;
  initials?: string;
  /** Tile background — gradient / solid brand color */
  tileClass: string;
  /** Opsional: ring glow warna brand di hover */
  glowRgb?: string; // "255 83 83"
}

const CHANNEL_LOGOS: Record<string, ChannelLogo> = {
  WhatsApp: {
    Icon: FaWhatsapp,
    tileClass: "bg-gradient-to-br from-[#25D366] to-[#128C7E]",
    glowRgb: "37 211 102",
  },
  Facebook: {
    Icon: FaFacebook,
    tileClass: "bg-gradient-to-br from-[#2D88FF] to-[#0C63CF]",
    glowRgb: "24 119 242",
  },
  Instagram: {
    Icon: FaInstagram,
    tileClass:
      "bg-[conic-gradient(from_225deg_at_50%_50%,#F58529_0deg,#DD2A7B_120deg,#8134AF_240deg,#515BD4_360deg)]",
    glowRgb: "221 42 123",
  },
  TikTok: {
    Icon: FaTiktok,
    tileClass: "bg-gradient-to-br from-[#010101] to-[#25F4EE]",
    glowRgb: "254 44 85",
  },
  OLX: {
    initials: "OLX",
    tileClass: "bg-gradient-to-br from-[#A4D233] to-[#66B21E]",
    glowRgb: "118 190 0",
  },
  Carousell: {
    initials: "C",
    tileClass: "bg-gradient-to-br from-[#FF5959] to-[#D83030]",
    glowRgb: "255 89 89",
  },
  Tokopedia: {
    initials: "T",
    tileClass: "bg-gradient-to-br from-[#4CD764] to-[#03AC0E]",
    glowRgb: "3 172 14",
  },
  Shopee: {
    Icon: SiShopee,
    tileClass: "bg-gradient-to-br from-[#FF7A45] to-[#EE4D2D]",
    glowRgb: "238 77 45",
  },
  Threads: {
    Icon: FaThreads,
    tileClass: "bg-gradient-to-br from-[#2C2C2C] to-[#000000]",
    glowRgb: "100 100 100",
  },
  Mitra: {
    Icon: FaHandshake,
    tileClass: "bg-gradient-to-br from-amber-400 to-amber-600",
    glowRgb: "245 158 11",
  },
  Reseller: {
    Icon: FaUsers,
    tileClass: "bg-gradient-to-br from-violet-400 to-violet-600",
    glowRgb: "139 92 246",
  },
};

const FALLBACK_LOGO: ChannelLogo = {
  initials: "?",
  tileClass: "bg-gradient-to-br from-slate-400 to-slate-600",
  glowRgb: "100 116 139",
};

export default function AuditMarketingPickerPage() {
  const channels = AUDIT_LEADS_MENU.items;

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-7 space-y-6">
        <MarketingBackButton />

        {/* ── HERO ── */}
        <div
          className={[
            "relative isolate overflow-hidden rounded-[24px]",
            "bg-surface border border-line",
            "shadow-[0_1px_2px_rgba(15,23,42,.04),0_18px_44px_-22px_rgba(139,92,246,.3)]",
            "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_18px_44px_-22px_rgba(139,92,246,.22)]",
          ].join(" ")}
        >
          <div className="absolute inset-0 bg-gradient-to-br from-violet-500/[0.08] via-transparent to-primary/[0.04] pointer-events-none" />
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -left-14 -top-16 w-52 h-52 rounded-full bg-violet-500/[0.14] dark:bg-violet-500/[0.1] blur-[70px]" />
            <div className="absolute right-0 -bottom-16 w-48 h-48 rounded-full bg-primary/10 dark:bg-primary/[0.08] blur-[70px]" />
          </div>

          <div className="relative z-10 flex items-center gap-4 sm:gap-5 p-5 sm:p-7">
            <span className="shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-violet-400 to-violet-600 text-white flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(139,92,246,.6)]">
              <ClipboardCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-700 dark:text-violet-300 bg-violet-500/10 border border-violet-500/15 px-2.5 py-1 rounded-full uppercase tracking-wider mb-2">
                <Sparkles className="w-3 h-3" />
                Audit Marketing
              </div>
              <h1 className="text-lg sm:text-2xl font-extrabold text-fg tracking-tight leading-tight">
                Pilih channel untuk audit
              </h1>
              <p className="text-xs sm:text-sm text-fg-muted mt-1 leading-relaxed">
                Klik salah satu channel di bawah buat buka halaman auditnya.
              </p>
            </div>
          </div>
        </div>

        {/* ── SECTION HEADER ── */}
        <SectionHeader
          title="Semua Channel"
          subtitle="Logo brand asli — tinggal klik"
          count={`${channels.length} channel`}
        />

        {/* ── GRID CHANNELS (app-launcher style) ── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
          {channels.map((ch) => {
            const logo = CHANNEL_LOGOS[ch.name] ?? FALLBACK_LOGO;
            const glow = logo.glowRgb ?? "100 116 139";

            return (
              <Link
                key={ch.href}
                href={ch.href}
                className={[
                  "group relative overflow-hidden",
                  "flex flex-col items-center text-center",
                  "rounded-2xl bg-surface border border-line",
                  "px-3 py-5 sm:py-6",
                  "shadow-[0_1px_2px_rgba(15,23,42,.03),0_8px_22px_-16px_rgba(15,23,42,.18)]",
                  "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_8px_22px_-16px_rgba(0,0,0,.5)]",
                  "hover:-translate-y-0.5",
                  "transition-all duration-[200ms] ease-out",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                ].join(" ")}
                style={
                  {
                    // dipakai di `hover:shadow` via arbitrary via inline style var
                    "--brand-rgb": glow,
                  } as React.CSSProperties
                }
              >
                {/* glow blob yang muncul pas hover */}
                <span
                  className="absolute -top-10 left-1/2 -translate-x-1/2 w-32 h-32 rounded-full blur-2xl opacity-0 group-hover:opacity-[0.22] transition-opacity duration-[200ms] pointer-events-none"
                  style={{ background: `rgb(${glow})` }}
                />

                {/* arrow chip di pojok kanan atas */}
                <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full border border-line bg-surface text-fg-subtle flex items-center justify-center opacity-0 group-hover:opacity-100 group-hover:scale-105 transition-all duration-[180ms]">
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-px transition-transform" />
                </span>

                {/* TILE LOGO */}
                <div
                  className={[
                    "relative w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl flex items-center justify-center text-white mb-3",
                    "shadow-[0_10px_24px_-10px_rgba(0,0,0,.45)]",
                    "transition-all duration-[220ms] ease-out",
                    "group-hover:scale-105 group-hover:rotate-[-3deg]",
                    logo.tileClass,
                  ].join(" ")}
                >
                  {logo.Icon ? (
                    <logo.Icon className="w-8 h-8 sm:w-9 sm:h-9" />
                  ) : (
                    <span className="font-extrabold text-xl sm:text-2xl tracking-tight">
                      {logo.initials}
                    </span>
                  )}
                </div>

                {/* NAMA CHANNEL */}
                <p className="text-sm sm:text-[15px] font-bold text-fg leading-tight group-hover:text-primary transition-colors">
                  {ch.name}
                </p>
                <p className="text-[10px] text-fg-subtle mt-0.5">Audit channel</p>
              </Link>
            );
          })}
        </div>
      </div>
    </DashboardLayout>
  );
}

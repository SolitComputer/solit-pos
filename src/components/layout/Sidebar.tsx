"use client";
import Link from "next/link";
import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { usePrepNotify } from "@/hooks/usePrepNotify";
import { useOvertimeNotify } from "@/hooks/useOvertimeNotify";
import { useVehiclePendingBadge } from "@/hooks/useVehiclePendingBadge";
import { usePengajuanDanaBadge } from "@/hooks/usePengajuanDanaBadge";
import { useExpiringContractsBadge } from "@/hooks/useExpiringContractsBadge";
import { useLeadsChatNotify } from "@/hooks/useLeadsChatNotify";
import { usePrepAlarm, ALARM_KEYS, isPrepSilent } from "@/lib/prepAlarm";
import { unlockAudio } from "@/lib/preparationSound";
import { UserRole } from "@/lib/auth";
import { mergeMenuGroups, isPKLRole, expandRolesWithParents, AI_CEO_ROLES, AI_ASSISTANT_ROLES, ITEM_OUTFLOW_ROLES, FIXED_ASSET_ROLES, DEAD_ASSET_ROLES, SO_HISTORY_VIEW_ROLES, FUND_REQUEST_VIEW_ROLES, LAPTOP_MINUS_SIAP_JUAL_VIEW_ROLES, CONTRACT_EXPIRING_VIEW_ROLES, TRANSACTION_VIEW_EXTRA_USER_IDS, PARTNER_VIEW_ROLES, DATA_ANALYST_VIEW_ROLES, LAPORAN_SALES_ONLINE_REKAP_ROLES, canInputLaporanSalesOnline } from "@/lib/permissions";
import { usePartnerPendingBadge } from "@/hooks/usePartnerPendingBadge";
import { KOTAK_SURAT_ADMIN_ROLES, canSubmitKotakSurat } from "@/lib/kotakSurat";
import { hasSopAccess } from "@/lib/sop";
import { useReminderBadge } from "@/hooks/useReminderBadge";
import { useDeliveryBadge } from "@/hooks/useDeliveryBadge";
import { useNotificationSettings } from "@/hooks/useNotificationSound";
import { useEscalationBadge } from "@/hooks/useEscalationBadge";
import { invalidateAuthCache } from "@/hooks/useAuthUser";
import { YOGA_ADMIN_ID, REINALDY_ADMIN_ID } from "@/lib/contractSigners";
import SolitBorder from "@/components/solit-coins/SolitBorder";
import CoinBalanceChip from "@/components/solit-coins/CoinBalanceChip";
import type { BorderStyle } from "@/lib/solit-coins/types";
import ThemeToggle from "@/components/ui/ThemeToggle";

const CACHE_KEY = "solit_sidebar_userit";
const RAIL_KEY = "solit_sidebar_rail";
const WIDTH_KEY = "solit_sidebar_width";
const GROUPS_KEY = "solit_sidebar_groups_open";
const PINNED_KEY = "solit_sidebar_pinned";
const CONTRACT_BANNER_DISMISS_KEY = "solit_contract_banner_dismiss_date";
const MIN_W = 208;
const MAX_W = 360;
const DEFAULT_W = 240;
const RAIL_W = 74;

// ── Single source untuk active-state ─────────────────────────────────────────
function isItemActive(href: string, pathname: string): boolean {
  if (pathname === href) return true;
  if (href === "/dashboard") return false;
  if (href === "/dashboard/attendance") return pathname === "/dashboard/attendance";
  if (href === "/dashboard/profile") return pathname === "/dashboard/profile";

  // ⚠️ FIX: /dashboard/cashflow vs /dashboard/cashflow-pribadi
  // Tanpa special case, "/dashboard/cashflow-pribadi" akan match prefix
  // "/dashboard/cashflow" → dua menu aktif bersamaan. Guard dengan separator "/".
  if (href === "/dashboard/cashflow") {
    return pathname === "/dashboard/cashflow" || pathname.startsWith("/dashboard/cashflow/");
  }
  if (href === "/dashboard/cashflow-pribadi") {
    return pathname === "/dashboard/cashflow-pribadi" || pathname.startsWith("/dashboard/cashflow-pribadi/");
  }

  if (href.startsWith("/dashboard/data-barang")) {
    return (
      pathname === "/dashboard/data-barang" ||
      pathname.startsWith("/dashboard/data-barang/")
    );
  }

  if (href === "/dashboard/laptops/ready") {
    return pathname === "/dashboard/laptops/ready";
  }
  if (href === "/dashboard/laptops/minus-siap-jual") {
    return pathname === "/dashboard/laptops/minus-siap-jual";
  }
  if (href === "/dashboard/laptops/minus") {
    return pathname === "/dashboard/laptops/minus";
  }
  if (href === "/dashboard/laptops/monitoring") {
    return pathname === "/dashboard/laptops/monitoring";
  }
  if (href === "/dashboard/fixed-assets") {
    return pathname === "/dashboard/fixed-assets";
  }
  if (href === "/dashboard/fixed-assets/aset-matot") {
    return pathname === "/dashboard/fixed-assets/aset-matot";
  }
  if (href === "/dashboard/kendaraan") {
    return pathname === "/dashboard/kendaraan";
  }
  if (href === "/dashboard/kendaraan/dashboard") {
    return pathname === "/dashboard/kendaraan/dashboard";
  }

  if (href === "/dashboard/preparation") {
    return (
      pathname === "/dashboard/preparation" ||
      (pathname.startsWith("/dashboard/preparation/") &&
        !pathname.startsWith("/dashboard/preparation/antrian") &&
        !pathname.startsWith("/dashboard/preparation/buat-pengantaran") &&
        !pathname.startsWith("/dashboard/preparation/done") &&
        !pathname.startsWith("/dashboard/preparation/history") &&
        !pathname.startsWith("/dashboard/preparation/pengantaran") &&
        !pathname.startsWith("/dashboard/preparation/sedang-diantar") &&
        !pathname.startsWith("/dashboard/preparation/siap-kirim") &&
        !pathname.startsWith("/dashboard/preparation/statistik"))
    );
  }

  if (href === "/dashboard/laptops") {
    return (
      pathname === "/dashboard/laptops" ||
      (pathname.startsWith("/dashboard/laptops/") &&
        !pathname.startsWith("/dashboard/laptops/ready") &&
        !pathname.startsWith("/dashboard/laptops/minus") &&
        !pathname.startsWith("/dashboard/laptops/monitoring"))
    );
  }
  if (href.startsWith("/dashboard/service/")) return pathname === href;
  if (href === "/dashboard/missions") return pathname === "/dashboard/missions";
  if (href === "/dashboard/missions/all") return pathname === "/dashboard/missions/all";
  if (href === "/dashboard/todos") return pathname === "/dashboard/todos";
  if (href === "/dashboard/akutansi") {
    return pathname === "/dashboard/akutansi" || pathname.startsWith("/dashboard/akutansi/");
  }
  // Kotak Surat: exact-match. Tanpa ini, "/dashboard/kotak-surat/admin" bakal
  // bikin item "Kotak Surat" (parent) ikut ke-highlight karena fallback
  // startsWith di bawah menganggap path admin diawali path parent.
  if (href === "/dashboard/kotak-surat") {
    return pathname === "/dashboard/kotak-surat";
  }
  if (href === "/dashboard/kotak-surat/admin") {
    return pathname === "/dashboard/kotak-surat/admin";
  }
  // Management User vs Arsip User: exact-match guard, pola identik Kotak Surat di atas.
  // Tanpa ini, "/dashboard/users/arsip" bakal bikin item "Management User"
  // (parent) ikut ke-highlight karena fallback startsWith menganggap path
  // arsip diawali path parent (/dashboard/users).
  if (href === "/dashboard/users") {
    return pathname === "/dashboard/users";
  }
  if (href === "/dashboard/users/arsip") {
    return pathname === "/dashboard/users/arsip";
  }
  // ⚠️ FIX: Daftar Hadir vs Daftar Hadir Ronda — exact-match guard.
  // Tanpa ini, "/dashboard/daftar-hadir-ronda" ketangkep fallback startsWith
  // di bawah → menu "Daftar Hadir" ikut nyala pas lagi di halaman Ronda.
  // WAJIB di atas `return pathname.startsWith(href)` biar kebaca duluan.
  if (href === "/dashboard/daftar-hadir") {
    return pathname === "/dashboard/daftar-hadir";
  }

  return pathname.startsWith(href);
}

function getCachedUser() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setCachedUser(user: any) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(user));
  } catch { }
}

export interface MenuItem {
  name: string;
  href: string;
  icon: React.ReactNode;
}
export interface MenuGroup {
  label: string;
  items: MenuItem[];
}

const Icons = {
  dashboard: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></svg>),
  attendance: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="M9 14.5l2 2 4-4.5" /></svg>),
  daftarHadir: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4h9a1 1 0 011 1v14a1 1 0 01-1 1H9" /><path d="M4 5h3v3H4z" /><path d="M4 10.5h3v3H4z" /><path d="M4 16h3v3H4z" /><path d="M12 6.5h5M12 12h5M12 17.5h5" /></svg>),
  overtime: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>),
  riwayat: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" /><path d="M14 3v5h5" /><path d="M8.5 13h7M8.5 17h7" /></svg>),
  laptop: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M2 20h20" /></svg>),
  garansi: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2.5l7.5 3v6c0 5-3.2 8.7-7.5 10-4.3-1.3-7.5-5-7.5-10v-6z" /><path d="M9 12l2 2 4-4.5" /></svg>),
  payment: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /><path d="M6 15h4" /></svg>),
  scanner: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8V6a2 2 0 012-2h2" /><path d="M16 4h2a2 2 0 012 2v2" /><path d="M20 16v2a2 2 0 01-2 2h-2" /><path d="M8 20H6a2 2 0 01-2-2v-2" /><path d="M4 12h16" /></svg>),
  logout: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H6a2 2 0 01-2-2V5a2 2 0 012-2h3" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" /></svg>),
  log: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3a1 1 0 011-1h4a1 1 0 011 1v1" /><path d="M9 13l2 2 4-4" /></svg>),
  loginLog: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 21h3a2 2 0 002-2V5a2 2 0 00-2-2h-3" /><path d="M8 17l-5-5 5-5" /><path d="M3 12h12" /></svg>),
  reports: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v16a2 2 0 002 2h16" /><rect x="7" y="13" width="3" height="5" rx="0.5" /><rect x="12" y="9" width="3" height="9" rx="0.5" /><rect x="17" y="6" width="3" height="12" rx="0.5" /></svg>),
  laptopReady: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M2 20h20" /><path d="M9 10l2 2 4-4" /></svg>),
  laptopMinus: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M2 20h20" /><path d="M9 10h6" /></svg>),
  laptopMonitoring: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M2 20h20" /><path d="M7 12h2l2-4 2 6 2-3h2" /></svg>),
  pendingOrders: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h4l2 3h6l2-3h4" /><path d="M5.5 5h13l2.5 7v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6z" /></svg>),
  users: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" /><circle cx="9" cy="8" r="4" /><path d="M22.5 21v-2a4 4 0 00-3-3.87" /><path d="M16.5 3.2a4 4 0 010 7.6" /></svg>),
  usersArsip: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" /><line x1="10" y1="12" x2="14" y2="12" /></svg>),
  leaderboard: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 4h10v5a5 5 0 01-10 0z" /><path d="M7 5H4.5a2 2 0 000 4H7M17 5h2.5a2 2 0 010 4H17" /><path d="M12 14v3" /><path d="M8 21h8" /></svg>),
  lencana: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="5" /><path d="M8.5 12.5L7 21l5-3 5 3-1.5-8.5" /></svg>),
  code: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l-6-6 6-6" /><path d="M15 6l6 6-6 6" /></svg>),
  serviceQueue: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.7 2.7-2-2z" /></svg>),
  serviceDone: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>),
  serviceHistory: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.4" /><path d="M3 4v4.5H7.5" /><path d="M12 8v4l3 2" /></svg>),
  pklReport: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3h6l4 4v13a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1z" /><path d="M14 3v4h4" /><circle cx="12" cy="13" r="1.8" /><path d="M9 18c0-1.7 1.3-3 3-3s3 1.3 3 3" /></svg>),
  accessories: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="6.5" cy="6.5" r="1.4" /><circle cx="12" cy="6.5" r="1.4" /><circle cx="17.5" cy="6.5" r="1.4" /><circle cx="6.5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="17.5" cy="12" r="1.4" /><circle cx="6.5" cy="17.5" r="1.4" /><circle cx="12" cy="17.5" r="1.4" /><circle cx="17.5" cy="17.5" r="1.4" /></svg>),
  barang: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5" /><path d="M12 12v9" /></svg>),
  allUnits: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></svg>),
  monitorChat: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" /><circle cx="12" cy="12" r="3" /></svg>),
    cashflow: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h13" /><path d="M13 3l4 4-4 4" /><path d="M20 17H7" /><path d="M11 21l-4-4 4-4" /></svg>),
  cashflowPribadi: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12V8a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" /><path d="M21 12h-5a2 2 0 0 0 0 4h5" /><circle cx="16" cy="14" r="0.8" fill="currentColor" stroke="none" /></svg>),
  managementSeller: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.2" /><path d="M3 20a6 6 0 0112 0" /><circle cx="17.5" cy="9.5" r="2.3" /><path d="M15.5 20a5 5 0 016.5-3.8" /></svg>),
  deliveryRoute: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="19" r="2.2" /><circle cx="18" cy="5" r="2.2" /><path d="M8 19h6a3 3 0 003-3V9M16 5H10a3 3 0 00-3 3v3" /></svg>),
  buatPengantaran: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>), notifSound: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 15V9h4l5-4v14l-5-4H4z" /><path d="M17 8.5a5 5 0 010 7" /><path d="M19.5 6a8 8 0 010 12" /></svg>),
  missions: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3v18" /><path d="M6 4h11l-2.5 4L17 12H6" /></svg>),
  ccReport: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="15" height="14" rx="2" /><path d="M17 9l5-3v12l-5-3" /></svg>),
  missionDashboard: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /></svg>),
  missionProgress: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-4l-3 8-5-16-3 8H2" /></svg>),
  missionHistory: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.4" /><path d="M3 4v4.5H7.5" /><path d="M12 7.5v5l3.5 2" /></svg>),
  customerBirthday: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 21v-7a2 2 0 012-2h12a2 2 0 012 2v7" /><path d="M2 21h20" /><path d="M12 12V7" /><circle cx="12" cy="5.5" r="1.5" /><path d="M4 17c1 1 2 1 3 0s2-1 3 0 2 1 3 0 2-1 3 0 2 1 3 0" /></svg>),
  employeeBirthday: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="9" width="18" height="12" rx="1.5" /><path d="M3 13h18" /><path d="M12 9v12" /><path d="M12 9c-1.8 0-3.2-1.2-3.2-2.7S9.5 4 12 6c2.5-2 3.2-.2 3.2 1.3S13.8 9 12 9z" /></svg>),
  leadsChat: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.4 8.4 0 01-8.9 8.4 8.7 8.7 0 01-3.5-.8L3 21l1.9-5.4a8.4 8.4 0 01-.8-3.6A8.4 8.4 0 0112.5 3a8.4 8.4 0 018.5 8.5z" /></svg>),
  salesResult: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M15 6h6v6" /></svg>),
  missionAll: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 6l1.5 1.5L9 5" /><path d="M12 6h9" /><path d="M5 12l1.5 1.5L9 11" /><path d="M12 12h9" /><path d="M5 18l1.5 1.5L9 17" /><path d="M12 18h9" /></svg>),
  todo: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="6" height="6" rx="1.2" /><path d="M4.5 7l1.2 1.2L7.5 6" /><rect x="3" y="14" width="6" height="6" rx="1.2" /><path d="M4.5 17l1.2 1.2L7.5 16" /><path d="M12 6h9M12 17h9" /></svg>),
  accounting: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 4.5c2.5-1 5.5-1 8 .3v14c-2.5-1.3-5.5-1.3-8-.3z" /><path d="M22 4.5c-2.5-1-5.5-1-8 .3v14c2.5-1.3 5.5-1.3 8-.3z" /></svg>),
  patchNotes: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>),
  aiCeo: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l1.8 4.2L18 8l-4.2 1.8L12 14l-1.8-4.2L6 8l4.2-1.8z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" /></svg>),
  tanyaCeo: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11a8 8 0 01-8.5 8 8.3 8.3 0 01-3.3-.7L3 20l1.7-3.8A8 8 0 1121 11z" /><path d="M12 8.5l.8 1.9L14.7 11l-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z" /></svg>),
  profile: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6" /></svg>),
  social: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" stroke="none" /></svg>),
  fingerprint: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a5 5 0 015 5v2" /><path d="M7 9V7a5 5 0 019.8-1.5" /><path d="M4.5 10.5V9a7.5 7.5 0 011-3.8" /><path d="M12 9v3.5a5.5 5.5 0 01-1.2 3.4" /><path d="M16 9v2.5c0 3-1 5.5-3 7" /><path d="M8.5 9v3c0 3.5-1 6-3 8" /><path d="M19.5 9v1.5c0 4.5-1.5 8-4 10.5" /></svg>),
  auditOutflow: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="M9 12l2 2 4-4" /></svg>),
  fixedAsset: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /><path d="M9 11h.01M15 11h.01M9 15h.01M15 15h.01" /></svg>),
  assetMatot: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v8" /><path d="M18.36 6.64a9 9 0 11-12.73 0" /></svg>),
  sopDivisi: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="M9 12h6" /><path d="M9 16h6" /></svg>),
  kendaraan: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 11l1.5-4.5A2 2 0 018.4 5h7.2a2 2 0 011.9 1.5L19 11" /><path d="M3 11h18v5a1 1 0 01-1 1h-1a1 1 0 01-1-1v-1H6v1a1 1 0 01-1 1H4a1 1 0 01-1-1z" /><circle cx="7" cy="14" r="1" /><circle cx="17" cy="14" r="1" /></svg>),
  salesReport: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z" /><path d="M9 12l2 2 4-4" /></svg>),
  pelanggaran: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>),
  kotakSurat: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16a2 2 0 012 2v12a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2z" /><path d="M2 7l10 6 10-6" /></svg>),
  // Ikon segitiga terbalik (funnel) — merepresentasikan Marketing Funnel di
  // halaman Data Analyst. Dipilih biar visual match dengan konten halaman.
  dataAnalyst: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" /></svg>),
  drive: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="12" x2="2" y2="12" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /><line x1="6" y1="16" x2="6.01" y2="16" /><line x1="10" y1="16" x2="10.01" y2="16" /></svg>),
};

const ITEM_DASHBOARD: MenuItem = { name: "Dashboard", href: "/dashboard", icon: Icons.dashboard };
const ITEM_ABSENSI: MenuItem = { name: "Absensi", href: "/dashboard/attendance", icon: Icons.attendance };
const ITEM_DAFTAR_HADIR: MenuItem = { name: "Daftar Hadir", href: "/dashboard/daftar-hadir", icon: Icons.daftarHadir };
const ITEM_DAFTAR_HADIR_RONDA: MenuItem = { name: "Daftar Hadir Ronda", href: "/dashboard/daftar-hadir-ronda", icon: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>) };
const ITEM_LEMBUR: MenuItem = { name: "Lembur", href: "/dashboard/attendance/overtime", icon: Icons.overtime };
const ITEM_USERS: MenuItem = { name: "Management User", href: "/dashboard/users", icon: Icons.users };
const ITEM_USERS_ARSIP: MenuItem = { name: "Arsip User", href: "/dashboard/users/arsip", icon: Icons.usersArsip };
const ITEM_PKL_REPORT: MenuItem = { name: "Laporan Kerja PKL", href: "/dashboard/pkl-reports", icon: Icons.pklReport };
const ITEM_ACCESSORIES: MenuItem = { name: "Data Aksesori", href: "/dashboard/accessories", icon: Icons.accessories };
const ITEM_ALL_UNITS: MenuItem = { name: "Barang Terjual", href: "/dashboard/units", icon: Icons.allUnits };
const ITEM_MANAGEMENT_SELLER: MenuItem = { name: "Management Seller", href: "/dashboard/management-seller", icon: Icons.managementSeller };
const ITEM_MITRA_RESELLER: MenuItem = { name: "Mitra & Reseller", href: "/dashboard/mitra-reseller", icon: Icons.managementSeller };
const ITEM_MISSIONS: MenuItem = { name: "Misi Pekerjaan", href: "/dashboard/missions", icon: Icons.missions };
const ITEM_CASHFLOW: MenuItem = { name: "Cashflow", href: "/dashboard/cashflow", icon: Icons.cashflow };
const ITEM_CASHFLOW_PRIBADI: MenuItem = { name: "Cashflow Pribadi", href: "/dashboard/cashflow-pribadi", icon: Icons.cashflowPribadi };
const ITEM_CC_REPORT: MenuItem = { name: "Laporan Konten (CC)", href: "/dashboard/cc-reports", icon: Icons.ccReport };
const ITEM_CUSTOMER_BIRTHDAY: MenuItem = { name: "Ultah Customer", href: "/dashboard/customer-birthdays", icon: Icons.customerBirthday };
const ITEM_TODOS: MenuItem = { name: "To-Do List", href: "/dashboard/todos", icon: Icons.todo };
const ITEM_PATCH_NOTES: MenuItem = { name: "Patch Notes", href: "/dashboard/admin/patch-notes", icon: Icons.patchNotes };
const ITEM_DATA_ANALYST: MenuItem = { name: "Data Analyst", href: "/dashboard/data-analyst", icon: Icons.dataAnalyst };
const ITEM_DRIVE: MenuItem = { name: "Drive", href: "/dashboard/drive", icon: Icons.drive };
const ITEM_AI_CEO: MenuItem = { name: "AI CEO", href: "/dashboard/ai-ceo", icon: Icons.aiCeo };
const ITEM_TANYA_CEO: MenuItem = { name: "Tanya CEO", href: "/dashboard/tanya-ceo", icon: Icons.tanyaCeo };
const ITEM_AKUNTANSI: MenuItem = { name: "Akuntansi", href: "/dashboard/akutansi", icon: Icons.accounting };
const ITEM_PENGAJUAN_DANA: MenuItem = {
  name: "Pengajuan Dana",
  href: "/dashboard/pengajuan-dana",
  icon: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
      <path d="M12 14v4" />
      <path d="M10 16h4" />
    </svg>
  ),
}; const ITEM_PROFILE: MenuItem = { name: "Profil Saya", href: "/dashboard/profile", icon: Icons.profile };
const ITEM_LENCANA: MenuItem = { name: "Lencana", href: "/dashboard/lencana", icon: Icons.lencana };
const ITEM_PELANGGARAN: MenuItem = { name: "Pelanggaran", href: "/dashboard/pelanggaran", icon: Icons.pelanggaran };
const ITEM_KOTAK_SURAT: MenuItem = { name: "Kotak Surat", href: "/dashboard/kotak-surat", icon: Icons.kotakSurat };
const ITEM_KOTAK_SURAT_ADMIN: MenuItem = { name: "Kotak Surat (Admin)", href: "/dashboard/kotak-surat/admin", icon: Icons.kotakSurat };
const ITEM_SOCIAL: MenuItem = { name: "Sosial", href: "/dashboard/social", icon: Icons.social };
const ITEM_BIOMETRIC_ENROLL: MenuItem = { name: "Daftar Sidik Jari", href: "/biometric-enroll", icon: Icons.fingerprint };
const ITEM_CONTRACT: MenuItem = { name: "Perjanjian Kontrak", href: "/contract", icon: Icons.log };
const ITEM_CONTRACT_SIGN: MenuItem = { name: "Tanda Tangan Kontrak", href: "/contract/pending-signature", icon: Icons.pklReport };
const ITEM_CONTRACT_EXPIRING: MenuItem = { name: "Daftar Kontrak", href: "/dashboard/contract-expiring", icon: Icons.serviceHistory };
const ITEM_KENDARAAN: MenuItem = { name: "Management Kendaraan", href: "/dashboard/kendaraan", icon: Icons.kendaraan };
const ITEM_KENDARAAN_DASHBOARD: MenuItem = { name: "Dashboard", href: "/dashboard/kendaraan/dashboard", icon: Icons.reports };

const ITEM_SOP_DIVISI: MenuItem = { name: "SOP", href: "/dashboard/sop-divisi", icon: Icons.sopDivisi };

const ITEM_LOG_AKTIVITAS: MenuItem = { name: "Log Aktivitas", href: "/dashboard/activity-log", icon: Icons.log };
const ITEM_LOG_LOGIN: MenuItem = { name: "Log Login", href: "/dashboard/login-logs", icon: Icons.loginLog };
const ITEM_LAPORAN_KEUANGAN: MenuItem = { name: "Laporan Keuangan", href: "/dashboard/reports", icon: Icons.reports };
const ITEM_MONITOR_CHAT: MenuItem = { name: "Monitor Chat", href: "/dashboard/admin-chat", icon: Icons.monitorChat };
const ITEM_LEADS_CHAT: MenuItem = { name: "Leads Chat Masuk", href: "/dashboard/leads-chat", icon: Icons.leadsChat };
const ITEM_LAPORAN_SALES_HARIAN: MenuItem = { name: "Laporan Harian Sales", href: "/dashboard/laporan-harian-sales", icon: Icons.salesReport };
// Sub-menu per channel leads (WA/FB/OLX/Carousell/Mitra/Reseller) — link ke
// halaman yang sama dengan query ?channel=... supaya tab channel di halaman
// Laporan Harian Sales otomatis ke-preselect saat diklik dari sidebar.
const LAPORAN_SALES_MENU: MenuGroup = {
  label: "Laporan Sales",
  items: [
    ITEM_LAPORAN_SALES_HARIAN,
  ],
};

// BARU: fitur "Audit Marketing" — beda dari LAPORAN_SALES_MENU di atas, tiap
// channel di sini adalah HALAMAN SENDIRI (route [channel]), bukan 1 halaman + tab.
// Di-export biar halaman Dashboard Marketing (modal "Pilih Channel Audit") pakai
// daftar yang SAMA dengan sidebar — jadi selalu sinkron.
export const AUDIT_LEADS_MENU: MenuGroup = {
  label: "Audit Marketing",
  items: [
    { name: "WhatsApp", href: "/dashboard/audit-leads/wa", icon: Icons.salesReport },
    { name: "Facebook", href: "/dashboard/audit-leads/fb", icon: Icons.salesReport },
    { name: "Instagram", href: "/dashboard/audit-leads/ig", icon: Icons.salesReport },
    { name: "TikTok", href: "/dashboard/audit-leads/tiktok", icon: Icons.salesReport },
    { name: "OLX", href: "/dashboard/audit-leads/olx", icon: Icons.salesReport },
    { name: "Carousell", href: "/dashboard/audit-leads/carousell", icon: Icons.salesReport },
    { name: "Tokopedia", href: "/dashboard/audit-leads/tokopedia", icon: Icons.salesReport },
    { name: "Shopee", href: "/dashboard/audit-leads/shopee", icon: Icons.salesReport },
    { name: "Threads", href: "/dashboard/audit-leads/threads", icon: Icons.salesReport },
    { name: "Mitra", href: "/dashboard/audit-leads/mitra", icon: Icons.salesReport },
    { name: "Reseller", href: "/dashboard/audit-leads/reseller", icon: Icons.salesReport },
  ],
};

const ITEM_HASIL_PENJUALAN: MenuItem = { name: "Laporan Marketing", href: "/dashboard/laporan-marketing", icon: Icons.salesResult };
const ITEM_ULTAH_KARYAWAN: MenuItem = { name: "Ultah Karyawan", href: "/dashboard/employee-birthdays", icon: Icons.employeeBirthday };

const ITEM_ANTRIAN_MASUK: MenuItem = { name: "Antrian Masuk", href: "/dashboard/preparation/antrian", icon: Icons.serviceQueue };
const ITEM_BUAT_PENGANTARAN: MenuItem = { name: "Buat Pengantaran", href: "/dashboard/preparation/buat-pengantaran", icon: Icons.buatPengantaran };
const ITEM_RIWAYAT_PENYEDIA: MenuItem = { name: "Dashboard Barang", href: "/dashboard/riwayat-penyedia", icon: Icons.leaderboard };
const ITEM_DATA_BARANG: MenuItem = { name: "Data Barang", href: "/dashboard/data-barang", icon: Icons.barang };
const ITEM_PEMINJAMAN_BARANG: MenuItem = { name: "Peminjaman Barang", href: "/dashboard/item-loans", icon: Icons.allUnits };
const ITEM_AUDIT_OUTFLOW: MenuItem = { name: "Audit Barang Keluar", href: "/dashboard/audit-barang-keluar", icon: Icons.auditOutflow };
const ITEM_FIXED_ASSETS: MenuItem = { name: "Aset", href: "/dashboard/fixed-assets", icon: Icons.fixedAsset };
const ITEM_ASET_MATOT: MenuItem = { name: "Aset Matot", href: "/dashboard/fixed-assets/aset-matot", icon: Icons.assetMatot };
const ITEM_LAPTOP_SIAP_JUAL: MenuItem = { name: "Barang Siap Jual", href: "/dashboard/laptops/ready", icon: Icons.laptopReady };
const ITEM_LAPTOP_MINUS_SIAP_JUAL: MenuItem = { name: "Minus Siap Jual", href: "/dashboard/laptops/minus-siap-jual", icon: Icons.laptopMinus };
const ITEM_LAPTOP_MINUS: MenuItem = { name: "Barang Minus", href: "/dashboard/laptops/minus", icon: Icons.laptopMinus };
const ITEM_LAPTOP_MONITORING: MenuItem = { name: "Monitoring Stok", href: "/dashboard/laptops/monitoring", icon: Icons.laptopMonitoring };
// Pakai icon yang sama dengan "Riwayat Servis" (Icons.serviceHistory) — secara
// semantik cocok (ikon jam+panah = riwayat), tidak perlu bikin SVG baru.
const ITEM_RIWAYAT_SO: MenuItem = { name: "Riwayat SO", href: "/dashboard/laptops/so-history", icon: Icons.serviceHistory };
const ITEM_LEADERBOARD_PEKERJAAN: MenuItem = { name: "Leaderboard Pekerjaan", href: "/dashboard/missions/leaderboard", icon: Icons.leaderboard };

const GROUP_ABSENSI_SIMPLE: MenuGroup = { label: "Absensi", items: [ITEM_ABSENSI, ITEM_DAFTAR_HADIR] };
const GROUP_ABSENSI: MenuGroup = { label: "Absensi", items: [ITEM_ABSENSI, ITEM_DAFTAR_HADIR, ITEM_LEMBUR] };
const GROUP_ABSENSI_WITH_PKL: MenuGroup = { label: "Absensi", items: [ITEM_ABSENSI, ITEM_DAFTAR_HADIR, ITEM_LEMBUR, ITEM_PKL_REPORT] };
const GROUP_LOG: MenuGroup = { label: "Log", items: [ITEM_LOG_LOGIN, ITEM_LOG_AKTIVITAS] };
const GROUP_KEUANGAN: MenuGroup = { label: "Keuangan", items: [ITEM_LAPORAN_KEUANGAN, ITEM_CASHFLOW, ITEM_AKUNTANSI] };
const GROUP_MANAGEMENT: MenuGroup = { label: "Management", items: [ITEM_USERS, ITEM_USERS_ARSIP, ITEM_MANAGEMENT_SELLER, ITEM_MONITOR_CHAT] };
const GROUP_MARKETING: MenuGroup = { label: "Marketing", items: [ITEM_CC_REPORT, ITEM_LEADS_CHAT, ITEM_HASIL_PENJUALAN] };
const GROUP_ULTAH: MenuGroup = { label: "Ultah", items: [ITEM_CUSTOMER_BIRTHDAY, ITEM_ULTAH_KARYAWAN] };

const MISSIONS_MENU: MenuGroup = {
  label: "Misi Pekerjaan",
  items: [
    { name: "Dashboard Misi", href: "/dashboard/missions", icon: Icons.missionDashboard },
    { name: "Progress Misi", href: "/dashboard/missions/progress", icon: Icons.missionProgress },
    { name: "Riwayat Misi", href: "/dashboard/missions/history", icon: Icons.missionHistory },
  ],
};

const MISSION_FULL_ACCESS_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ASISTEN_CEO", "ACCOUNTING"];
const ITEM_MISSION_ALL: MenuItem = { name: "Semua Misi", href: "/dashboard/missions/all", icon: Icons.missionAll };

const PREPARATION_PENYEDIA_MENU: MenuGroup = {
  label: "Penyiapan Barang",
  items: [
    { name: "Dashboard Penyiapan", href: "/dashboard/preparation", icon: Icons.pendingOrders },
    ITEM_ANTRIAN_MASUK,
    { name: "Selesai Disiapkan", href: "/dashboard/preparation/done", icon: Icons.serviceDone },
    ITEM_RIWAYAT_PENYEDIA,
  ],
};

// Versi tanpa "Selesai Disiapkan" — khusus Kepala Zenith, Kepala Sales, Kepala Onpoint,
// Kepala Sotech. Mereka tetap bisa lihat Dashboard Barang, tapi TIDAK bisa terima/cek unit
// (itu action khusus role Penyedia Barang).
const PREPARATION_PENYEDIA_VIEW_MENU: MenuGroup = {
  label: "Penyiapan Barang",
  items: [ITEM_RIWAYAT_PENYEDIA],
};

const PREPARATION_SALES_MENU: MenuGroup = {
  label: "Penyiapan Barang",
  items: [
    { name: "Dashboard Penyiapan", href: "/dashboard/preparation", icon: Icons.pendingOrders },
    ITEM_ANTRIAN_MASUK,
  ],
};

const PREPARATION_SALES_DELIVERY_MENU: MenuGroup = {
  label: "Pengantaran",
  items: [
    ITEM_BUAT_PENGANTARAN,
    { name: "Dashboard Pengantaran", href: "/dashboard/preparation/statistik", icon: Icons.dashboard },
    { name: "Siap Dikirim ", href: "/dashboard/preparation/siap-kirim", icon: Icons.serviceQueue },
    { name: "Sedang Diantar", href: "/dashboard/preparation/sedang-diantar", icon: Icons.deliveryRoute },
    { name: "Riwayat Pengantaran", href: "/dashboard/preparation/history", icon: Icons.serviceHistory },
  ],
};

const PREPARATION_PENGANTARAN_MENU: MenuGroup = {
  label: "Pengantaran",
  items: [
    { name: "Dashboard Pengantaran", href: "/dashboard/preparation/statistik", icon: Icons.dashboard },
    ITEM_ANTRIAN_MASUK,
    { name: "Tugas Antar Saya", href: "/dashboard/preparation/pengantaran", icon: Icons.deliveryRoute },
    { name: "Sedang Diantar", href: "/dashboard/preparation/sedang-diantar", icon: Icons.pendingOrders },
    { name: "Riwayat Pengantaran", href: "/dashboard/preparation/history", icon: Icons.serviceHistory },
  ],
};

const ADMIN_PENYEDIA_MENU: MenuGroup = {
  label: "Penyedia Barang",
  items: [
    ITEM_RIWAYAT_PENYEDIA,
    { name: "Semua Penyiapan", href: "/dashboard/preparation", icon: Icons.pendingOrders },
    { name: "Antrian Masuk", href: "/dashboard/preparation/antrian", icon: Icons.serviceQueue },
    { name: "Selesai Disiapkan", href: "/dashboard/preparation/done", icon: Icons.serviceDone },
  ],
};

const ADMIN_PENGANTARAN_MENU: MenuGroup = {
  label: "Pengantaran",
  items: [
    { name: "Dashboard Pengantaran", href: "/dashboard/preparation/statistik", icon: Icons.dashboard },
    { name: "Siap Dikirim", href: "/dashboard/preparation/siap-kirim", icon: Icons.serviceQueue },
    { name: "Sedang Diantar", href: "/dashboard/preparation/sedang-diantar", icon: Icons.deliveryRoute },
    { name: "Riwayat Pengantaran", href: "/dashboard/preparation/history", icon: Icons.serviceHistory },
    { name: "Suara Notifikasi", href: "/dashboard/admin/notifikasi-pengantaran", icon: Icons.notifSound },
  ],
};

// ── Menu khusus ACCOUNTING: Inventaris tanpa "Barang Minus" (Aset Tetap & Aset
// Matot otomatis nempel lewat blok auto-inject FIXED_ASSET_ROLES/DEAD_ASSET_ROLES
// di bawah, jangan didaftarkan manual di sini biar tidak dobel).
// ── Absensi ACCOUNTING: tanpa Daftar Hadir & Laporan Kerja PKL.
const ACCOUNTING_ABSENSI: MenuGroup = { label: "Absensi", items: [ITEM_ABSENSI, ITEM_LEMBUR] };

// ── Ultah ACCOUNTING: cuma Ultah Karyawan, tanpa Ultah Customer.
const ACCOUNTING_ULTAH: MenuGroup = { label: "Ultah", items: [ITEM_ULTAH_KARYAWAN] };

const ACCOUNTING_INVENTARIS: MenuGroup = {
  label: "Inventaris",
  items: [
    ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL, ITEM_ALL_UNITS,
  ],
};

// ── Transaksi ACCOUNTING: view-only, tidak ada Buat Payment/Management Seller/Scanner.
const ACCOUNTING_TRANSAKSI: MenuGroup = {
  label: "Transaksi",
  items: [
    { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
    { name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat },
  ],
};

// ── Penyedia Barang ACCOUNTING: cuma "Semua Penyiapan" (view dashboard), tanpa
// Antrian Masuk / Selesai Disiapkan (itu aksi terima & cek unit).
const ACCOUNTING_PENYEDIA_MENU: MenuGroup = {
  label: "Penyedia Barang",
  items: [
    { name: "Semua Penyiapan", href: "/dashboard/preparation", icon: Icons.pendingOrders },
  ],
};

const ADMIN_UTAMA: MenuGroup = {
  label: "Utama",
  items: [ITEM_DASHBOARD, ITEM_LEADERBOARD_PEKERJAAN, ITEM_TODOS, ITEM_PATCH_NOTES],
};

const ADMIN_CORE_GROUPS: MenuGroup[] = [
  ADMIN_UTAMA, GROUP_ABSENSI_WITH_PKL, GROUP_LOG, GROUP_KEUANGAN,
  GROUP_MANAGEMENT, GROUP_MARKETING, GROUP_ULTAH,
];

const ADMIN_INVENTARIS: MenuGroup = {
  label: "Inventaris",
  items: [
    ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL, ITEM_LAPTOP_MINUS, ITEM_LAPTOP_MONITORING, ITEM_ALL_UNITS,
    { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi },
  ],
};

const ADMIN_TRANSAKSI: MenuGroup = {
  label: "Transaksi",
  items: [
    { name: "Buat Payment", href: "/payment/create", icon: Icons.payment },
    { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
    { name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat },
    ITEM_MANAGEMENT_SELLER,
    { name: "Scanner", href: "/scan", icon: Icons.scanner },
  ],
};

const SERVICE_MENU: MenuGroup = {
  label: "Service",
  items: [
    { name: "Dashboard Service", href: "/dashboard/service/statistik", icon: Icons.dashboard },
    { name: "Antrian Services", href: "/dashboard/service/antrian", icon: Icons.serviceQueue },
    { name: "Data Services", href: "/dashboard/service/done", icon: Icons.serviceDone },
    { name: "Riwayat Service", href: "/dashboard/service/history", icon: Icons.serviceHistory },
  ],
};

// Versi menu Service khusus Teknisi — TANPA "Data Services".
// Teknisi hanya menjalankan alur Mulai → Selesai/Gagal di Antrian, lalu melihat Riwayat.
const SERVICE_MENU_TEKNISI: MenuGroup = {
  label: "Service",
  items: [
    { name: "Dashboard Service", href: "/dashboard/service/statistik", icon: Icons.dashboard },
    { name: "Antrian", href: "/dashboard/service/antrian", icon: Icons.serviceQueue },
    { name: "Riwayat Service", href: "/dashboard/service/history", icon: Icons.serviceHistory },
  ],
};

const SALES_OVERVIEW = (extra: MenuItem[] = []): MenuGroup[] => [
  { label: "Utama", items: [ITEM_DASHBOARD, ...extra] },
  GROUP_ABSENSI_WITH_PKL,
  { label: "Ultah", items: [ITEM_CUSTOMER_BIRTHDAY, ITEM_ULTAH_KARYAWAN] },
];

const SALES_INVENTARIS: MenuGroup = {
  label: "Inventaris",
  items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL, { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi }],
};

const CREW_SALES_INVENTARIS: MenuGroup = {
  label: "Inventaris",
  items: [ITEM_LAPTOP_SIAP_JUAL, { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi }],
};

const SALES_TRANSAKSI: MenuGroup = {
  label: "Transaksi",
  items: [
    { name: "Riwayat", href: "/dashboard/transactions", icon: Icons.riwayat },
    { name: "Buat Payment", href: "/payment/create", icon: Icons.payment },
    { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
    ITEM_MANAGEMENT_SELLER,
    { name: "Scanner", href: "/scan", icon: Icons.scanner },
  ],
};

const PENGANTARAN_TRANSAKSI: MenuGroup = {
  label: "Transaksi",
  items: [
    { name: "Riwayat", href: "/dashboard/transactions", icon: Icons.riwayat },
    { name: "Buat Payment", href: "/payment/create", icon: Icons.payment },
    { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
    { name: "Scanner", href: "/scan", icon: Icons.scanner },
  ],
};

const PKL_INVENTARIS_BASIC: MenuGroup = {
  label: "Inventaris",
  items: [ITEM_LAPTOP_SIAP_JUAL],
};

const PKL_MENU: MenuGroup[] = [
  { label: "Utama", items: [ITEM_DASHBOARD] },
  { label: "Absensi", items: [ITEM_ABSENSI, ITEM_DAFTAR_HADIR, ITEM_PKL_REPORT] },
  PKL_INVENTARIS_BASIC,
  { label: "Transaksi", items: [{ name: "Buat Payment", href: "/payment/create", icon: Icons.payment }] },
  { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
];

const PKL_SALES_MENU: MenuGroup[] = [
  { label: "Utama", items: [ITEM_DASHBOARD] },
  { label: "Absensi", items: [ITEM_ABSENSI, ITEM_PKL_REPORT] },
  PKL_INVENTARIS_BASIC,
  {
    label: "Transaksi",
    items: [
      { name: "Riwayat", href: "/dashboard/transactions", icon: Icons.riwayat },
      { name: "Buat Payment", href: "/payment/create", icon: Icons.payment },
      { name: "Scanner", href: "/scan", icon: Icons.scanner },
    ],
  },
  PREPARATION_SALES_MENU, PREPARATION_PENYEDIA_MENU, PREPARATION_SALES_DELIVERY_MENU,
];

// PKL Zenith: akses-nya SENGAJA identik dengan PKL Sales (keputusan bisnis
// "PKL biasa di tim Zenith, akses = sama kayak PKL Sales") — makanya PKL_ZENITH
// di ROLE_MENUS di bawah reuse array PKL_SALES_MENU ini, bukan didefinisikan ulang.

// PKL Accounting: SENGAJA cuma "Utama" + "Absensi" + "Keuangan" (Akutansi doang,
// TANPA Cashflow & TANPA Laporan Keuangan) — sesuai requirement: "cuma boleh
// lihat sidebar keuangan (akutansi), tanpa cashflow, dikasih absensi".
const PKL_ACCOUNTING_MENU: MenuGroup[] = [
  { label: "Utama", items: [ITEM_DASHBOARD] },
  { label: "Absensi", items: [ITEM_ABSENSI, ITEM_PKL_REPORT] },
  { label: "Keuangan", items: [ITEM_AKUNTANSI] },
];

const PKL_PENYEDIA_MENU: MenuGroup[] = [
  { label: "Utama", items: [ITEM_DASHBOARD] },
  { label: "Absensi", items: [ITEM_ABSENSI, ITEM_DAFTAR_HADIR, ITEM_PKL_REPORT] },
  PKL_INVENTARIS_BASIC,
  PREPARATION_PENYEDIA_MENU,
  { label: "Transaksi", items: [{ name: "Buat Payment", href: "/payment/create", icon: Icons.payment }] },
  { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
];

const ROLE_MENUS: Record<UserRole, MenuGroup[]> = {
  ADMIN: [
    ...ADMIN_CORE_GROUPS,
    ADMIN_INVENTARIS, ADMIN_TRANSAKSI, ADMIN_PENYEDIA_MENU, ADMIN_PENGANTARAN_MENU, SERVICE_MENU,
  ],

  PROGRAMMER: [
    ...ADMIN_CORE_GROUPS,
    ADMIN_INVENTARIS, ADMIN_TRANSAKSI, ADMIN_PENYEDIA_MENU, ADMIN_PENGANTARAN_MENU, SERVICE_MENU,
  ],

  KEPALA_ZENITH: [
    ...SALES_OVERVIEW([ITEM_USERS]), SALES_INVENTARIS, SALES_TRANSAKSI,
    PREPARATION_SALES_MENU, PREPARATION_PENYEDIA_VIEW_MENU, PREPARATION_SALES_DELIVERY_MENU,
  ],

  ASISTEN_CEO: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI_WITH_PKL,
    GROUP_LOG,
    { label: "Keuangan", items: [ITEM_LAPORAN_KEUANGAN] },
    { label: "Management", items: [ITEM_USERS, ITEM_USERS_ARSIP] },
    { label: "Marketing", items: [ITEM_CC_REPORT, ITEM_LEADS_CHAT, ITEM_HASIL_PENJUALAN] },
    GROUP_ULTAH,
    ADMIN_INVENTARIS, ADMIN_TRANSAKSI, ADMIN_PENYEDIA_MENU, ADMIN_PENGANTARAN_MENU, SERVICE_MENU,
  ],
  KEPALA_SALES: [
    { label: "Utama", items: [ITEM_DASHBOARD, ITEM_USERS] },
    GROUP_ABSENSI,
    { label: "Ultah", items: [ITEM_CUSTOMER_BIRTHDAY, ITEM_ULTAH_KARYAWAN] },
    SALES_INVENTARIS,
    SALES_TRANSAKSI,
    PREPARATION_SALES_MENU,
    PREPARATION_PENYEDIA_VIEW_MENU,
    PREPARATION_SALES_DELIVERY_MENU,
  ],

  CREW_SALES: [
    ...SALES_OVERVIEW([ITEM_USERS]), CREW_SALES_INVENTARIS, SALES_TRANSAKSI,
    PREPARATION_SALES_MENU, PREPARATION_PENYEDIA_MENU, PREPARATION_SALES_DELIVERY_MENU,
  ],

  SOTECH: [
    ...SALES_OVERVIEW([ITEM_USERS]), CREW_SALES_INVENTARIS, SALES_TRANSAKSI,
    PREPARATION_SALES_MENU, PREPARATION_SALES_DELIVERY_MENU,
  ],

  PENGANTARAN: [
    ...SALES_OVERVIEW([ITEM_USERS]), CREW_SALES_INVENTARIS, PENGANTARAN_TRANSAKSI, PREPARATION_PENGANTARAN_MENU,
  ],

  KEPALA_ONPOINT: [
    ...SALES_OVERVIEW([ITEM_USERS]), SALES_INVENTARIS, SALES_TRANSAKSI,
    PREPARATION_SALES_MENU, PREPARATION_PENYEDIA_VIEW_MENU, PREPARATION_SALES_DELIVERY_MENU,
  ],

  ONPOINT: [
    ...SALES_OVERVIEW([ITEM_USERS]), CREW_SALES_INVENTARIS, SALES_TRANSAKSI,
    PREPARATION_SALES_MENU, PREPARATION_SALES_DELIVERY_MENU,
  ],

  KEPALA_SOTECH: [
    ...SALES_OVERVIEW([ITEM_USERS]), SALES_INVENTARIS, SALES_TRANSAKSI,
    PREPARATION_SALES_MENU, PREPARATION_PENYEDIA_VIEW_MENU, PREPARATION_SALES_DELIVERY_MENU,
  ],

  TEKNISI: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    {
      label: "Inventaris",
      items: [ITEM_DATA_BARANG, { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi }, ITEM_LAPTOP_MINUS],
    },
    { label: "Transaksi", items: [{ name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat }] },
    SERVICE_MENU_TEKNISI,
    { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
  ],

  KEPALA_TEKNISI: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI_WITH_PKL,
    { label: "Management", items: [ITEM_USERS] },
    {
      label: "Inventaris",
      items: [
        ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL, ITEM_LAPTOP_MINUS, ITEM_LAPTOP_MONITORING, ITEM_ALL_UNITS,
        { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi },
      ],
    },
    SERVICE_MENU,
    { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
  ],

  ACCOUNTING: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    ACCOUNTING_ABSENSI,
    GROUP_KEUANGAN,
    { label: "Management", items: [ITEM_USERS] },
    ACCOUNTING_ULTAH,
    ACCOUNTING_INVENTARIS, ACCOUNTING_TRANSAKSI, ACCOUNTING_PENYEDIA_MENU, SERVICE_MENU,
  ],

  PURCHASING: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Keuangan", items: [ITEM_LAPORAN_KEUANGAN, ITEM_CASHFLOW] },
    { label: "Management", items: [ITEM_USERS] },
    {
      label: "Inventaris",
      items: [
        { name: "Data Laptop", href: "/dashboard/laptops", icon: Icons.laptop },
        { name: "Barang Siap Jual", href: "/dashboard/laptops/ready", icon: Icons.laptopReady },
      ],
    },
    { label: "Transaksi", items: [{ name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat }] },
  ],

  PENGELOLA_BARANG: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL, ITEM_LAPTOP_MINUS, ITEM_LAPTOP_MONITORING, ITEM_ALL_UNITS] },
    {
      label: "Transaksi",
      items: [
        { name: "Riwayat", href: "/dashboard/transactions", icon: Icons.riwayat },
        { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
      ],
    },
    ADMIN_PENYEDIA_MENU,
    { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
  ],

  KEPALA_PENGELOLA_BARANG: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI_WITH_PKL,
    { label: "Management", items: [ITEM_USERS] },
    {
      label: "Inventaris",
      items: [
        ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL, ITEM_LAPTOP_MINUS, ITEM_LAPTOP_MONITORING, ITEM_ALL_UNITS,
        { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi },
      ],
    },
    {
      label: "Transaksi",
      items: [
        { name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat },
        { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
      ],
    },
    ADMIN_PENYEDIA_MENU,
    { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
  ],

  // Kepala Admin Barang — menu identik Pengelola Barang (full mirror).
  KEPALA_ADMIN_BARANG: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL, ITEM_LAPTOP_MINUS, ITEM_LAPTOP_MONITORING, ITEM_ALL_UNITS] },
    {
      label: "Transaksi",
      items: [
        { name: "Riwayat", href: "/dashboard/transactions", icon: Icons.riwayat },
        { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
      ],
    },
    ADMIN_PENYEDIA_MENU,
    { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
  ],

  // Admin Barang — SO-only: menu diringkas (Data Barang + Scanner). Menu non-SO
  // sengaja tidak ditampilkan & path-nya juga diblok middleware.
  ADMIN_BARANG: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Inventaris", items: [ITEM_DATA_BARANG] },
    { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
  ],

  // PKL Admin Barang — menu & akses IDENTIK ADMIN_BARANG (parent sama:
  // PENGELOLA_BARANG). Sisa menu ikut otomatis lewat expandRolesWithParents.
  PKL_ADMIN_BARANG: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Inventaris", items: [ITEM_DATA_BARANG] },
    { label: "Tools", items: [{ name: "Scanner", href: "/scan", icon: Icons.scanner }] },
  ],

  MARKETING: [
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Marketing", items: [ITEM_CC_REPORT, ITEM_LEADS_CHAT, ITEM_HASIL_PENJUALAN] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL] },
    { label: "Transaksi", items: [ITEM_MANAGEMENT_SELLER] },
  ],

  KEPALA_MARKETING: [
    ...SALES_OVERVIEW([ITEM_USERS]),
    { label: "Marketing", items: [ITEM_CC_REPORT, ITEM_LEADS_CHAT, ITEM_HASIL_PENJUALAN] },
    {
      label: "Inventaris",
      items: [
        ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL,
        { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi },
      ],
    },
    {
      label: "Transaksi",
      items: [
        { name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat },
        ITEM_MANAGEMENT_SELLER,
        ITEM_LAPORAN_KEUANGAN,
      ],
    },
    PREPARATION_SALES_MENU, PREPARATION_PENYEDIA_MENU, PREPARATION_SALES_DELIVERY_MENU,
  ],

  KEBERSIHAN: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL] },
    { label: "Transaksi", items: [{ name: "Riwayat", href: "/dashboard/transactions", icon: Icons.riwayat }] },
  ],

  PENYEDIA_BARANG: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL] },
    PREPARATION_PENYEDIA_MENU,
    { label: "Transaksi", items: [{ name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat }] },
  ],

  KEPALA_PENYEDIA_BARANG: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI_WITH_PKL,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL] },
    PREPARATION_PENYEDIA_MENU,
    { label: "Transaksi", items: [{ name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat }] },
  ],

  KONTEN: [
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Marketing", items: [ITEM_CC_REPORT, ITEM_LEADS_CHAT] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL] },
    { label: "Transaksi", items: [{ name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat }] },
  ],

  // Hak akses KEPALA_CC SENGAJA dibuat identik dengan KONTEN (requirement:
  // "hak akses sama dengan KONTEN") — satu-satunya tambahan untuk role ini
  // adalah grup "Keuangan" berisi Pengajuan Dana, yang disuntik otomatis oleh
  // blok FUND_REQUEST_VIEW_ROLES di bawah karena KEPALA_CC ada di
  // KEPALA_DIVISI_ROLES (lib/permissions.ts). Jangan tambah item lain di sini
  // tanpa mengubah juga blok KONTEN di atas, biar keduanya tetap sinkron.
  KEPALA_CC: [
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Marketing", items: [ITEM_CC_REPORT, ITEM_LEADS_CHAT] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL] },
    { label: "Transaksi", items: [{ name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat }] },
  ],

  CUSTOMER_SERVICE: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Management", items: [ITEM_USERS] },
    { label: "Inventaris", items: [ITEM_DATA_BARANG, ITEM_LAPTOP_SIAP_JUAL] },
    {
      label: "Transaksi",
      items: [
        { name: "Buat Payment", href: "/payment/create", icon: Icons.payment },
        { name: "Scanner", href: "/scan", icon: Icons.scanner },
      ],
    },
    SERVICE_MENU,
  ],

  PKL: PKL_MENU,
  PKL_MARKETING: PKL_MENU,
  PKL_SALES: PKL_SALES_MENU,
  PKL_ZENITH: PKL_SALES_MENU,
  PKL_PENYEDIA_BARANG: PKL_PENYEDIA_MENU,
  PKL_SOTECH: PKL_MENU,
  PKL_ONPOINT: PKL_MENU,
  PKL_TEKNISI: PKL_MENU,
  PKL_KONTEN: PKL_MENU,
  PKL_PENGANTARAN: [...PKL_MENU],
  PKL_CUSTOMER_SERVICE: [...PKL_MENU],
  PKL_PENGELOLA_BARANG: [...PKL_MENU],
  PKL_ACCOUNTING: PKL_ACCOUNTING_MENU,

  // ── Solit Jogja: operasional cabang Jogja. Cashflow & Riwayat Transaksi
  // datanya DIKUNCI cabang Jogja di backend. "Minus Siap Jual" otomatis nempel
  // ke grup Inventaris lewat blok LAPTOP_MINUS_SIAP_JUAL_VIEW_ROLES di bawah.
  SOLIT_JOGJA: [
    { label: "Utama", items: [ITEM_DASHBOARD] },
    GROUP_ABSENSI,
    { label: "Keuangan", items: [ITEM_CASHFLOW] },
    {
      label: "Inventaris",
      items: [
        ITEM_LAPTOP_SIAP_JUAL,
        { name: "Garansi", href: "/dashboard/warranty", icon: Icons.garansi },
      ],
    },
    {
      label: "Transaksi",
      items: [
        { name: "Buat Payment", href: "/payment/create", icon: Icons.payment },
        { name: "Riwayat Pending", href: "/dashboard/pending-orders", icon: Icons.pendingOrders },
        { name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat },
        { name: "Scanner", href: "/scan", icon: Icons.scanner },
      ],
    },
    PREPARATION_PENYEDIA_MENU,
  ],
};

// ── Laporan Sales: grup sidebar tersendiri (WA/FB/OLX/Carousell/Mitra/
// Reseller), BUKAN flat item lagi di dalam "Transaksi". Ditambahkan di sini —
// SEBELUM loop PKL_MENU_INHERIT & sortGroupsByCanonicalOrder di bawah —
// supaya PKL_SALES/PKL_ZENITH/PKL_MARKETING otomatis ikut mewarisi grup ini
// dari role induknya (CREW_SALES/MARKETING), dan grupnya ke-sort ke posisi
// yang benar (tepat di bawah "Transaksi") oleh GROUP_ORDER di bawah.
const LAPORAN_SALES_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "KEPALA_SALES", "CREW_SALES", "SOTECH", "KEPALA_SOTECH",
  "KEPALA_ONPOINT", "ONPOINT", "KEPALA_ZENITH",
  "KEPALA_MARKETING", "MARKETING",
];
LAPORAN_SALES_ROLES.forEach((role) => {
  ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: LAPORAN_SALES_MENU.label, items: [...LAPORAN_SALES_MENU.items] }];
});

// ── Laporan Sales Online ────────────────────────────────────────────────────
// Riwayat & Rekap: per role (Admin + Kepala Sales).
// Buat Laporan: per AKUN, disisipkan lewat withBuatLaporanSalesOnline.
const LAPORAN_SALES_ONLINE_LABEL = "Laporan Sales Online";
const ITEM_BUAT_LAPORAN_SALES_ONLINE: MenuItem = { name: "Buat Laporan", href: "/dashboard/laporan-sales-online/buat", icon: Icons.salesReport };
LAPORAN_SALES_ONLINE_REKAP_ROLES.forEach((role) => {
  ROLE_MENUS[role] = [...ROLE_MENUS[role], {
    label: LAPORAN_SALES_ONLINE_LABEL,
    items: [
      { name: "Riwayat Laporan", href: "/dashboard/laporan-sales-online/riwayat", icon: Icons.missionHistory },
      { name: "Rekap Sales", href: "/dashboard/laporan-sales-online/rekap", icon: Icons.salesResult },
    ],
  }];
});

function withBuatLaporanSalesOnline(groups: MenuGroup[], userRoles: string[], userId?: string): MenuGroup[] {
  if (!canInputLaporanSalesOnline(userId, userRoles)) return groups;
  if (groups.some((g) => g.label === LAPORAN_SALES_ONLINE_LABEL)) {
    return groups.map((g) =>
      g.label === LAPORAN_SALES_ONLINE_LABEL
        ? { ...g, items: [ITEM_BUAT_LAPORAN_SALES_ONLINE, ...g.items] }
        : g
    );
  }
  // Taruh tepat di bawah "Laporan Sales"; kalau tidak ada, di paling akhir.
  const idx = groups.findIndex((g) => g.label === LAPORAN_SALES_MENU.label);
  const at = idx >= 0 ? idx + 1 : groups.length;
  return [
    ...groups.slice(0, at),
    { label: LAPORAN_SALES_ONLINE_LABEL, items: [ITEM_BUAT_LAPORAN_SALES_ONLINE] },
    ...groups.slice(at),
  ];
}

// Sama polanya kayak LAPORAN_SALES_ROLES di atas — role list yang sama persis,
// jadi PKL_SALES/PKL_ZENITH/PKL_MARKETING otomatis ikut mewarisi grup ini juga
// lewat PKL_MENU_INHERIT di bawah.
const AUDIT_LEADS_MENU_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "SOTECH", "KEPALA_SOTECH",
  "KEPALA_ONPOINT", "ONPOINT", "KEPALA_ZENITH",
  "KEPALA_MARKETING", "MARKETING",
];
AUDIT_LEADS_MENU_ROLES.forEach((role) => {
  ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: AUDIT_LEADS_MENU.label, items: [...AUDIT_LEADS_MENU.items] }];
});

const MISSION_HREFS = new Set([...MISSIONS_MENU.items.map((i) => i.href), ITEM_MISSION_ALL.href]);

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  ROLE_MENUS[role] = ROLE_MENUS[role]
    .map((g) => ({ ...g, items: g.items.filter((it) => !MISSION_HREFS.has(it.href)) }))
    .filter((g) => g.items.length > 0);

  if (!isPKLRole(role)) {
    const missionsForRole: MenuGroup = { label: MISSIONS_MENU.label, items: [...MISSIONS_MENU.items] };
    if (role !== "ADMIN") {
      missionsForRole.items = missionsForRole.items.filter((it) => it.href !== "/dashboard/missions/leaderboard");
    }
    if (MISSION_FULL_ACCESS_ROLES.includes(role)) {
      missionsForRole.items.push(ITEM_MISSION_ALL);
    }
    ROLE_MENUS[role] = [...ROLE_MENUS[role], missionsForRole];
  }
});

const PKL_MENU_INHERIT: Partial<Record<UserRole, UserRole>> = {
  PKL_MARKETING: "MARKETING",
  PKL_SALES: "CREW_SALES",
  PKL_SOTECH: "SOTECH",
  PKL_ONPOINT: "ONPOINT",
  PKL_KONTEN: "KONTEN",
  PKL_TEKNISI: "TEKNISI",
  PKL_PENGANTARAN: "PENGANTARAN",
  PKL_CUSTOMER_SERVICE: "CUSTOMER_SERVICE",
  PKL_PENGELOLA_BARANG: "PENGELOLA_BARANG",
};

const PKL_STRIP_HREFS = new Set<string>([
  ...MISSIONS_MENU.items.map((i) => i.href),
  ITEM_MISSIONS.href,
  ITEM_MISSION_ALL.href,
]);

(Object.entries(PKL_MENU_INHERIT) as [UserRole, UserRole][]).forEach(([pklRole, parentRole]) => {
  const inherited: MenuGroup[] = ROLE_MENUS[parentRole].map((g) => ({ label: g.label, items: [...g.items] }));
  const stripped = inherited
    .map((g) => ({ ...g, items: g.items.filter((it) => !PKL_STRIP_HREFS.has(it.href)) }))
    .filter((g) => g.items.length > 0);
  const absensiIdx = stripped.findIndex((g) => g.label === "Absensi");
  if (absensiIdx >= 0) {
    const alreadyHas = stripped[absensiIdx].items.some((it) => it.href === ITEM_PKL_REPORT.href);
    if (!alreadyHas) stripped[absensiIdx].items.push(ITEM_PKL_REPORT);
  } else {
    stripped.push({ label: "Absensi", items: [ITEM_PKL_REPORT] });
  }
  ROLE_MENUS[pklRole] = stripped;
});

const DATA_BARANG_LEGACY_HREFS = new Set<string>(["/dashboard/laptops", "/dashboard/accessories"]);

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  ROLE_MENUS[role] = ROLE_MENUS[role]
    .map((group) => {
      let inserted = false;
      const items: MenuItem[] = [];
      for (const item of group.items) {
        if (DATA_BARANG_LEGACY_HREFS.has(item.href)) {
          if (!inserted) { items.push(ITEM_DATA_BARANG); inserted = true; }
          continue;
        }
        items.push(item);
      }
      return { ...group, items };
    })
    .filter((group) => group.items.length > 0);
});

const GROUP_ORDER: string[] = [
  "Utama",
  "Drive",
  "Keuangan Pribadi",
  "Keuangan",
  "Inventaris",
  "Transaksi",
  "Laporan Sales",
  "Laporan Sales Online",
  "Audit Marketing",
  "Marketing",
  "Penyedia Barang",
  "Penyiapan Barang",
  "Pengantaran",
  "Servis",
  "Misi Pekerjaan",
  "Absensi",
  "Log",
  "Ultah",
  "Management",
  "SOP Pekerjaan",
];

function sortGroupsByCanonicalOrder(groups: MenuGroup[]): MenuGroup[] {
  return [...groups].sort((a, b) => {
    const rankA = GROUP_ORDER.indexOf(a.label);
    const rankB = GROUP_ORDER.indexOf(b.label);
    const safeA = rankA === -1 ? GROUP_ORDER.length : rankA;
    const safeB = rankB === -1 ? GROUP_ORDER.length : rankB;
    return safeA - safeB;
  });
}

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  ROLE_MENUS[role] = sortGroupsByCanonicalOrder(ROLE_MENUS[role]);
});

const DATA_BARANG_ALLOWED_ROLES = new Set<UserRole>([
  "ADMIN", "PROGRAMMER", "ACCOUNTING", "PENGELOLA_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_SOTECH",
  "KEPALA_SALES", "KEPALA_ONPOINT", "KEPALA_ZENITH",
  "KEPALA_MARKETING", "MARKETING", "KEPALA_PENYEDIA_BARANG",
  "PKL_PENGELOLA_BARANG", // samakan tampilan dgn Pengelola Barang: munculkan menu Data Barang
  "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", // role baru — munculkan menu Data Barang
  "PENYEDIA_BARANG", // munculkan menu Data Barang (khusus buat akses tab Team QC)
]);
(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (DATA_BARANG_ALLOWED_ROLES.has(role)) return;
  ROLE_MENUS[role] = ROLE_MENUS[role]
    .map((group) => ({
      ...group,
      items: group.items.filter((it) => !it.href.startsWith("/dashboard/data-barang")),
    }))
    .filter((group) => group.items.length > 0);
});

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(AI_CEO_ROLES as string[]).includes(role)) return;
  ROLE_MENUS[role].push({ label: "AI", items: [ITEM_AI_CEO] });
});

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(AI_ASSISTANT_ROLES as string[]).includes(role)) return;
  let hasAiGroup = false;
  ROLE_MENUS[role] = ROLE_MENUS[role].map((g) => {
    if (g.label !== "AI") return g;
    hasAiGroup = true;
    return { label: g.label, items: [...g.items, ITEM_TANYA_CEO] };
  });
  if (!hasAiGroup) {
    ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: "AI", items: [ITEM_TANYA_CEO] }];
  }
});


(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(ITEM_OUTFLOW_ROLES as string[]).includes(role)) return;
  if (role === "ACCOUNTING") return;
  let hasInventaris = false;
  ROLE_MENUS[role] = ROLE_MENUS[role].map((g) => {
    if (g.label !== "Inventaris") return g;
    hasInventaris = true;
    if (g.items.some((it) => it.href === ITEM_AUDIT_OUTFLOW.href)) return g;
    return { label: g.label, items: [...g.items, ITEM_AUDIT_OUTFLOW] };
  });
  if (!hasInventaris) {
    ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: "Inventaris", items: [ITEM_AUDIT_OUTFLOW] }];
  }
});

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(FIXED_ASSET_ROLES as string[]).includes(role)) return;
  let hasInventaris = false;
  ROLE_MENUS[role] = ROLE_MENUS[role].map((g) => {
    if (g.label !== "Inventaris") return g;
    hasInventaris = true;
    if (g.items.some((it) => it.href === ITEM_FIXED_ASSETS.href)) return g;
    return { label: g.label, items: [...g.items, ITEM_FIXED_ASSETS] };
  });
  if (!hasInventaris) {
    ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: "Inventaris", items: [ITEM_FIXED_ASSETS] }];
  }
});

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(DEAD_ASSET_ROLES as string[]).includes(role)) return;
  let hasInventaris = false;
  ROLE_MENUS[role] = ROLE_MENUS[role].map((g) => {
    if (g.label !== "Inventaris") return g;
    hasInventaris = true;
    if (g.items.some((it) => it.href === ITEM_ASET_MATOT.href)) return g;
    return { label: g.label, items: [...g.items, ITEM_ASET_MATOT] };
  });
  if (!hasInventaris) {
    ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: "Inventaris", items: [ITEM_ASET_MATOT] }];
  }
});

// ── Pengajuan Dana: inject ke grup "Keuangan" ────────────────────────────────
// Untuk role yang sudah punya grup "Keuangan", item disisipkan di akhir.
// Untuk Kepala Divisi yang belum punya, grup baru dibuat otomatis.
(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(FUND_REQUEST_VIEW_ROLES as string[]).includes(role)) return;
  let hasKeuangan = false;
  ROLE_MENUS[role] = ROLE_MENUS[role].map((g) => {
    if (g.label !== "Keuangan") return g;
    hasKeuangan = true;
    if (g.items.some((it) => it.href === ITEM_PENGAJUAN_DANA.href)) return g;
    return { label: g.label, items: [...g.items, ITEM_PENGAJUAN_DANA] };
  });
  if (!hasKeuangan) {
    ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: "Keuangan", items: [ITEM_PENGAJUAN_DANA] }];
  }
});

// Riwayat SO: HANYA untuk SO_HISTORY_VIEW_ROLES. Sengaja tidak ditaruh
// // langsung di const ADMIN_INVENTARIS — grup itu dipakai bareng oleh
// ASISTEN_CEO juga (lihat `ASISTEN_CEO: [..., ADMIN_INVENTARIS, ...]`), yang
// sengaja TIDAK boleh lihat menu ini. Item disisipkan TEPAT SETELAH
// "Monitoring Stok" via findIndex, jadi tidak tergantung urutan array.
(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(SO_HISTORY_VIEW_ROLES as string[]).includes(role)) return;
  let hasInventaris = false;
  ROLE_MENUS[role] = ROLE_MENUS[role].map((g) => {
    if (g.label !== "Inventaris") return g;
    hasInventaris = true;
    if (g.items.some((it) => it.href === ITEM_RIWAYAT_SO.href)) return g;
    const monitoringIdx = g.items.findIndex((it) => it.href === ITEM_LAPTOP_MONITORING.href);
    const items = [...g.items];
    if (monitoringIdx >= 0) {
      items.splice(monitoringIdx + 1, 0, ITEM_RIWAYAT_SO);
    } else {
      items.push(ITEM_RIWAYAT_SO);
    }
    return { label: g.label, items };
  });
  if (!hasInventaris) {
    ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: "Inventaris", items: [ITEM_RIWAYAT_SO] }];
  }
});

// ── Minus Siap Jual: hanya untuk LAPTOP_MINUS_SIAP_JUAL_VIEW_ROLES ───────────
// Daftar role SENGAJA lebih sempit dari yang bisa lihat Barang Siap Jual
// (mis. Marketing/Accounting boleh lihat Siap Jual tapi TIDAK Minus Siap Jual),
// jadi TIDAK bisa auto-ikut Barang Siap Jual — harus whitelist eksplisit.
// Item disisipkan TEPAT di bawah "Barang Siap Jual" via findIndex; kalau role
// itu belum punya "Barang Siap Jual" di grup Inventaris, item ditaruh di akhir.
(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  if (!(LAPTOP_MINUS_SIAP_JUAL_VIEW_ROLES as string[]).includes(role)) return;
  let hasInventaris = false;
  ROLE_MENUS[role] = ROLE_MENUS[role].map((g) => {
    if (g.label !== "Inventaris") return g;
    hasInventaris = true;
    if (g.items.some((it) => it.href === ITEM_LAPTOP_MINUS_SIAP_JUAL.href)) return g;
    const readyIdx = g.items.findIndex((it) => it.href === ITEM_LAPTOP_SIAP_JUAL.href);
    const items = [...g.items];
    if (readyIdx >= 0) {
      items.splice(readyIdx + 1, 0, ITEM_LAPTOP_MINUS_SIAP_JUAL);
    } else {
      items.push(ITEM_LAPTOP_MINUS_SIAP_JUAL);
    }
    return { ...g, items };
  });
  if (!hasInventaris) {
    ROLE_MENUS[role] = [...ROLE_MENUS[role], { label: "Inventaris", items: [ITEM_LAPTOP_MINUS_SIAP_JUAL] }];
  }
});

(Object.keys(ROLE_MENUS) as UserRole[]).forEach((role) => {
  const utama = ROLE_MENUS[role].find((g) => g.label === "Utama");
  if (utama) {
    if (!utama.items.some((it) => it.href === ITEM_SOCIAL.href)) {
      utama.items.push(ITEM_SOCIAL);
    }
    if (!utama.items.some((it) => it.href === ITEM_PROFILE.href)) {
      utama.items.push(ITEM_PROFILE);
    }
    if (!utama.items.some((it) => it.href === ITEM_LENCANA.href)) {
      utama.items.push(ITEM_LENCANA);
    }
  } else {
    ROLE_MENUS[role] = [{ label: "Utama", items: [ITEM_SOCIAL, ITEM_PROFILE, ITEM_LENCANA] }, ...ROLE_MENUS[role]];
  }
});
// Kendaraan: grup sendiri (collapsible) berisi Dashboard + Management Kendaraan.
// Disuntik di level groups final (BUKAN per-role static), supaya muncul untuk SEMUA
// user — termasuk yang pakai role dinamis (menu dari DB) yang tidak lewat ROLE_MENUS.
const KENDARAAN_GROUP: MenuGroup = {
  label: "Kendaraan",
  items: [ITEM_KENDARAAN_DASHBOARD, ITEM_KENDARAAN],
};

// Pastikan grup "Kendaraan" ada tepat sekali, diposisikan setelah grup "Utama".
function withKendaraanGroup(groups: MenuGroup[]): MenuGroup[] {
  const rest = groups.filter((g) => g.label !== "Kendaraan");
  const utamaIdx = rest.findIndex((g) => g.label === "Utama");
  const at = utamaIdx >= 0 ? utamaIdx + 1 : 0;
  return [...rest.slice(0, at), KENDARAAN_GROUP, ...rest.slice(at)];
}

// Drive: grup sendiri (karyawan non-PKL). Disuntik di level groups final supaya
// role dinamis pun kebagian; gating PKL dicek pakai RAW userRoles (lihat Sidebar()).
const DRIVE_GROUP: MenuGroup = { label: "Drive", items: [ITEM_DRIVE] };
function withDriveGroup(groups: MenuGroup[], userRoles: string[]): MenuGroup[] {
  // PKL murni (tak punya role non-PKL) tidak dapat Drive.
  // Kecuali PKL_MARKETING: boleh lihat menu Drive (scope-nya cuma Drive
  // Marketing, diatur lewat grant akses divisi oleh Kepala Marketing).
  const allowPkl = userRoles.includes("PKL_MARKETING");
  if (!allowPkl && !userRoles.some((r) => !isPKLRole(r))) return groups;
  const rest = groups.filter((g) => g.label !== "Drive");
  const utamaIdx = rest.findIndex((g) => g.label === "Utama");
  const at = utamaIdx >= 0 ? utamaIdx + 1 : 0;
  return [...rest.slice(0, at), DRIVE_GROUP, ...rest.slice(at)];
}

// Data Analyst: halaman view-only cross-divisi (Marketing funnel, dst).
// Disuntik ke grup "Utama" tepat SETELAH Dashboard untuk role di
// DATA_ANALYST_VIEW_ROLES (sementara cuma ADMIN — lihat permissions.ts).
// Pola identik withPeminjamanBarang/withMitraReseller: role-gated + fallback
// bikin grup Utama baru kalau belum ada. Kalau nanti role diperluas (Asisten
// CEO, Kepala Divisi, dst), cukup edit DATA_ANALYST_VIEW_ROLES di
// permissions.ts — Sidebar otomatis ikut tanpa perlu diubah lagi.
function withDataAnalystGroup(groups: MenuGroup[], userEffectiveRoles: string[]): MenuGroup[] {
  if (!userEffectiveRoles.some((r) => (DATA_ANALYST_VIEW_ROLES as string[]).includes(r))) return groups;
  const HREF = ITEM_DATA_ANALYST.href;
  let injected = false;
  const next = groups.map((g) => {
    if (g.label !== "Utama") return g;
    injected = true;
    if (g.items.some((it) => it.href === HREF)) return g;
    // Posisi: tepat setelah Dashboard (biar jadi menu utama #2)
    const dashboardIdx = g.items.findIndex((it) => it.href === "/dashboard");
    const items = [...g.items];
    if (dashboardIdx >= 0) {
      items.splice(dashboardIdx + 1, 0, ITEM_DATA_ANALYST);
    } else {
      items.unshift(ITEM_DATA_ANALYST);
    }
    return { ...g, items };
  });
  if (!injected) {
    return [{ label: "Utama", items: [ITEM_DATA_ANALYST] }, ...next];
  }
  return next;
}

// Cashflow Pribadi: grup sidebar sendiri (collapsible), item "Cashflow Pribadi".
// Disuntik di level groups final (pola identik withKendaraanGroup) supaya role
// dinamis (menu dari DB) pun kebagian. Data 100% private per user_id di API.
const CASHFLOW_PRIBADI_GROUP: MenuGroup = {
  label: "Keuangan Pribadi",
  items: [ITEM_CASHFLOW_PRIBADI],
};

function withCashflowPribadiGroup(groups: MenuGroup[]): MenuGroup[] {
  const rest = groups.filter((g) => g.label !== "Keuangan Pribadi");
  const utamaIdx = rest.findIndex((g) => g.label === "Utama");
  const at = utamaIdx >= 0 ? utamaIdx + 1 : 0;
  return [...rest.slice(0, at), CASHFLOW_PRIBADI_GROUP, ...rest.slice(at)];
}

// Peminjaman Barang: SEMUA role boleh pinjam. Disuntik di level groups final
// (BUKAN per-role di ROLE_MENUS) supaya ikut muncul untuk role dinamis juga,
// sama persis pola withKendaraanGroup di atas. Item disisipkan ke grup
// "Inventaris" yang sudah ada; kalau role itu belum punya grup Inventaris
// (mis. role yang Data Barang-nya disaring), grup "Inventaris" dibuat baru.
function withPeminjamanBarang(groups: MenuGroup[]): MenuGroup[] {
  const HREF = ITEM_PEMINJAMAN_BARANG.href;
  let injected = false;
  const next = groups.map((g) => {
    if (g.label !== "Inventaris") return g;
    injected = true;
    if (g.items.some((it) => it.href === HREF)) return g;
    return { ...g, items: [...g.items, ITEM_PEMINJAMAN_BARANG] };
  });
  if (!injected) {
    const utamaIdx = next.findIndex((g) => g.label === "Utama");
    const at = utamaIdx >= 0 ? utamaIdx + 1 : next.length;
    return [...next.slice(0, at), { label: "Inventaris", items: [ITEM_PEMINJAMAN_BARANG] }, ...next.slice(at)];
  }
  return next;
}

// Mitra & Reseller: inject ke grup "Marketing" untuk role yang ada di PARTNER_VIEW_ROLES.
// Import constant-nya sudah dari permissions.ts.
function withMitraReseller(groups: MenuGroup[], userEffectiveRoles: string[]): MenuGroup[] {
  if (!userEffectiveRoles.some((r) => (PARTNER_VIEW_ROLES as string[]).includes(r))) return groups;
  const HREF = ITEM_MITRA_RESELLER.href;
  let injected = false;
  const next = groups.map((g) => {
    if (g.label !== "Marketing") return g;
    injected = true;
    if (g.items.some((it) => it.href === HREF)) return g;
    // Taruh di akhir grup Marketing (setelah Laporan Marketing)
    return { ...g, items: [...g.items, ITEM_MITRA_RESELLER] };
  });
  if (!injected) {
    // Kalau role ini belum punya grup "Marketing" (mis. Kepala Sales), bikin baru
    const utamaIdx = next.findIndex((g) => g.label === "Utama");
    const at = utamaIdx >= 0 ? utamaIdx + 1 : next.length;
    return [...next.slice(0, at), { label: "Marketing", items: [ITEM_MITRA_RESELLER] }, ...next.slice(at)];
  }
  return next;
}

// SOP Pekerjaan: grup sidebar berisi "SOP Divisi".
// Ditambahkan kondisional — hanya muncul kalau user punya mapping divisi
// SOP atau merupakan admin (lihat hasSopAccess di lib/sop.ts).
const SOP_GROUP: MenuGroup = {
  label: "SOP Pekerjaan",
  items: [ITEM_SOP_DIVISI],
};

function withSopGroup(groups: MenuGroup[], userEffectiveRoles: string[]): MenuGroup[] {
  if (!hasSopAccess(userEffectiveRoles)) return groups;
  const rest = groups.filter((g) => g.label !== "SOP Pekerjaan");
  const utamaIdx = rest.findIndex((g) => g.label === "Utama");
  const at = utamaIdx >= 0 ? utamaIdx + 1 : 0;
  return [...rest.slice(0, at), SOP_GROUP, ...rest.slice(at)];
}

// Kontrak: dulu grup "Kontrak Kerja" sendiri. Sekarang item-nya disuntik ke
// dalam grup "Absensi" sebagai submenu — kondisinya tetap sama persis dengan
// yang dulu, jadi hak akses & fungsi tidak berubah:
//   - Perjanjian Kontrak   → user yg kontraknya belum APPROVED (showPerjanjian)
//   - Tanda Tangan Kontrak → contract signer                   (showSign)
//   - Daftar Kontrak       → admin contract-expiring           (showExpiring)
// Pola identik dgn withKendaraanGroup/withPeminjamanBarang: disuntik di level
// groups final supaya role dinamis (menu dari DB) pun kebagian.
function withContractInAbsensi(
  groups: MenuGroup[],
  opts: { showPerjanjian: boolean; showSign: boolean; showExpiring: boolean },
): MenuGroup[] {
  const items: MenuItem[] = [];
  if (opts.showPerjanjian) items.push(ITEM_CONTRACT);
  if (opts.showSign) items.push(ITEM_CONTRACT_SIGN);
  if (opts.showExpiring) items.push(ITEM_CONTRACT_EXPIRING);
  if (items.length === 0) return groups;

  let injected = false;
  const next = groups.map((g) => {
    if (g.label !== "Absensi") return g;
    injected = true;
    const existing = new Set(g.items.map((it) => it.href));
    const toAdd = items.filter((it) => !existing.has(it.href));
    return toAdd.length ? { ...g, items: [...g.items, ...toAdd] } : g;
  });

  // Fallback: role tanpa grup "Absensi" (jarang) — buat grup Absensi minimal
  // berisi item kontrak, ditaruh setelah "Utama" biar tetap rapi.
  if (!injected) {
    const utamaIdx = next.findIndex((g) => g.label === "Utama");
    const at = utamaIdx >= 0 ? utamaIdx + 1 : next.length;
    return [...next.slice(0, at), { label: "Absensi", items }, ...next.slice(at)];
  }
  return next;
}

// Pelanggaran: dulu menu di grup "Utama". Sekarang dipindah jadi submenu di
// dalam grup "Absensi", ditaruh di posisi PALING AKHIR grup Absensi — artinya
// tepat di bawah "Daftar Kontrak" (ITEM_CONTRACT_EXPIRING) yang disuntik
// withContractInAbsensi. Karena itu fungsi ini WAJIB dipanggil SETELAH
// withContractInAbsensi di pipeline `groups`. Halaman & hak akses Pelanggaran
// TIDAK berubah — semua role tetap dapat menu ini (semua role punya grup
// Absensi; fallback bikin grup Absensi minimal kalau belum ada, pola identik
// dgn withContractInAbsensi).
function withPelanggaranInAbsensi(groups: MenuGroup[]): MenuGroup[] {
  const HREF = ITEM_PELANGGARAN.href;
  let injected = false;
  const next = groups.map((g) => {
    if (g.label !== "Absensi") return g;
    injected = true;
    if (g.items.some((it) => it.href === HREF)) return g;
    return { ...g, items: [...g.items, ITEM_PELANGGARAN] };
  });
  if (!injected) {
    const utamaIdx = next.findIndex((g) => g.label === "Utama");
    const at = utamaIdx >= 0 ? utamaIdx + 1 : next.length;
    return [...next.slice(0, at), { label: "Absensi", items: [ITEM_PELANGGARAN] }, ...next.slice(at)];
  }
  return next;
}

// ✅ NEW — Daftar Hadir Ronda: disuntik tepat setelah "Daftar Hadir" biasa,
// HANYA di grup yang memang punya Daftar Hadir → visibilitas otomatis ikut
// persis Daftar Hadir per role (role tanpa Daftar Hadir juga tidak dapat ini).
function withDaftarHadirRonda(groups: MenuGroup[]): MenuGroup[] {
  return groups.map((g) => {
    const idx = g.items.findIndex((it) => it.href === ITEM_DAFTAR_HADIR.href);
    if (idx < 0) return g;
    if (g.items.some((it) => it.href === ITEM_DAFTAR_HADIR_RONDA.href)) return g;
    const items = [...g.items];
    items.splice(idx + 1, 0, ITEM_DAFTAR_HADIR_RONDA);
    return { ...g, items };
  });
}

// Daftar Hadir: sembunyikan HANYA dari PKL murni (semua role-nya berawalan PKL).
// Daftar Hadir Ronda SENGAJA tetap muncul — fungsi ini dipanggil PALING LUAR,
// SETELAH withDaftarHadirRonda menyuntik Ronda. Sinkron dgn gate middleware di
// ROUTE_PERMISSIONS["/dashboard/daftar-hadir"] (lib/permissions.ts).
function stripDaftarHadirForPkl(groups: MenuGroup[], userRoles: string[]): MenuGroup[] {
  const isPurePkl = userRoles.length > 0 && !userRoles.some((r) => !isPKLRole(r));
  if (!isPurePkl) return groups;
  return groups
    .map((g) => ({ ...g, items: g.items.filter((it) => it.href !== ITEM_DAFTAR_HADIR.href) }))
    .filter((g) => g.items.length > 0);
}

// Kotak Surat: grup sendiri. "Kotak Surat" untuk semua karyawan (non-PKL),
// "Kotak Surat (Admin)" hanya untuk FULL_ACCESS. Disuntik di level groups final
// (pola identik withKendaraanGroup) supaya role dinamis pun kebagian. PKL murni
// tidak dapat menu ini (canSubmitKotakSurat false → item admin pun tidak ada).
function withKotakSuratGroup(groups: MenuGroup[], userEffectiveRoles: string[]): MenuGroup[] {
  const items: MenuItem[] = [];
  if (canSubmitKotakSurat(userEffectiveRoles)) items.push(ITEM_KOTAK_SURAT);
  if (userEffectiveRoles.some((r) => (KOTAK_SURAT_ADMIN_ROLES as string[]).includes(r))) {
    items.push(ITEM_KOTAK_SURAT_ADMIN);
  }
  if (items.length === 0) return groups;

  const rest = groups.filter((g) => g.label !== "Kotak Surat");
  const utamaIdx = rest.findIndex((g) => g.label === "Utama");
  const at = utamaIdx >= 0 ? utamaIdx + 1 : 0;
  return [...rest.slice(0, at), { label: "Kotak Surat", items }, ...rest.slice(at)];
}

const ROLE_META: Record<UserRole, { label: string; className: string }> = {
  ADMIN: { label: "Admin / CEO", className: "bg-violet-50 text-violet-700" },
  KEPALA_SALES: { label: "Kepala Sales", className: "bg-emerald-50 text-emerald-700" },
  CREW_SALES: { label: "Crew Sales", className: "bg-sky-50 text-sky-700" },
  ACCOUNTING: { label: "Accounting", className: "bg-amber-50 text-amber-700" },
  PURCHASING: { label: "Purchasing", className: "bg-violet-50 text-violet-600" },
  PENGELOLA_BARANG: { label: "Pengelola Barang", className: "bg-blue-50 text-blue-700" },
  KEPALA_PENGELOLA_BARANG: { label: "Kepala Pengelola Barang", className: "bg-blue-50 text-blue-800" },
  KEPALA_ADMIN_BARANG: { label: "Kepala Admin Barang", className: "bg-blue-50 text-blue-800" },
  ADMIN_BARANG: { label: "Admin Barang", className: "bg-sky-50 text-sky-700" },
  PKL_ADMIN_BARANG: { label: "PKL Admin Barang", className: "bg-sky-50 text-sky-700" },
  TEKNISI: { label: "Teknisi", className: "bg-orange-50 text-orange-700" },
  KEPALA_TEKNISI: { label: "Kepala Teknisi", className: "bg-red-50 text-red-700" },
  PENGANTARAN: { label: "Pengantaran", className: "bg-teal-50 text-teal-700" },
  MARKETING: { label: "Marketing", className: "bg-pink-50 text-pink-700" },
  KEBERSIHAN: { label: "Kebersihan", className: "bg-cyan-50 text-cyan-700" },
  KEPALA_MARKETING: { label: "Kepala Marketing", className: "bg-rose-50 text-rose-700" },
  PROGRAMMER: { label: "Programmer", className: "bg-indigo-50 text-indigo-700" },
  SOTECH: { label: "Sotech", className: "bg-lime-50 text-lime-700" },
  ASISTEN_CEO: { label: "Asisten CEO", className: "bg-purple-50 text-purple-700" },
  PENYEDIA_BARANG: { label: "Penyedia Barang", className: "bg-yellow-50 text-yellow-700" },
  KEPALA_PENYEDIA_BARANG: { label: "Kepala Penyedia Barang", className: "bg-orange-50 text-orange-700" },
  KONTEN: { label: "Konten", className: "bg-fuchsia-50 text-fuchsia-700" },
  KEPALA_ONPOINT: { label: "Kepala Onpoint", className: "bg-green-50 text-green-700" },
  ONPOINT: { label: "Onpoint", className: "bg-emerald-50 text-emerald-700" },
  KEPALA_SOTECH: { label: "Kepala Sotech", className: "bg-lime-50 text-lime-700" },
  CUSTOMER_SERVICE: { label: "Customer Service", className: "bg-sky-50 text-sky-700" },
  PKL: { label: "PKL", className: "bg-amber-50 text-amber-700" },
  PKL_MARKETING: { label: "PKL Marketing", className: "bg-amber-50 text-amber-700" },
  PKL_SALES: { label: "PKL Sales", className: "bg-amber-50 text-amber-700" },
  PKL_ZENITH: { label: "PKL Zenith", className: "bg-amber-50 text-amber-700" },
  PKL_PENYEDIA_BARANG: { label: "PKL Penyedia Barang", className: "bg-amber-50 text-amber-700" },
  PKL_SOTECH: { label: "PKL Sotech", className: "bg-amber-50 text-amber-700" },
  PKL_ONPOINT: { label: "PKL Onpoint", className: "bg-amber-50 text-amber-700" },
  PKL_TEKNISI: { label: "PKL Teknisi", className: "bg-amber-50 text-amber-700" },
  PKL_KONTEN: { label: "PKL Konten", className: "bg-amber-50 text-amber-700" },
  PKL_PENGANTARAN: { label: "PKL Pengantaran", className: "bg-amber-50 text-amber-700" },
  PKL_CUSTOMER_SERVICE: { label: "PKL Customer Service", className: "bg-amber-50 text-amber-700" },
  PKL_PENGELOLA_BARANG: { label: "PKL Pengelola Barang", className: "bg-amber-50 text-amber-700" },
  PKL_ACCOUNTING: { label: "PKL Accounting", className: "bg-amber-50 text-amber-700" },
  KEPALA_ZENITH: { label: "Kepala Zenith", className: "bg-purple-50 text-purple-700" },
  KEPALA_CC: { label: "Kepala CC", className: "bg-fuchsia-50 text-fuchsia-800" },
  SOLIT_JOGJA: { label: "Solit Jogja", className: "bg-violet-50 text-violet-700" },
};

function getInitials(name: string): string {
  return name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

function RoleBadges({ user }: { user: any }) {
  const roles: string[] = user?.roles?.length > 0 ? user.roles : [user?.role].filter(Boolean);
  if (roles.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5 mt-0.5">
      {roles.map((role) => {
        const meta = ROLE_META[role as UserRole];
        return (
          <span key={role} className={`inline-block max-w-full truncate text-[10px] font-bold tracking-wide px-1.5 py-0.5 rounded-md w-fit ${meta?.className ?? "bg-slate-50 text-slate-700"}`}>
            {meta?.label ?? role}
          </span>
        );
      })}
    </div>
  );
}

const NavItem = React.memo(function NavItem({ item, isActive, onClick, badge, rail, isPinned, onTogglePin }: {
  item: MenuItem; isActive: boolean; onClick?: () => void; badge?: number; rail?: boolean;
  isPinned?: boolean; onTogglePin?: (e: React.MouseEvent) => void;
}) {
  return (
    <Link
      href={item.href}
      onClick={onClick}
      title={rail ? item.name : undefined}
      className={`group relative flex items-center rounded-xl text-sm font-medium tracking-[-0.005em] outline-none transition-all duration-200 ease-out focus-visible:ring-2 focus-visible:ring-indigo-500/30 ${rail ? "justify-center py-2.5" : "gap-2.5 px-3 py-2 hover:translate-x-0.5"} ${isActive ? "bg-gradient-to-r from-indigo-600 to-indigo-700 text-white shadow-md shadow-indigo-500/20" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"}`}
    >
      {!rail && (
        <span className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full bg-white transition-all duration-300 ease-out ${isActive ? "h-5 opacity-90" : "h-0 opacity-0"}`} />
      )}
      <span className={`flex-shrink-0 transition-transform duration-200 group-hover:scale-110 ${isActive ? (rail ? "text-white" : "text-white/80") : "text-slate-400 group-hover:text-slate-600"}`}>
        {item.icon}
      </span>
      {!rail && <span className="flex-1 truncate">{item.name}</span>}
      {badge && badge > 0 ? (
        // Badge "Pengajuan Dana" sengaja dibuat lebih besar & berdenyut —
        // ini notif approval dana, harus jauh lebih mencolok dari badge menu lain.
        item.href === "/dashboard/pengajuan-dana" ? (
          <span
            style={{ animation: "solitBadgePop 0.3s ease-out both" }}
            className={`inline-flex items-center justify-center min-w-[26px] h-[26px] px-1.5 rounded-full text-sm font-black tabular-nums animate-pulse ${rail ? "absolute -top-1 -right-1" : "ml-auto mr-1"} ${isActive ? "bg-white text-indigo-600" : "bg-red-500 text-white shadow-md shadow-red-500/50 ring-2 ring-red-200"}`}
          >
            {badge > 99 ? "99+" : badge}
          </span>
        ) : (
          <span
            style={{ animation: "solitBadgePop 0.3s ease-out both" }}
            className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black tabular-nums ${rail ? "absolute top-0.5 right-1" : "ml-auto mr-1"} ${isActive ? "bg-white text-indigo-600" : "bg-red-500 text-white shadow-sm shadow-red-500/40"}`}
          >
            {badge > 99 ? "99+" : badge}
          </span>
        )
      ) : null}

      {/* Tombol Sematkan / Pin */}
      {!rail && onTogglePin && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onTogglePin(e);
          }}
          title={isPinned ? "Lepas sematan" : "Sematkan menu"}
          aria-label={isPinned ? `Lepas sematan ${item.name}` : `Sematkan ${item.name}`}
          className={`p-1 rounded-md transition-all duration-150 flex-shrink-0 ${isPinned
            ? isActive
              ? "opacity-100 text-amber-300 hover:text-amber-200 hover:bg-white/10"
              : "opacity-100 text-amber-500 hover:text-amber-600 hover:bg-amber-50"
            : isActive
              ? "opacity-0 group-hover:opacity-80 hover:!opacity-100 text-white/70 hover:text-white hover:bg-white/10"
              : "opacity-0 group-hover:opacity-70 hover:!opacity-100 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
            }`}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill={isPinned ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`transition-transform duration-200 ${isPinned ? "rotate-45" : "-rotate-12 group-hover:rotate-0"}`}
          >
            <path d="M12 17v5" />
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z" />
          </svg>
        </button>
      )}
    </Link>
  );
});

const SidebarContent = React.memo(function SidebarContent({
  user, loading, groups, pathname, onClose, onLogout, badges, rail, onToggleRail, openMap, onToggleGroup, searchQuery, onSearchChange,
  pinnedItems, pinnedHrefs, onTogglePin,
}: {
  user: any; loading: boolean; groups: MenuGroup[]; pathname: string;
  onClose?: () => void; onLogout: () => void; badges?: Record<string, number>;
  rail?: boolean; onToggleRail?: () => void;
  openMap: Record<string, boolean>; onToggleGroup: (label: string) => void;
  searchQuery: string; onSearchChange: (value: string) => void;
  pinnedItems: MenuItem[]; pinnedHrefs: string[]; onTogglePin: (href: string) => void;
}) {
  const initials = user?.name ? getInitials(user.name) : "?";
  const navRef = useRef<HTMLElement>(null);
  // Flag penanda lagi restore scroll. Dipakai supaya tulisan scrollTop dari
  // proses restore TIDAK ikut ke-save & meng-korup posisi di sessionStorage.
  const restoringRef = useRef(false);
  const scrollKey = `sidebar_scroll_${onClose ? "m" : "d"}`;

  useEffect(() => {
    if (loading) return;
    const el = navRef.current;
    if (!el) return;
    const saved = sessionStorage.getItem(scrollKey);
    if (!saved) return;
    const target = parseInt(saved, 10);
    if (Number.isNaN(target)) return;

    // ⚠️ FIX scroll "geser ke atas" saat pindah halaman:
    // Satu requestAnimationFrame kebaca TERLALU CEPAT — saat itu grup collapsible
    // masih transisi (grid-rows 300ms) + auto-open grup aktif, jadi tinggi konten
    // belum final → scrollTop ke-clamp ke max yang masih kecil → sidebar loncat ke
    // atas. Solusi: pin scrollTop tiap frame (~400ms) sampai tinggi settle, tapi
    // berhenti kalau user scroll manual biar nggak "ngelawan" gerakan user.
    restoringRef.current = true; // mulai restore → halangi save selama proses ini
    const deadline = performance.now() + 400;
    let raf = 0;
    let aborted = false;
    const stop = () => { aborted = true; restoringRef.current = false; };
    el.addEventListener("wheel", stop, { passive: true, once: true });
    el.addEventListener("touchmove", stop, { passive: true, once: true });

    const pin = () => {
      if (aborted) return;
      el.scrollTop = target;
      if (performance.now() < deadline) {
        raf = requestAnimationFrame(pin);
      } else {
        restoringRef.current = false; // selesai → save boleh jalan lagi
      }
    };
    raf = requestAnimationFrame(pin);

    return () => {
      cancelAnimationFrame(raf);
      restoringRef.current = false;
      el.removeEventListener("wheel", stop);
      el.removeEventListener("touchmove", stop);
    };
  }, [loading, scrollKey]);

  const handleNavScroll = useCallback(() => {
    // Lagi restore? Jangan simpan — ini scroll buatan program, bukan user.
    // Tanpa guard ini, scrollTop hasil restore (yang bisa ke-clamp pas konten
    // masih animasi) ikut ke-save → posisi di sessionStorage makin lama makin
    // ngaco & ngedrift ke atas = "geser keatas".
    if (restoringRef.current) return;
    const el = navRef.current;
    if (el) sessionStorage.setItem(scrollKey, String(el.scrollTop));
  }, [scrollKey]);

  return (
    <div className="flex flex-col h-full overflow-hidden select-none">
      <div className={`pt-5 pb-4 flex-shrink-0 ${rail ? "px-2" : "px-4"}`}>
        <div className={`flex items-center mb-5 ${rail ? "justify-center" : "justify-between"}`}>
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg overflow-hidden flex-shrink-0 bg-indigo-600">
              <img src="/assets/solit03.jpeg" alt="Solit" className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
            </div>
            {!rail && <span className="text-sm font-extrabold text-[#1a1a2e] tracking-[-0.01em]">Solit POS</span>}
          </div>
          <div className="flex items-center gap-1">
            {onToggleRail && (
              <button onClick={onToggleRail} className={`hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition ${rail ? "mx-auto mt-2" : ""}`} title={rail ? "Perbesar sidebar" : "Perkecil sidebar"} aria-label={rail ? "Perbesar sidebar" : "Perkecil sidebar"}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ transform: rail ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}>
                  <polyline points="11 17 6 12 11 7" />
                  <polyline points="18 17 13 12 18 7" />
                </svg>
              </button>
            )}
            {onClose && (
              <button onClick={onClose} className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition" aria-label="Tutup sidebar">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {loading || !user ? (
          <div className={`flex items-center gap-3 ${rail ? "justify-center" : ""}`}>
            <div className="w-9 h-9 rounded-full bg-slate-100 animate-pulse flex-shrink-0" />
            {!rail && (
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-24 bg-slate-100 rounded animate-pulse" />
                <div className="h-2.5 w-14 bg-slate-100 rounded animate-pulse" />
              </div>
            )}
          </div>
        ) : rail ? (
          <Link href="/dashboard/profile" className="flex justify-center" title="Profil saya">
            {(() => {
              const avatar = (
                <div className="w-9 h-9 rounded-full bg-indigo-600 flex items-center justify-center text-white text-xs font-bold overflow-hidden" title={user?.name || ""}>
                  {user?.profile_photo_url
                    ? <img src={user.profile_photo_url} alt={user?.name || ""} className="w-full h-full object-cover" />
                    : initials}
                </div>
              );
              return user?.equipped_border
                ? <span className="flex-shrink-0 relative flex items-center justify-center my-0.5"><SolitBorder style={user.equipped_border.style as BorderStyle} thickness={2} ornament={false}>{avatar}</SolitBorder></span>
                : avatar;
            })()}
          </Link>
        ) : (
          <div className="flex items-center gap-3 flex-wrap">
            <Link href="/dashboard/profile" className="flex items-center gap-3 group/profile min-w-0 flex-1" title="Profil saya">
              {(() => {
                const avatar = (
                  <div className="w-9 h-9 rounded-full bg-indigo-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 overflow-hidden">
                    {user?.profile_photo_url
                      ? <img src={user.profile_photo_url} alt={user?.name || ""} className="w-full h-full object-cover" />
                      : initials}
                  </div>
                );
                return user?.equipped_border
                  ? <span className="flex-shrink-0 relative flex items-center justify-center mx-0.5"><SolitBorder style={user.equipped_border.style as BorderStyle} thickness={2} ornament={false}>{avatar}</SolitBorder></span>
                  : avatar;
              })()}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 tracking-tight truncate group-hover/profile:underline">{user?.name || "—"}</p>
                <RoleBadges user={user} />
              </div>
            </Link>
            <CoinBalanceChip className="flex-shrink-0 ml-auto" />
          </div>
        )}
      </div>

      <div className={`h-px bg-slate-100 flex-shrink-0 ${rail ? "mx-2" : "mx-4"}`} />
      {!rail && (
        <div className="px-3 pt-3 pb-1 flex-shrink-0">
          <div className="relative">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.3-4.3" />
            </svg>
            <input
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari menu..."
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200/70 rounded-lg outline-none focus:border-indigo-500/30 focus:bg-white transition-colors placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Hapus pencarian"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>
      )}

      <nav ref={navRef} onScroll={handleNavScroll} className={`flex-1 overflow-y-auto overflow-x-hidden py-3 ${rail ? "px-2 space-y-1" : "px-3 space-y-2"}`} style={{ scrollbarWidth: "thin", scrollbarColor: "#e5e7eb transparent" }}>
        {loading ? (
          <div className="space-y-1 pt-1">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-9 rounded-xl bg-slate-100 animate-pulse mb-1" style={{ animationDelay: `${i * 40}ms` }} />
            ))}
          </div>
        ) : rail ? (
          <>
            {pinnedItems.length > 0 && (
              <div className="space-y-0.5 pb-2 mb-2 border-b border-slate-100">
                {pinnedItems.map((item) => (
                  <NavItem
                    key={`pinned-rail-${item.href}`}
                    item={item}
                    isActive={isItemActive(item.href, pathname)}
                    onClick={onClose}
                    badge={badges?.[item.href]}
                    rail
                    isPinned={true}
                    onTogglePin={() => onTogglePin(item.href)}
                  />
                ))}
              </div>
            )}
            {groups.map((group, gi) => (
              <div key={group.label} className="space-y-0.5">
                {group.items.map((item) => (
                  <NavItem
                    key={item.href}
                    item={item}
                    isActive={isItemActive(item.href, pathname)}
                    onClick={onClose}
                    badge={badges?.[item.href]}
                    rail
                    isPinned={pinnedHrefs.includes(item.href)}
                    onTogglePin={() => onTogglePin(item.href)}
                  />
                ))}
                {gi < groups.length - 1 && <div className="mx-2 my-1.5 h-px bg-slate-100" />}
              </div>
            ))}
          </>
        ) : (
          <>
            {/* ── Section Menu Disematkan (Pinned) ── */}
            {pinnedItems.length > 0 && (
              <div className="mb-2.5 pb-2.5 border-b border-slate-100/90" style={{ animation: "solitGroupIn 0.25s ease-out both" }}>
                <div className="flex items-center gap-1.5 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-amber-600">
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="rotate-45"
                  >
                    <path d="M12 17v5" />
                    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z" />
                  </svg>
                  <span className="flex-1">Disematkan ({pinnedItems.length})</span>
                </div>
                <div className="space-y-0.5 mt-1">
                  {pinnedItems.map((item) => (
                    <NavItem
                      key={`pinned-${item.href}`}
                      item={item}
                      isActive={isItemActive(item.href, pathname)}
                      onClick={onClose}
                      badge={badges?.[item.href]}
                      isPinned={true}
                      onTogglePin={() => onTogglePin(item.href)}
                    />
                  ))}
                </div>
              </div>
            )}

            {groups.length === 0 && searchQuery.trim() ? (
              <div className="px-3 py-8 text-center text-xs text-slate-400">
                Menu "{searchQuery}" tidak ditemukan.
              </div>
            ) : (
              groups.map((group, gi) => {
                const isOpen = searchQuery.trim() ? true : (openMap[group.label] ?? true);
                const hasActive = group.items.some((it) => isItemActive(it.href, pathname));
                return (
                  <div key={group.label} style={{ animation: "solitGroupIn 0.3s ease-out both", animationDelay: `${gi * 50}ms` }}>
                    <button onClick={() => onToggleGroup(group.label)} className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-slate-50 transition group/cat">
                      <span className={`text-[10px] font-bold uppercase tracking-[0.08em] flex-1 text-left truncate ${hasActive ? "text-indigo-600" : "text-slate-400 group-hover/cat:text-slate-600"}`}>
                        {group.label}
                      </span>
                      {hasActive && !isOpen && <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />}
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="text-slate-300 group-hover/cat:text-slate-500 flex-shrink-0" style={{ transform: isOpen ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform .25s ease" }}>
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                    <div className={`grid transition-all duration-300 ease-out ${isOpen ? "grid-rows-[1fr] opacity-100 mt-0.5" : "grid-rows-[0fr] opacity-0"}`}>
                      <div className="overflow-hidden min-h-0">
                        <div className="space-y-0.5">
                          {group.items.map((item) => (
                            <NavItem
                              key={item.href}
                              item={item}
                              isActive={isItemActive(item.href, pathname)}
                              onClick={onClose}
                              badge={badges?.[item.href]}
                              isPinned={pinnedHrefs.includes(item.href)}
                              onTogglePin={() => onTogglePin(item.href)}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </nav>

      <div className={`border-t border-slate-100 flex-shrink-0 ${rail ? "p-2 pb-5" : "p-3 pb-24 md:pb-5"}`}>
        <ThemeToggle rail={rail} />
        <button onClick={onLogout} title={rail ? "Keluar" : undefined} className={`w-full group flex items-center rounded-xl text-sm font-medium text-slate-500 hover:bg-red-50 hover:text-red-600 transition-all ${rail ? "justify-center py-2.5" : "gap-3 px-3 py-2"}`}>
          <span className="flex-shrink-0 group-hover:text-red-500">{Icons.logout}</span>
          {!rail && <span>Keluar</span>}
        </button>
          </div>
    </div>
  );
});

function dedupeGroups(groups: MenuGroup[]): MenuGroup[] {
  const byLabel = new Map<string, MenuGroup>();
  for (const group of groups) {
    const existing = byLabel.get(group.label);
    if (!existing) {
      byLabel.set(group.label, { label: group.label, items: [...group.items] });
      continue;
    }
    const seen = new Set(existing.items.map((it) => it.href));
    for (const item of group.items) {
      if (!seen.has(item.href)) {
        existing.items.push(item);
        seen.add(item.href);
      }
    }
  }
  return Array.from(byLabel.values());
}

export function getMenuGroupsForRole(userRoles: string[]): MenuGroup[] {
  const effectiveRoles = expandRolesWithParents(userRoles);
  const staticGroups = effectiveRoles.length > 0
    ? dedupeGroups(mergeMenuGroups(ROLE_MENUS as Record<string, MenuGroup[]>, effectiveRoles))
    : [];

  const pklReportHref = ITEM_PKL_REPORT.href;
  const stripPkl = (gs: MenuGroup[]): MenuGroup[] =>
    gs.map((g) => ({ ...g, items: g.items.filter((it) => it.href !== pklReportHref) }))
      .filter((g) => g.items.length > 0);

  const withRonda = withDaftarHadirRonda(
    stripPkl(
      withPelanggaranInAbsensi(
        withMitraReseller(
          withPeminjamanBarang(
            withSopGroup(
              withKotakSuratGroup(
                withCashflowPribadiGroup(
                  withDataAnalystGroup(
                    withKendaraanGroup(
                      withDriveGroup(dedupeGroups(staticGroups), userRoles),
                    ),
                    effectiveRoles,
                  ),
                ),
                effectiveRoles,
              ),
              effectiveRoles,
            ),
          ),
          effectiveRoles,
        ),
      ),
    ),
  );
  return stripDaftarHadirForPkl(withRonda, userRoles);
}

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const hasFetched = useRef(false);

  const [dynamicGroups, setDynamicGroups] = useState<MenuGroup[]>([]);

  useEffect(() => {
    if (!user?.id) return;
    fetch("/api/me/menu")
      .then((r) => r.json())
      .then((d) => { if (d.success) setDynamicGroups(d.groups); })
      .catch(() => { });
  }, [user?.id]);

  const [needsBiometricEnroll, setNeedsBiometricEnroll] = useState(false);
  const [contractStatus, setContractStatus] = useState<string | null>(null);
  const [contractWarningDays, setContractWarningDays] = useState<number | null>(null);

  useEffect(() => {
    if (!user?.id) return;

    const fetchBiometricStatus = () => {
      fetch("/api/auth/webauthn/status", { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          if (d.success) {
            setNeedsBiometricEnroll(Boolean(d.biometricEligible) && !d.biometricEnrolled);
          } else {
            console.error("[sidebar] webauthn status gagal:", d);
          }
        })
        .catch((err) => console.error("[sidebar] webauthn status fetch error:", err));
    };

    fetchBiometricStatus();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchBiometricStatus();
    };
    window.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", fetchBiometricStatus);
    return () => {
      window.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", fetchBiometricStatus);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    fetch("/api/contracts/me")
      .then((r) => r.json())
      .then((d) => {
        if (!d.success || d.gate_enabled === false) { setContractStatus(null); setContractWarningDays(null); return; }
        setContractStatus(d.contract_status);
        setContractWarningDays(d.warning ? d.days_left : null);
      })
      .catch(() => { });
  }, [user?.id]);

  const [rail, setRail] = useState(false);
  const [width, setWidth] = useState(DEFAULT_W);
  const [dragging, setDragging] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const widthRef = useRef(DEFAULT_W);
  useEffect(() => { widthRef.current = width; }, [width]);

  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [contractDismissed, setContractDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      const todayWIB = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
      return localStorage.getItem(CONTRACT_BANNER_DISMISS_KEY) === todayWIB;
    } catch {
      return false;
    }
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [pinnedHrefs, setPinnedHrefs] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PINNED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setPinnedHrefs(parsed);
      }
    } catch { }
  }, []);

  const togglePin = useCallback((href: string) => {
    setPinnedHrefs((prev) => {
      const next = prev.includes(href) ? prev.filter((h) => h !== href) : [...prev, href];
      try { localStorage.setItem(PINNED_KEY, JSON.stringify(next)); } catch { }
      return next;
    });
  }, []);

  useEffect(() => {
    console.log("[sidebar] MOUNT", new Date().toISOString()); // TES: hapus lagi nanti
    const cached = getCachedUser();
    if (cached) { setUser(cached); setLoading(false); }
    try {
      setRail(localStorage.getItem(RAIL_KEY) === "1");
      const w = parseInt(localStorage.getItem(WIDTH_KEY) || "", 10);
      if (!Number.isNaN(w)) setWidth(Math.min(MAX_W, Math.max(MIN_W, w)));
    } catch { }
    const raf = requestAnimationFrame(() => setHydrated(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (hasFetched.current) return;
    hasFetched.current = true;
    const fetchUser = async () => {
      try {
        // Pakai shared cache — tidak fetch terpisah ke /api/auth/me
        const { getAuthUser } = await import("@/hooks/useAuthUser");
        const authUser = await getAuthUser();
        if (!authUser) { window.location.href = "/login"; return; }
        const fresh = {
          id: authUser.id,
          name: authUser.name,
          role: authUser.role,
          roles: authUser.roles,
          shift: authUser.shift,
          profile_photo_url: authUser.profile_photo_url,
          equipped_border: authUser.equipped_border ?? null,
        };
        setUser(fresh);
        setCachedUser(fresh);
      } catch { } finally { setLoading(false); }
    };
    fetchUser();
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      setUser((prev: any) => {
        if (!prev) return prev;
        const next = { ...prev, ...detail };
        setCachedUser(next);
        return next;
      });
    };
    window.addEventListener("solit:profile-updated", handler);
    return () => window.removeEventListener("solit:profile-updated", handler);
  }, []);

  useEffect(() => { setOpen(false); }, [pathname]);

  const handleLogout = async () => {
    sessionStorage.removeItem(CACHE_KEY);
    invalidateAuthCache();
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  };

    const userRoles = useMemo<string[]>(() =>
    Array.isArray(user?.roles) && user.roles.length > 0
      ? user.roles
      : user?.role ? [user.role] : [],
    [user?.roles, user?.role]
  );

    const effectiveRoles = useMemo(() => expandRolesWithParents(userRoles), [userRoles]);

    const staticGroups = useMemo<MenuGroup[]>(() =>
    effectiveRoles.length > 0
      ? dedupeGroups(mergeMenuGroups(ROLE_MENUS as Record<string, MenuGroup[]>, effectiveRoles))
      : [],
    [effectiveRoles]
  );

  const isContractSigner = user?.id === YOGA_ADMIN_ID || user?.id === REINALDY_ADMIN_ID;
  const isContractExpiringAdmin = userRoles.some((r) => (CONTRACT_EXPIRING_VIEW_ROLES as string[]).includes(r));
  // Akun whitelist boleh lihat Riwayat Transaksi walau role-nya tidak termasuk
  // (mis. Fikri — MARKETING). Sumber: TRANSACTION_VIEW_EXTRA_USER_IDS di permissions.ts.
  const canViewTransaksiByUserId = !!user?.id && (TRANSACTION_VIEW_EXTRA_USER_IDS as string[]).includes(user.id);
  const stripPklReports = (gs: MenuGroup[]): MenuGroup[] =>
    gs
      .map((g) => ({ ...g, items: g.items.filter((it) => it.href !== ITEM_PKL_REPORT.href) }))
      .filter((g) => g.items.length > 0);

              const groups = useMemo<MenuGroup[]>(() => withDaftarHadirRonda(stripPklReports(withPelanggaranInAbsensi(withContractInAbsensi(withMitraReseller(withPeminjamanBarang(withSopGroup(withKotakSuratGroup(withCashflowPribadiGroup(withDataAnalystGroup(withKendaraanGroup(withDriveGroup(
    dedupeGroups([
      ...(needsBiometricEnroll ? [{ label: "Keamanan Akun", items: [ITEM_BIOMETRIC_ENROLL] }] : []),
      ...withBuatLaporanSalesOnline(staticGroups, userRoles, user?.id),
      ...(canViewTransaksiByUserId
        ? [{ label: "Transaksi", items: [{ name: "Riwayat Transaksi", href: "/dashboard/transactions", icon: Icons.riwayat }] }]
        : []),
      ...dynamicGroups.map((g) => ({
        label: g.label,
        items: g.items.map((it) => ({ ...it, icon: Icons.dashboard })),
      })),
    ])
        , userRoles)), effectiveRoles)), effectiveRoles), effectiveRoles)), effectiveRoles), {
    showPerjanjian: !!(contractStatus && contractStatus !== "APPROVED"),
  showSign: isContractSigner,
    showExpiring: isContractExpiringAdmin,
    })))),
[needsBiometricEnroll, staticGroups, user?.id, canViewTransaksiByUserId, dynamicGroups, effectiveRoles, userRoles, contractStatus, isContractSigner, isContractExpiringAdmin]);

  const groupsSig = groups.map((g) => g.label).join("|");

  useEffect(() => {
    if (groups.length === 0) return;
    let saved: Record<string, boolean> | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(GROUPS_KEY) || "null"); } catch { }
    setOpenMap(() => {
      const next: Record<string, boolean> = {};
      for (const g of groups) {
        next[g.label] =
          saved && Object.prototype.hasOwnProperty.call(saved, g.label)
            ? saved[g.label]
            : g.items.some((it) => isItemActive(it.href, pathname));
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupsSig]);

  useEffect(() => {
    const active = groups.find((g) => g.items.some((it) => isItemActive(it.href, pathname)));
    if (!active) return;
    setOpenMap((prev) => prev[active.label] ? prev : { ...prev, [active.label]: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, groupsSig]);

  const toggleGroup = useCallback((label: string) => {
    setOpenMap((prev) => {
      const next = { ...prev, [label]: !(prev[label] ?? true) };
      try { sessionStorage.setItem(GROUPS_KEY, JSON.stringify(next)); } catch { }
      return next;
    });
  }, []);

  const toggleRail = useCallback(() => {
    setRail((v) => {
      const n = !v;
      try { localStorage.setItem(RAIL_KEY, n ? "1" : "0"); } catch { }
      return n;
    });
  }, []);

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    const startX = e.clientX;
    const startW = widthRef.current;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(MAX_W, Math.max(MIN_W, startW + (ev.clientX - startX)));
      setWidth(next);
    };
    const onUp = () => {
      setDragging(false);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      try { localStorage.setItem(WIDTH_KEY, String(widthRef.current)); } catch { }
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  const prep = usePrepNotify(effectiveRoles, user?.id);
  const overtimeNotify = useOvertimeNotify(effectiveRoles, user?.id);
  // Badge senyap (tanpa bunyi) untuk admin: pengajuan pinjam kendaraan yang PENDING
  const vehiclePending = useVehiclePendingBadge(userRoles, user?.id);
  // Badge senyap (tanpa bunyi) untuk admin: jumlah pengajuan dana yang belum di-approve
  const pengajuanDanaBadge = usePengajuanDanaBadge(userRoles, user?.id);
  // Badge senyap (tanpa bunyi): jumlah karyawan yang kontraknya akan habis dalam H-7
  const expiringContracts = useExpiringContractsBadge(userRoles, user?.id);
  const leadsChat = useLeadsChatNotify(effectiveRoles, user?.id);
  const partnerPending = usePartnerPendingBadge(userRoles, user?.id);
  const { sound_key: notifSoundKey, custom_sound_url: notifCustomUrl } = useNotificationSettings(user?.id ?? null);

  useEffect(() => {
    const unlock = () => { unlockAudio(); window.removeEventListener("pointerdown", unlock); };
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  const onAntrian = pathname.startsWith("/dashboard/preparation/antrian");
  const onSiapKirim = pathname.startsWith("/dashboard/preparation/siap-kirim");
  const onOvertimePage = pathname.startsWith("/dashboard/attendance/overtime");
  const onKendaraanPage = pathname.startsWith("/dashboard/kendaraan");
  const onPengajuanDanaPage = pathname.startsWith("/dashboard/pengajuan-dana");

  const isSilentAdmin = isPrepSilent(null, effectiveRoles);

  usePrepAlarm(onAntrian || isSilentAdmin ? [] : prep.menungguUnacked.map((id) => ({ id })), ALARM_KEYS.MENUNGGU, !isSilentAdmin, 4000, notifSoundKey, notifCustomUrl);
  usePrepAlarm(onSiapKirim || isSilentAdmin ? [] : prep.siapKirimUnacked.map((id) => ({ id })), ALARM_KEYS.SIAP_KIRIM, !isSilentAdmin, 4000, notifSoundKey, notifCustomUrl);
  usePrepAlarm(isSilentAdmin ? [] : leadsChat.unreadUnacked.map((id) => ({ id })), ALARM_KEYS.LEADS_CHAT, !isSilentAdmin, 4000, notifSoundKey, notifCustomUrl);

  const deliveryBadge = useDeliveryBadge(user?.id, user?.role, userRoles);
  // isSilentAdmin → pass null agar hook tidak fetch & tidak bunyi playReminderBeep()
  const reminderUnread = useReminderBadge(isSilentAdmin ? null : user?.id);
  const onTanyaCeoPage = pathname.startsWith("/dashboard/tanya-ceo");
  const aiCeoEscalationCount = useEscalationBadge(user?.id, userRoles.some(r => AI_CEO_ROLES.includes(r as any)));
   const badges = useMemo<Record<string, number>>(() => ({
    "/dashboard/preparation/pengantaran": deliveryBadge,
    "/dashboard/preparation/antrian": prep.menungguUnacked.length,
    "/dashboard/preparation/siap-kirim": prep.siapKirimUnacked.length,
    "/dashboard/attendance/overtime": onOvertimePage ? 0 : overtimeNotify.count,
    "/dashboard/kendaraan": onKendaraanPage ? 0 : vehiclePending.count,
    "/dashboard/pengajuan-dana": onPengajuanDanaPage ? 0 : pengajuanDanaBadge.count,
    "/dashboard/tanya-ceo": onTanyaCeoPage ? 0 : reminderUnread,
    "/dashboard/ai-ceo": aiCeoEscalationCount,
    "/dashboard/leads-chat": leadsChat.unreadCount,
    "/dashboard/contract-expiring": expiringContracts.count,
    "/dashboard/mitra-reseller": partnerPending.count,
  }), [deliveryBadge, prep.menungguUnacked.length, prep.siapKirimUnacked.length,
    onOvertimePage, overtimeNotify.count, onKendaraanPage, vehiclePending.count,
    onPengajuanDanaPage, pengajuanDanaBadge.count, onTanyaCeoPage, reminderUnread,
    aiCeoEscalationCount, leadsChat.unreadCount, expiringContracts.count,
    partnerPending.count]);
  const isUserMgmtAdmin = userRoles.some((r) => ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"].includes(r));
   const displayGroups = useMemo<MenuGroup[]>(() => groups.map((g) => ({
    ...g,
    items: g.items.map((it) =>
      it.href === "/dashboard/users" && !isUserMgmtAdmin ? { ...it, name: "Akun" } : it
    ),
  })), [groups, isUserMgmtAdmin, userRoles]);

  const searchTerm = searchQuery.trim().toLowerCase();
  const filteredGroups = useMemo<MenuGroup[]>(() => searchTerm
    ? displayGroups
      .map((g) => ({ ...g, items: g.items.filter((it) => it.name.toLowerCase().includes(searchTerm)) }))
      .filter((g) => g.items.length > 0)
    : displayGroups,
    [searchTerm, displayGroups]
  );

  const allAvailableItems = useMemo(() => {
    const map = new Map<string, MenuItem>();
    for (const g of displayGroups) {
      for (const it of g.items) {
        if (!map.has(it.href)) map.set(it.href, it);
      }
    }
    return map;
  }, [displayGroups]);

  const pinnedItems: MenuItem[] = useMemo(() => {
    const items = pinnedHrefs
      .map((href) => allAvailableItems.get(href))
      .filter((it): it is MenuItem => Boolean(it));
    if (searchTerm) {
      return items.filter((it) => it.name.toLowerCase().includes(searchTerm));
    }
    return items;
  }, [pinnedHrefs, allAvailableItems, searchTerm]);

  const sharedContentProps = {
    user, loading, groups: filteredGroups, pathname,
    onLogout: handleLogout, badges, openMap, onToggleGroup: toggleGroup,
    searchQuery, onSearchChange: setSearchQuery,
    pinnedItems, pinnedHrefs, onTogglePin: togglePin,
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: "@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'); .solit-sidebar-scope, .solit-sidebar-scope * { font-family: 'Inter', ui-sans-serif, system-ui, -apple-system, sans-serif; font-feature-settings: 'cv02','cv03','cv04','cv11'; } @keyframes solitNavIn { from { opacity: 0; transform: translateX(-8px); } to { opacity: 1; transform: translateX(0); } } @keyframes solitGroupIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } } @keyframes solitBadgePop { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.15); } 100% { transform: scale(1); opacity: 1; } } html.dark .solit-sidebar-scope nav { scrollbar-color: #2d4160 #0b1220 !important; } html.dark .solit-sidebar-scope nav::-webkit-scrollbar-thumb { background: #2d4160 !important; border-radius: 9999px; } html.dark .solit-sidebar-scope nav::-webkit-scrollbar-track { background: #0b1220 !important; }" }} />

      {!onAntrian && prep.menungguUnacked.length > 0 && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-full max-w-sm px-2">
          <div className="w-full bg-red-600 text-white pl-4 pr-1.5 py-1.5 rounded-full shadow-2xl shadow-red-900/40 flex items-center justify-between gap-2 transition">
            <button
              onClick={() => { prep.ackMenunggu(prep.menungguUnacked); router.push("/dashboard/preparation/antrian"); }}
              className="flex-1 flex items-center gap-2 min-w-0 text-left active:scale-[0.98] transition py-1"
            >
              <span className="w-2 h-2 rounded-full bg-white animate-pulse flex-shrink-0" />
              <span className="text-xs sm:text-sm font-black truncate">{prep.menungguUnacked.length} penyiapan baru — buka antrian</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                prep.ackMenunggu(prep.menungguUnacked);
              }}
              className="w-7 h-7 rounded-full bg-black/20 hover:bg-black/35 active:scale-90 flex items-center justify-center text-white flex-shrink-0 transition"
              title="Tutup & matikan alarm"
              aria-label="Tutup notifikasi"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {!onSiapKirim && prep.siapKirimUnacked.length > 0 && (
        <div className="fixed left-1/2 -translate-x-1/2 z-[59] w-full max-w-sm px-2" style={{ top: !onAntrian && prep.menungguUnacked.length > 0 ? 64 : 12 }}>
          <div className="w-full bg-orange-600 text-white pl-4 pr-1.5 py-1.5 rounded-full shadow-2xl shadow-orange-900/40 flex items-center justify-between gap-2 transition">
            <button
              onClick={() => { prep.ackSiapKirim(prep.siapKirimUnacked); router.push("/dashboard/preparation/siap-kirim"); }}
              className="flex-1 flex items-center gap-2 min-w-0 text-left active:scale-[0.98] transition py-1"
            >
              <span className="w-2 h-2 rounded-full bg-white animate-pulse flex-shrink-0" />
              <span className="text-xs sm:text-sm font-black truncate">{prep.siapKirimUnacked.length} barang siap — pilih pengiriman</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                prep.ackSiapKirim(prep.siapKirimUnacked);
              }}
              className="w-7 h-7 rounded-full bg-black/20 hover:bg-black/35 active:scale-90 flex items-center justify-center text-white flex-shrink-0 transition"
              title="Tutup & matikan alarm"
              aria-label="Tutup notifikasi"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {/* ✅ Peringatan / Pengingat Tanya CEO — Banner di atas jika ada peringatan baru */}
      {!onTanyaCeoPage && reminderUnread > 0 && !reminderDismissed && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-[58] w-full max-w-sm px-2"
          style={{
            top: (!onAntrian && prep.menungguUnacked.length > 0 ? 64 : 12)
              + (!onSiapKirim && prep.siapKirimUnacked.length > 0 ? 52 : 0),
          }}
        >
          <div className="w-full bg-gradient-to-r from-amber-600 to-rose-600 text-white pl-4 pr-1.5 py-1.5 rounded-full shadow-2xl shadow-rose-900/40 flex items-center justify-between gap-2 transition hover:brightness-105">
            <button
              onClick={() => router.push("/dashboard/tanya-ceo")}
              className="flex-1 flex items-center gap-2 min-w-0 text-left active:scale-[0.98] transition py-1"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping flex-shrink-0" />
              <span className="text-xs sm:text-sm font-bold truncate">
                {reminderUnread} Pesan Peringatan — Tanya CEO
              </span>
            </button>
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                onClick={() => router.push("/dashboard/tanya-ceo")}
                className="text-[10px] bg-white/25 hover:bg-white/35 px-2.5 py-1 rounded-full font-bold uppercase tracking-wider transition"
              >
                Buka
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setReminderDismissed(true);
                }}
                className="w-7 h-7 rounded-full bg-black/20 hover:bg-black/35 active:scale-90 flex items-center justify-center text-white transition"
                title="Tutup notifikasi"
                aria-label="Tutup notifikasi"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ✅ Poin 9 (redesign): lemburan menunggu ACC — mobile only sebagai icon bell + badge di kanan atas. */}
      {!onOvertimePage && overtimeNotify.count > 0 && (
        <button
          onClick={() => router.push("/dashboard/attendance/overtime")}
          className="lg:hidden fixed top-2 right-3 z-[58] w-9 h-9 rounded-full bg-white shadow-lg border border-slate-100 flex items-center justify-center active:scale-95 transition"
          aria-label={`${overtimeNotify.count} lemburan menunggu ACC`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 text-indigo-600">
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
          </svg>
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-violet-600 text-white text-[10px] font-bold flex items-center justify-center leading-none">
            {overtimeNotify.count > 9 ? "9+" : overtimeNotify.count}
          </span>
        </button>
      )}

      {/* ✅ NEW — kontrak akan berakhir dalam N hari; akun masih bisa dipakai,
          cuma diberi peringatan supaya sempat diperpanjang sebelum terkunci. */}
      {contractWarningDays !== null && !contractDismissed && (
        <div className="fixed left-1/2 -translate-x-1/2 z-[57] w-full max-w-sm px-2" style={{
          top: (!onAntrian && prep.menungguUnacked.length > 0 ? 64 : 12)
            + (!onSiapKirim && prep.siapKirimUnacked.length > 0 ? 52 : 0)
            + (!onTanyaCeoPage && reminderUnread > 0 && !reminderDismissed ? 52 : 0)
            + (!onOvertimePage && overtimeNotify.count > 0 ? 52 : 0),
        }}>
          <div className="w-full bg-amber-500 text-white pl-4 pr-1.5 py-1.5 rounded-full shadow-2xl shadow-amber-900/40 flex items-center justify-between gap-2 transition">
            <button onClick={() => router.push("/contract")} className="flex-1 flex items-center gap-2 min-w-0 text-left active:scale-[0.98] transition py-1">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse flex-shrink-0" />
              <span className="text-xs sm:text-sm font-black truncate">Kontrak berakhir {contractWarningDays} hari lagi</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setContractDismissed(true);
                try {
                  const todayWIB = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
                  localStorage.setItem(CONTRACT_BANNER_DISMISS_KEY, todayWIB);
                } catch { }
              }}
              className="w-7 h-7 rounded-full bg-black/20 hover:bg-black/35 active:scale-90 flex items-center justify-center text-white flex-shrink-0 transition"
              title="Tutup notifikasi"
              aria-label="Tutup notifikasi"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}

      <button onClick={() => setOpen(true)} className="lg:hidden fixed top-0 left-0 z-50 w-12 h-12 flex items-center justify-center text-slate-600 hover:bg-slate-50 transition" aria-label="Buka menu">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      </button>

      <div className={`lg:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-sm transition-opacity duration-200 ${open ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`} onClick={() => setOpen(false)} aria-hidden="true" />

      <aside className={`solit-sidebar-scope lg:hidden fixed top-0 left-0 z-50 h-full w-64 bg-white border-r border-slate-100 shadow-2xl transition-transform duration-300 ease-out will-change-transform ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <SidebarContent {...sharedContentProps} onClose={() => setOpen(false)} />
      </aside>

      <aside style={{ width: rail ? RAIL_W : width, transition: dragging || !hydrated ? "none" : "width 0.2s ease-out" }} className="solit-sidebar-scope relative hidden lg:flex lg:flex-col bg-white border-r border-slate-100 flex-shrink-0 h-screen sticky top-0 overflow-hidden self-start">
        <SidebarContent {...sharedContentProps} rail={rail} onToggleRail={toggleRail} />
        {!rail && (
          <div onMouseDown={startResize} className="absolute top-0 right-0 z-20 h-full w-1.5 cursor-col-resize group/resize" title="Geser untuk ubah lebar">
            <div className="mx-auto h-full w-px bg-transparent group-hover/resize:bg-indigo-500/30 transition-colors" />
          </div>
        )}
      </aside>
    </>
  );
}
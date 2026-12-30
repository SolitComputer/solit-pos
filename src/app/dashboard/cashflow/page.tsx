"use client";
// src/app/dashboard/cashflow/page.tsx

import { useEffect, useState, useCallback, useRef, useMemo, useDeferredValue, useSyncExternalStore, memo } from "react";
import { useRouter } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { CASHFLOW_ROLES, CASHFLOW_AUDIT_OUT_ROLES, CASHFLOW_AUDIT_ACCESS_MANAGE_ROLES, CASHFLOW_CATEGORY_MANAGE_ROLES, humanizeRoleKey, isJogjaBranchLockedRole } from "@/lib/permissions"; // ⬅️ UPDATE: tambah CASHFLOW_CATEGORY_MANAGE_ROLES
import type ExcelJS from "exceljs";
import {
    categoryLabel,
    type CashflowFilter,
    type AuditFilter,
    type SourceFilter,
    type PaymentMethodFilter,
    type StatusFilter,
    type IncomeMethodFilter,
    defaultCashflowFilter,
    isFilterActive,
    activeFilterCount,
    applyFilters,
    getEntryDisplayNama,
    isKasbonCicilanCategory,
    CASHFLOW_START_DATE,
    type CustomCashflowCategory, // ⬅️ BARU
} from "@/lib/cashflow";
import { getAuthUser } from "@/hooks/useAuthUser";
import TargetUserSelect from "@/components/kasbon/TargetUserSelect"; // ⬅️ BARU
import BranchPaymentFields, { type BranchPaymentValue, cashSourceLabel } from "@/components/cashflow/BranchPaymentFields";
import TesSinkronModal from "@/components/cashflow/TesSinkronModal"; // ⬅️ BARU — modal Tes Sinkron Kas vs Cashflow
import CategoryManagerModal from "@/components/cashflow/CategoryManagerModal"; // ⬅️ BARU — modal Kelola Kategori Custom
import CategorySelect, { getCategoryOptions, formatCategoryOptionLabel } from "@/components/cashflow/CategorySelect";
import PosPengeluaranSelect, { EMPTY_POS, type PosValue } from "@/components/cashflow/PosPengeluaranSelect"; // ⬅️ BARU
import { needsPos, posLabel, isKelompok, isPosOf } from "@/lib/posPengeluaran"; // ⬅️ BARU
import { CASHFLOW_ACCOUNT } from "@/lib/accounting"; // ⬅️ BARU: peta kategori → kode akun, dipakai CategoryBadge (ID samar)
import InlineDateRange from "@/components/common/InlineDateRange"; // dipindah ke komponen bersama (dipakai juga di Laporan Marketing)
import {
    ShoppingCart,
    Wrench,
    Wallet,
    Pencil,
    Ban,
    AlertTriangle,
    Lock,
    Camera,
    Image as ImageIcon,
    Banknote,
    Landmark,
    Check,
    Search,
    Inbox,
    Shield,
    Tags, // ⬅️ BARU — icon untuk tombol "Kelola Kategori"
} from "lucide-react";

const fmtRupiah = (n: number) => `Rp${Number(n || 0).toLocaleString("id-ID")}`;

const fmtTanggal = (d?: string) =>
    d ? new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const fmtTanggalShort = (d?: string) =>
    d ? new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short" }) : "—";

// ⬅️ BARU: format timestamp audit (tanggal + jam WIB), dipakai di tabel & detail modal
const fmtWaktuAudit = (iso?: string | null) =>
    iso
        ? `${new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB`
        : "—";

const compareEntries = (a: Entry, b: Entry): number => {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? 1 : -1;
    const ca = a.created_at ?? "";
    const cb = b.created_at ?? "";
    if (ca !== cb) return ca < cb ? 1 : -1;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
};

const sortEntries = (list: Entry[]): Entry[] => [...list].sort(compareEntries);

// Pure, tanpa dependency state → aman jadi fungsi module-level supaya handler bisa di-useCallback.
const isDetailRow = (e: Entry): boolean =>
    e.direction === "OUT" || (e.direction === "IN" && e.source_type === "MANUAL");

// ── Types ─────────────────────────────────────────────────────────────────────
type Entry = {
    id: string;
    direction: "IN" | "OUT";
    category: string;
    nama: string;
    nominal: number;
    modal: number | null;
    keterangan: string | null;
    source_type: "MANUAL" | "TRANSACTION" | "TRANSACTION_PAYMENT" | "TRANSACTION_DP" | "TRANSACTION_REFUND" | "SERVICE" | "MODAL_AWAL" | "PENGAJUAN_DANA";
    source_id: string | null;
    invoice_number?: string | null;
    tanggal: string;
    payment_method: "CASH" | "SALDO" | null;
    branch?: "UTAMA" | "JOGJA" | null;        // ← Cabang (dimensi laba-rugi)
    cash_location?: "UTAMA" | "JOGJA" | null; // ← akun kas fisik (120/121); NULL = Saldo (110)
    photo_url: string | null;
    is_audited: boolean;
    audited_at: string | null;
    created_at?: string;
    is_voided?: boolean;
    is_stale?: boolean;
    source_nominal?: number | null;
    tx_payment_method?: string | null;
    target_user_id?: string | null; // ⬅️ BARU: ID karyawan pemilik Kasbon/Cicilan (dipakai saat edit)
    kelompok_pengeluaran?: string | null; // ⬅️ BARU: OPERASIONAL / PERBELANJAAN
    pos_pengeluaran?: string | null;      // ⬅️ BARU: divisi / jenis belanja
    pos_diisi_oleh?: string | null;       // ⬅️ BARU: INPUT / PENGAJUAN / MIRA
    created_by_user?: { name: string } | null;
    audited_by_user?: { name: string } | null;
};

type Summary = {
    total_masuk: number;
    total_keluar: number;
    saldo: number;
    belum_audit: number;
    stale?: number;
    modal_awal_entry: Entry | null;
};

// ── Brand tokens (Solit POS navy-violet identity) ──────────────────────────────
const BRAND_GRADIENT = "bg-gradient-to-r from-[#1a1545] to-[#0f0c29]";
const BRAND_GRADIENT_HOVER = "hover:from-[#241c5e] hover:to-[#171040]";
const BRAND_FOCUS = "focus:ring-2 focus:ring-violet-500/20 focus:border-violet-300";
// ⬅️ BARU: token tambahan supaya kontrol interaktif (tombol, kartu) konsisten di seluruh
// halaman — dipakai bareng token di atas, tidak menggantikan.
const BRAND_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 focus-visible:ring-offset-2 focus-visible:ring-offset-white";
// ⬅️ BARU: shadow berlapis (bukan cuma satu shadow rata) + ring tipis buat kedalaman
// yang lebih halus dibanding border polos — dipakai di semua kartu utama.
const CARD_BASE = "bg-white rounded-2xl border border-gray-100 ring-1 ring-black/[0.02] shadow-[0_1px_2px_rgba(15,12,41,0.04),0_6px_16px_-8px_rgba(15,12,41,0.08)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_1px_2px_rgba(0,0,0,0.4),0_10px_28px_-12px_rgba(0,0,0,0.85)]";

// ⬅️ BARU: avatar inisial berwarna buat nama pengisi/customer di tabel & kartu mobile —
// warnanya deterministik dari nama (hash sederhana), murni presentasional, tidak
// menyentuh data aslinya sama sekali.
const AVATAR_PALETTE = [
    { bg: "bg-violet-100", text: "text-violet-700" },
    { bg: "bg-blue-100", text: "text-blue-700" },
    { bg: "bg-emerald-100", text: "text-emerald-700" },
    { bg: "bg-amber-100", text: "text-amber-700" },
    { bg: "bg-rose-100", text: "text-rose-700" },
    { bg: "bg-teal-100", text: "text-teal-700" },
    { bg: "bg-indigo-100", text: "text-indigo-700" },
    { bg: "bg-orange-100", text: "text-orange-700" },
];
const avatarStyle = (name: string) => {
    const sum = name.split("").reduce((s, c) => s + c.charCodeAt(0), 0);
    return AVATAR_PALETTE[sum % AVATAR_PALETTE.length];
};
const initials = (name: string) =>
    name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

function NameAvatar({ name, size = 22 }: { name: string; size?: number }) {
    const style = avatarStyle(name || "?");
    return (
        <span
            className={`inline-flex items-center justify-center rounded-full font-bold shrink-0 ${style.bg} ${style.text}`}
            style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
        >
            {initials(name)}
        </span>
    );
}

// ⬅️ BARU: badge kategori + ID akun "samar" — label tegas, angka ID dibuat pudar
// (text-gray-300) & lebih kecil biar kelihatan tapi tidak menyita perhatian.
// tone "gray" = badge abu-abu (tabel), "plain" = sedikit lebih besar (detail modal).
// ⬅️ UPDATE: terima customCategories supaya label kategori custom (termasuk yang
// sudah diarsipkan) tetap kebaca. account code untuk custom diambil dari customCategories
// karena CASHFLOW_ACCOUNT cuma punya mapping hardcoded.
function CategoryBadge({ direction, category, tone = "gray", customCategories = [] }: { direction: Entry["direction"]; category: string; tone?: "gray" | "plain"; customCategories?: CustomCashflowCategory[] }) {
    const customMatch = customCategories.find((c) => c.key === category);
    const code = customMatch?.account_code ?? (CASHFLOW_ACCOUNT as Record<string, string>)[category];
    const wrap = tone === "gray"
        ? "inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600"
        : "inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-700";
    return (
        <span className={wrap}>
            {categoryLabel(direction, category, customCategories)}
            {code && <span className="text-gray-300 font-mono tabular-nums text-[9px]">{code}</span>}
            {customMatch && <span className="text-violet-400 text-[8px]">✨</span>}
        </span>
    );
}

// ── Icons ────────────────────────────────────────────────────────────────────
const IconRefresh = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10" />
    </svg>
);
const IconPlus = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
);
const IconEdit = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
        <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
);
const IconTrash = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
    </svg>
);
const IconCheck = () => (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
    </svg>
);
const IconClock = () => (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" /><polyline points="12 7 12 12 15 14" />
    </svg>
);
const IconFilter = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
);
const IconSearch = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
);
const IconX = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
        <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
);
const IconExternal = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
    </svg>
);
const IconEye = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
    </svg>
);
const IconChevronLeft = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="15 18 9 12 15 6" />
    </svg>
);
const IconChevronRight = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 6 15 12 9 18" />
    </svg>
);
const IconChevronsLeft = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="11 17 6 12 11 7" /><polyline points="18 17 13 12 18 7" />
    </svg>
);
const IconChevronsRight = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="13 17 18 12 13 7" /><polyline points="6 17 11 12 6 7" />
    </svg>
);
const IconInfo = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="shrink-0">
        <circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
);
const IconTrendUp = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" /><polyline points="17 6 23 6 23 12" />
    </svg>
);
const IconTrendDown = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 18 13.5 8.5 8.5 13.5 1 6" /><polyline points="17 18 23 18 23 12" />
    </svg>
);
const IconWallet = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 12V22H4a2 2 0 01-2-2V6a2 2 0 012-2h16v4" /><path d="M22 12a2 2 0 01-2 2h-2a2 2 0 010-4h2a2 2 0 012 2z" />
    </svg>
);
const IconAlertTriangle = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
);
const IconDownload = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
);

// ── Export Excel ──────────────────────────────────────────────────────────────
async function exportCashflowExcel(masuk: Entry[], keluar: Entry[]) {
    const ExcelJS = await import("exceljs");

    const fmtDateExcel = (d?: string) =>
        d ? new Date(d + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "—";
    const sourceLabel = (s: Entry["source_type"]) =>
        ({ TRANSACTION: "Transaksi", TRANSACTION_PAYMENT: "Pembayaran", TRANSACTION_DP: "DP Transaksi", TRANSACTION_REFUND: "Refund Batal", SERVICE: "Service", MODAL_AWAL: "Modal Awal", PENGAJUAN_DANA: "Pengajuan Dana", MANUAL: "Manual" }[s] ?? s);
    const methodLabel = (m: Entry["payment_method"]) =>
        m === "CASH" ? "Cash" : m === "SALDO" ? "Saldo" : "—";
    // ⬅️ BARU: metode khusus sheet Uang Masuk — disamakan dgn kolom "Metode" di tabel web.
    // Manual/Pengajuan Dana → payment_method (Cash/Saldo); entry hasil sync transaksi
    // (TRANSACTION/_PAYMENT/_DP) → tx_payment_method (Tunai/Transfer/Tunai+Transfer).
    const incomeMethodLabel = (e: Entry) => {
        if (e.payment_method === "SALDO") return "Saldo";
        if (e.payment_method === "CASH") return "Cash";
        if (
            (e.source_type === "TRANSACTION" || e.source_type === "TRANSACTION_PAYMENT" || e.source_type === "TRANSACTION_DP") &&
            e.tx_payment_method
        ) return e.tx_payment_method;
        return "—";
    };
    const auditLabel = (e: Entry) =>
        e.is_audited ? `Sudah Audit${e.audited_by_user?.name ? ` (${e.audited_by_user.name})` : ""}` : "Belum Audit";

    // ⬅️ FIX: entry TRANSACTION yang sudah diaudit tapi harga transaksi sumbernya
    // berubah belakangan (is_stale) harus export pakai harga TERKINI (source_nominal),
    // disamakan dengan effectiveNominal() yang sudah dipakai buat Saldo & Summary
    // Card di halaman ini.
    const effNominal = (e: Entry) =>
        e.is_stale && e.source_nominal != null ? Number(e.source_nominal) : Number(e.nominal || 0);


    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

    const borderThin: Partial<ExcelJS.Borders> = {
        top: { style: "thin", color: { argb: "FFD1D5DB" } },
        left: { style: "thin", color: { argb: "FFD1D5DB" } },
        bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
        right: { style: "thin", color: { argb: "FFD1D5DB" } },
    };
    const applyBorder = (cell: ExcelJS.Cell) => { cell.border = borderThin; };
    const applyHeaderStyle = (cell: ExcelJS.Cell, bgArgb: string) => {
        cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" }, name: "Arial" };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgArgb } };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: false };
        cell.border = {
            top: { style: "medium", color: { argb: "FF1F2937" } },
            left: { style: "thin", color: { argb: "FF374151" } },
            bottom: { style: "medium", color: { argb: "FF1F2937" } },
            right: { style: "thin", color: { argb: "FF374151" } },
        };
    };
    const applyDataCell = (cell: ExcelJS.Cell, rowIdx: number, isNumber = false) => {
        const isEven = rowIdx % 2 === 0;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: isEven ? "FFF9FAFB" : "FFFFFFFF" } };
        cell.font = { size: 9.5, name: "Arial" };
        cell.alignment = { vertical: "middle", horizontal: isNumber ? "right" : "left", wrapText: false };
        applyBorder(cell);
    };
    const applyTotalStyle = (cell: ExcelJS.Cell, isNumber = false) => {
        cell.font = { bold: true, size: 10, name: "Arial", color: { argb: "FF1F2937" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } };
        cell.alignment = { vertical: "middle", horizontal: isNumber ? "right" : "center" };
        cell.border = {
            top: { style: "medium", color: { argb: "FF374151" } },
            left: { style: "thin", color: { argb: "FFD1D5DB" } },
            bottom: { style: "medium", color: { argb: "FF374151" } },
            right: { style: "thin", color: { argb: "FFD1D5DB" } },
        };
    };

    const buildSheet = (wb: ExcelJS.Workbook, sheetName: string, direction: "IN" | "OUT", entries: Entry[]) => {
        const ws = wb.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 4 }] });
        const isMasuk = direction === "IN";
        type ColDef = { header: string; key: string; width: number; numFmt?: string };
        const masukCols: ColDef[] = [
            { header: "No", key: "no", width: 5 },
            { header: "Tanggal", key: "tanggal", width: 14 },
            { header: "Sumber", key: "sumber", width: 13 },
            { header: "Nama / Customer", key: "nama", width: 26 },
            { header: "Kategori", key: "kategori", width: 22 },
            { header: "Metode", key: "metode", width: 14 }, // ⬅️ BARU: hanya di sheet Uang Masuk
            { header: "Nominal (Rp)", key: "nominal", width: 20, numFmt: "#,##0" },
            { header: "Keterangan", key: "ket", width: 55 },
            { header: "Status Audit", key: "audit", width: 26 },
        ];
        const keluarCols: ColDef[] = [
            { header: "No", key: "no", width: 5 },
            { header: "Tanggal", key: "tanggal", width: 14 },
            { header: "Sumber", key: "sumber", width: 13 },
            { header: "Pengisi", key: "nama", width: 22 },
            { header: "Kategori", key: "kategori", width: 22 },
            { header: "Metode Bayar", key: "metode", width: 14 },
            { header: "Nominal (Rp)", key: "nominal", width: 20, numFmt: "#,##0" },
            { header: "Keterangan", key: "ket", width: 55 },
            { header: "Status Audit", key: "audit", width: 26 },
        ];
        const cols = isMasuk ? masukCols : keluarCols;
        const totalCols = cols.length;
        const nominalColIdx = cols.findIndex((c) => c.key === "nominal") + 1;
        ws.columns = cols.map((c) => ({ width: c.width }));

        const titleColor = isMasuk ? "FF059669" : "FFDC2626";
        const titleRow = ws.addRow([`CASHFLOW SOLIT03 — ${isMasuk ? "UANG MASUK" : "UANG KELUAR"}`]);
        ws.mergeCells(1, 1, 1, totalCols);
        const titleCell = titleRow.getCell(1);
        titleCell.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" }, name: "Arial" };
        titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: titleColor } };
        titleCell.alignment = { vertical: "middle", horizontal: "center" };
        titleRow.height = 28;

        const infoRow = ws.addRow([]);
        ws.mergeCells(2, 1, 2, totalCols);
        const infoCell = infoRow.getCell(1);
        infoCell.font = { size: 9, italic: true, color: { argb: "FF6B7280" }, name: "Arial" };
        infoCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF9FAFB" } };
        infoCell.alignment = { vertical: "middle", horizontal: "center" };
        infoRow.height = 16;

        const spacerRow = ws.addRow([""]);
        ws.mergeCells(3, 1, 3, totalCols);
        spacerRow.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
        spacerRow.height = 6;

        const headerBg = isMasuk ? "FF065F46" : "FF991B1B";
        const headerRow = ws.addRow(cols.map((c) => c.header));
        headerRow.height = 22;
        headerRow.eachCell((cell) => applyHeaderStyle(cell, headerBg));

        if (entries.length === 0) {
            const emptyRow = ws.addRow(["Belum ada data"]);
            ws.mergeCells(5, 1, 5, totalCols);
            const ec = emptyRow.getCell(1);
            ec.font = { italic: true, color: { argb: "FF9CA3AF" }, name: "Arial" };
            ec.alignment = { horizontal: "center", vertical: "middle" };
            ec.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF9FAFB" } };
            applyBorder(ec);
            emptyRow.height = 20;
        } else {
            entries.forEach((e, i) => {
                const rowValues = isMasuk
                    ? [i + 1, fmtDateExcel(e.tanggal), sourceLabel(e.source_type),
                    e.source_type === "MANUAL" || e.source_type === "MODAL_AWAL" ? (e.created_by_user?.name ?? e.nama) : e.nama,
                    e.source_type === "MODAL_AWAL" ? "Modal Awal" : categoryLabel("IN", e.category),
                    incomeMethodLabel(e), // ⬅️ BARU: kolom Metode (hanya sheet Uang Masuk)
                    effNominal(e), e.keterangan ?? "", auditLabel(e)]
                    : [i + 1, fmtDateExcel(e.tanggal), sourceLabel(e.source_type),
                    e.created_by_user?.name ?? e.nama, categoryLabel("OUT", e.category),
                    methodLabel(e.payment_method), effNominal(e), e.keterangan ?? "", auditLabel(e)];

                const row = ws.addRow(rowValues);
                row.height = 18;
                row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                    const isNum = colNumber === nominalColIdx;
                    applyDataCell(cell, i, isNum);
                    if (isNum && cols[colNumber - 1]?.numFmt) cell.numFmt = cols[colNumber - 1].numFmt!;
                });
                const auditColIdx = cols.findIndex((c) => c.key === "audit") + 1;
                const auditCell = row.getCell(auditColIdx);
                auditCell.font = { bold: e.is_audited, size: 9.5, name: "Arial", color: { argb: e.is_audited ? "FF065F46" : "FFB45309" } };
            });

            const totalRow = ws.addRow([]);
            totalRow.height = 22;
            for (let c = 1; c <= totalCols; c++) {
                const cell = totalRow.getCell(c);
                const isNum = c === nominalColIdx;
                applyTotalStyle(cell, isNum);
                if (c === nominalColIdx - 1) { cell.value = "TOTAL"; }
                else if (isNum) {
                    const colLetter = ws.getColumn(nominalColIdx).letter;
                    cell.value = { formula: `SUM(${colLetter}5:${colLetter}${4 + entries.length})` };
                    cell.numFmt = "#,##0";
                } else { cell.value = ""; }
            }
        }

        ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: totalCols } };
        ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };
    };

    const wb = new ExcelJS.Workbook();
    wb.creator = "Solit POS";
    wb.created = new Date();
    wb.modified = new Date();
    buildSheet(wb, "Uang Masuk", "IN", masuk);
    buildSheet(wb, "Uang Keluar", "OUT", keluar);

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Cashflow_Solit_${today}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
}

// ── Source Badge ──────────────────────────────────────────────────────────────
// ⬅️ BARU: badge status/info sekarang pill (rounded-full) — dibedakan sengaja dari
// tombol aksi (AuditCell dkk, tetap rounded-lg) supaya bentuk ikut menandai fungsi:
// pil = informasi, kotak membulat = bisa diklik.
function SourceBadge({ sourceType }: { sourceType: Entry["source_type"] }) {
    if (sourceType === "TRANSACTION" || sourceType === "TRANSACTION_PAYMENT" || sourceType === "TRANSACTION_DP") return (
        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 border border-blue-100 whitespace-nowrap"><ShoppingCart size={11} /> TRX</span>
    );
    if (sourceType === "SERVICE") return (
        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-orange-600 border border-orange-100 whitespace-nowrap"><Wrench size={11} /> SVC</span>
    );
    if (sourceType === "MODAL_AWAL") return (
        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 border border-violet-100 whitespace-nowrap"><Wallet size={11} /> MODAL</span>
    );
    if (sourceType === "PENGAJUAN_DANA") return (
        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 whitespace-nowrap"><Landmark size={11} /> DANA</span>
    );
    if (sourceType === "TRANSACTION_REFUND") return (
        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200 whitespace-nowrap"><ShoppingCart size={11} /> REFUND</span>
    );
    return (
        <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200 whitespace-nowrap"><Pencil size={11} /> MANUAL</span>
    );
}

// ── Audit Cell ────────────────────────────────────────────────────────────────
function AuditCell({ entry, onAudit, busy, canAudit = true }: { entry: Entry; onAudit: () => void; busy: boolean; canAudit?: boolean }) {
    // ⬅️ BARU: entry yang SUDAH diaudit tapi transaksi sumbernya kini dibatalkan.
    // Dipisah dari badge "Dibatalkan" biasa (di bawah) karena kasus ini lebih serius —
    // nominalnya sempat dihitung sebagai terverifikasi, jadi harus mencolok utk ditinjau ulang.
    if (entry.is_voided && entry.is_audited) return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-red-50 text-red-600 border border-red-200 cursor-not-allowed whitespace-nowrap"
            title={`Entry ini SUDAH diaudit${entry.audited_at ? ` (${fmtWaktuAudit(entry.audited_at)})` : ""}, tapi transaksi sumbernya kini dibatalkan. Perlu ditinjau ulang.`}>
            <AlertTriangle size={12} /> Diaudit tapi Batal
        </span>
    );
    if (entry.is_voided) return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed whitespace-nowrap"
            title="Transaksi sumber sudah di-restore/dibatalkan — tidak bisa diaudit">
            <Ban size={12} /> Dibatalkan
        </span>
    );
    if (Number(entry.nominal ?? 0) <= 0) return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed whitespace-nowrap"
            title="Nominal 0 — edit nominal terlebih dahulu sebelum audit">
            <AlertTriangle size={12} /> Nominal 0
        </span>
    );
    if (!canAudit) return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed whitespace-nowrap"
            title="Role Anda tidak diizinkan mengaudit uang keluar">
            <Lock size={12} /> {entry.is_audited ? "Sudah Audit" : "Belum Audit"}
        </span>
    );
    if (entry.is_audited) return (
        <button onClick={(ev) => { ev.stopPropagation(); onAudit(); }} disabled={busy}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-all disabled:opacity-50 bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-red-50 hover:text-red-700 hover:border-red-300 whitespace-nowrap active:scale-95 group/audited ${BRAND_RING}`}
            title={entry.audited_by_user?.name ? `Diaudit oleh ${entry.audited_by_user.name} — Klik untuk membatalkan audit` : "Sudah diaudit — Klik untuk membatalkan audit"}>
            <IconCheck /> {busy ? "..." : "Sudah Audit"}
        </button>
    );
    return (
        <button onClick={(ev) => { ev.stopPropagation(); onAudit(); }} disabled={busy}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-all disabled:opacity-50 bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100 whitespace-nowrap active:scale-95 ${BRAND_RING}`}
            title="Klik untuk mengaudit">
            <IconClock /> {busy ? "..." : "Belum Audit"}
        </button>
    );
}

// ── Modal Awal Modal ──────────────────────────────────────────────────────────
function ModalAwalModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
    const [nominal, setNominal] = useState("");
    const [keterangan, setKeterangan] = useState("");
    const [tanggal, setTanggal] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [confirmed, setConfirmed] = useState(false);

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    const submit = async () => {
        if (!confirmed) return setError("Centang pernyataan di bawah untuk melanjutkan");
        if (!nominal || Number(nominal) <= 0) return setError("Nominal harus lebih dari 0");
        setSaving(true); setError("");
        try {
            const res = await fetch("/api/cashflow", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ direction: "IN", category: "MODAL_AWAL", nominal: Number(nominal), keterangan: keterangan.trim() || null, tanggal }),
            });
            const json = await res.json();
            if (!json.success) return setError(json.message || "Gagal menyimpan");
            onSaved(); onClose();
        } catch { setError("Terjadi kesalahan koneksi"); }
        finally { setSaving(false); }
    };

    const inputCls = "w-full h-11 border border-gray-200 rounded-xl px-3.5 text-sm bg-white hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-violet-400/30 focus:border-violet-400 transition-all";

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-gray-100">
                <div className="h-1 bg-gradient-to-r from-violet-500 to-violet-700" />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-violet-50 flex items-center justify-center text-base"><Wallet size={17} className="text-violet-600" /></div>
                        <div>
                            <p className="text-sm font-bold text-gray-900">Atur Modal Awal</p>
                            <p className="text-[11px] text-amber-600 font-semibold inline-flex items-center gap-1"><AlertTriangle size={12} /> Hanya bisa diisi satu kali</p>
                        </div>
                    </div>
                    <button onClick={onClose} className={`w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition ${BRAND_RING}`}><IconX /></button>
                </div>
                <div className="p-5 space-y-3.5">
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-700 space-y-1.5">
                        <p className="font-bold text-amber-800 inline-flex items-center gap-1"><AlertTriangle size={14} /> Baca sebelum mengisi:</p>
                        <ul className="space-y-1">
                            <li className="flex items-start gap-1.5"><span className="shrink-0 mt-0.5">•</span>Modal awal <strong>tidak dapat diubah atau dihapus</strong> setelah disimpan</li>
                            <li className="flex items-start gap-1.5"><span className="shrink-0 mt-0.5">•</span>Akun Anda akan tercatat sebagai yang mengisi</li>
                            <li className="flex items-start gap-1.5"><span className="shrink-0 mt-0.5">•</span>Periode input aktif sampai <strong>09 Jul 2026</strong></li>
                        </ul>
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Nominal Modal Awal <span className="text-red-500">*</span></label>
                        <input type="number" value={nominal} onChange={(e) => setNominal(e.target.value)} onWheel={(e) => e.currentTarget.blur()} placeholder="0" className={`${inputCls} font-mono [-moz-appearance:textfield] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`} autoFocus />
                        {nominal && Number(nominal) > 0 && <p className="text-[11px] text-violet-600 mt-1 font-mono font-semibold">{fmtRupiah(Number(nominal))}</p>}
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Tanggal</label>
                        <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Keterangan <span className="text-gray-400 font-normal">(opsional)</span></label>
                        <textarea value={keterangan} onChange={(e) => setKeterangan(e.target.value)} rows={2} placeholder="Sumber modal awal, catatan, dll..." className={`${inputCls.replace("h-11", "")} py-2.5 resize-none`} />
                    </div>
                    <label className="flex items-start gap-2.5 cursor-pointer p-3 rounded-xl bg-gray-50 border border-gray-200 hover:bg-gray-100 transition">
                        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-violet-600 shrink-0" />
                        <span className="text-xs text-gray-700">Saya mengerti bahwa modal awal ini <strong className="text-gray-900">tidak dapat diubah atau dihapus</strong> setelah disimpan.</span>
                    </label>
                    {error && <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">{error}</div>}
                </div>
                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50/60">
                    <button onClick={onClose} className={`flex-1 h-10 bg-white border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition ${BRAND_RING}`}>Batal</button>
                    <button onClick={submit} disabled={saving || !confirmed} className={`flex-1 h-10 bg-violet-600 text-white rounded-xl text-sm font-medium hover:bg-violet-700 transition disabled:opacity-60 shadow-sm ${BRAND_RING}`}>
                        {saving ? "Menyimpan..." : "Simpan Modal Awal"}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ── Modal Awal Banner ─────────────────────────────────────────────────────────
function ModalAwalBanner({ entry, onSet, isWindowActive }: { entry: Entry | null; onSet: () => void; isWindowActive: boolean }) {
    if (entry) return (
        <div className="border-t border-violet-100 bg-gradient-to-r from-violet-50 to-purple-50 overflow-hidden">
            <div className="h-0.5 bg-gradient-to-r from-violet-400 to-purple-500" />
            <div className="px-4 sm:px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-violet-100 border border-violet-200 flex items-center justify-center shrink-0 text-xl"><Wallet size={20} className="text-violet-600" /></div>
                    <div>
                        <p className="text-[10px] font-bold text-violet-400 uppercase tracking-widest mb-0.5">Modal Awal Cashflow</p>
                        <p className="text-xl font-black tabular-nums text-violet-800">{fmtRupiah(entry.nominal)}</p>
                        <p className="text-[11px] text-violet-500 mt-0.5">
                            Diisi oleh <span className="font-semibold text-violet-700">{entry.created_by_user?.name ?? entry.nama}</span>
                            {entry.tanggal ? ` · ${fmtTanggal(entry.tanggal)}` : ""}
                        </p>
                    </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-100 text-violet-700 text-[11px] font-bold border border-violet-200 shrink-0"><Lock size={12} /> Terkunci</span>
            </div>
        </div>
    );
    if (!isWindowActive) return (
        <div className="border-t border-amber-200 bg-amber-50 px-4 sm:px-5 py-3 flex items-start gap-2.5">
            <IconInfo />
            <p className="text-xs text-amber-700"><span className="font-bold">Modal awal belum diatur.</span> Periode input sudah berakhir. Saldo tidak termasuk modal awal.</p>
        </div>
    );
    return (
        <div className="border-t border-gray-100">
            <div className="h-0.5 bg-gradient-to-r from-violet-400 to-violet-600" />
            <div className="px-4 sm:px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-violet-50 border border-violet-100 flex items-center justify-center shrink-0 text-xl mt-0.5"><Wallet size={20} className="text-violet-600" /></div>
                    <div>
                        <p className="text-sm font-bold text-gray-900">Modal Awal Cashflow</p>
                        <p className="text-xs text-gray-500 mt-0.5">Uang yang sudah ada sebelum cashflow dimulai. <span className="font-semibold text-amber-600">Hanya bisa diisi sekali.</span></p>
                        <p className="text-[10px] text-gray-400 mt-1 flex items-center gap-1"><IconClock /> Batas waktu: <span className="font-semibold text-gray-600 ml-0.5">09 Jul 2026</span></p>
                    </div>
                </div>
                <button onClick={onSet} className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-violet-600 hover:bg-violet-700 transition shadow-sm active:scale-95 shrink-0 ${BRAND_RING}`}>
                    <IconPlus /> Atur Sekarang
                </button>
            </div>
        </div>
    );
}

// ── Audit Access Modal ────────────────────────────────────────────────────────
type AuditAccessRow = {
    user_id: string;
    name: string;
    role: string;
    roles: string[];
    role_grants_access: boolean;
    is_active: boolean;
};

function AuditAccessModal({ onClose }: { onClose: () => void }) {
    const [loading, setLoading] = useState(true);
    const [rows, setRows] = useState<AuditAccessRow[]>([]);
    const [changed, setChanged] = useState<Record<string, boolean>>({});
    const [search, setSearch] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [savedOk, setSavedOk] = useState(false);

    const load = useCallback(async () => {
        setLoading(true); setError("");
        try {
            const res = await fetch("/api/cashflow/audit-access", { cache: "no-store" });
            const json = await res.json();
            if (json.success) setRows(json.data ?? []);
            else setError(json.message || "Gagal memuat daftar akun");
        } catch { setError("Terjadi kesalahan koneksi"); }
        finally { setLoading(false); }
    }, []);

    useEffect(() => { load(); }, [load]);

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    const toggle = (userId: string, current: boolean) => {
        setSavedOk(false);
        setChanged((prev) => ({ ...prev, [userId]: !current }));
    };

    const effectiveState = (row: AuditAccessRow) => changed[row.user_id] ?? row.is_active;

    const filteredRows = rows.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
    const hasChanges = Object.keys(changed).length > 0;

    const submit = async () => {
        if (!hasChanges) return;
        setSaving(true); setError(""); setSavedOk(false);
        try {
            const items = Object.entries(changed).map(([user_id, is_active]) => ({ user_id, is_active }));
            const res = await fetch("/api/cashflow/audit-access", {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ items }),
            });
            const json = await res.json();
            if (!json.success) return setError(json.message || "Gagal menyimpan");
            setChanged({});
            setSavedOk(true);
            await load();
        } catch { setError("Terjadi kesalahan koneksi"); }
        finally { setSaving(false); }
    };

    const inputCls = `w-full h-11 border border-gray-200 rounded-xl px-3.5 text-sm bg-white hover:border-gray-300 focus:outline-none ${BRAND_FOCUS} transition-all`;

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-gray-100">
                <div className={`h-1 ${BRAND_GRADIENT}`} />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-violet-50 flex items-center justify-center text-base"><Shield size={17} className="text-violet-700" /></div>
                        <div>
                            <p className="text-sm font-bold text-gray-900">Manajemen Akses Audit Uang Keluar</p>
                            <p className="text-[11px] text-gray-400">Pilih akun yang diizinkan mengaudit entry Uang Keluar</p>
                        </div>
                    </div>
                    <button onClick={onClose} className={`w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition ${BRAND_RING}`}><IconX /></button>
                </div>
                <div className="p-5 space-y-3">
                    <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-[11px] text-amber-700">
                        Semua akun bisa diatur di sini, <b>termasuk Admin/Accounting</b>. Badge "Default: Role" hanya penanda default awal — centang/hilangkan tetap berlaku sebagai keputusan final untuk akun tersebut.
                    </div>
                    <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400"><IconSearch /></div>
                        <input
                            type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari nama akun…" className={`${inputCls} pl-9`}
                        />
                    </div>
                    <div className="border border-gray-100 rounded-xl max-h-80 overflow-y-auto divide-y divide-gray-50">
                        {loading ? (
                            <div className="p-6 text-center text-sm text-gray-400">Memuat…</div>
                        ) : filteredRows.length === 0 ? (
                            <div className="p-6 text-center text-sm text-gray-400">Tidak ada akun ditemukan</div>
                        ) : (
                            filteredRows.map((row) => {
                                const checked = effectiveState(row);
                                const overridden = changed[row.user_id] !== undefined && changed[row.user_id] !== row.role_grants_access;
                                return (
                                    <label
                                        key={row.user_id}
                                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-gray-50 transition-colors"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-gray-800 truncate">{row.name}</p>
                                            <p className="text-[10px] text-gray-400">{humanizeRoleKey(row.role)}</p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            {row.role_grants_access && (
                                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-600 border border-emerald-100" title="Role akun ini secara default diizinkan mengaudit — tapi tetap bisa dinonaktifkan di sini">
                                                    Default: Role
                                                </span>
                                            )}
                                            {overridden && (
                                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-600 border border-amber-100">Override</span>
                                            )}
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggle(row.user_id, checked)}
                                                className="w-4 h-4 accent-violet-600"
                                            />
                                        </div>
                                    </label>
                                );
                            })
                        )}
                    </div>
                    {error && <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">{error}</div>}
                    {savedOk && !hasChanges && <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs text-emerald-700">Perubahan tersimpan.</div>}
                </div>
                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50/60">
                    <button onClick={onClose} className={`flex-1 h-10 bg-white border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition ${BRAND_RING}`}>Tutup</button>
                    <button onClick={submit} disabled={saving || !hasChanges} className={`flex-1 h-10 ${BRAND_GRADIENT} ${BRAND_GRADIENT_HOVER} text-white rounded-xl text-sm font-medium transition disabled:opacity-60 shadow-sm ${BRAND_RING}`}>
                        {saving ? "Menyimpan..." : "Simpan Perubahan"}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ── Filter Panel ──────────────────────────────────────────────────────────────
// ⬅️ UPDATE: terima customCategories supaya dropdown filter kategori juga include custom.
function FilterPanel({ filter, onChange, onReset, direction, nameOptions, customCategories = [] }: {
    filter: CashflowFilter; onChange: (f: CashflowFilter) => void; onReset: () => void; direction: "IN" | "OUT"; nameOptions: string[]; customCategories?: CustomCashflowCategory[];
}) {
    const catOptions = getCategoryOptions(direction, customCategories); // ⬅️ UPDATE: pass customCategories supaya list filter sinkron dgn form input
    const count = activeFilterCount(filter);
    const selectCls = `h-10 border border-gray-200 rounded-xl px-2.5 text-sm bg-white hover:border-gray-300 focus:outline-none ${BRAND_FOCUS} transition-all`;
    const dateCls = `h-10 border border-gray-200 rounded-xl px-2.5 text-sm bg-white hover:border-gray-300 focus:outline-none ${BRAND_FOCUS} transition-all`;

    return (
        <div className={`${CARD_BASE} overflow-hidden`}>
            <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-gray-50/60 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <IconFilter />
                    <span className="text-sm font-bold text-gray-800">Filter</span>
                    {count > 0 && <span className={`ml-1 inline-flex items-center justify-center w-5 h-5 rounded-full ${BRAND_GRADIENT} text-white text-[10px] font-bold`}>{count}</span>}
                </div>
                {isFilterActive(filter) && (
                    <button onClick={onReset} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-400 hover:text-red-500 transition"><IconX /> Reset</button>
                )}
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
                <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Kategori</label>
                    <select value={filter.category} onChange={(e) => onChange({ ...filter, category: e.target.value })} className={`${selectCls} w-full`}>
                        <option value="ALL">Semua Kategori</option>
                        {catOptions.map((o) => <option key={o.key} value={o.key}>{formatCategoryOptionLabel(o)}</option>)}
                    </select>
                </div>
                <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Audit</label>
                    <select value={filter.audit} onChange={(e) => onChange({ ...filter, audit: e.target.value as AuditFilter })} className={`${selectCls} w-full`}>
                        <option value="ALL">Semua Status</option>
                        <option value="AUDITED">Sudah Audit</option>
                        <option value="NOT_AUDITED">Belum Audit</option>
                    </select>
                </div>
                <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Sumber</label>
                    <select value={filter.source} onChange={(e) => onChange({ ...filter, source: e.target.value as SourceFilter })} className={`${selectCls} w-full`}>
                        <option value="ALL">Semua Sumber</option>
                        <option value="MANUAL">Manual</option>
                        <option value="PENGAJUAN_DANA">Pengajuan Dana</option>
                        <option value="AUTO">Otomatis</option>
                    </select>
                </div>
                <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Nama</label>
                    <select value={filter.nama} onChange={(e) => onChange({ ...filter, nama: e.target.value })} className={`${selectCls} w-full`}>
                        <option value="ALL">Semua Nama</option>
                        {nameOptions.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                </div>
                {direction === "IN" && (
                    <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Status</label>
                        <select
                            value={filter.status}
                            onChange={(e) => onChange({ ...filter, status: e.target.value as StatusFilter })}
                            className={`${selectCls} w-full`}
                        >
                            <option value="ACTIVE">Aktif (tanpa Batal)</option>
                            <option value="ALL">Semua (termasuk Batal)</option>
                            <option value="VOIDED">Dibatalkan saja</option>
                        </select>
                    </div>
                )}
                {direction === "IN" && (
                    <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Metode Pembayaran</label>
                        <select
                            value={filter.incomeMethod}
                            onChange={(e) => onChange({ ...filter, incomeMethod: e.target.value as IncomeMethodFilter })}
                            className={`${selectCls} w-full`}
                        >
                            <option value="ALL">Semua Metode</option>
                            <option value="TUNAI">Tunai</option>
                            <option value="TRANSFER">Transfer</option>
                            <option value="TUNAI_TRANSFER">Tunai+Transfer</option>
                        </select>
                    </div>
                )}
                {direction === "OUT" && (
                    <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Metode Bayar</label>
                        <select
                            value={filter.paymentMethod}
                            onChange={(e) => onChange({ ...filter, paymentMethod: e.target.value as PaymentMethodFilter })}
                            className={`${selectCls} w-full`}
                        >
                            <option value="ALL">Semua Metode</option>
                            <option value="CASH">Cash</option>
                            <option value="SALDO">Saldo</option>
                        </select>
                    </div>
                )}
            </div>

            <div className="px-4 pb-4 pt-3 -mt-1 border-t border-gray-50">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Rentang Tanggal</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                    <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Dari Tanggal</label>
                        <input type="date" value={filter.dateFrom} onChange={(e) => onChange({ ...filter, dateFrom: e.target.value })} className={`${dateCls} w-full`} />
                    </div>
                    <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block">Sampai Tanggal</label>
                        <input type="date" value={filter.dateTo} onChange={(e) => onChange({ ...filter, dateTo: e.target.value })} className={`${dateCls} w-full`} />
                    </div>
                    <div className="col-span-2 sm:col-span-2 lg:col-span-3 flex items-end gap-1.5 flex-wrap pb-0.5">
                        {([
                            ["Hari Ini", () => { const t = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }); onChange({ ...filter, dateFrom: t, dateTo: t }); }],
                            ["Minggu Ini", () => { const now = new Date(); const d = now.getDay(); const s = new Date(now); s.setDate(now.getDate() - (d === 0 ? 6 : d - 1)); onChange({ ...filter, dateFrom: s.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }), dateTo: now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }) }); }],
                            ["Bulan Ini", () => { const now = new Date(); const y = now.getFullYear(); const m = String(now.getMonth() + 1).padStart(2, "0"); onChange({ ...filter, dateFrom: `${y}-${m}-01`, dateTo: now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }) }); }],
                            ["Semua", () => { onChange({ ...filter, dateFrom: "", dateTo: "" }); }],
                        ] as [string, () => void][]).map(([label, fn]) => (
                            <button key={label} onClick={fn} className="px-3 py-1.5 rounded-full text-[11px] font-semibold border border-gray-200 text-gray-500 bg-white hover:bg-violet-50 hover:border-violet-200 hover:text-violet-700 active:scale-95 transition-all">{label}</button>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

// ── Kompresi foto sebelum upload ────────────────────────────────────────────
// Foto langsung dari kamera HP modern sering 5–15MB. Vercel Functions punya
// batas ukuran request body ~4.5MB di level platform (di luar kendali kode
// kita, terpisah dari MAX_SIZE_BYTES 8MB di upload/route.ts). Kalau melebihi,
// request ditolak Vercel SEBELUM sampai ke handler kita, responsnya bukan
// JSON, dan itu muncul di UI sebagai "Terjadi kesalahan koneksi" — padahal
// bukan soal internet. Jadi foto dikecilkan dulu di browser sebelum upload.
async function compressImageFile(file: File, maxDimension = 1600, quality = 0.75): Promise<File> {
    try {
        const bitmap = await createImageBitmap(file);
        let { width, height } = bitmap;
        if (width > maxDimension || height > maxDimension) {
            const scale = maxDimension / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file; // fallback: browser tidak dukung canvas 2d context
        ctx.drawImage(bitmap, 0, 0, width, height);
        const blob: Blob | null = await new Promise((resolve) =>
            canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
        );
        if (!blob) return file; // fallback: kompres gagal, upload file asli
        const newName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        return new File([blob], newName || "photo.jpg", { type: "image/jpeg" });
    } catch {
        return file; // fallback: device tidak dukung createImageBitmap
    }
}

// ── Photo Picker ──────────────────────────────────────────────────────────────
function PhotoPicker({ value, onChange }: { value: File | null; onChange: (f: File | null) => void }) {
    const fileRef = useRef<HTMLInputElement>(null);
    const cameraRef = useRef<HTMLInputElement>(null);
    const [preview, setPreview] = useState<string | null>(null);

    const handleFile = (f: File | null) => { onChange(f); setPreview(f ? URL.createObjectURL(f) : null); };
    const remove = () => {
        handleFile(null);
        if (fileRef.current) fileRef.current.value = "";
        if (cameraRef.current) cameraRef.current.value = "";
    };

    return (
        <div>
            <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Foto Bukti <span className="text-gray-400 font-normal">(opsional)</span></label>
            {preview ? (
                <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
                    <img src={preview} alt="Preview" className="w-full max-h-48 object-cover" />
                    <button type="button" onClick={remove} className="absolute top-2 right-2 w-7 h-7 rounded-full bg-red-500 text-white flex items-center justify-center shadow-md hover:bg-red-600 transition"><IconX /></button>
                    <div className="px-3 py-1.5 bg-white/90 border-t border-gray-100"><p className="text-[10px] text-gray-500 truncate">{value?.name}</p></div>
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-2">
                    {[{ ref: cameraRef, icon: <Camera size={24} />, label: "Kamera" }, { ref: fileRef, icon: <ImageIcon size={24} />, label: "Galeri" }].map(({ ref, icon, label }) => (
                        <button key={label} type="button" onClick={() => (ref as React.RefObject<HTMLInputElement>).current?.click()} className="flex flex-col items-center justify-center gap-1.5 h-20 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 text-gray-400 hover:border-violet-300 hover:bg-violet-50/40 hover:text-violet-500 transition-all">
                            <span className="text-2xl">{icon}</span>
                            <span className="text-[11px] font-semibold">{label}</span>
                        </button>
                    ))}
                </div>
            )}
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(ev) => handleFile(ev.target.files?.[0] ?? null)} />
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(ev) => handleFile(ev.target.files?.[0] ?? null)} />
        </div>
    );
}

// ── Detail Row ────────────────────────────────────────────────────────────────
function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-3 py-2.5 border-b border-gray-50 last:border-0">
            <span className="text-xs font-semibold text-gray-400 shrink-0">{label}</span>
            <div className="text-right text-sm text-gray-800 font-medium min-w-0 break-words">{children}</div>
        </div>
    );
}

// ⬅️ BARU: teks kecil Kelompok · Pos di bawah badge kategori (uang keluar kategori biaya saja).
function PosInline({ entry }: { entry: Entry }) {
    if (!needsPos(entry.direction, entry.category)) return null;
    const label = posLabel(entry.kelompok_pengeluaran, entry.pos_pengeluaran);
    return label
        ? <p className="text-[9px] font-semibold text-indigo-600 mt-0.5 truncate max-w-[190px]" title={label}>{label}</p>
        : <p className="text-[9px] font-semibold text-amber-600 mt-0.5">Pos belum diisi</p>;
}

// ── Detail Modal ──────────────────────────────────────────────────────────────
// ⬅️ UPDATE: terima customCategories supaya CategoryBadge di detail bisa resolve label custom.
function DetailModal({ entry, onClose, onDelete, onEdit, customCategories = [] }: {
    entry: Entry; onClose: () => void; onDelete: (e: Entry) => void; onEdit: (e: Entry) => void; customCategories?: CustomCashflowCategory[];
}) {
    const [zoom, setZoom] = useState(false);

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") { if (zoom) setZoom(false); else onClose(); } };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose, zoom]);

    const isOut = entry.direction === "OUT";
    const gradient = isOut ? "from-red-400 to-rose-500" : "from-emerald-400 to-green-500";
    const nominalColor = isOut ? "text-red-600" : "text-emerald-600";
    const pengisi = entry.created_by_user?.name ?? entry.nama;

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-gray-100">
                <div className={`h-1 bg-gradient-to-r ${gradient}`} />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-base ${isOut ? "bg-red-50" : "bg-emerald-50"}`}>{isOut ? <Banknote size={17} className="text-red-600" /> : <Wallet size={17} className="text-emerald-600" />}</div>
                        <div>
                            <p className="text-sm font-bold text-gray-900">Detail {isOut ? "Uang Keluar" : "Uang Masuk"}</p>
                            <p className="text-[11px] text-gray-400">{fmtTanggal(entry.tanggal)}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className={`w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition ${BRAND_RING}`}><IconX /></button>
                </div>
                <div className="p-5 space-y-1 max-h-[75vh] overflow-y-auto">
                    <div className="text-center py-3 mb-1">
                        <p className={`text-3xl font-black tabular-nums ${nominalColor}`}>{isOut ? "−" : "+"}{fmtRupiah(entry.nominal)}</p>
                    </div>
                    <DetailRow label="Kategori">
                        <CategoryBadge direction={entry.direction} category={entry.category} tone="plain" customCategories={customCategories} />
                    </DetailRow>
                    {needsPos(entry.direction, entry.category) && (
                        <DetailRow label="Kelompok / Pos">
                            {posLabel(entry.kelompok_pengeluaran, entry.pos_pengeluaran) ?? <span className="text-amber-600 text-xs font-semibold">Belum diisi</span>}
                            {entry.pos_diisi_oleh === "MIRA" && <p className="text-[10px] text-gray-400 font-normal">diisi Mira</p>}
                        </DetailRow>
                    )}
                    {(entry.source_type === "MANUAL" || entry.source_type === "PENGAJUAN_DANA") && (
                        <>
                            <DetailRow label="Metode">
                                {entry.payment_method === "SALDO"
                                    ? <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-100"><Landmark size={12} /> Saldo</span>
                                    : <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-green-50 text-green-700 border border-green-100"><Banknote size={12} /> {cashSourceLabel(entry.payment_method, entry.cash_location ?? null)}</span>}
                            </DetailRow>
                            <DetailRow label="Cabang">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-50 text-slate-700 border border-slate-200">📍 {entry.branch === "JOGJA" ? "Cabang Jogja" : "Cabang Utama"}</span>
                            </DetailRow>
                        </>
                    )}
                    {entry.source_type === "PENGAJUAN_DANA" && (
                        <DetailRow label="Sumber">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                                <Landmark size={12} /> Pengajuan Dana Perdivisi
                            </span>
                        </DetailRow>
                    )}
                    <DetailRow label="Diinput oleh">
                        <span className="inline-flex items-center gap-1.5"><NameAvatar name={pengisi} size={18} /> {pengisi}</span>
                    </DetailRow>
                    <DetailRow label="Status Audit">
                        {entry.is_audited
                            ? <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"><IconCheck /> Sudah Audit</span>
                            : <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200"><IconClock /> Belum Audit</span>}
                    </DetailRow>
                    {entry.is_audited && entry.audited_by_user?.name && (
                        <DetailRow label="Diaudit oleh"><span className="text-emerald-600 font-semibold inline-flex items-center gap-1"><Check size={14} /> {entry.audited_by_user.name}</span></DetailRow>
                    )}
                    {entry.is_audited && entry.audited_at && (
                        <DetailRow label="Waktu Audit">{fmtWaktuAudit(entry.audited_at)}</DetailRow>
                    )}
                    {entry.is_voided && entry.is_audited && (
                        <div className="mt-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-[11px] text-red-700 flex items-start gap-1.5">
                            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                            <span>Entry ini sudah diaudit, tapi transaksi sumbernya kini <b>dibatalkan</b>. Perlu ditinjau ulang.</span>
                        </div>
                    )}
                    <div className="pt-3">
                        <p className="text-xs font-semibold text-gray-400 mb-1.5">Keterangan</p>
                        <div className="text-sm text-gray-700 whitespace-pre-wrap break-words bg-gray-50 border border-gray-100 rounded-xl px-3.5 py-3 min-h-[44px] leading-relaxed">
                            {entry.keterangan?.trim() || <span className="text-gray-300 italic">Tidak ada keterangan</span>}
                        </div>
                    </div>
                    {entry.photo_url && (
                        <div className="pt-3">
                            <p className="text-xs font-semibold text-gray-400 mb-1.5">Foto Bukti</p>
                            <button type="button" onClick={() => setZoom(true)} className="block w-full rounded-xl overflow-hidden border border-gray-200 bg-gray-50 group" title="Ketuk untuk perbesar">
                                <img src={entry.photo_url} alt="Bukti" className="w-full max-h-72 object-contain bg-gray-900/5 group-hover:opacity-90 transition" />
                            </button>
                            <p className="text-[10px] text-gray-400 mt-1 text-center">Ketuk gambar untuk memperbesar</p>
                        </div>
                    )}
                </div>
                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50/60">
                    {(entry.source_type === "MANUAL" || entry.source_type === "PENGAJUAN_DANA") && (
                        <button onClick={() => { onClose(); onEdit(entry); }} className={`inline-flex items-center gap-1.5 h-10 px-4 bg-white border text-sm font-medium transition ${entry.direction === "OUT" ? "border-amber-200 text-amber-700 hover:bg-amber-50" : "border-emerald-200 text-emerald-600 hover:bg-emerald-50"} rounded-xl ${BRAND_RING}`}>
                            <IconEdit /> Edit
                        </button>
                    )}
                    {entry.source_type === "MANUAL" && entry.direction === "IN" && (
                        <button onClick={() => { onClose(); onDelete(entry); }} className={`inline-flex items-center gap-1.5 h-10 px-4 bg-white border border-red-200 text-red-600 rounded-xl text-sm font-medium hover:bg-red-50 transition ${BRAND_RING}`}>
                            <IconTrash /> Hapus
                        </button>
                    )}
                    <button onClick={onClose} className={`flex-1 h-10 ${BRAND_GRADIENT} ${BRAND_GRADIENT_HOVER} text-white rounded-xl text-sm font-medium transition ${BRAND_RING}`}>Tutup</button>
                </div>
            </div>
            {zoom && entry.photo_url && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4" onClick={() => setZoom(false)}>
                    <img src={entry.photo_url} alt="Bukti" className="max-w-full max-h-full object-contain" />
                    <button onClick={() => setZoom(false)} className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20 transition"><IconX /></button>
                </div>
            )}
        </div>
    );
}

// ── Expense Modal ─────────────────────────────────────────────────────────────
// ⬅️ UPDATE: terima customCategories supaya dropdown CategorySelect bisa nampilkan
// kategori custom yang user buat lewat "Kelola Kategori".
function ExpenseModal({ onClose, onSaved, customCategories = [] }: { onClose: () => void; onSaved: () => void; customCategories?: CustomCashflowCategory[] }) {
    type ExpenseItem = { category: string; nominal: string };
    const [posVal, setPosVal] = useState<PosValue>(EMPTY_POS); // ⬅️ BARU: Kelompok + Pos (satu untuk semua baris)
    const [items, setItems] = useState<ExpenseItem[]>([{ category: "", nominal: "" }]); // ⬅️ default KOSONG (poin 5)
    const addItem = () => setItems((prev) => [...prev, { category: "", nominal: "" }]);
    const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));
    const updateItem = (idx: number, patch: Partial<ExpenseItem>) =>
        setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    const [targetUserId, setTargetUserId] = useState(""); // ⬅️ BARU: karyawan pemilik Kasbon/Cicilan
    const [keterangan, setKeterangan] = useState("");
    const [tanggal, setTanggal] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }));
    const [bpf, setBpf] = useState<BranchPaymentValue>({ branch: "UTAMA", paymentMethod: "CASH", cashLocation: "UTAMA" });
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const [uploadProgress, setUploadProgress] = useState<"idle" | "uploading" | "done">("idle");
    const [error, setError] = useState("");

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    // Entry BARU tetap wajib > 0 (buat entry senilai 0 tidak ada gunanya)
    const submit = async () => {
        if (items.some((it) => !it.category)) return setError("Pilih kategori dulu untuk setiap baris"); // ⬅️ validasi kategori (poin 5)
        if (items.some((it) => !it.nominal || Number(it.nominal) <= 0)) return setError("Nominal setiap kategori harus lebih dari 0");
        if (items.some((it) => isKasbonCicilanCategory(it.category)) && !targetUserId) return setError("Pilih karyawan dulu untuk Kasbon/Cicilan");
        if (items.some((it) => needsPos("OUT", it.category)) && (!posVal.kelompok || !posVal.pos)) return setError("Pilih Kelompok & Pos pengeluaran dulu"); // ⬅️ BARU
        setSaving(true); setError("");
        try {
            let photoUrl: string | null = null;
            if (photoFile) {
                setUploadProgress("uploading");
                const compressedPhoto = await compressImageFile(photoFile); // ⬅️ BARU: kecilkan dulu sebelum upload
                const fd = new FormData();
                fd.append("file", compressedPhoto);
                const upRes = await fetch("/api/cashflow/upload", { method: "POST", body: fd });
                const upJson = await upRes.json();
                if (!upJson.success) { setError(upJson.message || "Gagal upload foto"); setSaving(false); setUploadProgress("idle"); return; }
                photoUrl = upJson.url;
                setUploadProgress("done");
            }
            // ⬅️ BARU: kirim satu request per baris Kategori+Nominal — tiap baris jadi
            // entry cashflow_entries terpisah, semuanya pakai tanggal/keterangan/metode/foto yang sama.
            for (const it of items) {
                const res = await fetch("/api/cashflow", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ direction: "OUT", category: it.category, nominal: Number(it.nominal), keterangan: keterangan.trim() || null, tanggal, payment_method: bpf.paymentMethod, cash_location: bpf.cashLocation, photo_url: photoUrl, target_user_id: isKasbonCicilanCategory(it.category) ? targetUserId : null, branch: bpf.branch, kelompok_pengeluaran: needsPos("OUT", it.category) ? posVal.kelompok : null, pos_pengeluaran: needsPos("OUT", it.category) ? posVal.pos : null }),
                });
                const json = await res.json();
                if (!json.success) return setError(json.message || "Gagal menyimpan");
            }
            onSaved(); onClose();
        } catch { setError("Terjadi kesalahan koneksi"); }
        finally { setSaving(false); setUploadProgress("idle"); }
    };

    const inputCls = "w-full h-11 border border-gray-200 rounded-xl px-3.5 text-sm bg-white hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-red-400/30 focus:border-red-400 transition-all";
    const savingLabel = uploadProgress === "uploading" ? "Mengupload foto..." : saving ? "Menyimpan..." : "Simpan Pengeluaran";

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-gray-100">
                <div className="h-1 bg-gradient-to-r from-red-400 to-rose-500" />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-red-50 text-red-600 flex items-center justify-center text-base"><Banknote size={17} /></div>
                        <div>
                            <p className="text-sm font-bold text-gray-900">Tambah Uang Keluar</p>
                            <p className="text-[11px] text-gray-400">Nama pengisi tercatat otomatis</p>
                        </div>
                    </div>
                    <button onClick={onClose} className={`w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition ${BRAND_RING}`}><IconX /></button>
                </div>
                <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
                    <BranchPaymentFields value={bpf} onChange={setBpf} required idPrefix="exp" />
                    <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-gray-600">Kategori &amp; Nominal</label>
                            <button type="button" onClick={addItem} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 hover:bg-red-100 active:scale-95 transition">
                                <IconPlus /> Tambah Kategori
                            </button>
                        </div>
                        <div className="space-y-2">
                            {items.map((it, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                    <span className="w-5 h-5 shrink-0 flex items-center justify-center rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-400">{idx + 1}</span>
                                    <CategorySelect direction="OUT" value={it.category} onChange={(cat) => updateItem(idx, { category: cat })} required className={`${inputCls} bg-white flex-1 min-w-0`} customCategories={customCategories} />
                                    <input type="number" min={0} value={it.nominal} onChange={(e) => updateItem(idx, { nominal: e.target.value })} onWheel={(e) => e.currentTarget.blur()} placeholder="0" className={`${inputCls.replace("w-full", "")} bg-white w-28 sm:w-32 shrink-0 font-mono text-right [-moz-appearance:textfield] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`} autoFocus={idx === 0} />
                                    <button type="button" onClick={() => removeItem(idx)} disabled={items.length === 1} className="shrink-0 w-8 h-8 rounded-lg text-gray-300 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition disabled:opacity-0 disabled:pointer-events-none">
                                        <IconX />
                                    </button>
                                </div>
                            ))}
                        </div>
                        {items.some((it) => it.nominal && Number(it.nominal) > 0) && (
                            <div className="flex items-center justify-between pt-2.5 border-t border-gray-200">
                                <span className="text-[11px] font-semibold text-gray-500">Total{items.length > 1 ? ` (${items.length} kategori)` : ""}</span>
                                <span className="text-sm font-black text-red-600 font-mono tabular-nums">{fmtRupiah(items.reduce((s, it) => s + (Number(it.nominal) || 0), 0))}</span>
                            </div>
                        )}
                    </div>
                    {items.some((it) => isKasbonCicilanCategory(it.category)) && (
                        <TargetUserSelect value={targetUserId} onChange={setTargetUserId} selectClassName={inputCls} />
                    )}
                    {/* ⬅️ BARU: Kelompok + Pos — muncul kalau ada baris kategori biaya (bukan kasbon/hutang/dll) */}
                    {items.some((it) => needsPos("OUT", it.category)) && (
                        <PosPengeluaranSelect value={posVal} onChange={setPosVal} required idPrefix="exp" selectClassName={inputCls} labelClassName="text-xs font-semibold text-gray-600 mb-1.5 block" />
                    )}
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Tanggal</label>
                        <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Keterangan</label>
                        <textarea value={keterangan} onChange={(e) => setKeterangan(e.target.value)} rows={2} placeholder="Catatan tambahan..." className={`${inputCls.replace("h-11", "")} py-2.5 resize-none`} />
                    </div>
                    <PhotoPicker value={photoFile} onChange={setPhotoFile} />
                    {error && <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">{error}</div>}
                </div>
                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50/60">
                    <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition disabled:opacity-50 ${BRAND_RING}`}>Batal</button>
                    <button onClick={submit} disabled={saving} className={`flex-1 h-10 bg-red-600 text-white rounded-xl text-sm font-medium hover:bg-red-700 transition disabled:opacity-60 shadow-sm ${BRAND_RING}`}>{savingLabel}</button>
                </div>
            </div>
        </div>
    );
}

// ── Edit Entry Modal ──────────────────────────────────────────────────────────
// ⬅️ UPDATE: terima customCategories supaya dropdown CategorySelect bisa nampilkan
// kategori custom & fallback label kategori diarsip tetap kebaca.
function EditEntryModal({ entry, onClose, onSaved, customCategories = [] }: { entry: Entry; onClose: () => void; onSaved: () => void; customCategories?: CustomCashflowCategory[] }) {
    const isOut = entry.direction === "OUT";
    const isPengajuanDana = entry.source_type === "PENGAJUAN_DANA";
    const [category, setCategory] = useState(entry.category); // ⬅️ tetap tampilkan kategori lama (poin 5)
    const [nominal, setNominal] = useState(String(entry.nominal ?? ""));
    const [targetUserId, setTargetUserId] = useState(entry.target_user_id ?? ""); // ⬅️ BARU: prefill karyawan dari entry yang diedit
    // ⬅️ BARU: Kelompok + Pos (uang keluar) — prefill dari entry yang diedit.
    const [posVal, setPosVal] = useState<PosValue>(() => {
        const k = entry.kelompok_pengeluaran;
        return isKelompok(k) && isPosOf(k, entry.pos_pengeluaran) ? { kelompok: k, pos: entry.pos_pengeluaran } : EMPTY_POS;
    });
    const [keterangan, setKeterangan] = useState(entry.keterangan ?? "");
    const [tanggal, setTanggal] = useState(entry.tanggal);
    const [bpf, setBpf] = useState<BranchPaymentValue>({
        branch: entry.branch ?? "UTAMA",
        paymentMethod: entry.payment_method ?? "CASH",
        cashLocation: entry.cash_location ?? (entry.payment_method === "SALDO" ? null : "UTAMA"),
    });
    const { branch, paymentMethod, cashLocation } = bpf;
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [currentPhotoUrl, setCurrentPhotoUrl] = useState<string | null>(entry.photo_url);
    // ⬅️ BARU: baris kategori tambahan — tiap baris disimpan sebagai entry BARU (baris ke-1 = entry yang diedit)
    type ExtraItem = { category: string; nominal: string };
    const [extraItems, setExtraItems] = useState<ExtraItem[]>([]);
    const addExtra = () => setExtraItems((prev) => [...prev, { category: "", nominal: "" }]); // ⬅️ baris tambahan default KOSONG (poin 5)
    const removeExtra = (idx: number) => setExtraItems((prev) => prev.filter((_, i) => i !== idx));
    const updateExtra = (idx: number, patch: Partial<ExtraItem>) =>
        setExtraItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    // ⬅️ BARU: Kelompok + Pos wajib kalau uang keluar & ada baris kategori biaya.
    const perluPos = isOut && (needsPos("OUT", category) || extraItems.some((it) => needsPos("OUT", it.category)));
    const [saving, setSaving] = useState(false);
    const [uploadProgress, setUploadProgress] = useState<"idle" | "uploading" | "done">("idle");
    const [error, setError] = useState("");

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    //  FIX: nominal 0 DIIZINKAN saat edit (koreksi entry salah input).
    //    Ditolak hanya jika kosong, non-numerik, atau negatif.
    const submit = async () => {
        if (entry.is_audited) {
            return setError("Entry yang sudah diaudit tidak bisa diedit. Batalkan status audit terlebih dahulu.");
        }

        const parsed = Number(nominal);
        if (nominal.trim() === "" || !Number.isFinite(parsed) || parsed < 0)
            return setError("Nominal tidak valid (tidak boleh kosong atau negatif)");
        if (!category) return setError("Pilih kategori dulu"); // ⬅️ validasi kategori utama (poin 5)
        if (extraItems.some((it) => !it.category)) return setError("Pilih kategori dulu untuk setiap baris tambahan"); // ⬅️
        if (extraItems.some((it) => !it.nominal || !Number.isFinite(Number(it.nominal)) || Number(it.nominal) <= 0))
            return setError("Nominal setiap kategori tambahan harus lebih dari 0");
        // ⬅️ BARU: Kasbon/Cicilan wajib menunjuk karyawan (baris utama atau salah satu baris tambahan)
        const needsTarget = isKasbonCicilanCategory(category) || extraItems.some((it) => isKasbonCicilanCategory(it.category));
        if (needsTarget && !targetUserId)
            return setError("Pilih karyawan dulu untuk Kasbon/Cicilan");
        if (perluPos && (!posVal.kelompok || !posVal.pos))
            return setError("Pilih Kelompok & Pos pengeluaran dulu"); // ⬅️ BARU

        setSaving(true);
        setError("");
        let savedExtra = 0; // ⬅️ BARU: jumlah baris tambahan yang sudah tersimpan (supaya retry tidak dobel)
        const dropSavedExtra = () => {
            if (savedExtra === 0) return;
            const n = savedExtra;
            setExtraItems((prev) => prev.slice(n));
            onSaved();
        };
        try {
            let finalPhotoUrl = currentPhotoUrl;
            if (photoFile) {
                setUploadProgress("uploading");
                const compressedPhoto = await compressImageFile(photoFile);
                const fd = new FormData();
                fd.append("file", compressedPhoto);
                const upRes = await fetch("/api/cashflow/upload", { method: "POST", body: fd });
                const upJson = await upRes.json();
                if (!upJson.success) {
                    setError(upJson.message || "Gagal upload foto");
                    setSaving(false);
                    setUploadProgress("idle");
                    return;
                }
                finalPhotoUrl = upJson.url;
                setPhotoFile(null); setCurrentPhotoUrl(upJson.url); // ⬅️ BARU: hindari upload ulang saat retry
                setUploadProgress("done");
            }

            const body: any = {
                category,
                nominal: parsed,
                keterangan: keterangan.trim() || null,
                tanggal,
                payment_method: paymentMethod,
                cash_location: cashLocation,
                branch,
                photo_url: finalPhotoUrl,
                // ⬅️ BARU: ikut update karyawan. Kalau kategori bukan Kasbon/Cicilan, server mengosongkannya.
                target_user_id: isKasbonCicilanCategory(category) ? targetUserId : null,
                // ⬅️ BARU: kelompok/pos — uang keluar saja; kategori bukan biaya → server mengosongkan.
                ...(isOut
                    ? {
                        kelompok_pengeluaran: needsPos("OUT", category) ? posVal.kelompok : null,
                        pos_pengeluaran: needsPos("OUT", category) ? posVal.pos : null,
                    }
                    : {}),
            };

            const res = await fetch(`/api/cashflow/${entry.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const json = await res.json();
            if (!json.success) return setError(json.message || "Gagal menyimpan perubahan");

            // ⬅️ Kategori tambahan → entry baru (tanggal/keterangan/metode/foto sama).
            // Untuk entry PENGAJUAN_DANA, baris tambahan HARUS masuk sbg bagian realisasi
            // (endpoint PATCH realisasi → source_type PENGAJUAN_DANA, source_id sama),
            // supaya ikut nambah realisasi_nominal pengajuan & nyatu di Jurnal Umum.
            // Entry non-pengajuan-dana tetap lewat POST /api/cashflow seperti biasa.
            for (const it of extraItems) {
                const r = isPengajuanDana
                    ? await fetch(`/api/pengajuan-dana/${entry.source_id}/realisasi`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            category: it.category,
                            nominal: Number(it.nominal),
                            keterangan: keterangan.trim() || null,
                            tanggal,
                            payment_method: paymentMethod,
                            cash_location: cashLocation,
                            branch,
                            photo_url: finalPhotoUrl,
                            target_user_id: isKasbonCicilanCategory(it.category) ? targetUserId : null,
                            kelompok_pengeluaran: needsPos("OUT", it.category) ? posVal.kelompok : null, // ⬅️ BARU
                            pos_pengeluaran: needsPos("OUT", it.category) ? posVal.pos : null, // ⬅️ BARU
                        }),
                    })
                    : await fetch("/api/cashflow", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            direction: entry.direction,
                            category: it.category,
                            nominal: Number(it.nominal),
                            keterangan: keterangan.trim() || null,
                            tanggal,
                            payment_method: paymentMethod,
                            cash_location: cashLocation,
                            branch,
                            photo_url: finalPhotoUrl,
                            target_user_id: isKasbonCicilanCategory(it.category) ? targetUserId : null,
                            kelompok_pengeluaran: isOut && needsPos("OUT", it.category) ? posVal.kelompok : null, // ⬅️ BARU
                            pos_pengeluaran: isOut && needsPos("OUT", it.category) ? posVal.pos : null, // ⬅️ BARU
                        }),
                    });
                const j = await r.json();
                if (!j.success) {
                    dropSavedExtra();
                    return setError(
                        (j.message || "Gagal menyimpan kategori tambahan") +
                        (savedExtra > 0 ? ` (${savedExtra} kategori tambahan sudah tersimpan, sisanya silakan coba lagi)` : "")
                    );
                }
                savedExtra++;
            }
            onSaved();
            onClose();
        } catch {
            dropSavedExtra();
            setError("Terjadi kesalahan koneksi");
        } finally {
            setSaving(false);
            setUploadProgress("idle");
        }
    };

    const theme = isPengajuanDana ? {
        ring: "focus:ring-teal-400/30",
        borderFocus: "focus:border-teal-400",
        bgIcon: "bg-teal-50",
        textIcon: "text-teal-600",
        bgAlert: "bg-teal-50",
        borderAlert: "border-teal-200",
        textAlert: "text-teal-700",
        bgBtn: "bg-teal-600",
        hoverBtn: "hover:bg-teal-700",
        gradient: "from-teal-400 to-emerald-500",
    } : isOut ? {
        ring: "focus:ring-amber-400/30",
        borderFocus: "focus:border-amber-400",
        bgIcon: "bg-amber-50",
        textIcon: "text-amber-600",
        bgAlert: "bg-amber-50",
        borderAlert: "border-amber-200",
        textAlert: "text-amber-700",
        bgBtn: "bg-amber-600",
        hoverBtn: "hover:bg-amber-700",
        gradient: "from-amber-400 to-orange-500",
    } : {
        ring: "focus:ring-emerald-400/30",
        borderFocus: "focus:border-emerald-400",
        bgIcon: "bg-emerald-50",
        textIcon: "text-emerald-600",
        bgAlert: "bg-emerald-50",
        borderAlert: "border-emerald-200",
        textAlert: "text-emerald-700",
        bgBtn: "bg-emerald-600",
        hoverBtn: "hover:bg-emerald-700",
        gradient: "from-emerald-400 to-green-500",
    };

    const inputCls = `w-full h-11 border border-gray-200 rounded-xl px-3.5 text-sm bg-white hover:border-gray-300 focus:outline-none focus:ring-2 ${theme.ring} ${theme.borderFocus} transition-all`;
    const showZeroHint = nominal.trim() !== "" && Number(nominal) === 0;
    const savingLabel = uploadProgress === "uploading" ? "Mengupload foto..." : saving ? "Menyimpan..." : "Simpan Perubahan";

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-gray-100">
                <div className={`h-1 bg-gradient-to-r ${theme.gradient}`} />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className={`w-9 h-9 rounded-xl ${theme.bgIcon} ${theme.textIcon} flex items-center justify-center text-base`}><Pencil size={17} /></div>
                        <div>
                            <p className="text-sm font-bold text-gray-900">Edit Uang {isOut ? "Keluar" : "Masuk"}</p>
                            <div className="flex items-center gap-2 mt-0.5">
                                <p className="text-[11px] text-gray-400">{fmtTanggal(entry.tanggal)}</p>
                                {isPengajuanDana && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                                        <Landmark size={10} /> Pengajuan Dana
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                    <button onClick={onClose} className={`w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition ${BRAND_RING}`}><IconX /></button>
                </div>
                <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
                    {entry.is_audited && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-[11px] text-amber-700 flex items-start gap-1.5">
                            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                            <span>Entry ini sudah <b>diaudit</b>. Untuk mengubah data, batalkan status audit terlebih dahulu pada tombol audit tabel/detail.</span>
                        </div>
                    )}
                    <BranchPaymentFields value={bpf} onChange={setBpf} required idPrefix="edit" disabled={entry.is_audited} />

                    {/* Kotak "Kategori & Nominal" — sama dengan modal Tambah. Baris 1 = entry yang diedit,
                        baris 2+ (tombol Tambah Kategori) = entry baru. */}
                    <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-gray-600">Kategori &amp; Nominal <span className="text-red-500">*</span></label>
                            <button type="button" onClick={addExtra} disabled={entry.is_audited} title={entry.is_audited ? "Entry sudah diaudit — batalkan audit dulu" : undefined} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${theme.textIcon} ${theme.bgIcon} border ${theme.borderAlert} hover:brightness-95 active:scale-95 transition disabled:opacity-50 disabled:pointer-events-none`}>
                                <IconPlus /> Tambah Kategori
                            </button>
                        </div>
                        <div className="space-y-2">
                            <div className="flex items-center gap-2">
                                <span className="w-5 h-5 shrink-0 flex items-center justify-center rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-400">1</span>
                                <CategorySelect direction={entry.direction} value={category} onChange={setCategory} required className={`${inputCls} bg-white flex-1 min-w-0`} customCategories={customCategories} />
                                <input type="number" min={0} value={nominal} onChange={(e) => setNominal(e.target.value)} onWheel={(e) => e.currentTarget.blur()} placeholder="0" className={`${inputCls.replace("w-full", "")} bg-white w-28 sm:w-32 shrink-0 font-mono text-right [-moz-appearance:textfield] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`} autoFocus />
                                {extraItems.length > 0 && <span className="w-8 shrink-0" />}
                            </div>
                            {extraItems.map((it, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                    <span className="w-5 h-5 shrink-0 flex items-center justify-center rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-400">{idx + 2}</span>
                                    <CategorySelect direction={entry.direction} value={it.category} onChange={(cat) => updateExtra(idx, { category: cat })} required className={`${inputCls} bg-white flex-1 min-w-0`} customCategories={customCategories} />
                                    <input type="number" min={0} value={it.nominal} onChange={(e) => updateExtra(idx, { nominal: e.target.value })} onWheel={(e) => e.currentTarget.blur()} placeholder="0" className={`${inputCls.replace("w-full", "")} bg-white w-28 sm:w-32 shrink-0 font-mono text-right [-moz-appearance:textfield] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`} />
                                    <button type="button" onClick={() => removeExtra(idx)} className="shrink-0 w-8 h-8 rounded-lg text-gray-300 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition">
                                        <IconX />
                                    </button>
                                </div>
                            ))}
                        </div>
                        {extraItems.length === 0 ? (
                            nominal.trim() !== "" && Number.isFinite(Number(nominal)) && Number(nominal) >= 0 && (
                                <p className="text-[11px] text-gray-400 font-mono text-right">{fmtRupiah(Number(nominal))}</p>
                            )
                        ) : (
                            <div className="flex items-center justify-between pt-2.5 border-t border-gray-200">
                                <span className="text-[11px] font-semibold text-gray-500">Total ({extraItems.length + 1} kategori)</span>
                                <span className={`text-sm font-black ${theme.textIcon} font-mono tabular-nums`}>{fmtRupiah((Number(nominal) || 0) + extraItems.reduce((s, it) => s + (Number(it.nominal) || 0), 0))}</span>
                            </div>
                        )}
                    </div>
                    {/* ⬅️ BARU: dropdown karyawan — muncul kalau baris utama ATAU salah satu baris tambahan Kasbon/Cicilan.
                        Nilainya otomatis terisi karyawan sebelumnya lewat useState targetUserId di atas. */}
                    {(isKasbonCicilanCategory(category) || extraItems.some((it) => isKasbonCicilanCategory(it.category))) && (
                        <TargetUserSelect value={targetUserId} onChange={setTargetUserId} selectClassName={inputCls} />
                    )}
                    {/* ⬅️ BARU: Kelompok + Pos (uang keluar kategori biaya) */}
                    {perluPos && (
                        <PosPengeluaranSelect value={posVal} onChange={setPosVal} required idPrefix="edit" disabled={entry.is_audited} selectClassName={inputCls} labelClassName="text-xs font-semibold text-gray-600 mb-1.5 block" />
                    )}
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Tanggal</label>
                        <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
                    </div>

                    {showZeroHint && (
                        <div className={`${theme.bgAlert} border ${theme.borderAlert} rounded-xl px-3 py-2 text-[11px] ${theme.textAlert}`}>
                            Nominal 0 disimpan sebagai koreksi. Entry bernilai 0 <b>tidak bisa diaudit</b> sampai nominalnya diisi kembali.
                        </div>
                    )}
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Keterangan</label>
                        <textarea value={keterangan} onChange={(e) => setKeterangan(e.target.value)} rows={2} placeholder="Catatan tambahan..." className={`${inputCls.replace("h-11", "")} py-2.5 resize-none`} />
                    </div>
                    {currentPhotoUrl ? (
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="text-xs font-semibold text-gray-600">Foto Bukti</label>
                                <button type="button" onClick={() => setCurrentPhotoUrl(null)} className="text-[11px] font-semibold text-red-600 hover:text-red-700 inline-flex items-center gap-1">
                                    <IconX /> Hapus Foto
                                </button>
                            </div>
                            <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
                                <img src={currentPhotoUrl} alt="Bukti" className="w-full max-h-44 object-cover" />
                            </div>
                        </div>
                    ) : (
                        <PhotoPicker value={photoFile} onChange={setPhotoFile} />
                    )}
                    {error && <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">{error}</div>}
                </div>
                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50/60">
                    <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition disabled:opacity-50 ${BRAND_RING}`}>Batal</button>
                    <button onClick={submit} disabled={saving || entry.is_audited} className={`flex-1 h-10 ${theme.bgBtn} text-white rounded-xl text-sm font-medium ${theme.hoverBtn} transition disabled:opacity-60 shadow-sm ${BRAND_RING}`}>{savingLabel}</button>
                </div>
            </div>
        </div>
    );
}

// ── Income Modal ──────────────────────────────────────────────────────────────
// ⬅️ UPDATE: terima customCategories supaya dropdown CategorySelect bisa nampilkan
// kategori custom yang user buat lewat "Kelola Kategori".
function IncomeModal({ onClose, onSaved, customCategories = [] }: { onClose: () => void; onSaved: () => void; customCategories?: CustomCashflowCategory[] }) {
    type IncomeItem = { category: string; nominal: string };
    const [items, setItems] = useState<IncomeItem[]>([{ category: "", nominal: "" }]); // ⬅️ default KOSONG (poin 5)
    const addItem = () => setItems((prev) => [...prev, { category: "", nominal: "" }]);
    const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));
    const updateItem = (idx: number, patch: Partial<IncomeItem>) =>
        setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    const [targetUserId, setTargetUserId] = useState(""); // ⬅️ BARU: karyawan pemilik Kasbon/Cicilan
    const [keterangan, setKeterangan] = useState("");
    // ⬅️ FIX: pakai tanggal WIB (dulu toISOString() = UTC, salah hari kalau input sebelum jam 07.00 WIB)
    const [tanggal, setTanggal] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }));
    const [bpf, setBpf] = useState<BranchPaymentValue>({ branch: "UTAMA", paymentMethod: "CASH", cashLocation: "UTAMA" });
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const [uploadProgress, setUploadProgress] = useState<"idle" | "uploading" | "done">("idle");
    const [error, setError] = useState("");

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    const submit = async () => {
        if (items.some((it) => !it.category)) return setError("Pilih kategori dulu untuk setiap baris"); // ⬅️ validasi kategori (poin 5)
        if (items.some((it) => !it.nominal || !Number.isFinite(Number(it.nominal)) || Number(it.nominal) <= 0))
            return setError("Nominal setiap kategori harus lebih dari 0");
        if (items.some((it) => isKasbonCicilanCategory(it.category)) && !targetUserId)
            return setError("Pilih karyawan dulu untuk Kasbon/Cicilan");
        setSaving(true); setError("");
        let savedCount = 0;
        // Baris yang sudah tersimpan dibuang dari form supaya klik "Simpan" ulang tidak menyimpan dobel
        const dropSaved = () => {
            if (savedCount === 0) return;
            const n = savedCount;
            setItems((prev) => prev.slice(n));
            onSaved();
        };
        try {
            let photoUrl: string | null = null;
            if (photoFile) {
                setUploadProgress("uploading");
                const compressedPhoto = await compressImageFile(photoFile);
                const fd = new FormData();
                fd.append("file", compressedPhoto);
                const upRes = await fetch("/api/cashflow/upload", { method: "POST", body: fd });
                const upJson = await upRes.json();
                if (!upJson.success) { setError(upJson.message || "Gagal upload foto"); return; }
                photoUrl = upJson.url;
                setUploadProgress("done");
            }
            // Satu request per baris Kategori+Nominal — tiap baris jadi entry terpisah,
            // semuanya memakai tanggal/keterangan/metode/foto yang sama.
            for (const it of items) {
                const res = await fetch("/api/cashflow", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        direction: "IN",
                        category: it.category,
                        nominal: Number(it.nominal),
                        keterangan: keterangan.trim() || null,
                        tanggal,
                        payment_method: bpf.paymentMethod,
                        cash_location: bpf.cashLocation,
                        photo_url: photoUrl,
                        target_user_id: isKasbonCicilanCategory(it.category) ? targetUserId : null, // ⬅️ BARU
                        branch: bpf.branch, // ← cabang
                    }),
                });
                const json = await res.json();
                if (!json.success) {
                    dropSaved();
                    return setError(
                        (json.message || "Gagal menyimpan") +
                        (savedCount > 0 ? ` (${savedCount} kategori sudah tersimpan, sisanya silakan coba lagi)` : "")
                    );
                }
                savedCount++;
            }
            onSaved(); onClose();
        } catch {
            dropSaved();
            setError("Terjadi kesalahan koneksi");
        } finally { setSaving(false); setUploadProgress("idle"); }
    };

    const inputCls = "w-full h-11 border border-gray-200 rounded-xl px-3.5 text-sm bg-white hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-emerald-400/30 focus:border-emerald-400 transition-all";
    const savingLabel = uploadProgress === "uploading" ? "Mengupload foto..." : saving ? "Menyimpan..." : "Simpan Uang Masuk";

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-gray-100">
                <div className="h-1 bg-gradient-to-r from-emerald-400 to-green-500" />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-base"><Wallet size={17} /></div>
                        <div>
                            <p className="text-sm font-bold text-gray-900">Tambah Uang Masuk</p>
                            <p className="text-[11px] text-gray-400">Nama pengisi tercatat otomatis</p>
                        </div>
                    </div>
                    <button onClick={onClose} className={`w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition ${BRAND_RING}`}><IconX /></button>
                </div>
                <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
                    <BranchPaymentFields value={bpf} onChange={setBpf} required idPrefix="inc" />
                    <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-gray-600">Kategori &amp; Nominal</label>
                            <button type="button" onClick={addItem} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 active:scale-95 transition">
                                <IconPlus /> Tambah Kategori
                            </button>
                        </div>
                        <div className="space-y-2">
                            {items.map((it, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                    <span className="w-5 h-5 shrink-0 flex items-center justify-center rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-400">{idx + 1}</span>
                                    <CategorySelect direction="IN" value={it.category} onChange={(cat) => updateItem(idx, { category: cat })} required className={`${inputCls} bg-white flex-1 min-w-0`} customCategories={customCategories} />
                                    <input type="number" min={0} value={it.nominal} onChange={(e) => updateItem(idx, { nominal: e.target.value })} onWheel={(e) => e.currentTarget.blur()} placeholder="0" className={`${inputCls.replace("w-full", "")} bg-white w-28 sm:w-32 shrink-0 font-mono text-right [-moz-appearance:textfield] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`} autoFocus={idx === 0} />
                                    <button type="button" onClick={() => removeItem(idx)} disabled={items.length === 1} className="shrink-0 w-8 h-8 rounded-lg text-gray-300 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition disabled:opacity-0 disabled:pointer-events-none">
                                        <IconX />
                                    </button>
                                </div>
                            ))}
                        </div>
                        {items.some((it) => it.nominal && Number(it.nominal) > 0) && (
                            <div className="flex items-center justify-between pt-2.5 border-t border-gray-200">
                                <span className="text-[11px] font-semibold text-gray-500">Total{items.length > 1 ? ` (${items.length} kategori)` : ""}</span>
                                <span className="text-sm font-black text-emerald-600 font-mono tabular-nums">{fmtRupiah(items.reduce((s, it) => s + (Number(it.nominal) || 0), 0))}</span>
                            </div>
                        )}
                    </div>
                    {items.some((it) => isKasbonCicilanCategory(it.category)) && (
                        <TargetUserSelect value={targetUserId} onChange={setTargetUserId} selectClassName={inputCls} />
                    )}
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Tanggal</label>
                        <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Keterangan</label>
                        <textarea value={keterangan} onChange={(e) => setKeterangan(e.target.value)} rows={2} placeholder="Catatan tambahan..." className={`${inputCls.replace("h-11", "")} py-2.5 resize-none`} />
                    </div>
                    <PhotoPicker value={photoFile} onChange={setPhotoFile} />
                    {error && <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">{error}</div>}
                </div>
                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50/60">
                    <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-gray-200 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 transition disabled:opacity-50 ${BRAND_RING}`}>Batal</button>
                    <button onClick={submit} disabled={saving} className={`flex-1 h-10 bg-emerald-600 text-white rounded-xl text-sm font-medium hover:bg-emerald-700 transition disabled:opacity-60 shadow-sm ${BRAND_RING}`}>{savingLabel}</button>
                </div>
            </div>
        </div>
    );
}

// ── Summary Card ──────────────────────────────────────────────────────────────
function SummaryCard({ label, value, sublabel, color, icon, loading }: {
    label: string; value: string; sublabel?: string;
    color: "emerald" | "red" | "blue" | "violet"; icon: React.ReactNode; loading: boolean;
}) {
    // ⬅️ BARU: badge ikon sekarang gradient solid (bukan cuma tint pucat) supaya kartu
    // ringkasan terasa lebih "berisi" — warna teks nilai tetap sama, cuma kontainer ikonnya.
    const colorMap = {
        emerald: { iconBg: "bg-gradient-to-br from-emerald-400 to-emerald-600 shadow-emerald-500/30", value: "text-emerald-700", sub: "text-emerald-500", ring: "hover:ring-emerald-100" },
        red: { iconBg: "bg-gradient-to-br from-rose-400 to-red-600 shadow-red-500/30", value: "text-red-700", sub: "text-red-400", ring: "hover:ring-red-100" },
        blue: { iconBg: "bg-gradient-to-br from-sky-400 to-blue-600 shadow-blue-500/30", value: "text-blue-700", sub: "text-blue-400", ring: "hover:ring-blue-100" },
        violet: { iconBg: "bg-gradient-to-br from-violet-400 to-violet-700 shadow-violet-500/30", value: "text-violet-700", sub: "text-violet-400", ring: "hover:ring-violet-100" },
    };
    const c = colorMap[color];
    return (
        <div className={`group relative ${CARD_BASE} hover:shadow-lg hover:-translate-y-0.5 hover:ring-2 ${c.ring} transition-all duration-200 overflow-hidden`}>
            <div className="px-5 py-4 flex items-center gap-3.5">
                <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 text-white shadow-lg ${c.iconBg}`}>{icon}</div>
                <div className="min-w-0">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-0.5 truncate">{label}</p>
                    {loading ? <div className="h-6 w-28 bg-gray-100 rounded animate-pulse mt-1" /> : <p className={`text-base sm:text-xl font-black tabular-nums tracking-tight ${c.value}`}>{value}</p>}                    {sublabel && !loading && <p className={`text-[10px] ${c.sub} mt-0.5 font-medium`}>{sublabel}</p>}
                </div>
            </div>
        </div>
    );
}

// ⬅️ BARU: 3 mode fetch —
// none  = cuma baca data (cepat, dipakai polling/save/audit)
// auto  = sync di server tapi di-throttle 30 dtk (dipakai sync berkala)
// force = paksa sync penuh (Segarkan manual & Export)
type SyncMode = "none" | "auto" | "force";
// Bangun URL cashflow + sisipkan filter cabang. branchView "JOGJA" → ?branch=JOGJA,
// "ALL" → tanpa param (konsolidasi semua cabang). Dipanggil per-fetch, bukan konstanta
// lagi, karena URL-nya sekarang tergantung cabang yang dipilih.
function buildCashflowUrl(sync: SyncMode, branchView: "ALL" | "JOGJA"): string {
    const params = new URLSearchParams();
    if (sync === "none") params.set("skipSync", "1");
    if (sync === "force") params.set("forceSync", "1");
    if (branchView === "JOGJA") params.set("branch", "JOGJA");
    const qs = params.toString();
    return qs ? `/api/cashflow?${qs}` : "/api/cashflow";
}
const FULL_SYNC_INTERVAL_MS = 120_000;
// ⬅️ PERF: dulu polling tiap 10 dtk (download & render ULANG seluruh data). 30 dtk sudah
// cukup "live" untuk Cashflow, dan respons yang isinya sama persis tidak di-render ulang.
const POLL_INTERVAL_MS = 30_000;

// ⬅️ PERF: cache di memori level modul — bertahan selama tab browser tidak di-reload.
// Pindah halaman lalu balik ke Cashflow → data LANGSUNG tampil dari cache (tanpa
// skeleton), lalu diperbarui diam-diam di belakang. Sengaja TIDAK disimpan ke
// localStorage karena ini data keuangan (bisa kebaca orang lain di komputer bersama).
type CashflowCache = { masuk: Entry[]; keluar: Entry[]; summary: Summary; raw: string; at: number };
let cashflowCache: CashflowCache | null = null;

// ⬅️ PERF: nilai efektif entry (harga terkini utk entry stale) — dipindah ke level
// modul supaya tidak dibuat ulang tiap render & bisa dipakai di dalam useMemo.
const effectiveNominalOf = (e: Entry) =>
    e.is_stale && e.source_nominal != null ? Number(e.source_nominal) : Number(e.nominal || 0);

// ⬅️ PERF: render HANYA satu layout (kartu mobile ATAU tabel desktop). Dulu dua-duanya
// selalu di-render & salah satunya cuma disembunyikan CSS → DOM dobel tiap render.
// getServerSnapshot = false → saat SSR/hydration selalu desktop, jadi tidak ada
// hydration mismatch; setelah mount langsung menyesuaikan lebar layar.
const MOBILE_QUERY = "(max-width: 639px)";
function useIsMobile(): boolean {
    return useSyncExternalStore(
        (onChange) => {
            const mq = window.matchMedia(MOBILE_QUERY);
            mq.addEventListener("change", onChange);
            return () => mq.removeEventListener("change", onChange);
        },
        () => window.matchMedia(MOBILE_QUERY).matches,
        () => false
    );
}

// ── Table Row (desktop) — di-memo. Klik audit cuma render ULANG baris yang diklik:
//    `busy` berubah hanya utk 1 baris, baris lain props-nya sama → memo skip.
//    `entry` ganti referensi hanya kalau isinya berubah (optimistic update pakai .map). ──
// ⬅️ UPDATE: terima customCategories supaya CategoryBadge di dalam bisa resolve label
// kategori custom. Props ini stabil (sama untuk semua baris) → memo tetap efisien.
const CashflowTableRow = memo(function CashflowTableRow({
    entry: e, zebra, busy, canAudit, onRowClick, onAudit, onPhoto, customCategories,
}: {
    entry: Entry; zebra: string; busy: boolean; canAudit: boolean;
    onRowClick: (e: Entry) => void; onAudit: (e: Entry) => void; onPhoto: (e: Entry) => void;
    customCategories: CustomCashflowCategory[];
}) {
    const isClickable = e.source_type !== "MODAL_AWAL";
    return (
        <tr onClick={() => isClickable && onRowClick(e)}
            className={`transition-colors group ${e.is_voided && e.is_audited ? "bg-red-50/70 ring-1 ring-inset ring-red-200" : e.is_voided ? "opacity-50 grayscale bg-gray-50/60" : zebra} ${isClickable ? "cursor-pointer hover:bg-violet-50/40 dark:hover:bg-white/[0.04]" : "hover:bg-gray-50/50 dark:hover:bg-white/[0.03]"}`}>
            <td className="pl-5 pr-3 py-3 whitespace-nowrap">
                <span className="text-[11px] font-semibold text-gray-600">
                    {e.created_at
                        ? new Date(e.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })
                        : "—"}
                </span>
                <p className="text-[9px] text-gray-400 font-mono mt-0.5">{fmtTanggal(e.tanggal)}</p>
            </td>
            <td className="px-3 py-3 whitespace-nowrap"><SourceBadge sourceType={e.source_type} /></td>
            <td className="px-3 py-3 whitespace-nowrap" onClick={(ev) => ev.stopPropagation()}>
                {e.payment_method ? (
                    e.payment_method === "SALDO"
                        ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-100"><Landmark size={11} /> Saldo</span>
                        : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-green-50 text-green-700 border border-green-100"><Banknote size={11} /> {cashSourceLabel(e.payment_method, e.cash_location ?? null)}</span>
                ) : e.direction === "IN" &&
                    (e.source_type === "TRANSACTION" || e.source_type === "TRANSACTION_PAYMENT" || e.source_type === "TRANSACTION_DP") &&
                    e.tx_payment_method ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-teal-50 text-teal-700 border border-teal-100 whitespace-nowrap">
                        {e.tx_payment_method === "Tunai" ? <Banknote size={11} /> : <Landmark size={11} />} {e.tx_payment_method}
                    </span>
                ) : <span className="text-gray-300 text-[11px]">—</span>}
            </td>
            <td className="px-3 py-3 max-w-[150px]">
                {(() => {
                    const rowName = e.source_type === "MANUAL" || e.source_type === "MODAL_AWAL" || e.source_type === "PENGAJUAN_DANA" ? (e.created_by_user?.name ?? e.nama) : e.nama;
                    return (
                        <div className="flex items-center gap-1.5 min-w-0">
                            {e.source_type !== "MODAL_AWAL" && <NameAvatar name={rowName} />}
                            <div className="min-w-0">
                                <p className="text-[12px] font-semibold text-gray-800 truncate">{rowName}</p>
                                {e.source_type === "SERVICE" && <p className="text-[9px] text-orange-500 font-semibold">Teknisi</p>}
                                {e.source_type === "TRANSACTION" && <p className="text-[9px] text-blue-500 font-semibold">Customer</p>}
                                {e.source_type === "MODAL_AWAL" && <p className="text-[9px] text-violet-500 font-semibold">Modal Awal</p>}
                                {e.source_type === "PENGAJUAN_DANA" && <p className="text-[9px] text-teal-600 font-semibold">Pengajuan Dana</p>}
                            </div>
                        </div>
                    );
                })()}
            </td>
            <td className="px-3 py-3 whitespace-nowrap">
                {e.source_type === "MODAL_AWAL" ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 border border-violet-100"><Wallet size={11} /> Modal Awal</span>
                ) : (
                    <>
                        <CategoryBadge direction={e.direction} category={e.category} customCategories={customCategories} />
                        <PosInline entry={e} />
                    </>
                )}
            </td>
            <td className={`px-3 py-3 text-right font-mono font-bold text-[13px] tabular-nums whitespace-nowrap ${e.is_voided ? "text-gray-400 line-through decoration-gray-400" : e.direction === "IN" ? "text-emerald-600" : "text-red-600"}`}>
                {e.direction === "IN" ? "+" : "−"}{fmtRupiah(e.nominal)}
                {e.is_stale && e.source_nominal != null && (
                    <p className="text-[9px] font-sans font-bold text-amber-600 mt-0.5"
                        title={`Harga deal di transaksi sudah berubah jadi ${fmtRupiah(e.source_nominal)}, tapi entry ini sudah diaudit sehingga nominalnya dikunci.`}>
                        <AlertTriangle size={11} className="inline align-[-1px]" /> Kini {fmtRupiah(e.source_nominal)}
                    </p>
                )}
            </td>
            <td className="px-3 py-3 max-w-[200px]">
                <span className="truncate block text-[11px] text-gray-500">{e.keterangan || "—"}</span>
                {e.photo_url && (
                    <button type="button" onClick={(ev) => { ev.stopPropagation(); onPhoto(e); }} className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-semibold text-blue-600 hover:underline">
                        <Camera size={11} /> Foto
                    </button>
                )}
            </td>
            <td className="px-3 py-3 whitespace-nowrap" onClick={(ev) => ev.stopPropagation()}>
                <AuditCell entry={e} busy={busy} onAudit={() => onAudit(e)} canAudit={canAudit} />
            </td>
            <td className="px-3 py-3 whitespace-nowrap">
                {e.audited_by_user?.name ? (
                    <>
                        <span className="text-[11px] text-emerald-600 font-semibold"> {e.audited_by_user.name}</span>
                        {e.audited_at && <p className="text-[9px] text-gray-400 font-mono mt-0.5">{fmtWaktuAudit(e.audited_at)}</p>}
                    </>
                ) : (
                    <span className="text-gray-300 text-[11px]">—</span>
                )}
            </td>
            <td className="px-3 pr-5 py-3 text-right whitespace-nowrap" onClick={(ev) => ev.stopPropagation()}>
                <span className="text-[10px] text-gray-400 font-mono whitespace-nowrap">
                    {e.is_audited && e.audited_at ? fmtWaktuAudit(e.audited_at) : "—"}
                </span>
            </td>
        </tr>
    );
});

// ── Mobile Card — di-memo dengan alasan yang sama seperti CashflowTableRow. ──
// ⬅️ UPDATE: terima customCategories, sama seperti CashflowTableRow.
const CashflowMobileCard = memo(function CashflowMobileCard({
    entry: e, busy, canAudit, onRowClick, onAudit, onPhoto, customCategories,
}: {
    entry: Entry; busy: boolean; canAudit: boolean;
    onRowClick: (e: Entry) => void; onAudit: (e: Entry) => void; onPhoto: (e: Entry) => void;
    customCategories: CustomCashflowCategory[];
}) {
    const isClickable = e.source_type !== "MODAL_AWAL";
    const displayName = e.source_type === "MANUAL" || e.source_type === "MODAL_AWAL" || e.source_type === "PENGAJUAN_DANA" ? (e.created_by_user?.name ?? e.nama) : e.nama;
    return (
        <div onClick={() => isClickable && onRowClick(e)}
            className={`relative p-4 pl-5 space-y-2.5 transition-colors ${e.is_voided && e.is_audited ? "bg-red-50/70" : e.is_voided ? "opacity-50 grayscale bg-gray-50/60" : ""} ${isClickable ? "active:bg-blue-50/60" : ""}`}>
            <span className={`absolute left-0 top-0 h-full w-1 ${e.is_voided ? "bg-gray-300" : e.direction === "IN" ? "bg-emerald-400" : "bg-red-400"}`} />
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                    <SourceBadge sourceType={e.source_type} />
                    <span className="text-[10px] font-mono text-gray-400">{fmtTanggal(e.tanggal)}</span>
                </div>
                <span className="text-[10px] font-semibold text-gray-500 shrink-0">
                    {e.created_at ? new Date(e.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) : ""}
                </span>
            </div>
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {e.source_type !== "MODAL_AWAL" && <NameAvatar name={displayName} size={20} />}
                        <p className="text-sm font-bold text-gray-900 truncate">{displayName}</p>
                        {e.source_type === "PENGAJUAN_DANA" && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 shrink-0">Dana</span>
                        )}
                    </div>
                    <span className="inline-flex mt-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {e.source_type === "MODAL_AWAL" ? "Modal Awal" : categoryLabel(e.direction, e.category, customCategories)}
                    </span>
                </div>
                <div className="text-right shrink-0">
                    <p className={`font-mono font-black text-base tabular-nums ${e.is_voided ? "text-gray-400 line-through decoration-gray-400" : e.direction === "IN" ? "text-emerald-600" : "text-red-600"}`}>
                        {e.direction === "IN" ? "+" : "−"}{fmtRupiah(e.nominal)}
                    </p>
                    {e.is_stale && e.source_nominal != null && (
                        <p className="text-[9px] font-bold text-amber-600 mt-0.5">Kini {fmtRupiah(e.source_nominal)}</p>
                    )}
                </div>
            </div>
            {e.keterangan && <p className="text-[11px] text-gray-500 line-clamp-2">{e.keterangan}</p>}
            <div className="flex items-center justify-between gap-2 pt-1" onClick={(ev) => ev.stopPropagation()}>
                <AuditCell entry={e} busy={busy} onAudit={() => onAudit(e)} canAudit={canAudit} />
                {e.photo_url && (
                    <button type="button" onClick={() => onPhoto(e)} className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600">
                        <Camera size={12} /> Foto
                    </button>
                )}
            </div>
        </div>
    );
});

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function CashflowPage() {
    const router = useRouter();
    // ⬅️ PERF: kalau cache ada, state langsung diisi dari cache → tidak ada skeleton.
    const [loadingData, setLoadingData] = useState(() => !cashflowCache);
    const [masuk, setMasuk] = useState<Entry[]>(() => cashflowCache?.masuk ?? []);
    const [keluar, setKeluar] = useState<Entry[]>(() => cashflowCache?.keluar ?? []);
    const [summary, setSummary] = useState<Summary>(() => cashflowCache?.summary ?? { total_masuk: 0, total_keluar: 0, saldo: 0, belum_audit: 0, modal_awal_entry: null });
    const [tab, setTab] = useState<"IN" | "OUT">("IN");
    const [customFrom, setCustomFrom] = useState("");
    const [customTo, setCustomTo] = useState("");
    const [showModal, setShowModal] = useState(false);
    const [showModalAwal, setShowModalAwal] = useState(false);
    const [showIncomeModal, setShowIncomeModal] = useState(false);
    const [showTesSinkron, setShowTesSinkron] = useState(false); // ⬅️ BARU — modal Tes Sinkron
    const [showCategoryManager, setShowCategoryManager] = useState(false); // ⬅️ BARU — modal Kelola Kategori Custom
    const [customCategories, setCustomCategories] = useState<CustomCashflowCategory[]>([]); // ⬅️ BARU — daftar kategori custom dari API
    const [detailEntry, setDetailEntry] = useState<Entry | null>(null);
    const [editEntry, setEditEntry] = useState<Entry | null>(null);
    const [showFilter, setShowFilter] = useState(false);
    const [filterIn, setFilterIn] = useState<CashflowFilter>(defaultCashflowFilter());
    const [filterOut, setFilterOut] = useState<CashflowFilter>(defaultCashflowFilter());
    const [auditingId, setAuditingId] = useState<string | null>(null);
    const [staleOnly, setStaleOnly] = useState(false); // ⬅️ BARU: toggle "tampilkan cuma entry stale"
    const tableRef = useRef<HTMLDivElement>(null); // ⬅️ BARU: buat scroll-to-table pas banner diklik
    // ⬅️ BARU: penanda "user lagi kerja" — dipakai polling buat SKIP auto-refresh.
    // Pakai ref (bukan state) supaya interval polling di bawah TIDAK dibuat ulang tiap
    // modal buka/tutup (kalau dibuat ulang, timer 10 detiknya ke-reset dari nol).
    const isBusyRef = useRef(false);
    const lastSyncRef = useRef(0); // ⬅️ BARU: kapan terakhir minta sync penuh
    const [currentPage, setCurrentPage] = useState(1);
    const [exporting, setExporting] = useState(false);
    const [refreshing, setRefreshing] = useState(false); // ⬅️ BARU: spinner Segarkan (refresh manual tanpa skeleton)
    const [allowed, setAllowed] = useState<boolean | null>(null);
    const [canAuditOut, setCanAuditOut] = useState(false);
    const [canManageAuditAccess, setCanManageAuditAccess] = useState(false);
    const [canManageCategories, setCanManageCategories] = useState(false); // ⬅️ BARU — role check untuk tombol "Kelola Kategori"
    // ── Multi-cabang: "ALL" = Semua Cabang (konsolidasi/Utama), "JOGJA" = eksklusif Jogja ──
    const [branchView, setBranchView] = useState<"ALL" | "JOGJA">("ALL");
    const [canSwitchBranch, setCanSwitchBranch] = useState(false); // hanya Admin & Accounting
    const [isJogjaLocked, setIsJogjaLocked] = useState(false); // ⬅️ BARU: role Solit Jogja — dikunci Jogja
    const [showAuditAccessModal, setShowAuditAccessModal] = useState(false);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(() => (cashflowCache ? new Date(cashflowCache.at) : null));
    const ITEMS_PER_PAGE = 70;
    // ⬅️ PERF: data (termasuk dari cache) baru boleh tampil setelah akses user dipastikan.
    // Selama cek akses belum selesai, tetap skeleton — jadi cache tidak pernah bocor ke
    // akun yang tidak berhak.
    const loading = loadingData || allowed !== true;
    const isMobile = useIsMobile();
    const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        getAuthUser().then(u => ({ success: true, user: u })).then((r) => {
            const roles: string[] = r.user?.roles?.length ? (r.user.roles as string[]) : [r.user?.role as string].filter(Boolean);
            const isAllowed = roles.some((x) => (CASHFLOW_ROLES as string[]).includes(x));
            setAllowed(isAllowed);
            setCanAuditOut(roles.some((x) => (CASHFLOW_AUDIT_OUT_ROLES as string[]).includes(x)));
            setCanManageAuditAccess(roles.some((x) => (CASHFLOW_AUDIT_ACCESS_MANAGE_ROLES as string[]).includes(x)));
            // ⬅️ BARU — role check untuk tombol "Kelola Kategori" (ADMIN & ACCOUNTING only)
            setCanManageCategories(roles.some((x) => (CASHFLOW_CATEGORY_MANAGE_ROLES as string[]).includes(x)));
            // Switcher cabang sementara hanya untuk Admin & Accounting
            setCanSwitchBranch(roles.some((x) => ["ADMIN", "ACCOUNTING"].includes(x)));

            // ⬅️ BARU: role Solit Jogja — data dikunci cabang Jogja (backend sudah
            // memaksa; di sini kita samakan tampilan + matikan switcher). branchView
            // di-set "JOGJA" supaya URL ikut kirim ?branch=JOGJA (konsisten, walau
            // server tetap memaksa Jogja apa pun paramnya).
            const jogjaLocked = isJogjaBranchLockedRole(roles);
            setIsJogjaLocked(jogjaLocked);
            if (jogjaLocked) setBranchView("JOGJA");

            if (!isAllowed) return;
            // /api/cashflow/audit-access adalah sumber kebenaran final: Admin/Programmer bisa
            // meng-override (mencabut ATAU memberi) akses audit uang keluar per akun, jadi
            // nilainya bisa membalik nilai default berbasis role di atas — termasuk untuk ADMIN.
            fetch("/api/cashflow/audit-access", { cache: "no-store" }).then((r2) => r2.json()).then((r2) => {
                if (r2.success) setCanAuditOut(!!r2.my_access);
            }).catch(() => { });
        }).catch(() => setAllowed(false));
    }, []);

    // ⬅️ PERF: terima respons MENTAH (string). Kalau isinya sama persis dengan yang
    // terakhir diterima → langsung return: tidak JSON.parse, tidak sort ribuan entry,
    // tidak re-render. Ini yang bikin polling tidak lagi bikin halaman "nge-lag".
    const applyCashflowRaw = useCallback((raw: string) => {
        if (cashflowCache && raw === cashflowCache.raw) return;
        let json: any;
        try { json = JSON.parse(raw); } catch { return; }
        if (!json?.success) return;
        const next: CashflowCache = {
            masuk: sortEntries(json.data.masuk ?? []),
            keluar: sortEntries(json.data.keluar ?? []),
            summary: json.summary as Summary,
            raw,
            at: Date.now(),
        };
        cashflowCache = next;
        setMasuk(next.masuk);
        setKeluar(next.keluar);
        setSummary(next.summary);
        setLastUpdated(new Date(next.at));
        // ⬅️ BARU — custom_categories dikirim bareng di response GET /api/cashflow.
        // Diset di sini supaya satu fetch cover semua: entry + custom categories,
        // tanpa perlu endpoint tambahan setiap halaman buka.
        if (Array.isArray(json.custom_categories)) {
            setCustomCategories(json.custom_categories as CustomCashflowCategory[]);
        }
    }, []);

    // ⬅️ FIX: dulu fetchData(true) (polling/save/audit) SELALU memicu sync penuh di
    // server. Sekarang default "none" = cuma baca data; sync hanya kalau diminta.
    const fetchData = useCallback(async (silent = false, sync: SyncMode = "none") => {
        if (!silent) setLoadingData(true);
        try {
            const res = await fetch(buildCashflowUrl(sync, branchView), { cache: "no-store" });
            applyCashflowRaw(await res.text());
        } catch (err) {
            console.error("[cashflow] fetchData error:", err);
        } finally {
            if (!silent) setLoadingData(false);
        }
    }, [applyCashflowRaw, branchView]);

    // ⬅️ PERF: fetch data DIMULAI SAAT HALAMAN DIBUKA, paralel dengan cek akses user.
    // Dulu nunggu getAuthUser() selesai dulu baru fetch (dua request berurutan).
    // Aman: /api/cashflow tetap dijaga withAuth(CASHFLOW_ROLES) di server, dan data
    // baru ditampilkan setelah `allowed === true` (lihat `loading` di atas).
    // Setelah data pertama tampil → sync penuh jalan di belakang layar (throttled server).
    useEffect(() => {
        let cancelled = false;
        (async () => {
            await fetchData(!!cashflowCache, "none");
            if (cancelled) return;
            lastSyncRef.current = Date.now();
            fetchData(true, "auto");
        })();
        return () => { cancelled = true; };
    }, [fetchData]);

    // Ganti cabang → paksa muat ulang data cabang itu. Cache lama (raw) dikosongkan
    // supaya applyCashflowRaw tidak meng-skip respons cabang baru yang kebetulan
    // ukurannya sama. loadingData true dulu biar tabel tidak nampilin data cabang lama.
    const isFirstBranchRender = useRef(true);
    useEffect(() => {
        if (isFirstBranchRender.current) { isFirstBranchRender.current = false; return; }
        if (cashflowCache) cashflowCache.raw = "";
        setLoadingData(true);
        fetchData(false, "auto");
    }, [branchView, fetchData]);

    // ⬅️ PERF: refresh di belakang layar yang di-"debounce" — kalau user audit 10 entry
    // beruntun, cukup 1x fetch setelah dia berhenti klik (bukan 10x fetch data penuh).
    const scheduleRefresh = useCallback(() => {
        if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = setTimeout(() => {
            refreshTimerRef.current = null;
            fetchData(true);
        }, 1500);
    }, [fetchData]);

    useEffect(() => () => {
        if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    }, []);

    // ⬅️ BARU: update penanda "lagi kerja" tiap salah satu modal/aksi berubah.
    // Set ref langsung (bukan setState) jadi TIDAK memicu re-render tambahan.
    useEffect(() => {
        isBusyRef.current =
            showModal || showModalAwal || showIncomeModal ||
            !!detailEntry || !!editEntry || showAuditAccessModal ||
            !!auditingId || exporting;
    }, [showModal, showModalAwal, showIncomeModal, detailEntry, editEntry, showAuditAccessModal, auditingId, exporting]);

    useEffect(() => {
        if (!allowed) return;
        // ⬅️ FIX: auto-refresh (interval 10 dtk + saat tab difokuskan) sekarang DI-SKIP
        // kalau user lagi kerja: modal input/edit/detail terbuka, lagi audit, atau export.
        // Refresh manual (tombol Segarkan) & refresh setelah Simpan TETAP jalan karena itu
        // dipanggil eksplisit (onSaved → fetchData(true)), bukan lewat polling ini.
        // ⬅️ FIX: dulu tiap 10 dtk = sync PENUH di server (scan semua transaksi/service).
        // Sekarang tiap 10 dtk cuma baca data; sync penuh maksimal 1x per 2 menit.
        const tick = () => {
            if (document.visibilityState !== "visible" || isBusyRef.current) return;
            const needSync = Date.now() - lastSyncRef.current > FULL_SYNC_INTERVAL_MS;
            if (needSync) lastSyncRef.current = Date.now();
            fetchData(true, needSync ? "auto" : "none");
        };
        const interval = setInterval(tick, POLL_INTERVAL_MS);
        const onVisible = () => { if (document.visibilityState === "visible") tick(); };
        window.addEventListener("focus", tick);
        document.addEventListener("visibilitychange", onVisible);
        return () => { clearInterval(interval); window.removeEventListener("focus", tick); document.removeEventListener("visibilitychange", onVisible); };
    }, [allowed, fetchData]);

    useEffect(() => { setCurrentPage(1); }, [tab, filterIn, filterOut]);

    const handleExport = async () => {
        setExporting(true);
        try {
            // ⬅️ FIX: dulu export pakai `masuk`/`keluar` dari state React yang sudah
            // ada di memori — padahal Cashflow ini live (auto-sync tiap GET + polling
            // 10 detik). Kalau ada transaksi baru ke-sync PERSIS di antara kamu lihat
            // angka di layar dan klik Export, Excel bisa beda dari yang barusan kamu
            // lihat. Sekarang Export SELALU fetch data paling baru dulu, lalu
            // menyamakan juga angka yang tampil di layar ke snapshot yang sama —
            // supaya card "Masuk/Keluar/Saldo" dan file Excel dijamin identik.
            const res = await fetch(buildCashflowUrl("force", branchView), { cache: "no-store" });
            const json = await res.json();
            if (!json.success) {
                alert(json.message || "Gagal mengambil data terbaru untuk export");
                return;
            }

            const freshMasuk = sortEntries(json.data.masuk ?? []);
            const freshKeluar = sortEntries(json.data.keluar ?? []);
            setMasuk(freshMasuk);
            setKeluar(freshKeluar);
            setSummary(json.summary);
            setLastUpdated(new Date());
            // ⬅️ PERF: samakan cache dgn snapshot export. raw dikosongkan supaya fetch
            // berikutnya tetap dianggap "berubah" & diterapkan sekali.
            cashflowCache = { masuk: freshMasuk, keluar: freshKeluar, summary: json.summary, raw: "", at: Date.now() };

            // ⬅️ FIX: dulu di sini masih applyFilters(..., filterIn/filterOut) — jadi
            // filter yang lagi aktif di layar (tanggal, kategori, search, dst) ikut
            // kepakai ke Excel juga. Efeknya: kalau kamu lagi filter tanggal ≤ 1 Sep,
            // Excel Uang Keluar cuma berisi sampai 1 Sep, tanggal 2-dst "hilang" —
            // padahal cuma tersembunyi oleh filter, bukan benar-benar hilang dari
            // database. Export sekarang SELALU ambil SEMUA data terbaru, TIDAK
            // peduli filter apa pun yang sedang aktif di layar. Modal Awal & entry
            // yang di-void tetap dikecualikan — itu bukan filter dari kamu, tapi
            // memang tidak relevan dimasukkan ke laporan Uang Masuk/Keluar.
            const exportMasuk = freshMasuk.filter((e) => !e.is_voided && e.source_type !== "MODAL_AWAL");
            const exportKeluar = freshKeluar.filter((e) => !e.is_voided);
            await exportCashflowExcel(exportMasuk, exportKeluar);
        } finally {
            setExporting(false);
        }
    };


    // ⬅️ BARU: refresh manual TANPA skeleton. Dulu tombol Segarkan panggil fetchData()
    // (non-silent) yang nge-blank seluruh tabel jadi skeleton tiap diklik. Sekarang
    // fetchData(true) (silent): data di-update di tempat, cuma ikon tombol yang muter.
    const handleManualRefresh = async () => {
        setRefreshing(true);
        try { await fetchData(true, "force"); } finally { setRefreshing(false); }
    };

    const toggleAudit = useCallback(async (entry: Entry) => {
        if (entry.direction === "OUT" && !canAuditOut) return;
        setAuditingId(entry.id);
        try {
            const res = await fetch(`/api/cashflow/${entry.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "toggle_audit" }) });
            const json = await res.json();
            if (json.success) {
                // ⬅️ PERF: update baris itu LANGSUNG di layar (optimistic) pakai data balasan
                // PATCH, tidak nunggu download ulang seluruh Cashflow. Data lengkap (mis.
                // hitungan "belum diaudit") disegarkan sekali di belakang layar.
                const patch: Partial<Entry> = {
                    is_audited: !!json.data?.is_audited,
                    audited_at: json.data?.audited_at ?? null,
                    audited_by_user: json.data?.audited_by_user ?? null,
                };
                const apply = (list: Entry[]) => list.map((x) => (x.id === entry.id ? { ...x, ...patch } : x));
                if (entry.direction === "IN") setMasuk(apply);
                else setKeluar(apply);
                scheduleRefresh();
            }
            else alert(json.message || "Gagal mengubah status audit");
        } finally { setAuditingId(null); }
    }, [canAuditOut, scheduleRefresh]);

    const deleteEntry = async (entry: Entry) => {
        if (!confirm(`Hapus entry "${entry.keterangan || entry.nama}"?`)) return;
        const res = await fetch(`/api/cashflow/${entry.id}`, { method: "DELETE" });
        const json = await res.json();
        if (json.success) fetchData(true);
        else alert(json.message || "Gagal menghapus");
    };

    const handleRowClick = useCallback((e: Entry) => {
        if (e.source_type === "MODAL_AWAL") return;
        // Refund transaksi batal → langsung buka transaksi sumbernya
        if (e.source_type === "TRANSACTION_REFUND") {
            const invoice = e.invoice_number || e.source_id;
            if (invoice) router.push(`/dashboard/transactions?invoice=${encodeURIComponent(invoice)}`);
            return;
        }
        if (isDetailRow(e)) { setDetailEntry(e); return; }
        if (e.source_type === "TRANSACTION" || e.source_type === "TRANSACTION_PAYMENT" || e.source_type === "TRANSACTION_DP") {
            const invoice = e.invoice_number || e.source_id;
            if (invoice) router.push(`/dashboard/transactions?invoice=${encodeURIComponent(invoice)}`);
            return;
        }
        if (e.source_type === "SERVICE") {
            // ⬅️ FIX: kirim id service order lewat query param, supaya halaman History
            // langsung buka detail modal 1 baris itu saja — bukan daftar penuh.
            if (e.source_id) router.push(`/dashboard/service/history?id=${encodeURIComponent(e.source_id.split("__")[0])}`);
            else router.push("/dashboard/service/history");
            return;
        }
    }, [router]);

    // ── ⬅️ PERF: semua hitungan berat di-memo ──────────────────────────────────
    // Dulu dihitung ulang di SETIAP render (buka modal, hover, ketik 1 huruf di search,
    // tick polling) — filter + sort + beberapa kali reduce atas ribuan entry. Sekarang
    // hanya dihitung ulang kalau datanya/filternya benar-benar berubah.
    // (Harus di atas `if (allowed === false) return` karena ini hooks.)
    const currentFilter = tab === "IN" ? filterIn : filterOut;
    const allRows = tab === "IN" ? masuk : keluar;
    // ⬅️ PERF: search di-"defer" → kotak search tetap responsif saat mengetik,
    // filtering ribuan baris jalan dengan prioritas rendah di belakangnya.
    const deferredSearch = useDeferredValue(currentFilter.search);
    const rowFilter = useMemo(() => ({ ...currentFilter, search: deferredSearch }), [currentFilter, deferredSearch]);

    const nameOptions = useMemo(
        () => Array.from(new Set(allRows.map((e) => getEntryDisplayNama(e)).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
        [allRows]
    ); // ⬅️ FIX: hitung opsi dropdown Nama dari data tab aktif
    const baseRows = useMemo(() => applyFilters(allRows, rowFilter), [allRows, rowFilter]);
    const rows = useMemo(() => (staleOnly ? baseRows.filter((e) => e.is_stale) : baseRows), [baseRows, staleOnly]); // ⬅️ BARU
    const { voidedCount, voidedAuditedCount } = useMemo(() => {
        let v = 0;
        let va = 0;
        for (const e of allRows) {
            if (e.is_voided) {
                v++;
                if (e.is_audited) va++;
            }
        }
        return { voidedCount: v, voidedAuditedCount: va };
    }, [allRows]);

    const { incomeValue, expenseValue, dateFilteredSaldo, openingBalance, periodChange } = useMemo(() => {
        const inPeriod = (tanggal: string) => {
            if (customFrom && tanggal < customFrom) return false;
            if (customTo && tanggal > customTo) return false;
            return true;
        };
        const income = masuk.reduce((s, e) => e.source_type !== "MODAL_AWAL" && !e.is_voided && inPeriod(e.tanggal) ? s + effectiveNominalOf(e) : s, 0);
        // ✅ FIX: dulu total "Keluar" tidak cek is_voided (beda dari incomeValue di
        // atas yang sudah benar) — entri yang sudah di-void ikut kehitung, jadi
        // totalnya lebih besar dari yang seharusnya.
        const expense = keluar.reduce((s, e) => !e.is_voided && inPeriod(e.tanggal) ? s + Number(e.nominal || 0) : s, 0);

        // ⬅️ BARU: saldo KUMULATIF (running balance) sampai tanggal tertentu — beda dari
        // incomeValue/expenseValue di atas yang cuma jumlah transaksi DALAM periode, ini
        // include SEMUA transaksi dari awal (termasuk Modal Awal) s/d tanggal target.
        const cumulativeSaldoUpTo = (dateStr: string) => {
            const inSum = masuk.reduce((s, e) => (!e.is_voided && e.tanggal <= dateStr) ? s + effectiveNominalOf(e) : s, 0);
            const outSum = keluar.reduce((s, e) => (!e.is_voided && e.tanggal <= dateStr) ? s + Number(e.nominal || 0) : s, 0);
            return inSum - outSum;
        };
        // H-1 dari sebuah tanggal (buat saldo awal periode) — pakai UTC murni biar gak
        // kepengaruh timezone browser, karena dateStr di sini cuma "YYYY-MM-DD" tanpa jam.
        const dayBefore = (dateStr: string) => {
            const [y, m, d] = dateStr.split("-").map(Number);
            const dt = new Date(Date.UTC(y, m - 1, d));
            dt.setUTCDate(dt.getUTCDate() - 1);
            return dt.toISOString().slice(0, 10);
        };

        // targetDate = tanggal acuan. Kalau baru salah satu (from ATAU to) yang keisi
        // (misal user baru klik 1 tanggal, belum pilih tanggal ke-2), tetap dianggap
        // query "saldo per tanggal itu" — supaya langsung ada preview.
        const target = customTo || customFrom || "";
        const isRange = !!(customFrom && customTo && customFrom !== customTo);
        const saldo = target ? cumulativeSaldoUpTo(target) : summary.saldo;
        const opening = isRange ? cumulativeSaldoUpTo(dayBefore(customFrom)) : null;
        const change = isRange && opening !== null ? saldo - opening : null;
        return { incomeValue: income, expenseValue: expense, dateFilteredSaldo: saldo, openingBalance: opening, periodChange: change };
    }, [masuk, keluar, customFrom, customTo, summary.saldo]);

    if (allowed === false) return (
        <DashboardLayout>
            <div className="max-w-md mx-auto mt-24 text-center">
                <div className="w-20 h-20 rounded-2xl bg-violet-50/60 border border-violet-100 flex items-center justify-center mx-auto mb-4"><Lock size={32} className="text-violet-200" /></div>
                <p className="text-gray-600 font-semibold">Halaman ini hanya untuk Admin & Programmer.</p>
            </div>
        </DashboardLayout>
    );

    const filterCount = activeFilterCount(currentFilter);
    const belumAuditActive = filterIn.audit === "NOT_AUDITED" && filterOut.audit === "NOT_AUDITED"; // ⬅️ BARU
    const totalPages = Math.max(1, Math.ceil(rows.length / ITEMS_PER_PAGE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedRows = rows.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

    const jakartaToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

    const handleDateRangeChange = (from: string, to: string) => {
        setCustomFrom(from);
        setCustomTo(to);
        setFilterIn((prev) => ({ ...prev, dateFrom: from, dateTo: to }));
        setFilterOut((prev) => ({ ...prev, dateFrom: from, dateTo: to }));
    };

    const handleFilterChange = (newFilter: CashflowFilter) => {
        if (tab === "IN") setFilterIn(newFilter);
        else setFilterOut(newFilter);
        setCustomFrom(newFilter.dateFrom);
        setCustomTo(newFilter.dateTo);
    };

    const handleFilterReset = () => {
        const d = defaultCashflowFilter();
        if (tab === "IN") setFilterIn(d);
        else setFilterOut(d);
        setCustomFrom("");
        setCustomTo("");
        setStaleOnly(false); // ⬅️ BARU
    };

    // ⬅️ BARU: klik banner "X entry belum diaudit" — TOGGLE. Kalau filter Audit di kedua
    // tab sudah NOT_AUDITED (bekas klik banner ini), klik lagi mengembalikannya ke
    // "Semua Status" seperti semula. Filter Audit di kedua tab (Masuk & Keluar) diubah
    // bareng karena belum_audit dihitung lintas direction.
    const toggleBelumAuditEntries = () => {
        if (belumAuditActive) {
            setFilterIn((prev) => ({ ...prev, audit: "ALL" }));
            setFilterOut((prev) => ({ ...prev, audit: "ALL" }));
            return;
        }
        setFilterIn((prev) => ({ ...prev, audit: "NOT_AUDITED" }));
        setFilterOut((prev) => ({ ...prev, audit: "NOT_AUDITED" }));
        setStaleOnly(false);
        setShowFilter(true);
        requestAnimationFrame(() => tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };

    // ⬅️ BARU: klik banner "X entry sudah diaudit tapi harga transaksinya berubah" —
    // stale cuma pernah muncul di tab Masuk (source_type TRANSACTION), jadi paksa tab IN.
    // Reset audit filter ke ALL karena stale itu pasti is_audited=true — kalau kebetulan
    // audit filter lagi NOT_AUDITED (bekas klik banner lain), hasilnya bakal kosong.
    const showStaleEntries = () => {
        setTab("IN");
        setFilterIn((prev) => ({ ...prev, audit: "ALL" }));
        setStaleOnly(true);
        setShowFilter(false);
        requestAnimationFrame(() => tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };

    const periodLabel = (customFrom || customTo) ? `${customFrom ? fmtTanggalShort(customFrom) : "..."} — ${customTo ? fmtTanggalShort(customTo) : "..."}` : "Semua Waktu";

    // targetDate/isRangeQuery masih dipakai label & JSX di bawah — hitungan beratnya
    // (saldo kumulatif, saldo awal, perubahan periode) sudah di useMemo di atas.
    const targetDate = customTo || customFrom || "";
    const isRangeQuery = !!(customFrom && customTo && customFrom !== customTo);
    const saldoLabel = !targetDate
        ? "Saldo Cashflow · Semua Waktu"
        : `Saldo Cashflow · per ${fmtTanggal(targetDate)}`;
    const saldoSubLabel = !targetDate
        ? "Total masuk dikurangi keluar · akumulasi semua waktu"
        : isRangeQuery
            ? `Saldo kumulatif (semua transaksi sejak awal) sampai ${fmtTanggal(customTo)}`
            : "Saldo kumulatif (semua transaksi sejak awal) sampai tanggal ini";

    const startDateFormatted = new Date(CASHFLOW_START_DATE + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });

    return (
        <DashboardLayout>
            {showModal && <ExpenseModal onClose={() => setShowModal(false)} onSaved={() => fetchData(true)} customCategories={customCategories} />}
            {showModalAwal && <ModalAwalModal onClose={() => setShowModalAwal(false)} onSaved={() => fetchData(true)} />}
            {showIncomeModal && <IncomeModal onClose={() => setShowIncomeModal(false)} onSaved={() => fetchData(true)} customCategories={customCategories} />}
            {showTesSinkron && <TesSinkronModal onClose={() => setShowTesSinkron(false)} />}
            {detailEntry && <DetailModal entry={detailEntry} onClose={() => setDetailEntry(null)} onDelete={deleteEntry} onEdit={(e) => setEditEntry(e)} customCategories={customCategories} />}
            {editEntry && <EditEntryModal entry={editEntry} onClose={() => setEditEntry(null)} onSaved={() => fetchData(true)} customCategories={customCategories} />}
            {showAuditAccessModal && <AuditAccessModal onClose={() => setShowAuditAccessModal(false)} />}
            {/* ⬅️ BARU — Modal Kelola Kategori Custom. onChanged memicu refetch supaya
                customCategories di state ikut ter-update & semua komponen anak (dropdown,
                badge, filter) langsung dapat data terbaru tanpa reload halaman. */}
            {showCategoryManager && canManageCategories && (
                <CategoryManagerModal
                    open={showCategoryManager}
                    onClose={() => setShowCategoryManager(false)}
                    onChanged={() => fetchData(true)}
                />
            )}

            <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">

                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
                    <div className="flex items-center gap-3">
                        <div className={`w-11 h-11 rounded-2xl ${BRAND_GRADIENT} shadow-lg shadow-violet-900/25 flex items-center justify-center shrink-0 text-white`}><IconWallet /></div>
                        <div>
                            <h1 className="text-xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">Cashflow</h1>
                            <p className="text-xs sm:text-sm text-gray-500 mt-0.5">Arus kas masuk & keluar · sejak {startDateFormatted}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                            <span className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                            </span>
                            Live
                        </span>
                        {lastUpdated && (
                            <span className="hidden md:inline text-[11px] text-gray-400 tabular-nums">
                                {lastUpdated.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                            </span>
                        )}
                        <button onClick={handleExport} disabled={loading || exporting}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 text-sm font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${BRAND_RING}`}
                            title="Export semua data cashflow ke Excel (2 sheet)">
                            <IconDownload />
                            <span className="hidden sm:inline text-sm">{exporting ? "Mengekspor..." : "Export Excel"}</span>
                        </button>
                        <button onClick={() => setShowTesSinkron(true)} disabled={loading}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-violet-200 text-sm font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${BRAND_RING}`}
                            title="Cek sinkronisasi saldo Kas (Buku Besar 110/120/121) dengan Saldo Cashflow per tanggal">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3 4 7l4 4" /><path d="M4 7h16" /><path d="m16 21 4-4-4-4" /><path d="M20 17H4" /></svg>
                            <span className="hidden sm:inline text-sm">Tes Sinkron</span>
                        </button>
                        <button onClick={handleManualRefresh} disabled={loading || refreshing} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-sm font-medium text-gray-600 bg-white hover:bg-gray-50 hover:border-violet-200 hover:text-violet-700 active:scale-95 transition-all disabled:opacity-50 ${BRAND_RING}`}>
                            <span className={(loading || refreshing) ? "inline-flex animate-spin" : "inline-flex"}><IconRefresh /></span>
                            <span className="hidden sm:inline text-sm">Segarkan</span>
                        </button>
                    </div>
                </div>

                {/* Switcher Cabang — dipindah ke baris sendiri di bawah header biar jelas
                    "lagi lihat data cabang mana" & toolbar bawah nggak sesak. Fungsi sama persis.
                    Role Solit Jogja TIDAK dapat switcher (canSwitchBranch false utk role itu),
                    diganti badge statis "Cabang Jogja (terkunci)". */}
                {isJogjaLocked ? (
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Tampilan</span>
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-sm font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                            <Lock size={13} /> 📍 Cabang Jogja (terkunci)
                        </span>
                    </div>
                ) : canSwitchBranch && (
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Tampilan</span>
                        <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1 gap-0.5 shrink-0">
                            {([
                                { key: "ALL", label: "🏢 Semua Cabang", title: "Konsolidasi — Cabang Utama + Jogja" },
                                { key: "JOGJA", label: "📍 Cabang Jogja", title: "Eksklusif transaksi Cabang Jogja" },
                            ] as const).map((b) => (
                                <button key={b.key} onClick={() => setBranchView(b.key)} title={b.title}
                                    className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${branchView === b.key
                                        ? "bg-[#1a1545] text-white shadow-sm"
                                        : "text-gray-500 hover:bg-white hover:shadow-sm"}`}>
                                    {b.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Saldo Utama — kartu saldo bergaya "balance card" fintech: latar gradient gelap
                    navy-violet (identitas brand), bukan cuma kartu putih dengan garis aksen tipis.
                    Ini satu-satunya elemen "berani" di halaman — semua yang lain sengaja dibuat tenang. */}
                <div className="relative rounded-2xl sm:rounded-[28px] overflow-hidden bg-gradient-to-br from-[#1e1852] via-[#150f3d] to-[#0a0818] shadow-[0_20px_50px_-20px_rgba(15,12,41,0.55)]">                    {/* Dekorasi cahaya — satu titik fokus visual, tetap kalem */}
                    <div className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-violet-400/[0.12] blur-3xl" />
                    <div className="pointer-events-none absolute -bottom-28 -left-16 w-64 h-64 rounded-full bg-fuchsia-500/[0.06] blur-3xl" />
                    <div className="pointer-events-none absolute top-1/3 right-1/3 w-40 h-40 rounded-full bg-emerald-400/[0.05] blur-2xl" />
                    {/* Pola titik halus ala kertas ledger — nuansa "buku kas" tanpa jadi klise */}
                    <div
                        className="pointer-events-none absolute inset-0 opacity-[0.06]"
                        style={{ backgroundImage: "radial-gradient(rgba(255,255,255,0.9) 1px, transparent 1px)", backgroundSize: "22px 22px" }}
                    />
                    <div className="relative p-4 sm:p-7">
                        <div className="flex items-start justify-between gap-4 flex-wrap">
                            <div>
                                <div className="flex items-center gap-2.5 mb-3">
                                    <div className="w-9 h-9 rounded-xl bg-white/10 backdrop-blur-sm border border-white/10 text-violet-200 flex items-center justify-center"><IconWallet /></div>
                                    <span className="text-xs font-bold text-violet-300/80 uppercase tracking-widest">{saldoLabel}</span>
                                </div>
                                {loading ? <div className="h-10 w-48 bg-white/10 rounded-xl animate-pulse" /> : <p className="text-2xl sm:text-4xl md:text-[2.75rem] font-black text-white tracking-tight tabular-nums break-words">{fmtRupiah(dateFilteredSaldo)}</p>}
                                <p className="text-[11px] text-violet-300/70 mt-2">{saldoSubLabel}</p>
                                {!loading && isRangeQuery && (
                                    <div className="mt-2 flex items-center gap-3 flex-wrap">
                                        <p className="text-[11px] text-violet-200/80">
                                            Saldo awal ({fmtTanggalShort(customFrom)}): <span className="font-bold text-white">{fmtRupiah(openingBalance ?? 0)}</span>
                                        </p>
                                        <p className={`text-[11px] font-semibold ${(periodChange ?? 0) >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                                            Perubahan periode: {(periodChange ?? 0) >= 0 ? "+" : ""}{fmtRupiah(periodChange ?? 0)}
                                        </p>
                                    </div>
                                )}
                                {!loading && summary.modal_awal_entry && (
                                    <p className="text-[11px] text-violet-200/80 mt-1.5 font-medium inline-flex items-center gap-1"><Wallet size={12} /> Termasuk modal awal <span className="font-bold text-white">{fmtRupiah(summary.modal_awal_entry.nominal)}</span></p>
                                )}
                                {!loading && summary.belum_audit > 0 && (
                                    <button
                                        type="button"
                                        onClick={toggleBelumAuditEntries}
                                        className={`inline-flex items-center gap-1.5 mt-2.5 px-2.5 py-1 rounded-full border backdrop-blur-sm active:scale-95 transition-all ${belumAuditActive ? "bg-amber-400/20 border-amber-300/50 text-amber-100" : "bg-amber-400/10 border-amber-300/30 text-amber-200 hover:bg-amber-400/20 hover:border-amber-300/50"}`}
                                        title={belumAuditActive ? "Klik untuk kembali ke tampilan semula" : "Klik untuk lihat entry yang belum diaudit"}
                                    >
                                        <IconAlertTriangle />
                                        <p className="text-[11px] font-semibold">{summary.belum_audit} entry belum diaudit{belumAuditActive ? " · aktif" : ""}</p>
                                    </button>
                                )}
                                {!loading && (summary.stale ?? 0) > 0 && (
                                    <button
                                        type="button"
                                        onClick={showStaleEntries}
                                        className="inline-flex items-center gap-1.5 mt-2.5 sm:ml-2 px-2.5 py-1 rounded-full bg-orange-400/10 border border-orange-300/30 text-orange-200 hover:bg-orange-400/20 hover:border-orange-300/50 backdrop-blur-sm active:scale-95 transition-all" title="Klik untuk lihat entry yang sudah diaudit tapi harga transaksinya berubah"
                                    >
                                        <IconAlertTriangle />
                                        <p className="text-[11px] font-semibold">{summary.stale} entry sudah diaudit tapi harga transaksinya berubah</p>
                                    </button>
                                )}
                            </div>
                            <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0 w-full sm:w-auto">
                                <div className="rounded-xl shadow-2xl shadow-black/40">
                                    <InlineDateRange
                                        from={customFrom}
                                        to={customTo}
                                        onChange={handleDateRangeChange}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Summary Cards */}
                <div className="grid grid-cols-2 gap-3">
                    <SummaryCard label={`Masuk · ${periodLabel}`} value={fmtRupiah(incomeValue)} color="emerald" icon={<IconTrendUp />} loading={loading} />
                    <SummaryCard label={`Keluar · ${periodLabel}`} value={fmtRupiah(expenseValue)} color="red" icon={<IconTrendDown />} loading={loading} />
                </div>

                {/* ⬅️ BARU: bar proporsi Masuk vs Keluar — murni tampilan tambahan, dihitung
                    dari incomeValue/expenseValue yang sudah ada, tidak menambah state baru. */}
                {!loading && (incomeValue > 0 || expenseValue > 0) && (() => {
                    const totalFlow = incomeValue + expenseValue;
                    const incomePct = totalFlow > 0 ? (incomeValue / totalFlow) * 100 : 50;
                    return (
                        <div className={`${CARD_BASE} px-4 sm:px-5 py-3.5`}>
                            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider mb-2">
                                <span className="text-emerald-600">Masuk {incomePct.toFixed(0)}%</span>
                                <span className="text-gray-400">Proporsi periode ini</span>
                                <span className="text-red-500">Keluar {(100 - incomePct).toFixed(0)}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-gray-100 overflow-hidden flex">
                                <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${incomePct}%` }} />
                                <div className="h-full bg-red-400 transition-all duration-500" style={{ width: `${100 - incomePct}%` }} />
                            </div>
                        </div>
                    );
                })()}

                {/* Tab + Filter + CTA */}
                <div className={`${CARD_BASE} p-3 sm:p-3.5 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-3 sm:flex-wrap`}>
                    <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                        <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1 gap-0.5 shrink-0">
                            {(["IN", "OUT"] as const).map((t) => (
                                <button key={t} onClick={() => { setTab(t); setStaleOnly(false); }} className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${tab === t ? t === "IN" ? "bg-emerald-600 text-white shadow-sm shadow-emerald-500/30" : "bg-red-600 text-white shadow-sm shadow-red-500/30" : "text-gray-500 hover:bg-white hover:shadow-sm"}`}>
                                    {t === "IN" ? `↑ Masuk ${!loading ? `(${masuk.filter((e) => !e.is_voided).length})` : ""}` : `↓ Keluar ${!loading ? `(${keluar.length})` : ""}`}
                                </button>
                            ))}
                        </div>
                        <button onClick={() => setShowFilter(!showFilter)} className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-sm font-semibold border transition-all shrink-0 ${showFilter ? `${BRAND_GRADIENT} text-white border-transparent shadow-sm` : filterCount > 0 ? "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50 hover:border-gray-300"}`}>
                            <IconFilter /> Filter
                            {filterCount > 0 && <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold ${showFilter ? "bg-white text-gray-900" : "bg-amber-600 text-white"}`}>{filterCount}</span>}
                        </button>
                        {/* Search dipisah dari FilterPanel, selalu tampil tanpa perlu buka Filter */}
                        <div className="relative flex-1 min-w-0 max-w-full sm:max-w-xs basis-full sm:basis-auto">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><IconSearch /></div>
                            <input
                                type="text"
                                value={currentFilter.search}
                                onChange={(e) => handleFilterChange({ ...currentFilter, search: e.target.value })}
                                placeholder="Cari nama / keterangan / nominal…"
                                className={`h-9 w-full border border-gray-200 rounded-xl pl-9 pr-8 text-sm bg-gray-50/60 focus:bg-white focus:outline-none ${BRAND_FOCUS} transition-all placeholder:text-gray-400`}
                            />
                            {currentFilter.search && (
                                <button onClick={() => handleFilterChange({ ...currentFilter, search: "" })} className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-gray-300 hover:text-gray-500 transition"><IconX /></button>
                            )}
                        </div>
                        {canManageAuditAccess && (
                            <button onClick={() => setShowAuditAccessModal(true)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-sm font-semibold border border-gray-200 text-gray-600 bg-white hover:bg-gray-50 hover:border-gray-300 transition-all shrink-0">
                                <Shield size={14} /> <span className="hidden sm:inline">Akses Audit</span>
                            </button>
                        )}
                        {/* ⬅️ BARU — Tombol "Kelola Kategori" — hanya untuk ADMIN & ACCOUNTING.
                            Buka modal CategoryManagerModal untuk CRUD kategori custom cashflow. */}
                        {canManageCategories && (
                            <button onClick={() => setShowCategoryManager(true)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-sm font-semibold border border-violet-200 text-violet-700 bg-violet-50 hover:bg-violet-100 transition-all shrink-0" title="Kelola kategori custom cashflow (tambah/edit/arsip)">
                                <Tags size={14} /> <span className="hidden sm:inline">Kelola Kategori</span>
                            </button>
                        )}
                    </div>
                    {tab === "IN" && (
                        <button onClick={() => setShowIncomeModal(true)} className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 transition-all shadow-sm shadow-emerald-500/30 shrink-0 w-full sm:w-auto ${BRAND_RING}`}>
                            <IconPlus /> Tambah Uang Masuk
                        </button>
                    )}
                    {tab === "OUT" && (
                        <button onClick={() => setShowModal(true)} className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-white ${BRAND_GRADIENT} ${BRAND_GRADIENT_HOVER} active:scale-95 transition-all shadow-sm shadow-violet-900/30 shrink-0 w-full sm:w-auto ${BRAND_RING}`}>
                            <IconPlus /> Tambah Pengeluaran
                        </button>
                    )}
                </div>

                {showFilter && <FilterPanel filter={currentFilter} onChange={handleFilterChange} onReset={handleFilterReset} direction={tab} nameOptions={nameOptions} customCategories={customCategories} />}

                {!loading && voidedCount > 0 && (
                    <div className="flex items-start gap-2.5 px-3.5 sm:px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 shadow-sm text-[12px] text-gray-600">                        <IconInfo />
                        {currentFilter.status === "ACTIVE" ? (
                            <span>
                                <b>{voidedCount} entry dari transaksi Batal</b> disembunyikan &amp; tidak dihitung ke saldo maupun total periode
                                {voidedAuditedCount > 0 && (
                                    <> — <b className="text-red-600">{voidedAuditedCount} di antaranya sudah diaudit</b>, perlu ditinjau ulang</>
                                )}.
                            </span>
                        ) : (
                            <span>Ada <b>{voidedCount} entry dibatalkan</b> di tab ini — ditandai abu-abu &amp; nominalnya dicoret. Entry ini <b>tidak dihitung</b> ke saldo maupun total periode, dan tidak bisa diaudit.</span>
                        )}
                        {currentFilter.status === "ACTIVE" && (
                            <button
                                onClick={() => handleFilterChange({ ...currentFilter, status: "VOIDED" })}
                                className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition shrink-0"
                            >
                                Lihat
                            </button>
                        )}
                    </div>
                )}

                {!loading && belumAuditActive && (
                    <div className="flex items-start gap-2.5 px-3.5 sm:px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 shadow-sm text-[12px] text-amber-700">                        <IconAlertTriangle />
                        <span>Menampilkan hanya entry yang <b>belum diaudit</b> di kedua tab (Masuk & Keluar).</span>
                        <button
                            onClick={() => { setFilterIn((prev) => ({ ...prev, audit: "ALL" })); setFilterOut((prev) => ({ ...prev, audit: "ALL" })); }}
                            className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-amber-700 bg-amber-100 hover:bg-amber-200 transition"
                        >
                            <IconX /> Hapus Filter
                        </button>
                    </div>
                )}

                {!loading && staleOnly && (
                    <div className="flex items-start gap-2.5 px-3.5 sm:px-4 py-3 rounded-xl bg-orange-50 border border-orange-200 shadow-sm text-[12px] text-orange-700">                        <IconAlertTriangle />
                        <span>Menampilkan hanya entry yang <b>sudah diaudit tapi harga transaksinya berubah</b>.</span>
                        <button onClick={() => setStaleOnly(false)} className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-orange-700 bg-orange-100 hover:bg-orange-200 transition">
                            <IconX /> Hapus Filter
                        </button>
                    </div>
                )}
                {tab === "IN" && (
                    <div className="flex items-start gap-2.5 px-3.5 sm:px-4 py-3 rounded-xl bg-blue-50 border border-blue-100 shadow-sm text-[12px] text-blue-700">                        <IconInfo />
                        <span>Klik baris untuk membuka sumbernya di <b>Riwayat Transaksi</b> atau <b>Service</b>. Uang masuk otomatis sync dari transaksi PAID & service DONE sejak <b>{startDateFormatted}</b>.</span>
                    </div>
                )}

                {/* Table */}
                <div ref={tableRef} className={`${CARD_BASE} overflow-hidden`}>

                    {/* Mobile card list (< sm) — same data & handlers as the table below */}
                    {/* ⬅️ PERF: cuma di-render di layar HP (dulu selalu di-render lalu disembunyikan CSS) */}
                    {isMobile && (
                        <div className="sm:hidden divide-y divide-gray-50">
                            {loading ? (
                                Array.from({ length: 5 }).map((_, i) => (
                                    <div key={i} className="p-4 animate-pulse space-y-2.5">
                                        <div className="flex items-center justify-between">
                                            <div className="h-3 w-20 bg-gray-100 rounded-full" />
                                            <div className="h-3 w-14 bg-gray-100 rounded-full" />
                                        </div>
                                        <div className="h-4 w-32 bg-gray-100 rounded-full" />
                                        <div className="h-5 w-24 bg-gray-100 rounded-full" />
                                    </div>
                                ))
                            ) : rows.length === 0 ? (
                                <div className="px-4 py-14 text-center">
                                    <div className="w-14 h-14 rounded-2xl bg-violet-50/60 border border-violet-100 flex items-center justify-center mx-auto mb-3 text-violet-200">{filterCount > 0 ? <Search size={26} /> : <Inbox size={26} />}</div>
                                    <p className="text-sm text-gray-400 font-medium">
                                        {filterCount > 0 ? `Tidak ada data yang cocok (${allRows.length} entry tersembunyi).` : `Belum ada data ${tab === "IN" ? "uang masuk" : "uang keluar"}.`}
                                    </p>
                                    {filterCount > 0 && (
                                        <button onClick={handleFilterReset} className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition">
                                            <IconX /> Reset Filter
                                        </button>
                                    )}
                                </div>
                            ) : (
                                paginatedRows.map((e) => (
                                    <CashflowMobileCard
                                        key={e.id}
                                        entry={e}
                                        busy={auditingId === e.id}
                                        canAudit={e.direction === "OUT" ? canAuditOut : true}
                                        onRowClick={handleRowClick}
                                        onAudit={toggleAudit}
                                        onPhoto={setDetailEntry}
                                        customCategories={customCategories}
                                    />
                                ))
                            )}
                        </div>
                    )}

                    {/* Desktop / tablet table (sm and up) */}
                    {/* ⬅️ PERF: cuma di-render di layar tablet/desktop */}
                    {!isMobile && (
                        <div className="hidden sm:block overflow-x-auto">
                            <table className="w-full text-sm" style={{ minWidth: 860 }}>
                                <thead>
                                    <tr className="bg-gray-50/80 dark:bg-white/[0.03] border-b-2 border-gray-100">
                                        {[
                                            { label: "Tanggal", align: "left" },
                                            { label: "Sumber", align: "left" },
                                            { label: "Metode", align: "left" },
                                            { label: tab === "IN" ? "Nama / Teknisi" : "Pengisi", align: "left" },
                                            { label: "Kategori", align: "left" },
                                            { label: "Nominal", align: "right" },
                                            { label: "Keterangan", align: "left" },
                                            { label: "Audit", align: "left" },
                                            { label: "Diaudit oleh", align: "left" },
                                            { label: "Waktu Audit", align: "center" },
                                        ].map((h, i) => (
                                            <th key={i} className={`px-3.5 py-3.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap text-${h.align} first:pl-5 last:pr-5`}>{h.label}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {loading ? (
                                        Array.from({ length: 6 }).map((_, i) => (
                                            <tr key={i} className="animate-pulse">
                                                {Array.from({ length: 10 }).map((__, j) => (
                                                    <td key={j} className="px-3.5 py-3.5"><div className="h-3 rounded-full bg-gray-100" style={{ width: j === 3 ? 100 : j === 5 ? 80 : 56 }} /></td>
                                                ))}
                                            </tr>
                                        ))
                                    ) : rows.length === 0 ? (
                                        <tr>
                                            <td colSpan={10} className="px-3.5 py-16 text-center">
                                                <div className="w-16 h-16 rounded-2xl bg-violet-50/60 border border-violet-100 flex items-center justify-center mx-auto mb-3 text-violet-200">{filterCount > 0 ? <Search size={30} /> : <Inbox size={30} />}</div>
                                                <p className="text-sm text-gray-400 font-medium">
                                                    {filterCount > 0 ? `Tidak ada data yang cocok (${allRows.length} entry tersembunyi).` : `Belum ada data ${tab === "IN" ? "uang masuk" : "uang keluar"}.`}
                                                </p>
                                                {filterCount > 0 && (
                                                    <button onClick={handleFilterReset} className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition">
                                                        <IconX /> Reset Filter
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ) : (
                                        paginatedRows.map((e, idx) => (
                                            <CashflowTableRow
                                                key={e.id}
                                                entry={e}
                                                zebra={idx % 2 === 1 ? "bg-gray-50/40 dark:bg-white/[0.02]" : ""}
                                                busy={auditingId === e.id}
                                                canAudit={e.direction === "OUT" ? canAuditOut : true}
                                                onRowClick={handleRowClick}
                                                onAudit={toggleAudit}
                                                onPhoto={setDetailEntry}
                                                customCategories={customCategories}
                                            />
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Pagination */}
                    {!loading && rows.length > 0 && (
                        <div className="px-4 sm:px-5 py-3.5 border-t border-gray-100 bg-gray-50/40 dark:bg-white/[0.02] flex items-center justify-between flex-wrap gap-3">
                            <p className="text-[11px] text-gray-400 font-medium">
                                Menampilkan <span className="font-bold text-gray-600">{(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, rows.length)}</span> dari <span className="font-bold text-gray-600">{rows.length}</span> entry
                                {rows.length !== allRows.length && <span className="text-gray-300"> (total {allRows.length})</span>}
                                {filterCount > 0 && <span className="text-amber-500"> · {filterCount} filter aktif</span>}
                            </p>
                            {totalPages > 1 && (
                                <div className="flex items-center gap-1">
                                    <button onClick={() => setCurrentPage(1)} disabled={safePage === 1} className="w-7 h-7 flex items-center justify-center rounded-full border border-gray-200 text-gray-500 bg-white hover:bg-gray-100 hover:border-gray-300 disabled:opacity-30 transition-all"><IconChevronsLeft /></button>
                                    <button onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={safePage === 1} className="w-7 h-7 flex items-center justify-center rounded-full border border-gray-200 text-gray-500 bg-white hover:bg-gray-100 hover:border-gray-300 disabled:opacity-30 transition-all"><IconChevronLeft /></button>
                                    {(() => {
                                        const pages: (number | "...")[] = [];
                                        if (totalPages <= 7) { for (let i = 1; i <= totalPages; i++) pages.push(i); }
                                        else {
                                            pages.push(1);
                                            if (safePage > 3) pages.push("...");
                                            const start = Math.max(2, safePage - 1);
                                            const end = Math.min(totalPages - 1, safePage + 1);
                                            for (let i = start; i <= end; i++) pages.push(i);
                                            if (safePage < totalPages - 2) pages.push("...");
                                            pages.push(totalPages);
                                        }
                                        return pages.map((p, i) =>
                                            p === "..." ? <span key={`d-${i}`} className="w-7 h-7 flex items-center justify-center text-[11px] text-gray-400">…</span>
                                                : <button key={p} onClick={() => setCurrentPage(p as number)} className={`w-7 h-7 flex items-center justify-center rounded-full text-xs font-semibold transition-all ${p === safePage ? `${BRAND_GRADIENT} text-white shadow-sm shadow-violet-900/20` : "border border-gray-200 text-gray-600 bg-white hover:bg-gray-100 hover:border-gray-300"}`}>{p}</button>
                                        );
                                    })()}
                                    <button onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages} className="w-7 h-7 flex items-center justify-center rounded-full border border-gray-200 text-gray-500 bg-white hover:bg-gray-100 hover:border-gray-300 disabled:opacity-30 transition-all"><IconChevronRight /></button>
                                    <button onClick={() => setCurrentPage(totalPages)} disabled={safePage === totalPages} className="w-7 h-7 flex items-center justify-center rounded-full border border-gray-200 text-gray-500 bg-white hover:bg-gray-100 hover:border-gray-300 disabled:opacity-30 transition-all"><IconChevronsRight /></button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Modal Awal Banner */}
                    {!loading && (
                        <ModalAwalBanner
                            entry={summary.modal_awal_entry}
                            onSet={() => setShowModalAwal(true)}
                            isWindowActive={new Date() <= new Date("2026-07-09T23:59:59+07:00")}
                        />
                    )}
                </div>
            </div>
        </DashboardLayout>
    );
}
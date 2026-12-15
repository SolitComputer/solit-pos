"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { UserRole, PERMISSIONS, hasPermission } from "@/lib/permissions";
import InventoryTable, { InventoryRow } from "@/components/inventory/InventoryTable";
import ConditionChecklist from "@/components/inventory/ConditionChecklist";
import { ConditionChecks, sanitizeConditionChecks } from "@/lib/conditionChecks";
import { getAuthUser } from "@/hooks/useAuthUser";
import { compressImage } from "@/lib/imageCompression";
import { Trophy, ThumbsUp, AlertTriangle, Wrench, Laptop, CheckCircle2, Lock, Camera, ClipboardList } from "lucide-react";
import MarketingBackButton from "@/components/marketing/MarketingBackButton";

// ─── Types ──────────────────────────────────────────────────────────────────
interface LaptopUnit {
    id: string;
    // ✅ SN-First: laptop_id nullable untuk SN Lepas (unit tanpa parent folder)
    laptop_id: string | null;
    serial_number: string;
    grade: "A" | "B" | "C";
    condition_note: string;
    purchase_price: number;
    official_price?: number;
    selling_price: number;
    status: string;
    notes: string;
    condition_checks?: ConditionChecks | null;
    condition_checked_by?: string | null;
    condition_checked_at?: string | null;
    created_at: string;
    reserved_by?: string;
    reserved_invoice?: string;
    being_prepared?: boolean;
    preparing_order_number?: string | null;
    branch?: "UTAMA" | "JOGJA" | null;
    // ✅ SN-First hybrid read: field identitas di unit-level (optional fallback
    //    kalau SN Lepas), parent laptop sebagai secondary source.
    laptop_name?: string | null;
    brand?: string | null;
    cpu?: string | null;
    ram?: string | null;
    storage?: string | null;
    display?: string | null;
    // ✅ Flag dari backend (Patch 7.1) — unit tanpa parent folder
    is_sn_lepas?: boolean;
    // ✅ Pre-computed effective fields dari backend (Patch 7.1)
    effective_laptop_name?: string | null;
    effective_brand?: string | null;
    effective_cpu?: string | null;
    effective_ram?: string | null;
    effective_storage?: string | null;
    effective_display?: string | null;
    effective_selling_price?: number;
    // Parent laptop — nullable fields untuk SN Lepas
    laptop?: {
        id: string | null;
        laptop_name: string | null;
        brand: string | null;
        cpu: string | null;
        ram: string | null;
        storage: string | null;
        display?: string | null;
        selling_price: number | null;
    };
}

// Aksesoris siap jual yang ditarik dari /api/accessories/ready — sudah difilter
// HDD & RAM, dan stok-nya dihitung di server dari unit berstatus TERSEDIA.
interface ReadyAccessory {
    id: string;
    name: string;
    category: string;
    sell_price: number;
    stok: number;
    stok_utama?: number; // ⬅️ BARU: stok unit cabang Utama
    stok_jogja?: number; // ⬅️ BARU: stok unit cabang Jogja
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmt = (n: number) => "Rp " + (n || 0).toLocaleString("id-ID");

// Harga Official = Harga Setor + markup tetap ini — SAMA dengan rumus di
// InventoryTable.tsx (tabel web) & inventoryExport.ts (export Data Barang).
// TIDAK dibaca dari kolom official_price di DB (banyak data lama tidak sinkron).
const OFFICIAL_PRICE_MARKUP = 300_000;

// ── Badge "NEW" — Barang Baru Masuk ─────────────────────────────────────────
// Sama pola dengan LaptopsContent.tsx (Data Barang) — dihitung read-time dari
// created_at unit, TTL 3 hari, tanpa perlu cron job untuk "matiin" badge-nya.
const NEW_BADGE_TTL_DAYS = 3;
const NEW_BADGE_TTL_MS = NEW_BADGE_TTL_DAYS * 24 * 60 * 60 * 1000;
const isNewArrival = (createdAt?: string | null) =>
    !!createdAt && Date.now() - new Date(createdAt).getTime() < NEW_BADGE_TTL_MS;

// ── Tema brand (dipakai konsisten di seluruh halaman) ────────────────────────
const BRAND_GRADIENT = "bg-gradient-to-br from-[#1a1545] to-[#0f0c29]";
const BRAND_GRADIENT_H = "bg-gradient-to-r from-[#1a1545] to-[#0f0c29]";

const GRADE_BADGE: Record<string, string> = {
    A: "bg-emerald-50 text-emerald-700 border-emerald-200",
    B: "bg-amber-50 text-amber-700 border-amber-200",
    C: "bg-red-50 text-red-700 border-red-200",
};

// Hanya SIAP_JUAL & RESERVED yang tampil di halaman ini — status HELD/PACKING
// dihilangkan karena sudah bisa dilihat lewat halaman Transaksi.
const STATUS_CONFIG: Record<string, { badge: string; dot: string; label: string }> = {
    SIAP_JUAL: { badge: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500", label: "Siap Jual" },
    RESERVED: { badge: "bg-violet-50 text-violet-700 border-violet-200", dot: "bg-violet-500", label: "Dipesan (DP)" },
};

// Input & select dibuat konsisten satu gaya — tinggi 10, radius xl, fokus violet.
const fieldBase =
    "h-10 w-full rounded-xl border border-gray-200 bg-gray-50/80 text-xs font-medium text-gray-700 " +
    "transition-all duration-200 focus:outline-none focus:border-violet-400 focus:bg-white " +
    "focus:ring-4 focus:ring-violet-400/10 hover:border-gray-300";
const selectCls = `${fieldBase} px-3 pr-8 cursor-pointer appearance-none`;

// ─── AlertModal ───────────────────────────────────────────────────────────────
function AlertModal({ message, onClose }: { message: string; onClose: () => void }) {
    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white rounded-3xl shadow-2xl ring-1 ring-black/5 w-full max-w-sm p-7 text-center animate-scaleIn">
                <div className="w-16 h-16 rounded-2xl bg-gray-100 flex items-center justify-center mx-auto mb-5">
                    <svg className="w-8 h-8 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                </div>
                <p className="text-gray-700 text-sm font-medium leading-relaxed mb-6">{message}</p>
                <button onClick={onClose} className={`w-full h-11 ${BRAND_GRADIENT_H} text-white rounded-xl text-sm font-semibold hover:opacity-90 transition-all duration-200 shadow-lg shadow-[#1a1545]/25 active:scale-[0.98]`}>OK</button>
            </div>
        </div>
    );
}

// ─── UnitInfoModal — pop-up detail saat item diklik ────────────────────────────
function UnitInfoModal({ unit, onClose }: { unit: LaptopUnit; onClose: () => void }) {
    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    const st = STATUS_CONFIG[unit.status];
    const GradeIcon = unit.grade === "A" ? Trophy : unit.grade === "B" ? ThumbsUp : AlertTriangle;

    // ✅ Hybrid read: prefer effective_* (pre-computed backend), fallback manual
    const effBrand = unit.effective_brand ?? unit.brand ?? unit.laptop?.brand ?? "—";
    const effCpu = unit.effective_cpu ?? unit.cpu ?? unit.laptop?.cpu ?? "—";
    const effDisplay = unit.effective_display ?? unit.display ?? unit.laptop?.display ?? "—";

    const rows: { label: string; value: React.ReactNode }[] = [
        { label: "Brand", value: effBrand || "—" },
        { label: "CPU", value: effCpu || "—" },
        { label: "Display", value: effDisplay || "—" },
        {
            label: "Grade", value: (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${GRADE_BADGE[unit.grade] || ""}`}>
                    <GradeIcon size={12} /> Grade {unit.grade}
                </span>
            )
        },
        // ✅ Badge SN Lepas di detail modal (konsisten Step 3-6)
        ...(unit.is_sn_lepas ? [{
            label: "Folder", value: (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-sky-50 text-sky-700 border-sky-200">
                    🆓 SN Lepas (tanpa folder)
                </span>
            )
        }] : []),
        ...(unit.being_prepared ? [{
            label: "Status Penyiapan", value: (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-orange-50 text-orange-700 border-orange-200">
                    <Wrench size={12} /> Sedang Disiapkan{unit.preparing_order_number ? ` (${unit.preparing_order_number})` : ""}
                </span>
            )
        }] : []),
        { label: "Harga Jual", value: <span className="font-bold text-gray-800">{fmt(unit.selling_price)}</span> },
        { label: "Kondisi", value: unit.condition_note || "—" },
        { label: "Catatan", value: unit.notes || "—" },
    ];

    return (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center animate-fadeIn">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl ring-1 ring-black/5 flex flex-col max-h-[92dvh] sm:mx-4 overflow-hidden animate-slideUp">
                <div className={`${BRAND_GRADIENT} px-5 py-5 flex-shrink-0`}>
                    <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <h3 className="font-bold text-white truncate text-[15px]">
                                {/* ✅ Hybrid read nama laptop */}
                                {unit.effective_laptop_name ?? unit.laptop_name ?? unit.laptop?.laptop_name ?? "—"}
                            </h3>
                            <div className="flex items-center gap-2 mt-2 flex-wrap">
                                <code className="font-mono text-[11px] text-gray-100 bg-white/10 ring-1 ring-white/10 px-2 py-0.5 rounded-md">{unit.serial_number}</code>
                                {/* ✅ Badge LEPAS inline di header modal */}
                                {unit.is_sn_lepas && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-400/30 text-white border border-sky-300/40">
                                        🆓 LEPAS
                                    </span>
                                )}
                                {st && (
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${st.badge}`}>
                                        <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} /> {st.label}
                                    </span>
                                )}
                            </div>
                        </div>
                        <button onClick={onClose} className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/20 transition active:scale-95">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                    </div>
                </div>

                <div className="overflow-y-auto flex-1 px-5 py-4">
                    <div className="bg-gray-50 rounded-2xl border border-gray-100 divide-y divide-gray-100">
                        {rows.map(row => (
                            <div key={row.label} className="flex items-center justify-between gap-3 px-4 py-3">
                                <span className="text-xs text-gray-400 flex-shrink-0">{row.label}</span>
                                <span className="text-xs font-medium text-gray-700 text-right">{row.value}</span>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="px-5 py-4 border-t border-gray-100 flex-shrink-0">
                    <button onClick={onClose} className="w-full h-11 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 transition active:scale-[0.98]">Tutup</button>
                </div>
            </div>
        </div>
    );
}

// ─── ConditionViewModal — "Cek Kondisi" read-only untuk sales (per SN) ─────────
function ConditionViewModal({ unit, checks, checkedBy, checkedAt, loading, onClose }: {
    unit: LaptopUnit;
    checks: ConditionChecks;
    checkedBy?: string | null;
    checkedAt?: string | null;
    loading: boolean;
    onClose: () => void;
}) {
    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    return (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center animate-fadeIn">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl ring-1 ring-black/5 flex flex-col max-h-[92dvh] sm:mx-4 overflow-hidden animate-slideUp">
                <div className={`${BRAND_GRADIENT} px-5 py-5 flex-shrink-0`}>
                    <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <h3 className="font-bold text-white truncate flex items-center gap-2">
                                <ClipboardList size={16} className="flex-shrink-0 text-white/80" /> Cek Kondisi
                            </h3>
                            <div className="flex items-center gap-2 mt-2 flex-wrap">
                                <span className="text-xs text-gray-200 truncate">
                                    {/* ✅ Hybrid read */}
                                    {unit.effective_laptop_name ?? unit.laptop_name ?? unit.laptop?.laptop_name ?? "—"}
                                </span>
                                <code className="font-mono text-[11px] text-gray-100 bg-white/10 ring-1 ring-white/10 px-2 py-0.5 rounded-md">{unit.serial_number}</code>
                                {/* ✅ Badge LEPAS */}
                                {unit.is_sn_lepas && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-400/30 text-white border border-sky-300/40">
                                        🆓 LEPAS
                                    </span>
                                )}
                            </div>
                        </div>
                        <button onClick={onClose} className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/20 transition active:scale-95">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                    </div>
                </div>

                <div className="overflow-y-auto flex-1 px-5 py-4 space-y-3">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-10 gap-3">
                            <div className="w-6 h-6 border-2 border-violet-200 border-t-violet-500 rounded-full animate-spin" />
                            <p className="text-sm text-gray-400">Memuat kondisi...</p>
                        </div>
                    ) : (
                        <>
                            {checkedBy ? (
                                <p className="text-[11px] text-gray-500 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5">
                                    Diisi oleh <span className="font-semibold text-gray-700">{checkedBy}</span>
                                    {checkedAt && <> · {new Date(checkedAt).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</>}
                                </p>
                            ) : (
                                <p className="text-[11px] text-amber-600 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5">
                                    Tes kondisi unit ini belum diisi oleh penanggung jawab.
                                </p>
                            )}
                            <ConditionChecklist value={checks} onChange={() => { }} readOnly />
                        </>
                    )}
                </div>

                <div className="px-5 py-4 border-t border-gray-100 flex-shrink-0">
                    <button onClick={onClose} className="w-full h-11 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 transition active:scale-[0.98]">Tutup</button>
                </div>
            </div>
        </div>
    );
}


// ─── SkeletonRows ─────────────────────────────────────────────────────────────
function SkeletonRows() {
    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-black/[0.02] overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="bg-gray-50 border-b border-gray-100">
                            {["No", "Laptop", "CPU", "RAM", "Storage", "Harga Jual", "SN", "SJ", "Aksi"].map(h => (
                                <th key={h} className="px-4 py-3.5 text-left">
                                    <div className="h-2.5 bg-gray-200 rounded-full w-16 animate-pulse" />
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {[...Array(6)].map((_, i) => (
                            <tr key={i} style={{ opacity: 1 - i * 0.13 }}>
                                {[...Array(9)].map((_, j) => (
                                    <td key={j} className="px-4 py-3.5"><div className="h-3 bg-gray-100 rounded-full w-16 animate-pulse" /></td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ─── StatCard ─────────────────────────────────────────────────────────────────
// RESPONSIVE: scale down padding, font, icon size di mobile (< sm)
function StatCard({ label, value, icon, color, bg, bar, dark = false }: {
    label: string; value: number; icon: React.ReactNode;
    color: string; bg: string; bar: string; dark?: boolean;
}) {
    return (
        <div className={`${bg} rounded-2xl border ${dark ? "border-white/10" : "border-gray-100"} shadow-sm ring-1 ${dark ? "ring-white/5 shadow-lg shadow-[#1a1545]/25" : "ring-black/[0.02]"} hover:shadow-lg ${dark ? "" : "hover:ring-black/5"} transition-all duration-300 p-3 sm:p-5 relative overflow-hidden group hover:-translate-y-1`}>
            {/* dekorasi lingkaran samar di pojok kanan atas — kasih dimensi */}
            <div className={`absolute -top-8 -right-8 w-24 h-24 rounded-full ${dark ? "bg-white/[0.06]" : "bg-black/[0.015]"} blur-2xl`} />
            <div className={`absolute bottom-0 left-0 right-0 h-1 ${bar} opacity-60 group-hover:opacity-100 transition-opacity`} />
            <div className="relative flex items-start justify-between gap-1.5 sm:gap-3">
                <div className="min-w-0">
                    {/* Label lebih kecil di HP agar tidak truncate */}
                    <p className={`text-[9px] sm:text-[10px] font-bold ${dark ? "text-white/60" : "text-gray-400"} uppercase tracking-wider leading-none mb-1.5 sm:mb-2.5 truncate`}>{label}</p>
                    {/* Angka scale down: text-xl di HP, text-3xl di desktop */}
                    <p className={`text-2xl sm:text-3xl font-black tracking-tight leading-none tabular-nums ${color}`}>{value}</p>
                </div>
                {/* Icon container scale down di HP */}
                <div className={`w-8 h-8 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl ${dark ? "bg-white/15 ring-1 ring-white/10" : bar} flex items-center justify-center flex-shrink-0 shadow-md opacity-90 group-hover:opacity-100 group-hover:scale-105 transition-all`}>
                    <span className="scale-75 sm:scale-100 flex items-center justify-center">{icon}</span>
                </div>
            </div>
        </div>
    );
}

// ─── TotalBar ─────────────────────────────────────────────────────────────────
// Harga Beli / Margin sengaja tidak ditampilkan di sini.
// RESPONSIVE: hapus flex-wrap + min-w, pakai divide-x konsisten, scale font
function TotalBar({ totalSelling, count }: { totalSelling: number; count: number }) {
    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-black/[0.02] px-4 sm:px-6 py-4 sm:py-5 flex divide-x divide-gray-100 animate-fadeUp">
            <div className="flex-1 pr-3 sm:pr-6 flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl ${BRAND_GRADIENT} flex items-center justify-center flex-shrink-0 shadow-md shadow-[#1a1545]/20`}>
                    <Laptop size={16} className="text-white" />
                </div>
                <div className="min-w-0">
                    <p className="text-[9px] sm:text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Total Unit (difilter)</p>
                    <p className="text-xl sm:text-3xl font-black bg-gradient-to-r from-[#1a1545] to-[#0f0c29] bg-clip-text text-transparent tabular-nums">{count}</p>
                </div>
            </div>
            <div className="flex-1 pl-3 sm:pl-6 flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-emerald-100 flex items-center justify-center flex-shrink-0">
                    <svg className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <rect x="2" y="6" width="20" height="12" rx="2" strokeWidth={2} />
                        <circle cx="12" cy="12" r="2.5" strokeWidth={2} />
                        <path strokeLinecap="round" strokeWidth={2} d="M6 12h.01M18 12h.01" />
                    </svg>
                </div>
                <div className="min-w-0">
                    <p className="text-[9px] sm:text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Total Harga Jual</p>
                    <p className="text-base sm:text-2xl font-black text-emerald-600 tabular-nums truncate">{fmt(totalSelling)}</p>
                </div>
            </div>
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
const SORT_LABELS: Record<string, string> = {
    DEFAULT: "Urutan Default",
    AZ: "Nama: A → Z",
    ZA: "Nama: Z → A",
    NAMA_ASC: "Nama: A → Z",
    NAMA_DESC: "Nama: Z → A",
    CPU_ASC: "CPU: A → Z",
    CPU_DESC: "CPU: Z → A",
    RAM_ASC: "RAM ↑",
    RAM_DESC: "RAM ↓",
    STORAGE_ASC: "Storage ↑",
    STORAGE_DESC: "Storage ↓",
    PRICE_ASC: "Harga: Rendah → Tinggi",
    PRICE_DESC: "Harga: Tinggi → Rendah",
    SN: "Urut SN",
    SN_ASC: "SN ↑",
    SN_DESC: "SN ↓",
    SIAP_ASC: "Status: Siap Jual Pertama",
    SIAP_DESC: "Status: Dipesan Pertama",
};

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
    return (
        <span className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg text-[11px] font-semibold bg-violet-50 text-violet-700 border border-violet-100 shadow-sm animate-fadeIn">
            {label}
            <button onClick={onRemove} className="hover:bg-violet-100 rounded p-0.5 transition">
                <svg className="w-3 h-3 text-violet-400 hover:text-violet-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
            </button>
        </span>
    );
}

// ─── Export helpers ───────────────────────────────────────────────────────────
// Dipakai oleh 3 tombol export: SN (per-unit), Qty Setor, dan Qty Official.
// Diletakkan di luar komponen (module scope) karena tidak butuh state apapun.
type ExportColDef = {
    header: string;
    width: number;
    align: "left" | "center" | "right";
    numFmt?: string;
};

async function buildAndDownloadExcel(opts: {
    sheetName: string;
    tableName: string;
    fileSuffix: string;
    colDefs: ExportColDef[];
    rows: (string | number)[][];
}) {
    const { default: ExcelJS } = await import("exceljs");
    const wb = new ExcelJS.Workbook();
    wb.creator = "Solit POS";
    wb.created = new Date();

    const ws = wb.addWorksheet(opts.sheetName, {
        pageSetup: { fitToPage: true, fitToWidth: 1, orientation: "landscape" },
    });

    ws.addTable({
        name: opts.tableName,
        ref: "A1",
        headerRow: true,
        totalsRow: false,
        style: { theme: "TableStyleMedium7", showRowStripes: true },
        columns: opts.colDefs.map((c) => ({ name: c.header, filterButton: true })),
        rows: opts.rows,
    });

    opts.colDefs.forEach((col, colIdx) => {
        ws.getColumn(colIdx + 1).width = col.width;
    });

    ws.eachRow((row, rowNumber) => {
        row.height = rowNumber === 1 ? 28 : 22;
        row.eachCell((cell, colNumber) => {
            const colDef = opts.colDefs[colNumber - 1];
            if (rowNumber > 1 && colDef) {
                cell.alignment = { vertical: "middle", horizontal: colDef.align };
                if (colDef.numFmt) cell.numFmt = colDef.numFmt;
            }
        });
    });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    a.download = `${opts.fileSuffix}_${dateStr}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// Kelompokkan unit per model laptop (laptop_id) — dipakai oleh 2 export Qty.
// Harga per model = rata-rata harga unit yang > 0 (unit dengan harga
// 0/kosong tidak ikut menggeser rata-rata).
function groupUnitsByLaptop(list: LaptopUnit[], getPrice: (u: LaptopUnit) => number) {
    const map = new Map<string, {
        laptop_name: string; brand: string; cpu: string; ram: string; storage: string;
        qty: number; priceSum: number; priceCount: number; is_sn_lepas?: boolean;
    }>();
    list.forEach(u => {
        // ✅ Hybrid read effective fields
        const effName = u.effective_laptop_name ?? u.laptop_name ?? u.laptop?.laptop_name ?? "—";
        const effBrand = u.effective_brand ?? u.brand ?? u.laptop?.brand ?? "—";
        const effCpu = u.effective_cpu ?? u.cpu ?? u.laptop?.cpu ?? "—";
        const effRam = u.effective_ram ?? u.ram ?? u.laptop?.ram ?? "—";
        const effStorage = u.effective_storage ?? u.storage ?? u.laptop?.storage ?? "—";

        // ✅ Grouping key: unit folder pakai laptop_id, SN Lepas group by
        //    effective spec signature (nama+cpu+ram+storage) supaya SN Lepas
        //    yang spesnya sama jadi 1 group — konsisten dengan folder match.
        const key = u.laptop_id || `LEPAS::${effName}::${effCpu}::${effRam}::${effStorage}`;
        const price = Number(getPrice(u)) || 0;
        const row = map.get(key);
        if (row) {
            row.qty += 1;
            if (price > 0) { row.priceSum += price; row.priceCount += 1; }
        } else {
            map.set(key, {
                laptop_name: effName,
                brand: effBrand,
                cpu: effCpu,
                ram: effRam,
                storage: effStorage,
                qty: 1,
                priceSum: price > 0 ? price : 0,
                priceCount: price > 0 ? 1 : 0,
                is_sn_lepas: !u.laptop_id, // tag group kalau asalnya SN Lepas
            });
        }
    });
    return Array.from(map.values());
}

// Tombol export kecil — dipakai 3x dengan label, warna, dan handler berbeda.
function ExportButton({ label, colorClass, loading, disabled, noData, onClick }: {
    label: string; colorClass: string; loading: boolean; disabled: boolean; noData: boolean; onClick: () => void;
}) {
    return (
        <button
            onClick={onClick}
            disabled={disabled}
            title={noData ? "Tidak ada data untuk di-export" : label}
            className={`flex items-center gap-1.5 text-xs font-semibold h-9 px-2.5 sm:px-3.5 rounded-xl border shadow-sm transition-all active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0 ${colorClass}`}
        >
            {loading ? (
                <svg className="w-3.5 h-3.5 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
            ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
            )}
            <span className="hidden sm:inline">{loading ? "Mengexport..." : label}</span>
        </button>
    );
}

function ReadyContent() {
    const [units, setUnits] = useState<LaptopUnit[]>([]);
    // Aksesoris siap jual (HDD & RAM) — tampil per-MODEL (bukan per-SN) di tabel
    // yang sama. Buat sales cukup nama, harga jual, dan stok tersedia.
    const [accessories, setAccessories] = useState<ReadyAccessory[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [exportingType, setExportingType] = useState<"sn" | "setor" | "official" | null>(null);
    const [userRole, setUserRole] = useState<UserRole | null>(null);

    // ── Filter ────────────────────────────────────────────────────────────────
    const [search, setSearch] = useState("");
    const [filterSN, setFilterSN] = useState("");
    const [filterStatus, setFilterStatus] = useState("ALL");
    const [filterBrand, setFilterBrand] = useState("ALL");
    const [filterRam, setFilterRam] = useState("ALL");
    const [filterPriceRange, setFilterPriceRange] = useState("ALL");
     const [filterPrepared, setFilterPrepared] = useState("ALL"); // ALL | YES | NO
    const [sortBy, setSortBy] = useState("DEFAULT");
    // ⬅️ BARU: tab Cabang (unit-level). Nyaring laptop per-SN & aksesoris per stok cabang.
    // Unit tanpa cabang hanya muncul di tab "Semua".
    const [branchTab, setBranchTab] = useState<"ALL" | "UTAMA" | "JOGJA">("ALL");

    const [alertMsg, setAlertMsg] = useState<string | null>(null);
    const [confirmTarget, setConfirmTarget] = useState<LaptopUnit | null>(null);
    const [confirmedUnitIds, setConfirmedUnitIds] = useState<Set<string>>(new Set());
    const [detailUnit, setDetailUnit] = useState<LaptopUnit | null>(null);

    const isPKL = userRole ? (userRole === "PKL" || userRole.startsWith("PKL_") || userRole.startsWith("PKL-")) : false;
    const canConfirmTx = userRole ? hasPermission(userRole, PERMISSIONS.EDIT_TRANSACTION) && !isPKL : false;
    // Sales & role lain yang boleh lihat unit → boleh buka "Cek Kondisi".
    // Juga jadi gate tombolnya: role di luar VIEW_UNITS tidak bisa fetch unit-nya
    // (GET /api/laptops/[id]/units di-gate VIEW_UNITS), jadi tombolnya disembunyikan.
    const canViewUnits = userRole ? hasPermission(userRole, PERMISSIONS.VIEW_UNITS) : false;

    // Modal "Cek Kondisi" (read-only) — kondisi per SN untuk sales.
    const [conditionUnit, setConditionUnit] = useState<LaptopUnit | null>(null);
    const [conditionData, setConditionData] = useState<{ checks: ConditionChecks; by?: string | null; at?: string | null } | null>(null);
    const [conditionLoading, setConditionLoading] = useState(false);

    // Ambil kondisi unit on-demand saat tombol diklik — reuse GET
    // /api/laptops/[id]/units (select * → bawa condition_checks + siapa pengisi,
    // sudah menyaring harga modal untuk non-private). Tidak perlu endpoint baru.
    const openCondition = async (u: LaptopUnit) => {
        setConditionUnit(u);
        setConditionData(null);
        setConditionLoading(true);
        try {
            const res = await fetch(`/api/laptops/${u.laptop_id}/units`);
            const json = await res.json();
            const found = (json.data ?? []).find((x: { id: string }) => x.id === u.id);
            setConditionData({
                checks: sanitizeConditionChecks(found?.condition_checks),
                by: found?.condition_checked_by ?? null,
                at: found?.condition_checked_at ?? null,
            });
        } catch {
            setConditionData({ checks: {}, by: null, at: null });
        } finally {
            setConditionLoading(false);
        }
    };

    useEffect(() => {
        getAuthUser().then(u => ({ success: true, user: u }))
            .then(r => setUserRole(r.user?.role ?? null))
            .catch(() => setUserRole(null));
    }, []);

    const fetchUnits = async () => {
        setIsLoading(true);
        try {
            // Ambil laptop (per-unit) & aksesoris siap jual (per-model) paralel.
            const [res, accRes] = await Promise.all([
                fetch("/api/laptops/ready-units"),
                fetch("/api/accessories/ready"),
            ]);
            const result = await res.json();
            if (result.success) {
                console.log("DEBUG ready-units raw:", (result.data || []).map((u: LaptopUnit) => ({
                    id: u.id,
                    sn: u.serial_number,
                    created_at: u.created_at,
                    is_new_calc: !!u.created_at && Date.now() - new Date(u.created_at).getTime() < 3 * 24 * 60 * 60 * 1000,
                })));
                const cleaned = (result.data || []).filter((u: LaptopUnit) => u.status === "SIAP_JUAL" || u.status === "RESERVED");
                setUnits(cleaned.map((u: LaptopUnit) => ({
                    ...u,
                    purchase_price: Math.round(Number(u.purchase_price) || 0),
                    selling_price: Math.round(Number(u.selling_price) || 0),
                })));
            }
            // Aksesoris: kalau gagal/403, daftar laptop tetap aman — cuma aksesoris kosong.
            const accJson = await accRes.json().catch(() => null);
            setAccessories(accJson?.success ? (accJson.data as ReadyAccessory[]) : []);
        } catch { setUnits([]); setAccessories([]); }
        finally { setIsLoading(false); }
    };

    useEffect(() => { fetchUnits(); }, []);

    const uniqueBrands = useMemo(() => {
        // ✅ Hybrid: SN Lepas pakai brand unit-level, unit folder pakai parent laptop
        const b = new Set(
            units.map(u => u.effective_brand ?? u.brand ?? u.laptop?.brand)
                .filter(Boolean) as string[]
        );
        return ["ALL", ...Array.from(b)];
    }, [units]);

    const uniqueRams = useMemo(() => {
        // ✅ Hybrid: SN Lepas pakai ram unit-level
        const r = new Set(
            units.map(u => u.effective_ram ?? u.ram ?? u.laptop?.ram)
                .filter(Boolean) as string[]
        );
        return ["ALL", ...Array.from(r).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0))];
    }, [units]);

    const handleSort = (asc: string, desc: string) => {
        setSortBy(prev => (prev === asc ? desc : asc));
    };

     const filtered = useMemo(() => {
        let list = [...units];
        // ⬅️ BARU: filter tab Cabang per-SN (unit-level). 1 kardus campur cabang
        // otomatis kebagi: SN Jogja muncul di tab Jogja, SN Utama di tab Utama.
        if (branchTab !== "ALL") {
            list = list.filter(u => u.branch === branchTab);
        }
        if (search.trim()) {
            const t = search.toLowerCase();
            // ✅ Hybrid: cari di effective fields (SN Lepas & unit folder sama2 ter-cover)
            list = list.filter(u => {
                const name = u.effective_laptop_name ?? u.laptop_name ?? u.laptop?.laptop_name ?? "";
                const brand = u.effective_brand ?? u.brand ?? u.laptop?.brand ?? "";
                const cpu = u.effective_cpu ?? u.cpu ?? u.laptop?.cpu ?? "";
                const ram = u.effective_ram ?? u.ram ?? u.laptop?.ram ?? "";
                const storage = u.effective_storage ?? u.storage ?? u.laptop?.storage ?? "";
                return name.toLowerCase().includes(t) ||
                    brand.toLowerCase().includes(t) ||
                    cpu.toLowerCase().includes(t) ||
                    ram.toLowerCase().includes(t) ||
                    storage.toLowerCase().includes(t);
            });
        }
        if (filterSN.trim()) {
            const snQ = filterSN.trim().toLowerCase();
            // ✅ SN Lepas fix: split jadi 2 behavior —
            //   - Unit folder: SN match → tampilkan semua unit di folder itu (group)
            //   - SN Lepas: SN match → tampilkan unit itu sendiri (standalone, no group)
            const matchedFolderIds = new Set(
                units
                    .filter(u => u.laptop_id && u.serial_number?.toLowerCase().includes(snQ))
                    .map(u => u.laptop_id)
                    .filter(Boolean) as string[]
            );
            const matchedLepasIds = new Set(
                units
                    .filter(u => !u.laptop_id && u.serial_number?.toLowerCase().includes(snQ))
                    .map(u => u.id)
            );
            list = list.filter(u =>
                (u.laptop_id && matchedFolderIds.has(u.laptop_id)) ||
                (!u.laptop_id && matchedLepasIds.has(u.id))
            );
        }
        if (filterStatus !== "ALL") {
            list = list.filter(u => u.status === filterStatus);
        }
        // ✅ Hybrid filter: SN Lepas brand/ram di unit-level
        if (filterBrand !== "ALL") list = list.filter(u => (u.effective_brand ?? u.brand ?? u.laptop?.brand) === filterBrand);
        if (filterRam !== "ALL") list = list.filter(u => (u.effective_ram ?? u.ram ?? u.laptop?.ram) === filterRam);
        if (filterPriceRange !== "ALL") {
            const ranges: Record<string, [number, number]> = {
                "1-2": [1_000_000, 2_000_000],
                "2-3": [2_000_000, 3_000_000],
                "3-4": [3_000_000, 4_000_000],
                "4+": [4_000_000, Infinity],
            };
            const [min, max] = ranges[filterPriceRange] ?? [0, Infinity];
            list = list.filter(u => u.selling_price >= min && u.selling_price < max);
        }
        if (filterPrepared === "YES") {
            list = list.filter(u => u.being_prepared);
        } else if (filterPrepared === "NO") {
            list = list.filter(u => !u.being_prepared);
        }

        // ✅ Hybrid helpers untuk sort — konsisten pattern
        const getName = (u: LaptopUnit) => u.effective_laptop_name ?? u.laptop_name ?? u.laptop?.laptop_name ?? "";
        const getCpu = (u: LaptopUnit) => u.effective_cpu ?? u.cpu ?? u.laptop?.cpu ?? "";
        const getRam = (u: LaptopUnit) => u.effective_ram ?? u.ram ?? u.laptop?.ram ?? "";
        const getStorage = (u: LaptopUnit) => u.effective_storage ?? u.storage ?? u.laptop?.storage ?? "";

        switch (sortBy) {
            case "AZ":
            case "NAMA_ASC":
                list.sort((a, b) => getName(a).localeCompare(getName(b), "id"));
                break;
            case "ZA":
            case "NAMA_DESC":
                list.sort((a, b) => getName(b).localeCompare(getName(a), "id"));
                break;
            case "CPU_ASC":
                list.sort((a, b) => getCpu(a).localeCompare(getCpu(b), "id"));
                break;
            case "CPU_DESC":
                list.sort((a, b) => getCpu(b).localeCompare(getCpu(a), "id"));
                break;
            case "RAM_ASC":
                list.sort((a, b) => getRam(a).localeCompare(getRam(b), "id", { numeric: true }));
                break;
            case "RAM_DESC":
                list.sort((a, b) => getRam(b).localeCompare(getRam(a), "id", { numeric: true }));
                break;
            case "STORAGE_ASC":
                list.sort((a, b) => getStorage(a).localeCompare(getStorage(b), "id", { numeric: true }));
                break;
            case "STORAGE_DESC":
                list.sort((a, b) => getStorage(b).localeCompare(getStorage(a), "id", { numeric: true }));
                break;
            case "PRICE_ASC":
                list.sort((a, b) => (a.selling_price || 0) - (b.selling_price || 0));
                break;
            case "PRICE_DESC":
                list.sort((a, b) => (b.selling_price || 0) - (a.selling_price || 0));
                break;
            case "SN":
            case "SN_ASC":
                list.sort((a, b) => (a.serial_number || "").localeCompare(b.serial_number || "", undefined, { numeric: true }));
                break;
            case "SN_DESC":
                list.sort((a, b) => (b.serial_number || "").localeCompare(a.serial_number || "", undefined, { numeric: true }));
                break;
            case "SIAP_ASC":
                list.sort((a, b) => (a.status === "SIAP_JUAL" ? 1 : 0) - (b.status === "SIAP_JUAL" ? 1 : 0));
                break;
            case "SIAP_DESC":
                list.sort((a, b) => (b.status === "SIAP_JUAL" ? 1 : 0) - (a.status === "SIAP_JUAL" ? 1 : 0));
                break;
            default: {
                const order: Record<string, number> = { SIAP_JUAL: 0, RESERVED: 1 };
                list.sort((a, b) => {
                    const d = (order[a.status] ?? 9) - (order[b.status] ?? 9);
                    if (d !== 0) return d;
                    // ✅ Hybrid read di default sort
                    return getName(a).localeCompare(getName(b), "id");
                });
            }
        }
        return list;
      }, [units, search, filterSN, filterStatus, filterBrand, filterRam, filterPriceRange, filterPrepared, sortBy, branchTab]);
    const counts = {
        all: units.length,
        siap: units.filter(u => u.status === "SIAP_JUAL").length,
        reserved: units.filter(u => u.status === "RESERVED").length,
    };

    const totalSelling = useMemo(() => filtered.reduce((sum, u) => sum + (u.selling_price || 0), 0), [filtered]);

    // ── Export SN — daftar per-unit lengkap dengan serial number ───────────────
    const exportSN = async () => {
        if (filtered.length === 0) return;
        setExportingType("sn");
        try {
            const colDefs: ExportColDef[] = [
                { header: "No", width: 6, align: "center" },
                { header: "Nama Laptop", width: 36, align: "left" },
                { header: "Brand", width: 14, align: "left" },
                { header: "CPU", width: 22, align: "left" },
                { header: "Display", width: 20, align: "left" },
                { header: "Serial Number", width: 24, align: "center" },
                // ✅ Kolom baru — tag "LEPAS" / "FOLDER" buat CEO aware
                { header: "Folder", width: 10, align: "center" },
                { header: "Grade", width: 12, align: "center" },
                { header: "Harga Setor", width: 18, align: "right", numFmt: '"Rp "#,##0' },
                { header: "Status", width: 16, align: "center" },
                { header: "Kondisi", width: 26, align: "left" },
                { header: "Catatan", width: 30, align: "left" },
            ];

            const rows = filtered.map((u, idx) => [
                idx + 1,
                // ✅ Hybrid read semua field laptop
                u.effective_laptop_name ?? u.laptop_name ?? u.laptop?.laptop_name ?? "—",
                u.effective_brand ?? u.brand ?? u.laptop?.brand ?? "—",
                u.effective_cpu ?? u.cpu ?? u.laptop?.cpu ?? "—",
                u.effective_display ?? u.display ?? u.laptop?.display ?? "—",
                u.serial_number ?? "—",
                // ✅ Tag LEPAS / FOLDER
                u.is_sn_lepas ? "LEPAS" : "FOLDER",
                `Grade ${u.grade}`,
                u.selling_price || 0,
                STATUS_CONFIG[u.status]?.label ?? u.status,
                u.condition_note ?? "—",
                u.notes ?? "—",
            ]);

            await buildAndDownloadExcel({
                sheetName: "Laptop Siap Jual - SN",
                tableName: "TabelSiapJualSN",
                fileSuffix: "SiapJual_SN",
                colDefs,
                rows,
            });
        } catch (err) {
            console.error("Export SN gagal:", err);
            setAlertMsg("Gagal export Excel. Coba lagi.");
        } finally {
            setExportingType(null);
        }
    };

    // ── Export Qty Setor — direkap per model laptop, harga pakai Harga Setor ───
    // (kalau harga per unit beda-beda, dipakai rata-ratanya)
    const exportQtySetor = async () => {
        if (filtered.length === 0) return;
        setExportingType("setor");
        try {
            const groups = groupUnitsByLaptop(filtered, u => u.selling_price ?? 0);
            const colDefs: ExportColDef[] = [
                { header: "No", width: 6, align: "center" },
                { header: "Nama Laptop", width: 36, align: "left" },
                { header: "Brand", width: 14, align: "left" },
                { header: "CPU", width: 22, align: "left" },
                { header: "RAM", width: 10, align: "center" },
                { header: "Storage", width: 16, align: "center" },
                { header: "Qty", width: 8, align: "center" },
                { header: "Harga Setor", width: 18, align: "right", numFmt: '"Rp "#,##0' },
                { header: "Total Setor", width: 20, align: "right", numFmt: '"Rp "#,##0' },
            ];

            const rows = groups.map((g, idx) => {
                const avgPrice = g.priceCount > 0 ? Math.round(g.priceSum / g.priceCount) : 0;
                return [idx + 1, g.laptop_name, g.brand, g.cpu, g.ram, g.storage, g.qty, avgPrice, avgPrice * g.qty];
            });

            await buildAndDownloadExcel({
                sheetName: "Qty - Harga Setor",
                tableName: "TabelQtySetor",
                fileSuffix: "SiapJual_QtySetor",
                colDefs,
                rows,
            });
        } catch (err) {
            console.error("Export Qty Setor gagal:", err);
            setAlertMsg("Gagal export Excel. Coba lagi.");
        } finally {
            setExportingType(null);
        }
    };

    // ── Export Qty Official — direkap per model laptop, harga pakai Harga Official ──
    const exportQtyOfficial = async () => {
        if (filtered.length === 0) return;
        setExportingType("official");
        try {
            // Harga Official dihitung dari Harga Setor unit + markup tetap,
            // BUKAN dari kolom official_price mentah — biar konsisten dgn tabel web.
            const groups = groupUnitsByLaptop(filtered, u => (u.selling_price ?? 0) + OFFICIAL_PRICE_MARKUP);
            const colDefs: ExportColDef[] = [
                { header: "No", width: 6, align: "center" },
                { header: "Nama Laptop", width: 36, align: "left" },
                { header: "Brand", width: 14, align: "left" },
                { header: "CPU", width: 22, align: "left" },
                { header: "RAM", width: 10, align: "center" },
                { header: "Storage", width: 16, align: "center" },
                { header: "Qty", width: 8, align: "center" },
                { header: "Harga Official", width: 18, align: "right", numFmt: '"Rp "#,##0' },
                { header: "Total Official", width: 20, align: "right", numFmt: '"Rp "#,##0' },
            ];

            const rows = groups.map((g, idx) => {
                const avgPrice = g.priceCount > 0 ? Math.round(g.priceSum / g.priceCount) : 0;
                return [idx + 1, g.laptop_name, g.brand, g.cpu, g.ram, g.storage, g.qty, avgPrice, avgPrice * g.qty];
            });

            await buildAndDownloadExcel({
                sheetName: "Qty - Harga Official",
                tableName: "TabelQtyOfficial",
                fileSuffix: "SiapJual_QtyOfficial",
                colDefs,
                rows,
            });
        } catch (err) {
            console.error("Export Qty Official gagal:", err);
            setAlertMsg("Gagal export Excel. Coba lagi.");
        } finally {
            setExportingType(null);
        }
    };

    const hasActiveFilter =
        search.trim() !== "" ||
        filterSN.trim() !== "" ||
        filterStatus !== "ALL" ||
        filterBrand !== "ALL" ||
        filterRam !== "ALL" ||
        filterPriceRange !== "ALL" ||
        filterPrepared !== "ALL" ||
        sortBy !== "DEFAULT";

    const resetFilters = () => {
        setSearch("");
        setFilterSN("");
        setFilterStatus("ALL");
        setFilterBrand("ALL");
        setFilterRam("ALL");
        setFilterPriceRange("ALL");
        setFilterPrepared("ALL");
        setSortBy("DEFAULT");
    };

    const laptopRows: InventoryRow[] = filtered.map(u => ({
        id: u.id,
        // ✅ Hybrid read: effective → unit → laptop → fallback
        laptop_name: u.effective_laptop_name ?? u.laptop_name ?? u.laptop?.laptop_name ?? "—",
        cpu: u.effective_cpu ?? u.cpu ?? u.laptop?.cpu ?? "",
        ram: u.effective_ram ?? u.ram ?? u.laptop?.ram ?? "",
        storage: u.effective_storage ?? u.storage ?? u.laptop?.storage ?? "",
        harga_modal: null,
        harga_jual: u.selling_price ?? 0,
        sumber: null,
        tanggal_masuk: null,
        sn: u.serial_number,
        branch: u.branch ?? null,
        stok_tersisa: 0,
        siap_jual: u.status === "SIAP_JUAL" ? 1 : 0,
        minus: 0,
        is_new: isNewArrival(u.created_at),
        // ✅ SN Lepas flag — kalau InventoryTable support, bakal render badge
        //    Kalau InventoryTable gak support (prop gak didefine), silently ignored
        is_sn_lepas: u.is_sn_lepas,
    } as InventoryRow & { is_sn_lepas?: boolean }));

    // ── Baris aksesoris (HDD & RAM) — per-MODEL, digabung ke tabel yang sama ──
    // Sales cuma lihat Nama + Harga Jual + Stok (lewat kolom SJ). Tanpa SN/CPU/
    // RAM/Storage → kolom itu dikosongkan. Karena id-nya BUKAN id unit laptop,
    // baris ini otomatis tidak terpengaruh onRowClick & renderActions (lihat
    // `filtered.find(...)` yang akan mengembalikan undefined → no-op).
    const laptopFilterActive =
        filterSN.trim() !== "" ||
        filterStatus !== "ALL" ||
        filterBrand !== "ALL" ||
        filterRam !== "ALL" ||
        filterPrepared !== "ALL";

    const accessoryRows: InventoryRow[] = laptopFilterActive
        ? [] // filter khusus laptop aktif → sembunyikan aksesoris biar hasil tidak campur
              : accessories
            .filter(a => {
                if (search.trim()) {
                    const t = search.toLowerCase();
                    if (!a.name.toLowerCase().includes(t) && !a.category.toLowerCase().includes(t)) return false;
                }
                if (filterPriceRange !== "ALL") {
                    const ranges: Record<string, [number, number]> = {
                        "1-2": [1_000_000, 2_000_000],
                        "2-3": [2_000_000, 3_000_000],
                        "3-4": [3_000_000, 4_000_000],
                        "4+": [4_000_000, Infinity],
                    };
                    const [min, max] = ranges[filterPriceRange] ?? [0, Infinity];
                    if (!(a.sell_price >= min && a.sell_price < max)) return false;
                }
                // ⬅️ BARU: tab Cabang — buang model yang tidak punya stok di cabang itu.
                if (branchTab === "UTAMA" && (a.stok_utama ?? 0) === 0) return false;
                if (branchTab === "JOGJA" && (a.stok_jogja ?? 0) === 0) return false;
                return true;
            })
            .map(a => {
                // ⬅️ BARU: stok yang ditampilkan ikut cabang aktif.
                const effStok = branchTab === "UTAMA" ? (a.stok_utama ?? 0)
                    : branchTab === "JOGJA" ? (a.stok_jogja ?? 0)
                        : a.stok;
                return {
                    id: a.id,
                    laptop_name: a.name,
                    category_name: a.category, // chip HDD/RAM di kolom Kategori
                    cpu: "",
                    ram: "",
                    storage: "",
                    harga_modal: null,
                    harga_jual: a.sell_price,
                    hide_official: true, // aksesoris tak punya konsep Harga Official
                    sumber: null,
                    tanggal_masuk: null,
                                      sn: null,
                    // ⬅️ BARU: aksesoris per-model → tunjukkan cabang yang sedang
                    // aktif di tab (kalau tab ALL, kosongkan biar nggak menyesatkan).
                    branch: branchTab === "UTAMA" ? "UTAMA" : branchTab === "JOGJA" ? "JOGJA" : null,
                    stok_tersisa: effStok,
                    siap_jual: effStok, // kolom SJ = stok tersedia aksesoris (cabang aktif)
                    minus: 0,
                };
            });

    const tableRows: InventoryRow[] = [...laptopRows, ...accessoryRows];

    // Ikon panah untuk <select> custom (karena appearance-none)
    const SelectArrow = () => (
        <svg className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
        </svg>
    );

    return (
        <>
            <style>{`
                @keyframes fadeIn  { from { opacity:0; transform:scale(0.95) }  to { opacity:1; transform:scale(1) } }
                @keyframes scaleIn { from { opacity:0; transform:scale(0.9) }   to { opacity:1; transform:scale(1) } }
                @keyframes slideIn { from { opacity:0; transform:translateX(-24px) } to { opacity:1; transform:translateX(0) } }
                @keyframes fadeUp  { from { opacity:0; transform:translateY(12px) }  to { opacity:1; transform:translateY(0) } }
                @keyframes slideUp { from { opacity:0; transform:translateY(100%) }  to { opacity:1; transform:translateY(0) } }
                .animate-fadeIn  { animation: fadeIn  0.25s ease-out; }
                .animate-scaleIn { animation: scaleIn 0.2s  ease-out; }
                .animate-slideIn { animation: slideIn 0.35s ease-out; }
                .animate-fadeUp  { animation: fadeUp  0.35s ease-out; }
                .animate-slideUp { animation: slideUp 0.3s  ease-out; }
                .table-scroll { scrollbar-width:thin; scrollbar-color:#cbd5e1 #f1f5f9; }
                .table-scroll::-webkit-scrollbar { height:6px; }
                .table-scroll::-webkit-scrollbar-track { background:#f8fafc; border-radius:10px; }
                .table-scroll::-webkit-scrollbar-thumb { background:#cbd5e1; border-radius:10px; }
                .data-row { transition: background 0.15s ease, transform 0.15s ease; }
                .data-row:hover { transform: translateX(1px); }
                .scrollbar-hide::-webkit-scrollbar { display: none; }
                .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
            `}</style>

            {/*
             * RESPONSIVE (main container):
             * - p-3 di HP supaya tabel punya lebih banyak ruang horizontal
             * - space-y-3 di HP supaya konten lebih compact
             */}
<main className="min-h-screen bg-gradient-to-b from-[#F7F7F8] via-[#F7F7F8] to-[#ECECF0] dark:from-[#090d16] dark:via-[#090d16] dark:to-[#0d1424] p-3 sm:p-6 lg:p-8">
                <div className="max-w-full mx-auto space-y-3 sm:space-y-5 lg:space-y-6">
                    <MarketingBackButton />

                    {/* ── Header ──────────────────────────────────────────────────────────────
                     * RESPONSIVE:
                     * - Header selalu 1 baris (tanpa flex-wrap)
                     * - Tombol di HP: ikon saja (teks hidden)
                     * - Baris tombol aksi horizontal-scroll (overflow-x-auto + scrollbar-hide)
                     *   supaya 3 tombol export + refresh tidak melebar/overflow di HP kecil
                     */}
                    <div className="flex items-center justify-between gap-2 sm:gap-3 animate-slideIn">
                        {/* Kiri: ikon + judul */}
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                            <div className={`w-1.5 h-9 sm:h-10 rounded-full ${BRAND_GRADIENT} flex-shrink-0`} />
                            <div className={`w-9 h-9 sm:w-11 sm:h-11 ${BRAND_GRADIENT} rounded-2xl flex items-center justify-center shadow-lg shadow-[#1a1545]/25 flex-shrink-0`}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                                    <path d="M9 12l2 2 4-4" />
                                    <rect x="2" y="3" width="20" height="14" rx="2" />
                                    <line x1="8" y1="21" x2="16" y2="21" />
                                    <line x1="12" y1="17" x2="12" y2="21" />
                                </svg>
                            </div>
                            <div className="min-w-0">
                                <h1 className="text-lg sm:text-2xl font-black text-gray-900 tracking-tight truncate">Barang Siap Jual</h1>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                    {!isLoading && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse flex-shrink-0" />}
                                    <p className="text-[11px] sm:text-xs text-gray-400 font-medium truncate">
                                        {isLoading ? "Memuat data..." : `${units.length} unit terdaftar`}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Kanan: tombol aksi — scrollable horizontal di HP biar gak overflow layar */}
                        <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0 overflow-x-auto scrollbar-hide max-w-[58vw] sm:max-w-none">
                            {/* 3 tombol export: SN (per-unit), Qty Setor, Qty Official */}
                            <ExportButton
                                label="Export SN"
                                colorClass="text-emerald-700 hover:text-emerald-900 border-emerald-200 bg-emerald-50 hover:bg-emerald-100"
                                loading={exportingType === "sn"}
                                disabled={exportingType !== null || filtered.length === 0}
                                noData={filtered.length === 0}
                                onClick={exportSN}
                            />
                            <ExportButton
                                label="Export Qty Setor"
                                colorClass="text-amber-700 hover:text-amber-900 border-amber-200 bg-amber-50 hover:bg-amber-100"
                                loading={exportingType === "setor"}
                                disabled={exportingType !== null || filtered.length === 0}
                                noData={filtered.length === 0}
                                onClick={exportQtySetor}
                            />
                            <ExportButton
                                label="Export Qty Official"
                                colorClass="text-blue-700 hover:text-blue-900 border-blue-200 bg-blue-50 hover:bg-blue-100"
                                loading={exportingType === "official"}
                                disabled={exportingType !== null || filtered.length === 0}
                                noData={filtered.length === 0}
                                onClick={exportQtyOfficial}
                            />

                            {/* Refresh: teks hanya tampil di ≥ sm */}
                            <button
                                onClick={fetchUnits}
                                className="flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-800 border border-gray-200 bg-white hover:bg-gray-50 shadow-sm h-9 px-2.5 sm:px-3.5 rounded-xl transition-all active:scale-[0.97] group flex-shrink-0"
                            >
                                <svg
                                    className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : "group-hover:rotate-180 transition-transform duration-500"}`}
                                    fill="none" stroke="currentColor" viewBox="0 0 24 24"
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                </svg>
                                <span className="hidden sm:inline">Refresh</span>
                            </button>
                        </div>
                    </div>

                    {/* ── Stat Cards ───────────────────────────────────────────────────────────
                     * RESPONSIVE: gap-2 di HP (lebih rapat), gap-3 di ≥ sm
                     */}
                    <div className="grid grid-cols-3 gap-2 sm:gap-3 animate-fadeUp">
                        <StatCard dark label="Total Unit" value={counts.all} icon={<Laptop size={18} className="text-white" />} color="text-white" bg={BRAND_GRADIENT} bar="bg-white/25" />
                        <StatCard label="Siap Jual" value={counts.siap} icon={<CheckCircle2 size={18} className="text-white" />} color="text-emerald-600" bg="bg-emerald-50" bar="bg-emerald-500" />
                        <StatCard label="Dipesan" value={counts.reserved} icon={<Lock size={18} className="text-white" />} color="text-violet-600" bg="bg-violet-50" bar="bg-violet-500" />
                    </div>

                                       {/* ⬅️ BARU: Tab Cabang — Semua / Cabang Utama / Cabang Jogja.
                        Per-SN untuk laptop, per stok cabang untuk aksesoris. Barang
                        yang unit-nya belum di-tag cabang hanya tampil di tab "Semua". */}
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-black/[0.02] p-1.5">
                        <div className="flex gap-1.5">
                            {([
                                { key: "ALL", label: "Semua", emoji: "" },
                                { key: "UTAMA", label: "Cabang Utama", emoji: "🏢" },
                                { key: "JOGJA", label: "Cabang Jogja", emoji: "📍" },
                            ] as const).map((t) => {
                                const active = branchTab === t.key;
                                let activeCls = "bg-gradient-to-r from-[#1a1545] to-[#0f0c29] text-white shadow-sm";
                                if (t.key === "UTAMA" && active) activeCls = "bg-slate-700 text-white shadow-sm";
                                if (t.key === "JOGJA" && active) activeCls = "bg-violet-600 text-white shadow-sm";
                                return (
                                    <button key={t.key} onClick={() => setBranchTab(t.key)}
                                        className={`flex-1 h-10 rounded-xl text-xs sm:text-sm font-semibold transition-all ${active ? activeCls : "text-gray-500 hover:bg-gray-50"}`}>
                                        {t.emoji && <span className="mr-1">{t.emoji}</span>}{t.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* ── Filter — disamakan dengan Data Barang ───────────── */}
                    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-black/[0.02] p-3.5 sm:p-4 space-y-3">
                        <div className="flex items-center gap-2">
                            <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2a1 1 0 01-.293.707L14 13.414V19a1 1 0 01-.553.894l-4 2A1 1 0 019 21v-7.586L3.293 6.707A1 1 0 013 6V4z" />
                            </svg>
                            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Filter &amp; Pencarian</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                            {/* Search umum — full width di mobile (col-span-2) */}
                            <div className="relative col-span-1 sm:col-span-2 lg:col-span-1">
                                <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                </svg>
                                <input
                                    type="text"
                                    placeholder="Cari nama, brand, CPU, RAM, storage..."
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                    className={`${fieldBase} pl-8 pr-3`}
                                />
                            </div>
                            {/* Search SN — full width di mobile (col-span-2) */}
                            <div className="relative col-span-1 sm:col-span-2 lg:col-span-1">
                                <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2a1 1 0 01-.293.707L13 13.414V19a1 1 0 01-.553.894l-4 2A1 1 0 017 21v-7.586L3.293 6.707A1 1 0 013 6V4z" />
                                </svg>
                                <input
                                    type="text"
                                    placeholder="Cari Serial Number..."
                                    value={filterSN}
                                    onChange={e => setFilterSN(e.target.value)}
                                    className={`${fieldBase} pl-8 pr-3`}
                                />
                            </div>
                            <div className="relative">
                                <select value={filterBrand} onChange={e => setFilterBrand(e.target.value)} className={selectCls}>
                                    {uniqueBrands.map(b => <option key={b} value={b}>{b === "ALL" ? "Semua Brand" : b}</option>)}
                                </select>
                                <SelectArrow />
                            </div>
                            <div className="relative">
                                <select value={filterRam} onChange={e => setFilterRam(e.target.value)} className={selectCls}>
                                    {uniqueRams.map(r => <option key={r} value={r}>{r === "ALL" ? "Semua RAM" : `RAM ${r}`}</option>)}
                                </select>
                                <SelectArrow />
                            </div>
                            <div className="relative">
                                <select value={filterPriceRange} onChange={e => setFilterPriceRange(e.target.value)} className={selectCls}>
                                    <option value="ALL">Semua Harga</option>
                                    <option value="1-2">Rp 1 jt – 2 jt</option>
                                    <option value="2-3">Rp 2 jt – 3 jt</option>
                                    <option value="3-4">Rp 3 jt – 4 jt</option>
                                    <option value="4+">Rp 4 jt ke atas</option>
                                </select>
                                <SelectArrow />
                            </div>
                            <div className="relative">
                                <select value={filterPrepared} onChange={e => setFilterPrepared(e.target.value)} className={selectCls}>
                                    <option value="ALL">Semua Status Penyiapan</option>
                                    <option value="YES">🔧 Sedang Disiapkan</option>
                                    <option value="NO">Belum/Tidak Disiapkan</option>
                                </select>
                                <SelectArrow />
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className="relative">
                                <select value={sortBy} onChange={e => setSortBy(e.target.value)} className={`${selectCls} w-auto min-w-[180px]`}>
                                    <option value="DEFAULT">Urutan Default</option>
                                    <option value="AZ">Nama: A → Z</option>
                                    <option value="ZA">Nama: Z → A</option>
                                    <option value="PRICE_ASC">Harga: Rendah → Tinggi</option>
                                    <option value="PRICE_DESC">Harga: Tinggi → Rendah</option>
                                    <option value="SN">Urut SN</option>
                                </select>
                                <SelectArrow />
                            </div>
                            {hasActiveFilter && (
                                <button
                                    onClick={resetFilters}
                                    className="h-10 px-3.5 bg-gray-100 text-gray-600 rounded-xl text-xs font-semibold hover:bg-gray-200 transition flex items-center gap-1.5 active:scale-[0.97] flex-shrink-0"
                                >
                                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
                                    Reset
                                </button>
                            )}
                        </div>

                        {/* Filter Chips */}
                        {hasActiveFilter && (
                            <div className="flex flex-wrap gap-1.5 pt-2.5 border-t border-gray-50">
                                {search && <FilterChip label={`Cari: "${search}"`} onRemove={() => setSearch("")} />}
                                {filterSN && <FilterChip label={`SN: "${filterSN}"`} onRemove={() => setFilterSN("")} />}
                                {filterStatus !== "ALL" && <FilterChip label={`Status: ${STATUS_CONFIG[filterStatus]?.label ?? filterStatus}`} onRemove={() => setFilterStatus("ALL")} />}
                                {filterBrand !== "ALL" && <FilterChip label={`Brand: ${filterBrand}`} onRemove={() => setFilterBrand("ALL")} />}
                                {filterRam !== "ALL" && <FilterChip label={`RAM: ${filterRam}`} onRemove={() => setFilterRam("ALL")} />}
                                {filterPriceRange !== "ALL" && <FilterChip label={filterPriceRange === "4+" ? "≥ Rp 4 jt" : `Rp ${filterPriceRange} jt`} onRemove={() => setFilterPriceRange("ALL")} />}
                                {filterPrepared !== "ALL" && <FilterChip label={filterPrepared === "YES" ? "Sedang Disiapkan" : "Belum Disiapkan"} onRemove={() => setFilterPrepared("ALL")} />}
                                {sortBy !== "DEFAULT" && <FilterChip label={`Sort: ${SORT_LABELS[sortBy] ?? sortBy}`} onRemove={() => setSortBy("DEFAULT")} />}
                            </div>
                        )}
                    </div>

                    {/* ── Table ────────────────────────────────────────────────────────────── */}
                    {isLoading ? (
                        <SkeletonRows />
                    ) : tableRows.length === 0 ? (
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-black/[0.02] flex flex-col items-center justify-center py-16 sm:py-20 gap-3">
                            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gray-100 flex items-center justify-center">
                                <Laptop size={32} className="text-gray-300" />
                            </div>
                            <div className="text-center px-4">
                                <p className="text-gray-600 font-bold text-sm">Tidak ada unit ditemukan</p>
                                <p className="text-gray-400 text-xs mt-1">
                                    {hasActiveFilter ? "Coba ubah atau reset filter di atas" : "Belum ada unit yang terdaftar"}
                                </p>
                            </div>
                            {hasActiveFilter && (
                                <button
                                    onClick={resetFilters}
                                    className="mt-1 h-9 px-4 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-semibold transition active:scale-[0.97]"
                                >
                                    Reset Filter
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm ring-1 ring-black/[0.02] overflow-hidden">
                            {/* RESPONSIVE: bungkus InventoryTable dengan overflow-x-auto sendiri,
                                supaya tabel bisa discroll horizontal di HP tanpa merusak rounded corner card */}
                            <div className="overflow-x-auto table-scroll">
                                                         <InventoryTable
                                    rows={tableRows}
                                    canSeePrivate={false}
                                    canSeeStock={false}
                                    showBranch
                                    sortBy={sortBy}
                                    onSort={handleSort}
                                    onRowClick={(row) => {
                                        const u = filtered.find(x => x.id === row.id);
                                        if (u) setDetailUnit(u);
                                    }}
                                    renderActions={(row) => {
                                        const u = filtered.find(x => x.id === row.id);
                                        if (!u) return null;
                                        const st = STATUS_CONFIG[u.status];
                                        const isPending = u.status === "RESERVED";
                                        return (
                                            <div className="flex items-center gap-1.5">
                                                {canViewUnits && (
                                                    <button
                                                        onClick={() => openCondition(u)}
                                                        title="Lihat hasil tes kondisi unit ini"
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-600 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition active:scale-95 whitespace-nowrap"
                                                    >
                                                        <ClipboardList size={12} /> Cek Kondisi
                                                    </button>
                                                )}
                                                {st && (
                                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border whitespace-nowrap ${st.badge}`}>
                                                        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${st.dot}`} />
                                                        {st.label}
                                                    </span>
                                                )}
                                                {u.being_prepared && (
                                                    <span
                                                        title={u.preparing_order_number ? `Sedang di penyiapan ${u.preparing_order_number}` : undefined}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border whitespace-nowrap bg-orange-50 text-orange-700 border-orange-200"
                                                    >
                                                        <Wrench size={10} className="flex-shrink-0" />
                                                        Sedang Disiapkan
                                                    </span>
                                                )}
                                                {isPending && canConfirmTx && !confirmedUnitIds.has(u.id) && (
                                                    <button
                                                        onClick={() => setConfirmTarget(u)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-600 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition active:scale-95"
                                                    >
                                                        <CheckCircle2 size={12} /> Lunas
                                                    </button>
                                                )}
                                                {isPending && confirmedUnitIds.has(u.id) && (
                                                    <span className="px-2.5 py-1.5 text-[11px] font-semibold text-gray-400 bg-gray-50 border border-gray-200 rounded-lg flex items-center gap-1">
                                                        <svg className="w-3 h-3 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                                        </svg>
                                                        Lunas
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    }}
                                />
                            </div>

                            {/*
                             * RESPONSIVE (footer tabel):
                             * - px-3 di HP (dikurangi dari px-4)
                             * - text-xs — lebih mudah dibaca di HP
                             * - flex-wrap biar teks & badge "(difilter)" gak mepet/overflow di layar sempit
                             */}
                            <div className="px-3 sm:px-4 py-3 border-t border-gray-100 bg-gray-50/60 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                                <p className="text-xs text-gray-400">
                                    Menampilkan{" "}
                                    <span className="font-bold text-gray-600">{tableRows.length}</span>
                                    {" "}dari{" "}
                                    <span className="font-bold text-gray-600">{units.length + accessories.length}</span>
                                    {" "}unit
                                    {hasActiveFilter && <span className="ml-1 text-gray-400">(difilter)</span>}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* ── Total Nominal ──────────────────────────────────────────────────────── */}
                    {!isLoading && filtered.length > 0 && (
                        <TotalBar totalSelling={totalSelling} count={filtered.length} />
                    )}

                </div>
            </main>

            {/* ── Modals ──────────────────────────────────────────────────────────────── */}
            {alertMsg && <AlertModal message={alertMsg} onClose={() => setAlertMsg(null)} />}

            {detailUnit && <UnitInfoModal unit={detailUnit} onClose={() => setDetailUnit(null)} />}

            {conditionUnit && (
                <ConditionViewModal
                    unit={conditionUnit}
                    checks={conditionData?.checks ?? {}}
                    checkedBy={conditionData?.by}
                    checkedAt={conditionData?.at}
                    loading={conditionLoading}
                    onClose={() => { setConditionUnit(null); setConditionData(null); }}
                />
            )}

            {confirmTarget && (
                <ConfirmPaymentModal
                    unit={confirmTarget}
                    onClose={() => setConfirmTarget(null)}
                    onSuccess={() => {
                        setConfirmedUnitIds(prev => new Set([...prev, confirmTarget.id]));
                        setAlertMsg("Pembayaran dikonfirmasi, transaksi PAID");
                        fetchUnits();
                    }}
                />
            )}
        </>
    );
}

export default function ReadyPage() {
    return (
        <DashboardLayout>
            <ReadyContent />
        </DashboardLayout>
    );
}

// ─── ConfirmPaymentModal ──────────────────────────────────────────────────────
function ConfirmPaymentModal({ unit, onClose, onSuccess }: {
    unit: LaptopUnit; onClose: () => void; onSuccess: () => void;
}) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [paymentProof, setPaymentProof] = useState<string | null>(null);
    const [uploadingProof, setUploadingProof] = useState(false);

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    const handleProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const rawFile = e.target.files?.[0];
        if (!rawFile) return;
        setUploadingProof(true);
        setError("");
        try {
            const file = await compressImage(rawFile, { maxSizeMB: 1, maxWidthOrHeight: 1600 });
            const formData = new FormData();
            formData.append("file", file);
            formData.append("invoice", unit.reserved_invoice || "proof");
            const res = await fetch("/api/receipt/upload-image", { method: "POST", body: formData });
            const result = await res.json();
            if (res.ok && result.url) {
                setPaymentProof(result.url);
            } else {
                setError(result.error || result.message || "Gagal upload foto");
            }
        } catch (err: any) {
            setError(err?.message || "Gagal upload foto");
        } finally {
            setUploadingProof(false);
        }
    };

    const handleConfirm = async () => {
        if (!unit.reserved_invoice) { setError("Invoice tidak ditemukan"); return; }
        if (!unit.serial_number) { setError("Serial number tidak ditemukan"); return; }
        setLoading(true); setError("");
        try {
            const res = await fetch("/api/units/confirm-payment", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    invoice_number: unit.reserved_invoice,
                    serial_number: unit.serial_number,
                    payment_photo: paymentProof || null,
                }),
            });
            const result = await res.json();
            if (!result.success) { setError(result.message || "Gagal"); return; }
            onSuccess(); onClose();
        } catch { setError("Terjadi kesalahan koneksi"); }
        finally { setLoading(false); }
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center animate-fadeIn">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl ring-1 ring-black/5 flex flex-col max-h-[92dvh] sm:mx-4 overflow-hidden animate-slideUp">

                <div className={`${BRAND_GRADIENT} px-5 py-5 flex-shrink-0`}>
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="w-11 h-11 bg-white/20 ring-1 ring-white/10 rounded-2xl flex items-center justify-center">
                                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            </div>
                            <div>
                                <h3 className="font-bold text-white">Konfirmasi Lunas</h3>
                                <p className="text-xs text-gray-300 mt-0.5">Transaksi akan menjadi PAID</p>
                            </div>
                        </div>
                        <button onClick={onClose} className="w-9 h-9 flex items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/20 transition active:scale-95">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                </div>

                <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
                    <div className="bg-gray-50 rounded-2xl border border-gray-100 divide-y divide-gray-100">
                        {[
                            {
                                label: "Status",
                                value: (
                                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border bg-violet-50 text-violet-700 border-violet-200">
                                        <span className="w-1.5 h-1.5 rounded-full bg-violet-500 animate-pulse" />
                                        DP
                                    </span>
                                )
                            },
                            { label: "Invoice", value: <span className="text-xs font-mono font-semibold text-gray-700">{unit.reserved_invoice || "—"}</span> },
                            { label: "Dipesan oleh", value: <span className="text-xs font-semibold text-gray-800">{unit.reserved_by || "—"}</span> },
                            { label: "Laptop", value: <span className="text-xs font-semibold text-gray-800">{unit.laptop?.laptop_name || "—"}</span> },
                            { label: "Serial Number", value: <code className="text-xs font-mono bg-gray-100 px-2 py-0.5 rounded-md text-gray-800">{unit.serial_number || "—"}</code> },
                            { label: "Harga Jual", value: <span className="text-sm font-bold text-gray-800">Rp {(unit.selling_price || 0).toLocaleString("id-ID")}</span> },
                        ].map(row => (
                            <div key={row.label} className="flex items-center justify-between px-4 py-2.5">
                                <span className="text-xs text-gray-400">{row.label}</span>
                                {row.value}
                            </div>
                        ))}
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-gray-500 mb-1.5">
                            Bukti Pembayaran <span className="text-gray-400 font-normal">(opsional)</span>
                        </label>
                        <input ref={fileInputRef} type="file" accept="image/*" onChange={handleProofUpload} className="hidden" />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={uploadingProof}
                            className={`w-full h-11 border-2 border-dashed rounded-xl text-xs font-medium transition flex items-center justify-center gap-2 ${paymentProof
                                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                : "border-gray-200 bg-gray-50 text-gray-500 hover:border-gray-300 hover:bg-gray-100"
                                }`}
                        >
                            {uploadingProof ? (
                                <><div className="w-3.5 h-3.5 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" />Mengupload...</>
                            ) : paymentProof ? (
                                <><CheckCircle2 size={14} /> Foto terupload — klik untuk ganti</>
                            ) : (
                                <><Camera size={14} /> Upload foto bukti bayar</>
                            )}
                        </button>
                    </div>

                    <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 flex gap-2">
                        <svg className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                        </svg>
                        <p className="text-xs text-amber-700">
                            Konfirmasi akan mengubah status menjadi <strong>PAID</strong> dan unit menjadi <strong>SOLD</strong>. Tidak dapat dibatalkan.
                        </p>
                    </div>

                    {error && (
                        <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 flex items-center gap-2">
                            <svg className="w-4 h-4 text-red-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01" />
                            </svg>
                            <p className="text-xs text-red-700">{error}</p>
                        </div>
                    )}
                </div>

                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 flex-shrink-0">
                    <button onClick={onClose} className="flex-1 h-11 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 transition active:scale-[0.98]">
                        Batal
                    </button>
                    <button
                        onClick={handleConfirm}
                        disabled={loading || uploadingProof}
                        className={`flex-1 h-11 ${BRAND_GRADIENT_H} text-white rounded-xl text-sm font-semibold hover:opacity-90 transition disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-[#1a1545]/25 active:scale-[0.98]`}
                    >
                        {loading ? (
                            <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Memproses...</>
                        ) : (
                            <><CheckCircle2 size={16} /> Konfirmasi Lunas</>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
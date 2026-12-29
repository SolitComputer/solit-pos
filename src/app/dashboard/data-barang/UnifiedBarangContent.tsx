"use client";

import { useEffect, useState, useCallback, useMemo, useDeferredValue, useRef } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { Laptop as LaptopIcon, Wrench, History as HistoryIcon, RotateCcw, SlidersHorizontal, ArrowUpDown, Search, X, ChevronDown, ChevronUp, Maximize2, Minimize2 } from "lucide-react";
import BarcodeModal from "@/components/ui/BarcodeModal";
import AddUnitModal, { CreatedUnit } from "@/components/inventory/AddUnitModal";
import UnitDetailModal, { UnitDetailData } from "@/components/inventory/UnitDetailModal";
import AddUnitModalAccessory from "@/components/inventory/AddUnitModalAccessory";
import AddUnitSnFirstModal from "@/components/inventory/AddUnitSnFirstModal";
import AddFolderOnlyModal from "@/components/inventory/AddFolderOnlyModal";
import AccessoryUnitDetailModal, { AccessoryUnitDetailData } from "@/components/inventory/AccessoryUnitDetailModal";
import ConditionChecklist from "@/components/inventory/ConditionChecklist";
import { ConditionChecks, isConditionCheckCategory, sanitizeConditionChecks } from "@/lib/conditionChecks";
import { getAuthUser } from "@/hooks/useAuthUser";
import { usePagePermission } from "@/hooks/usePagePermission";
import * as XLSX from "xlsx-js-style";
import {
    UserRole, hasAnyRole, PERMISSIONS,
    LAPTOP_DELETE_ROLES, ACCESSORY_CREATE_ROLES, ACCESSORY_EDIT_ROLES, ACCESSORY_DELETE_ROLES,
    ACCESSORY_AUDIT_ROLES,
    BARANG_PRIVATE_VIEW_ROLES, BARANG_FULL_ACCESS_ROLES, SO_ROLES, SO_RESET_ROLES, SO_LIMITED_USER_IDS, canSoLaptop,
    canEditConditionChecks, isBarangBasicViewOnly, canViewHargaModal,
} from "@/lib/permissions";

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════
type ItemType = "LAPTOP" | "AKSESORIS";

interface LaptopUnitLite {
    id: string; serial_number: string; status: string;
    qc_status?: string | null; // ⬅️ BARU: "NEEDS_QC" = unit sedang di antrian Team QC
    purchase_price?: number; sparepart_cost?: number;
    source?: string | null; created_at?: string;
    is_pedagang_listed?: boolean;
    msj_group_id?: string | null; // terisi = unit sudah masuk Kelompok MSJ
    so_at?: string | null; so_by?: string | null;       // SO per-unit (progress X/Y)
    audited_at?: string | null; audited_by?: string | null; // Audit per-unit (progress X/Y)
    branch?: "UTAMA" | "JOGJA" | null; // ⬅️ BARU: cabang per unit
}
interface LaptopRaw {
    id: string; laptop_name: string | null; category_id?: string | null; category_name?: string | null;
    brand: string; cpu: string; ram: string; storage: string; gpu: string; display: string;
    condition_note: string; selling_price: number; notes: string; created_at: string;
    condition_checks?: ConditionChecks | null;
    audited_at?: string | null; audited_by?: string | null;
    so_at?: string | null; so_by?: string | null;
    laptop_units?: LaptopUnitLite[];
}
interface AccessoryUnitLite {
    id: string; serial_number: string; condition: string; status: string;
    buy_price?: number; selling_price?: number; created_at?: string;
    source?: string | null; // asal barang per unit (parity dengan laptop)
    msj_group_id?: string | null; // terisi = unit sudah masuk Kelompok MSJ
    so_at?: string | null; so_by?: string | null; // SO per-unit (progress X/Y)
    audited_at?: string | null; audited_by?: string | null; // Audit per-unit (progress X/Y)
    branch?: "UTAMA" | "JOGJA" | null; // ⬅️ BARU: cabang per unit
}
interface AccessoryRaw {
    id: string; name: string | null; category: string; brand: string | null; spec: string | null;
    buy_price?: number; sell_price: number; stock: number; notes: string | null; created_at: string;
    audited_at?: string | null; audited_by?: string | null;
    so_at?: string | null; so_by?: string | null;
    accessory_units?: AccessoryUnitLite[];
}

interface UnifiedRow {
    id: string; tipe: ItemType; nama: string;
    kategori: string | null; kategori_id?: string | null;
    brand: string | null; cpu: string | null; ram: string | null; storage: string | null; spek: string | null;
    harga_modal: number | null; harga_modal_note?: string; modal_sparepart: number | null;
    harga_jual: number; total_jual: number | null; gross_profit: number | null;
    sumber: string | null; tanggal_masuk: string | null;
    sn: string | null; sn_note?: string;
    stok_tersedia: number | null; siap_jual: number | null; minus: number | null; minus_siap_jual: number | null; // laptop (ST/SJ/M/MSJ)
    stok: number | null; // aksesoris
    so_at: string | null; so_by: string | null;
    audited_at: string | null; audited_by: string | null;
    // Progress per-unit "X/Y" — X = unit aktif yang sudah SO/Audit, Y = total
    // unit aktif. Dihitung di normalizeLaptop/normalizeAccessory dari status
    // per-unit, bukan dari flag model-level so_at/audited_at di atas.
    so_done: number; audit_done: number;
    // Jumlah unit aktif yang sedang dipinjam (APPROVED). Dihitung belakangan
    // setelah fetch /api/item-loans/active-units — penanda saja, bukan stok.
    pinjam_done: number;
    unit_id?: string; unit_count: number;

    is_pedagang_listed?: boolean; // laptop: true kalau ADA unit aktif yang masuk Pricelist Pedagang
    branch: "UTAMA" | "JOGJA" | "CAMPURAN" | null; // ⬅️ BARU: ringkasan cabang dari unit aktif
    is_empty_folder?: boolean; // ⬅️ BARU (Step 3): folder kosong (identitas detail NULL)
    is_sn_lepas?: boolean;     // ⬅️ BARU (Step 3): pseudo-row untuk SN Lepas (laptop_id/accessory_id=NULL)
    qc_pending: number;        // ⬅️ BARU (Point 5): jumlah unit aktif yang qc_status === "NEEDS_QC"
    raw: LaptopRaw | AccessoryRaw;
}

interface HistoryEntry { id: string; action: string; by: string; at: string; notes?: string | null }

// ═══════════════════════════════════════════════════════════════════════════
// KONSTANTA & HELPERS
// ═══════════════════════════════════════════════════════════════════════════
const fmt = (n: number) => "Rp " + (n || 0).toLocaleString("id-ID");
const Dash = () => <span className="text-zinc-300">-</span>;

// Sistem cuma kenal 2 "keluarga" kategori sekarang: LAPTOP & bukan-LAPTOP
// (Aksesoris). Perbandingan di-trim & case-insensitive supaya kategori lama
// yang field `type`-nya kepencet beda kapital/ada spasi nyempil (mis. hasil
// insert sebelum form Tambah Kategori disederhanakan) TETAP kehitung Aksesoris,
// bukan malah "hilang" dari kedua filter sekaligus.
function isLaptopCategoryType(type?: string | null, name?: string | null): boolean {
    const t = (type ?? "").trim().toUpperCase();
    if (t === "LAPTOP" || t === "PC") return true;
    // Kategori "PC" dibuat lewat modal Tambah Kategori yang TIDAK punya input
    // Tipe — kolom `type` di database untuk kategori ini hampir pasti kosong.
    // Fallback: cek NAMA kategori juga, supaya kategori bernama persis "PC"
    // tetap dianggap Laptop.
    return (name ?? "").trim().toUpperCase() === "PC";
}

// TTL audit BEDA antara laptop (2 hari) & aksesoris (3 hari) — ini business
// rule yang SUDAH ADA masing-masing di komponen asli, disatukan di sini biar
// tabel gabungan tetap konsisten dengan behavior lama, bukan diseragamkan.
const LAPTOP_AUDIT_TTL_MS = 2 * 24 * 60 * 60 * 1000;
const ACCESSORY_AUDIT_TTL_MS = 3 * 24 * 60 * 60 * 1000;
function isAuditActive(row: Pick<UnifiedRow, "tipe" | "audited_at">): boolean {
    if (!row.audited_at) return false;
    const ttl = row.tipe === "LAPTOP" ? LAPTOP_AUDIT_TTL_MS : ACCESSORY_AUDIT_TTL_MS;
    return Date.now() - new Date(row.audited_at).getTime() < ttl;
}

// SO aktif = so_at terisi DAN BUKAN sentinel reset. TIDAK ada auto-reset
// berdasarkan waktu — unit yang sudah di-SO tetap "Sudah SO" (biru) selamanya
// sampai Admin pencet tombol Reset SO manual di halaman Data Barang, yang
// akan set so_at ke SO_RESET_SENTINEL (badge jadi "SO Ulang" kuning).
// Threshold "2001-01-01" dipakai sebagai cutoff — timestamp sentinel
// (2000-01-01) dan sebelumnya dianggap "sudah di-reset".
const isSoActive = (soAt?: string | null): boolean => {
    if (!soAt) return false;
    return soAt > "2001-01-01";
};

// ── Helper per-unit untuk progress X/Y ─────────────────────────────────────
// Logika reset:
//  • Audit unit laptop  → TTL 2 hari sejak audited_at (otomatis).
//  • SO unit (laptop & aksesoris) → MANUAL. Aktif sejak di-SO sampai Admin
//    pencet tombol Reset SO (set so_at ke sentinel = badge "SO Ulang").
function isUnitAuditActiveLaptop(u: LaptopUnitLite): boolean {
    return !!u.audited_at && Date.now() - new Date(u.audited_at).getTime() < LAPTOP_AUDIT_TTL_MS;
}
function isUnitSoActive(soAt?: string | null): boolean {
    // Sejalan dgn isSoActive di atas — tidak ada auto-reset waktu, hanya
    // sentinel. so_at = "2000-01-01" (sentinel) = sudah di-reset manual.
    if (!soAt) return false;
    return soAt > "2001-01-01";
}
// Arsip MANUAL hanya boleh muncul saat stok BENAR-BENAR habis (0 semua).
function isStockEmpty(row: UnifiedRow): boolean {
    const stok = row.tipe === "LAPTOP" ? (row.stok_tersedia ?? 0) : (row.stok ?? 0);
    return stok === 0;
}

// ⬅️ UPDATE (2026-12-07): generalisasi dari "RETURNED only" → "SEMUA OUT_STATUSES".
// Konsisten dengan prinsip Rayhan: barang keluar fisik (SOLD/TERJUAL/KELUAR/
// RETURNED/RESERVED/HELD/PACKING/PENDING) WAJIB keluar dari Data Barang.
// Status pembayaran (lunas/DP) urusan akuntansi, tidak nentuin visibility.
//
// Kriteria ketat:
//   - unit_count === 0 (tidak ada unit aktif tersisa)
//   - FOLDER KOSONG (laptop_name/name = NULL) tetap tampil biar bisa tambah unit
//   - SN Lepas: cek status unit yang disimpan di raw._status
//   - Folder bernama: cek SEMUA unit → semua harus OUT biar row di-hide.
//     Folder tanpa unit sama sekali (legacy stok manual) → tetap tampil.
function isFullyOut(row: UnifiedRow): boolean {
    if (row.unit_count > 0) return false; // masih ada unit aktif → jangan sembunyikan
    // Folder kosong (identitas detail NULL) → tetap tampil biar bisa adopt unit baru
    if (row.is_empty_folder) return false;
    // SN Lepas: status unit disimpan di raw._status (lihat normalizeSnLepas)
    if (row.is_sn_lepas) {
        const status = (row.raw as any)._status as string | undefined;
        return status != null && OUT_STATUSES.has(status);
    }
    // Folder/model bernama: cek daftar unit mentah — semua harus OUT biar hide.
    const units = row.tipe === "LAPTOP"
        ? ((row.raw as LaptopRaw).laptop_units ?? [])
        : ((row.raw as AccessoryRaw).accessory_units ?? []);
    if (units.length === 0) return false; // folder legacy tanpa SN ber-stok manual → tetap tampil
    return units.every(u => OUT_STATUSES.has(u.status));
}

// ✅ FIX: Status SO level model = agregasi dari UNIT, BUKAN dari laptops.so_at.
// Alasan: backend rollup bisa gagal/mismatch filter → laptops.so_at stale.
// Single source of truth = laptop_units.so_at. Semua tempat yang mau jawab
// pertanyaan "model ini sudah SO atau belum?" pakai helper ini, BUKAN
// isSoActive(row.so_at) langsung.
//
//  • Model punya ≥1 unit: "Sudah SO" iff SEMUA unit aktif sudah SO.
//  • Model tanpa unit (aksesoris legacy stok manual): fallback ke so_at model.
function isModelSoActive(row: UnifiedRow): boolean {
    if (row.unit_count > 0) {
        return row.so_done >= row.unit_count;
    }
    return isSoActive(row.so_at);
}

//  Aksesoris: tentukan aksi Unit berdasarkan STOK EFEKTIF (row.stok — sudah
//  fallback ke kolom stock manual kalau belum ada SN sama sekali), BUKAN
//  row.unit_count saja. Aksesori lama (stok manual tanpa SN) unit_count-nya
//  selalu 0 walau stoknya puluhan — itu sebabnya tombol "Kelola Unit" dulu
//  tidak pernah muncul meski kolom STOK di tabel sudah >1.
//  "units"  → arahkan ke halaman Units (bisa bulk-add banyak SN sekaligus)
//  "detail" → sudah tepat ada 1 SN tercatat → buka pop-up detail unit itu
//  "add"    → belum ada SN & stok ≤ 1 → buka pop-up tambah 1 unit
function getAccessoryUnitAction(row: UnifiedRow): "units" | "add" | "detail" | null {
    if (row.tipe !== "AKSESORIS") return null;
    const stok = row.stok ?? 0;
    if (stok > 1) return "units";
    if (row.unit_count === 1) return "detail";
    return "add";
}

// Status unit yang dianggap "keluar" dari Data Barang. Barang keluar (fisik
// tidak ada di stok) dipisah dari status pembayaran — semua ini DIBUANG dari
// export per-SN, persis seperti tampilan Data Barang.
const OUT_STATUSES = new Set([
    "SOLD", "TERJUAL", "KELUAR", "RETURNED", "RESERVED", "HELD", "PACKING", "PENDING",
]);

// Peta status unit → 3 label bersih. Setelah OUT_STATUSES dibuang, sisa status
// cuma ini; fallback tampilkan apa adanya kalau ada status tak terduga.
const STATUS_UNIT_LABEL: Record<string, string> = {
    SIAP_JUAL: "Siap Jual", TERSEDIA: "Siap Jual", READY: "Siap Jual",
    BELUM_SIAP: "Belum Siap Jual",
    MINUS_SIAP_JUAL: "Minus Siap Jual",
};
const statusUnitLabel = (s: string) => STATUS_UNIT_LABEL[s] ?? s;

// Audit unit aksesoris aktif (TTL 3 hari) — versi per-unit untuk export.
const isUnitAuditActiveAccessory = (auditedAt?: string | null) =>
    !!auditedAt && Date.now() - new Date(auditedAt).getTime() < ACCESSORY_AUDIT_TTL_MS;

// ⬅️ BARU (unit-level): ringkas cabang dari unit AKTIF. 1 kardus bisa campur cabang.
//  - belum ada yang di-tag          → null ("—")
//  - semua yang di-tag cabang sama  → cabang itu (UTAMA/JOGJA)
//  - ada >1 cabang berbeda          → "CAMPURAN"
function deriveBranch(units: { branch?: "UTAMA" | "JOGJA" | null }[]): "UTAMA" | "JOGJA" | "CAMPURAN" | null {
    const tagged = units
        .map(u => u.branch)
        .filter((b): b is "UTAMA" | "JOGJA" => b === "UTAMA" || b === "JOGJA");
    if (tagged.length === 0) return null;
    return new Set(tagged).size === 1 ? tagged[0] : "CAMPURAN";
}

// ⬅️ BARU: badge Cabang untuk tabel & kartu.
function BranchBadge({ branch }: { branch: "UTAMA" | "JOGJA" | "CAMPURAN" | null }) {
    if (branch === "JOGJA") return (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 whitespace-nowrap">📍 Jogja</span>
    );
    if (branch === "UTAMA") return (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-50 text-slate-700 border border-slate-200 whitespace-nowrap">🏢 Utama</span>
    );
    if (branch === "CAMPURAN") return (
        <span title="Unit di model ini tersebar di lebih dari satu cabang"
            className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">🔀 Campuran</span>
    );
    return <span className="text-[10px] text-gray-300 font-medium">—</span>;
}



function normalizeLaptop(l: LaptopRaw): UnifiedRow {
    const units = l.laptop_units ?? [];
    // Unit "keluar" dari stok memakai OUT_STATUSES (lihat atas) supaya
    // SAMA dengan logika di Kelola Unit & export per-SN. Selain SOLD/KELUAR/
    // RETURNED, status RESERVED/HELD/PACKING/PENDING (sedang transaksi berjalan,
    // barang fisik sudah tidak available) juga di-exclude dari stok.
    // msj_group_id terisi = unit sudah masuk Kelompok MSJ → disembunyikan.
    const aktif = units.filter(u => !OUT_STATUSES.has(u.status));

    const siapJual = aktif.filter(u => u.status === "SIAP_JUAL").length;
    // "MINUS_SIAP_JUAL" = unit minus TAPI sudah boleh dijual (bisa dibikin
    // payment). Dihitung terpisah dari minus biasa (SERVICE/BELUM_SIAP) yang
    // TIDAK boleh dijual.
    const minusSiapJual = aktif.filter(u => u.status === "MINUS_SIAP_JUAL").length;
    const stokMinus = aktif.filter(u => u.status === "SERVICE" || u.status === "BELUM_SIAP").length;
    const dalamPenyiapan = aktif.filter(u => u.status === "DALAM_PENYIAPAN").length;
    // Progress X/Y: hitung unit aktif yang SO / Audit-nya masih aktif.
    const soDone = aktif.filter(u => isUnitSoActive(u.so_at)).length;
    const auditDone = aktif.filter(u => isUnitAuditActiveLaptop(u)).length;
    // ⬅️ BARU (Point 5): hitung unit yang sedang di antrian Team QC
    const qcPending = aktif.filter(u => u.qc_status === "NEEDS_QC").length;
    const stokTersedia = siapJual + stokMinus + dalamPenyiapan + minusSiapJual;
    const one = aktif.length === 1 ? aktif[0] : null;
    const modals = aktif.map(u => u.purchase_price).filter((n): n is number => n != null && n > 0);
    const min = modals.length ? Math.min(...modals) : 0;
    const max = modals.length ? Math.max(...modals) : 0;

    const isEmptyFolder = l.laptop_name === null;
    return {
        id: l.id, tipe: "LAPTOP",
        nama: isEmptyFolder ? `📦 Folder Kosong · ${l.category_name ?? "Tanpa Kategori"}` : (l.laptop_name ?? ""),
        kategori: l.category_name ?? null, kategori_id: l.category_id ?? null,
        brand: l.brand || null, cpu: l.cpu || null, ram: l.ram || null, storage: l.storage || null, spek: null,
        harga_modal: one ? (one.purchase_price ?? 0) : null,
        harga_modal_note: one ? undefined : (modals.length ? (min === max ? fmt(min) : `${fmt(min)} - ${fmt(max)}`) : undefined),
        modal_sparepart: one ? (one.sparepart_cost ?? 0) : null,
        harga_jual: l.selling_price || 0,
        total_jual: (l.selling_price || 0) * stokTersedia,
        gross_profit: null, // tabel Data Laptop asli tidak menampilkan kolom ini per-baris
        sumber: one ? (one.source ?? null) : null,
        tanggal_masuk: one ? (one.created_at ?? null) : null,
        sn: one ? one.serial_number : null,
        sn_note: one ? undefined : (aktif.length > 1 ? `${aktif.length} SN` : undefined),
        stok_tersedia: stokTersedia, siap_jual: siapJual, minus: stokMinus, minus_siap_jual: minusSiapJual, stok: null,
        so_at: l.so_at ?? null, so_by: l.so_by ?? null,
        audited_at: l.audited_at ?? null, audited_by: l.audited_by ?? null,
        so_done: soDone, audit_done: auditDone,
        pinjam_done: 0, // diisi setelah fetch active-units (lihat useEffect pinjaman)
        unit_id: one ? one.id : undefined, unit_count: aktif.length,
        is_pedagang_listed: aktif.some(u => u.is_pedagang_listed === true),
        branch: deriveBranch(aktif), // ⬅️ BARU
        is_empty_folder: isEmptyFolder, // ⬅️ BARU (Step 3)
        qc_pending: qcPending, // ⬅️ BARU (Point 5)
        raw: l,
    };
}

function normalizeAccessory(a: AccessoryRaw): UnifiedRow {
    const units = a.accessory_units ?? [];
    // Unit "keluar" dari stok memakai OUT_STATUSES (lihat atas) supaya SAMA
    // dengan Kelola Unit & export per-SN — termasuk status RESERVED/HELD/
    // PACKING/PENDING (sedang transaksi berjalan, fisik sudah tidak available).
    // msj_group_id terisi = sudah masuk Kelompok MSJ → disembunyikan.
    const aktif = units.filter(u => !OUT_STATUSES.has(u.status));

    const one = aktif.length === 1 ? aktif[0] : null;
    // Progress SO & Audit per-unit aksesoris (audit kolomnya sudah ada — R3 selesai).
    const soDoneAcc = aktif.filter(u => isUnitSoActive(u.so_at)).length;
    // Audit aksesoris TTL 3 hari — disamakan dgn ACCESSORY_AUDIT_TTL_MS.
    const auditDoneAcc = aktif.filter(
        u => !!u.audited_at && Date.now() - new Date(u.audited_at).getTime() < ACCESSORY_AUDIT_TTL_MS
    ).length;
    // Harga modal range aksesoris ber-SN banyak — mirror logika laptop:
    // kumpulkan buy_price tiap unit aktif yang > 0, lalu ambil min & max.
    const modals = aktif.map(u => u.buy_price).filter((n): n is number => n != null && n > 0);
    const minModal = modals.length ? Math.min(...modals) : 0;
    const maxModal = modals.length ? Math.max(...modals) : 0;
    const margin = (a.sell_price || 0) - (a.buy_price || 0);
    const isEmptyFolderAcc = a.name === null;
    return {
        id: a.id, tipe: "AKSESORIS",
        nama: isEmptyFolderAcc ? `📦 Folder Kosong · ${a.category ?? "Tanpa Kategori"}` : (a.name ?? ""),
        kategori: a.category,
        brand: a.brand || null, cpu: null, ram: null, storage: null, spek: a.spec || null,
        harga_modal: one
            ? (one.buy_price ?? 0)
            : (aktif.length > 1 && modals.length ? null : (a.buy_price ?? null)),
        harga_modal_note: one
            ? undefined
            : (aktif.length > 1 && modals.length
                ? (minModal === maxModal ? fmt(minModal) : `${fmt(minModal)} - ${fmt(maxModal)}`)
                : undefined),
        modal_sparepart: null,
        harga_jual: a.sell_price || 0, total_jual: null,
        gross_profit: a.buy_price != null && a.buy_price > 0 ? margin : null,
        sumber: null,
        tanggal_masuk: one ? (one.created_at ?? null) : null,
        sn: one ? one.serial_number : null,
        sn_note: one ? undefined : (aktif.length > 1 ? `${aktif.length} SN` : undefined),
        stok_tersedia: null, siap_jual: null, minus: null, minus_siap_jual: null,
        stok: units.length > 0 ? aktif.length : (a.stock ?? 0),
        so_at: a.so_at ?? null, so_by: a.so_by ?? null,
        audited_at: a.audited_at ?? null, audited_by: a.audited_by ?? null,
        so_done: soDoneAcc, audit_done: auditDoneAcc,
        pinjam_done: 0, // diisi setelah fetch active-units (lihat useEffect pinjaman)
        unit_id: one ? one.id : undefined, unit_count: aktif.length,
        branch: deriveBranch(aktif), // ⬅️ BARU
        is_empty_folder: isEmptyFolderAcc, // ⬅️ BARU (Step 3)
        qc_pending: 0, // ⬅️ Aksesoris tidak pakai QC flow — selalu 0
        raw: a,
    };
}

// ─── SN LEPAS (Step 3) ──────────────────────────────────────────────────────
// Unit yang laptop_id/accessory_id=NULL — convert jadi pseudo-row UnifiedRow.
// Tipe bisa "LAPTOP" atau "AKSESORIS", tapi ditandai is_sn_lepas=true biar
// UI bisa render di section terpisah.
function normalizeSnLepas(u: any, tipe: ItemType): UnifiedRow {
    const isOut = u.status && ["SOLD", "TERJUAL", "KELUAR", "RETURNED", "RESERVED", "HELD", "PACKING", "PENDING"].includes(u.status);
    return {
        id: u.id, tipe,
        nama: `🆓 ${u.name || u.serial_number}`,
        kategori: u.category ?? null, kategori_id: null,
        brand: u.brand ?? null,
        cpu: tipe === "LAPTOP" ? (u.cpu ?? null) : null,
        ram: tipe === "LAPTOP" ? (u.ram ?? null) : null,
        storage: tipe === "LAPTOP" ? (u.storage ?? null) : null,
        spek: tipe === "AKSESORIS" ? (u.spec ?? null) : null,
        harga_modal: tipe === "LAPTOP" ? (u.purchase_price ?? 0) : (u.buy_price ?? 0),
        modal_sparepart: tipe === "LAPTOP" ? (u.sparepart_cost ?? 0) : null,
        harga_jual: u.selling_price ?? 0,
        total_jual: isOut ? 0 : (u.selling_price ?? 0),
        gross_profit: null,
        sumber: u.source ?? null,
        tanggal_masuk: u.created_at ?? null,
        sn: u.serial_number,
        stok_tersedia: tipe === "LAPTOP" ? (isOut ? 0 : 1) : null,
        siap_jual: tipe === "LAPTOP" ? (u.status === "SIAP_JUAL" ? 1 : 0) : null,
        minus: tipe === "LAPTOP" ? (u.status === "SERVICE" || u.status === "BELUM_SIAP" ? 1 : 0) : null,
        minus_siap_jual: tipe === "LAPTOP" ? (u.status === "MINUS_SIAP_JUAL" ? 1 : 0) : null,
        stok: tipe === "AKSESORIS" ? (isOut ? 0 : 1) : null,
        so_at: u.so_at ?? null, so_by: u.so_by ?? null, audited_at: null, audited_by: null,
        so_done: !isOut && isUnitSoActive(u.so_at) ? 1 : 0, audit_done: 0, pinjam_done: 0,
        unit_id: u.id, unit_count: isOut ? 0 : 1,
        is_pedagang_listed: false,
        branch: (u.branch === "UTAMA" || u.branch === "JOGJA") ? u.branch : null,
        qc_pending: (tipe === "LAPTOP" && u.qc_status === "NEEDS_QC" && !isOut) ? 1 : 0, // ⬅️ BARU (Point 5)
        is_sn_lepas: true, // ⬅️ Flag penting: tag ini sebagai SN Lepas
        raw: {
            id: u.id, laptop_name: u.name ?? null, category_id: null, category_name: u.category ?? null,
            brand: u.brand ?? "", cpu: u.cpu ?? "", ram: u.ram ?? "", storage: u.storage ?? "",
            gpu: u.gpu ?? "", display: u.display ?? "", condition_note: u.condition_note ?? "",
            selling_price: u.selling_price ?? 0, notes: u.notes ?? "", created_at: u.created_at,
            laptop_units: [],
            // ⬅️ Step 3: tambahan field raw unit yg dipakai handleRowClick buat buka UnitDetailModal
            _status: u.status, _purchase_price: u.purchase_price, _sparepart_cost: u.sparepart_cost,
            _official_price: u.official_price, // ⬅️ FIX: bawa official_price asli unit SN Lepas
            _notes: u.notes, _condition_note: u.condition_note, _grade: u.grade, _condition: u.condition,
        } as any, // cast any krn ada field tambahan non-LaptopRaw
    };
}

// Form default value
const EMPTY_LAPTOP_FORM = {
    laptop_name: "", category_id: "", brand: "", cpu: "", ram: "", storage: "",
    gpu: "", display: "", selling_price: "", condition_note: "", notes: "",
};
const EMPTY_ACC_FORM = {
    name: "", category: "", brand: "", spec: "", buy_price: "", sell_price: "", stock: "", notes: "",
    status: "TERSEDIA" as "TERSEDIA" | "BELUM_SIAP" | "MINUS_SIAP_JUAL", // ✅ BARU
};

// ═══════════════════════════════════════════════════════════════════════════
// MODAL: Riwayat (Audit / SO) — generik, dipakai untuk kedua tipe
// ═══════════════════════════════════════════════════════════════════════════
function HistoryModal({ title, subtitle, entries, loading, onClose }: {
    title: string; subtitle: string; entries: HistoryEntry[]; loading: boolean; onClose: () => void;
}) {
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" onClick={onClose} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden max-h-[80vh] flex flex-col animate-popIn">
                <div className="h-1 w-full bg-gradient-to-r from-zinc-400 via-zinc-700 to-black flex-shrink-0" />
                <div className="px-5 py-4 border-b border-zinc-100 flex-shrink-0">
                    <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">{title}</p>
                    <h3 className="text-sm font-bold text-zinc-900 truncate">{subtitle}</h3>
                </div>
                <div className="overflow-y-auto flex-1 px-5 py-4">
                    {loading ? (
                        <p className="text-sm text-zinc-400 text-center py-6">Memuat...</p>
                    ) : entries.length === 0 ? (
                        <p className="text-sm text-zinc-400 text-center py-6">Belum ada riwayat</p>
                    ) : (
                        <ul className="space-y-2">
                            {entries.map(h => (
                                <li key={h.id} className="bg-zinc-50 border border-zinc-100 rounded-xl px-3 py-2.5">
                                    <p className="text-xs font-semibold text-zinc-700">{h.action}</p>
                                    {h.notes && <p className="text-[11px] text-zinc-600 italic mt-1">"{h.notes}"</p>}
                                    <p className="text-[11px] text-zinc-400 mt-0.5">
                                        {h.by} · {new Date(h.at).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                                    </p>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                <div className="px-5 py-4 border-t border-zinc-100 flex-shrink-0">
                    <button onClick={onClose} className="w-full h-10 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-semibold hover:bg-zinc-200 transition">Tutup</button>
                </div>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// MODAL: Konfirmasi Hapus (generik)
// ═══════════════════════════════════════════════════════════════════════════
function DeleteConfirm({ row, onClose, onConfirm, loading }: {
    row: UnifiedRow | null; onClose: () => void; onConfirm: () => void; loading: boolean;
}) {
    if (!row) return null;
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" onClick={onClose} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-popIn">
                <div className="h-1 w-full bg-gradient-to-r from-rose-400 via-rose-600 to-rose-800" />
                <div className="bg-gradient-to-r from-rose-600 to-rose-700 px-6 py-5">
                    <p className="font-bold text-white text-sm">Hapus {row.tipe === "LAPTOP" ? "Laptop" : "Aksesori"}</p>
                    <p className="text-xs text-white/60 mt-0.5">Tindakan ini tidak dapat dibatalkan</p>
                </div>
                <div className="p-6">
                    <p className="text-sm text-zinc-600 text-center mb-2">Yakin hapus <span className="font-bold text-zinc-800">{row.nama}</span>?</p>
                    {row.tipe === "LAPTOP" && row.unit_count > 1 && (
                        <p className="text-xs text-amber-600 text-center mb-4 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                            Model ini punya {row.unit_count} unit terdaftar — semua unit & garansi terkait ikut terhapus.
                        </p>
                    )}
                    <div className="flex gap-3 mt-4">
                        <button onClick={onClose} disabled={loading} className="flex-1 h-11 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-medium hover:bg-zinc-200 transition disabled:opacity-50">Batal</button>
                        <button onClick={onConfirm} disabled={loading} className="flex-1 h-11 bg-rose-600 text-white rounded-xl text-sm font-semibold hover:bg-rose-700 transition disabled:opacity-50">
                            {loading ? "Menghapus..." : "Hapus"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// CACHE (sessionStorage) — supaya buka tab "Data Barang" berikutnya langsung
// muncul instan dari data terakhir, tanpa nunggu network. Data lalu di-refresh
// diam-diam (silent) di belakang layar supaya tetap akurat.
// ═══════════════════════════════════════════════════════════════════════════
const BARANG_CACHE_KEY = "unified-barang-cache-v2";
const BARANG_CACHE_TTL_MS = 5 * 60 * 1000; // cache dianggap basi setelah 5 menit

interface BarangCachePayload {
    rows: UnifiedRow[];
    savedAt: number;
}

function readBarangCache(): BarangCachePayload | null {
    if (typeof window === "undefined") return null; // guard render di server
    try {
        const raw = sessionStorage.getItem(BARANG_CACHE_KEY);
        if (!raw) return null;
        const parsed: BarangCachePayload = JSON.parse(raw);
        if (Date.now() - parsed.savedAt > BARANG_CACHE_TTL_MS) return null; // basi, abaikan
        return parsed;
    } catch {
        return null; // JSON korup / storage diblokir browser — anggap tidak ada cache
    }
}

function writeBarangCache(rows: UnifiedRow[]) {
    if (typeof window === "undefined") return;
    // Ditunda ke waktu idle. Versi lama menjalankan JSON.stringify persis
    // setelah setRows, jadi browser harus menunggu stringify selesai sebelum
    // boleh menggambar layar — datanya sudah ada tapi tampilan masih kosong.
    const run = () => {
        try {
            sessionStorage.setItem(BARANG_CACHE_KEY, JSON.stringify({ rows, savedAt: Date.now() }));
        } catch {
            // storage penuh/disabled — tidak fatal, cuma berarti load berikutnya tidak instan
        }
    };
    if (typeof (window as any).requestIdleCallback === "function") {
        (window as any).requestIdleCallback(run, { timeout: 2000 });
    } else {
        setTimeout(run, 0);
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// PERSIST FILTER (sessionStorage) — supaya filter TIDAK hilang saat user
// pindah ke halaman Kelola Unit untuk SO lalu klik "back". Komponen ini
// unmount saat pindah route, jadi semua useState ter-reset ke default — itu
// sebabnya filter balik ke "Semua". Pola sama persis dengan cache data di atas.
// ═══════════════════════════════════════════════════════════════════════════
const BARANG_FILTER_KEY = "unified-barang-filter-v1";

interface BarangFilterState {
    tipeFilter: "ALL" | ItemType;
    kategoriFilter: string[];
    brandFilter: string;
    stokFilter: "ALL" | "READY" | "EMPTY" | "SIAP_JUAL" | "MINUS" | "MINUS_SIAP_JUAL";
    minPrice: string;
    maxPrice: string;
    statusAuditSoFilter: "ALL" | "SO_TODAY" | "SO_NEED" | "AUDIT_ACTIVE";
    sortBy: "NAMA_ASC" | "NAMA_DESC" | "HARGA_DESC" | "HARGA_ASC" | "STOK_DESC" | "STOK_ASC" | "NEWEST";
    search: string;
}

function readBarangFilter(): Partial<BarangFilterState> | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = sessionStorage.getItem(BARANG_FILTER_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<BarangFilterState>;
        // kategoriFilter WAJIB array of string. Data versi lama (string tunggal)
        // atau korup dibuang supaya Set/map di filteredRows tidak salah hitung.
        parsed.kategoriFilter = Array.isArray(parsed.kategoriFilter)
            ? parsed.kategoriFilter.filter((id): id is string => typeof id === "string")
            : undefined;
        return parsed;
    } catch {
        return null;
    }
}

function writeBarangFilter(state: BarangFilterState) {
    if (typeof window === "undefined") return;
    try {
        sessionStorage.setItem(BARANG_FILTER_KEY, JSON.stringify(state));
    } catch {
        /* storage penuh/diblokir — tidak fatal, filter cuma tidak persist */
    }
}

// Pilih SATU mode render: kartu mobile ATAU tabel desktop, bukan dua-duanya.
// Sebelumnya keduanya masuk DOM dan cuma disembunyikan CSS (lg:hidden /
// hidden lg:block), jadi browser membangun 2x node untuk data yang sama.
// Nilai awal false supaya render pertama di server & client identik (tidak
// ada hydration mismatch); nilai asli baru dipasang setelah mount.
function useIsDesktop() {
    const [isDesktop, setIsDesktop] = useState(false);
    useEffect(() => {
        const mq = window.matchMedia("(min-width: 1024px)");
        const sync = () => setIsDesktop(mq.matches);
        sync();
        mq.addEventListener("change", sync);
        return () => mq.removeEventListener("change", sync);
    }, []);
    return isDesktop;
}

// ═══════════════════════════════════════════════════════════════════════════
// MODAL: Konfirmasi SO — pengganti window.prompt(). Cancel = benar-benar batal.
// ═══════════════════════════════════════════════════════════════════════════
function SoConfirmModal({
    row, notes, onNotesChange, onConfirm, onCancel, loading,
}: {
    row: UnifiedRow; notes: string; onNotesChange: (v: string) => void;
    onConfirm: () => void; onCancel: () => void; loading: boolean;
}) {
    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !loading) onCancel(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onCancel, loading]);

    const isActive = isModelSoActive(row);

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" onClick={() => !loading && onCancel()} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-popIn">
                <div className={`h-1 w-full bg-gradient-to-r ${isActive ? "from-emerald-400 via-emerald-600 to-emerald-800" : "from-red-400 via-red-600 to-red-800"}`} />
                <div className={`px-5 py-4 ${isActive ? "bg-emerald-600" : "bg-red-600"}`}>
                    <p className="font-bold text-white text-sm">{isActive ? "Tandai Ulang SO" : "Tandai Sudah SO"}</p>
                    <p className="text-xs text-white/70 mt-0.5 truncate">{row.nama}</p>
                </div>
                <div className="p-5">
                    <label className="block text-[11px] font-semibold text-zinc-500 uppercase tracking-widest mb-1.5">
                        Catatan SO (opsional)
                    </label>
                    <textarea
                        autoFocus
                        rows={3}
                        placeholder="Kondisi barang, lokasi, dll"
                        value={notes}
                        onChange={e => onNotesChange(e.target.value)}
                        className={`w-full border border-zinc-200 rounded-xl px-3 py-2.5 text-sm bg-zinc-50 focus:outline-none focus:ring-2 focus:bg-white transition resize-none ${isActive ? "focus:ring-emerald-500/20 focus:border-emerald-400" : "focus:ring-red-500/20 focus:border-red-400"}`}
                    />
                    <div className="flex gap-3 mt-5">
                        <button onClick={onCancel} disabled={loading} className="flex-1 h-10 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-medium hover:bg-zinc-200 transition disabled:opacity-50">Batal</button>
                        <button onClick={onConfirm} disabled={loading}
                            className={`flex-1 h-10 text-white rounded-xl text-sm font-semibold transition disabled:opacity-50 flex items-center justify-center gap-2 ${isActive ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"}`}>
                            {loading && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                            Konfirmasi
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// MODAL: Konfirmasi Audit — kembar dengan SoConfirmModal, tapi konteks Audit.
// Dipakai laptop & aksesoris; catatan opsional, ikut tercatat ke riwayat.
// ═══════════════════════════════════════════════════════════════════════════
function AuditConfirmModal({
    row, notes, onNotesChange, onConfirm, onCancel, loading,
}: {
    row: UnifiedRow; notes: string; onNotesChange: (v: string) => void;
    onConfirm: () => void; onCancel: () => void; loading: boolean;
}) {
    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !loading) onCancel(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onCancel, loading]);

    const isActive = isAuditActive(row);

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" onClick={() => !loading && onCancel()} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-popIn">
                <div className={`h-1 w-full bg-gradient-to-r ${isActive ? "from-amber-400 via-amber-600 to-amber-800" : "from-emerald-400 via-emerald-600 to-emerald-800"}`} />
                <div className={`px-5 py-4 ${isActive ? "bg-amber-600" : "bg-emerald-600"}`}>
                    <p className="font-bold text-white text-sm">{isActive ? "Batalkan Audit" : "Tandai Sudah Diaudit"}</p>
                    <p className="text-xs text-white/70 mt-0.5 truncate">{row.nama}</p>
                </div>
                <div className="p-5">
                    <label className="block text-[11px] font-semibold text-zinc-500 uppercase tracking-widest mb-1.5">
                        Catatan Audit (opsional)
                    </label>
                    <textarea
                        autoFocus
                        rows={3}
                        placeholder="Kondisi barang, hasil audit, dll"
                        value={notes}
                        onChange={e => onNotesChange(e.target.value)}
                        className={`w-full border border-zinc-200 rounded-xl px-3 py-2.5 text-sm bg-zinc-50 focus:outline-none focus:ring-2 focus:bg-white transition resize-none ${isActive ? "focus:ring-amber-500/20 focus:border-amber-400" : "focus:ring-emerald-500/20 focus:border-emerald-400"}`}
                    />
                    <div className="flex gap-3 mt-5">
                        <button onClick={onCancel} disabled={loading} className="flex-1 h-10 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-medium hover:bg-zinc-200 transition disabled:opacity-50">Batal</button>
                        <button onClick={onConfirm} disabled={loading}
                            className={`flex-1 h-10 text-white rounded-xl text-sm font-semibold transition disabled:opacity-50 flex items-center justify-center gap-2 ${isActive ? "bg-amber-600 hover:bg-amber-700" : "bg-emerald-600 hover:bg-emerald-700"}`}>
                            {loading && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                            Konfirmasi
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// MODAL: Perbaiki Tipe — konversi Laptop yang salah tipe jadi Aksesoris
// ═══════════════════════════════════════════════════════════════════════════
function ConvertToAccessoryModal({
    row, categories, onClose, onConfirm, loading,
}: {
    row: UnifiedRow;
    categories: { id: string; name: string; type?: string | null }[];
    onClose: () => void;
    onConfirm: (categoryName: string) => void;
    loading: boolean;
}) {
    const [categoryName, setCategoryName] = useState("");
    const selectedCategory = categories.find(c => c.name === categoryName);
    const targetIsLaptopFamily = selectedCategory ? isLaptopCategoryType(selectedCategory.type, selectedCategory.name) : false;
    const laptopPcOptions = categories.filter(c => isLaptopCategoryType(c.type, c.name));
    const accessoryOnlyOptions = categories.filter(c => !isLaptopCategoryType(c.type, c.name));
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" onClick={() => !loading && onClose()} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-popIn">
                <div className="h-1 w-full bg-gradient-to-r from-amber-400 via-amber-600 to-amber-800" />
                <div className="bg-amber-600 px-5 py-4">
                    <p className="font-bold text-white text-sm">Perbaiki Tipe Barang</p>
                    <p className="text-xs text-white/70 mt-0.5 truncate">{row.nama}</p>
                </div>
                <div className="p-5">
                    <p className="text-xs text-zinc-500 mb-3">
                        {categoryName === ""
                            ? "Pilih kategori tujuan yang benar untuk barang ini."
                            : targetIsLaptopFamily
                                ? "Barang tetap tersimpan sebagai Laptop/PC — hanya kategorinya yang diperbarui, data spek (CPU/RAM/dll) tetap aman."
                                : <>Barang ini akan dipindahkan dari <b>Laptop</b> menjadi <b>Aksesoris</b>. Data spek laptop lama (CPU/RAM/dll) akan dihapus permanen.</>}
                    </p>
                    <label className="block text-[11px] font-semibold text-zinc-500 uppercase tracking-widest mb-1.5">
                        Kategori Tujuan
                    </label>
                    <select
                        autoFocus
                        value={categoryName}
                        onChange={e => setCategoryName(e.target.value)}
                        className="w-full h-10 border border-zinc-200 rounded-xl px-3 text-sm bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-400"
                    >
                        <option value="">-- Pilih Kategori --</option>
                        {laptopPcOptions.length > 0 && (
                            <optgroup label="Laptop / PC">
                                {laptopPcOptions.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                            </optgroup>
                        )}
                        {accessoryOnlyOptions.length > 0 && (
                            <optgroup label="Aksesoris">
                                {accessoryOnlyOptions.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                            </optgroup>
                        )}
                    </select>
                    <div className="flex gap-3 mt-5">
                        <button onClick={onClose} disabled={loading} className="flex-1 h-10 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-medium hover:bg-zinc-200 transition disabled:opacity-50">Batal</button>
                        <button onClick={() => categoryName && onConfirm(categoryName)} disabled={loading || !categoryName}
                            className="flex-1 h-10 bg-amber-600 text-white rounded-xl text-sm font-semibold hover:bg-amber-700 transition disabled:opacity-50 flex items-center justify-center gap-2">
                            {loading && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                            {targetIsLaptopFamily ? "Simpan" : "Konversi"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// MODAL: Tes Kondisi — edit checklist kondisi laptop (level model) langsung
// dari tabel/kartu, tanpa buka form Edit penuh. Read-only kalau role tidak
// berhak (canEdit=false) — tombol Simpan disembunyikan.
// ═══════════════════════════════════════════════════════════════════════════
function ConditionChecksModal({
    row, value, onChange, canEdit, loading, onClose, onConfirm,
}: {
    row: UnifiedRow;
    value: ConditionChecks;
    onChange: (v: ConditionChecks) => void;
    canEdit: boolean;
    loading: boolean;
    onClose: () => void;
    onConfirm: () => void;
}) {
    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !loading) onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose, loading]);

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md" onClick={() => !loading && onClose()} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden max-h-[90vh] flex flex-col animate-popIn">
                <div className="h-1 w-full bg-gradient-to-r from-sky-400 via-sky-600 to-sky-800 flex-shrink-0" />
                <div className="px-5 py-4 bg-sky-600 flex-shrink-0">
                    <p className="font-bold text-white text-sm">Riwayat Tes Kondisi</p>
                    <p className="text-xs text-white/70 mt-0.5 truncate">{row.nama}</p>
                </div>
                <div className="overflow-y-auto flex-1 px-5 py-4">
                    <ConditionChecklist value={value} onChange={() => {}} readOnly />
                    <p className="text-[11px] text-zinc-400 mt-3 bg-zinc-50 border border-zinc-100 rounded-xl px-3 py-2">
                        Tes kondisi sekarang diisi di Team QC. Ini hanya menampilkan hasil terakhir.
                    </p>
                </div>
                <div className="flex gap-3 px-5 py-4 border-t border-zinc-100 flex-shrink-0">
                    <button onClick={onClose}
                        className="flex-1 h-10 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-semibold hover:bg-zinc-200 transition">
                        Tutup
                    </button>
                </div>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// DROPDOWN: Filter Kategori bergaya Excel — checklist multi-select + search.
// kategoriFilter kosong ([]) berarti SEMUA kategori dianggap tercentang.
// Begitu satu item di-uncheck, baru materialisasi jadi array eksplisit
// (semua ID kecuali yang di-uncheck itu) — meniru AutoFilter Excel: klik
// checkbox satu-satu, baris yang kategorinya di-uncheck langsung hilang
// dari tabel, sisanya tetap tampil.
// ═══════════════════════════════════════════════════════════════════════════
function CategoryChecklistDropdown({
    categories, selected, onChange,
}: {
    categories: { id: string; name: string }[];
    selected: string[];
    onChange: (ids: string[]) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const wrapRef = useRef<HTMLDivElement>(null);

    // Klik di luar dropdown → tutup otomatis.
    useEffect(() => {
        if (!open) return;
        const onClickOutside = (e: MouseEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", onClickOutside);
        return () => document.removeEventListener("mousedown", onClickOutside);
    }, [open]);

    const allIds = useMemo(() => categories.map(c => c.id), [categories]);
    const isChecked = (id: string) => selected.length === 0 || selected.includes(id);
    const checkedCount = selected.length === 0 ? categories.length : selected.length;
    const allChecked = categories.length > 0 && checkedCount === categories.length;
    const someChecked = checkedCount > 0 && !allChecked;

    const toggleAll = () => onChange(allChecked ? [] : allIds);
    const toggleOne = (id: string) => {
        const base = selected.length === 0 ? allIds : selected;
        const next = base.includes(id) ? base.filter(x => x !== id) : [...base, id];
        onChange(next.length === categories.length ? [] : next);
    };

    const filtered = search.trim()
        ? categories.filter(c => c.name.toLowerCase().includes(search.trim().toLowerCase()))
        : categories;

    const label = selected.length === 0 ? "Semua Kategori"
        : selected.length === 1 ? (categories.find(c => c.id === selected[0])?.name || "1 kategori")
            : `${selected.length} kategori dipilih`;

    return (
        <div className="relative" ref={wrapRef}>
            <button
                type="button"
                onClick={() => setOpen(v => !v)}
                className="w-full h-9 px-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 text-zinc-700 font-medium flex items-center justify-between gap-2"
            >
                <span className="truncate">{label}</span>
                <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>

            {open && (
                <div className="absolute z-30 mt-1.5 w-64 max-w-[85vw] bg-white border border-zinc-200 rounded-xl shadow-xl overflow-hidden animate-fadeIn">
                    <div className="p-2 border-b border-zinc-100">
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2 pointer-events-none" />
                            <input
                                autoFocus
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                placeholder="Cari kategori..."
                                className="w-full h-8 pl-8 pr-2 border border-zinc-200 rounded-lg text-xs bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                            />
                        </div>
                    </div>

                    <label className="flex items-center gap-2 px-3 py-2 border-b border-zinc-100 cursor-pointer hover:bg-zinc-50">
                        <input
                            type="checkbox"
                            checked={allChecked}
                            ref={el => { if (el) el.indeterminate = someChecked; }}
                            onChange={toggleAll}
                            className="w-3.5 h-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900/20"
                        />
                        <span className="text-xs font-semibold text-zinc-700">Semua Kategori</span>
                    </label>

                    <div className="max-h-56 overflow-y-auto table-scroll">
                        {filtered.length === 0 ? (
                            <p className="text-xs text-zinc-400 text-center py-4">Kategori tidak ditemukan</p>
                        ) : (
                            filtered.map(c => (
                                <label key={c.id} className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-zinc-50">
                                    <input
                                        type="checkbox"
                                        checked={isChecked(c.id)}
                                        onChange={() => toggleOne(c.id)}
                                        className="w-3.5 h-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900/20"
                                    />
                                    <span className="text-xs text-zinc-700 truncate">{c.name}</span>
                                </label>
                            ))
                        )}
                    </div>

                    <div className="flex gap-2 p-2 border-t border-zinc-100 bg-zinc-50/60">
                        <button onClick={() => onChange([])} className="flex-1 h-7 rounded-lg text-[11px] font-semibold text-zinc-600 bg-zinc-100 hover:bg-zinc-200 transition">Reset</button>
                        <button onClick={() => setOpen(false)} className="flex-1 h-7 rounded-lg text-[11px] font-semibold text-white bg-zinc-900 hover:bg-zinc-800 transition">Terapkan</button>
                    </div>
                </div>
            )}
        </div>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════════════════════
export default function UnifiedBarangContent() {
    // Cache dibaca SEKALI saat komponen pertama kali dibuat. Kalau masih segar,
    // rows langsung terisi & loading langsung false — tabel/kartu tampil di
    // render PERTAMA, tanpa "kedip" loading.
    const [bootCache] = useState(() => readBarangCache());
    const [rows, setRows] = useState<UnifiedRow[]>(() => bootCache?.rows ?? []);
    const [loading, setLoading] = useState(() => bootCache === null);
    const [categories, setCategories] = useState<{ id: string; name: string; type?: string | null }[]>([]);
    // true setelah fetch /api/categories selesai (sukses/gagal) — dipakai supaya
    // filter kategori hasil restore tidak dievaluasi sebelum daftar kategori ada.
    const [categoriesReady, setCategoriesReady] = useState(false);
    const [userRoles, setUserRoles] = useState<UserRole[]>([]);
    const [userId, setUserId] = useState<string | null>(null);
    // Set unit_id yang sedang dipinjam (APPROVED) — penanda "Di Pinjam".
    const [borrowedUnitIds, setBorrowedUnitIds] = useState<Set<string>>(new Set());

    // Baca filter tersimpan SEKALI saat mount — kalau user baru balik dari
    // halaman Kelola Unit (habis SO), nilai di bawah langsung terisi filter
    // terakhir, bukan default.
    const [bootFilter] = useState(() => readBarangFilter());
    const [tipeFilter, setTipeFilter] = useState<"ALL" | ItemType>(() => bootFilter?.tipeFilter ?? "ALL");
    const [kategoriFilter, setKategoriFilter] = useState<string[]>(() => bootFilter?.kategoriFilter ?? []);
    const [brandFilter, setBrandFilter] = useState(() => bootFilter?.brandFilter ?? "");
    const [stokFilter, setStokFilter] = useState<"ALL" | "READY" | "EMPTY" | "SIAP_JUAL" | "MINUS" | "MINUS_SIAP_JUAL">(() => bootFilter?.stokFilter ?? "ALL"); const [minPrice, setMinPrice] = useState(() => bootFilter?.minPrice ?? "");
    const [maxPrice, setMaxPrice] = useState(() => bootFilter?.maxPrice ?? "");
    const [statusAuditSoFilter, setStatusAuditSoFilter] = useState<"ALL" | "SO_TODAY" | "SO_NEED" | "AUDIT_ACTIVE">(() => bootFilter?.statusAuditSoFilter ?? "ALL");
    const [sortBy, setSortBy] = useState<"NAMA_ASC" | "NAMA_DESC" | "HARGA_DESC" | "HARGA_ASC" | "STOK_DESC" | "STOK_ASC" | "NEWEST">(() => bootFilter?.sortBy ?? "NAMA_ASC");
    const [search, setSearch] = useState(() => bootFilter?.search ?? "");
    // Input tetap responsif karena `search` langsung update, tapi proses filter
    // yang berat memakai nilai yang ditunda — ketikan tidak lagi tersendat.
    const deferredSearch = useDeferredValue(search);

    const isDesktop = useIsDesktop();
    const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
    const [isMaximized, setIsMaximized] = useState(false);

    // tipe: null HANYA dipakai sementara di mode "create" SEBELUM user pilih
    // Kategori dari dropdown Master Kategori (baru) — begitu kategori dipilih,
    // tipe langsung ke-derive otomatis (lihat handleCategoryPick), makanya field
    // form Laptop/Aksesoris di bawah baru muncul setelah tipe terisi.
    const [formModal, setFormModal] = useState<{ mode: "create" | "edit"; tipe: ItemType | null; row?: UnifiedRow } | null>(null);
    // id kategori yang lagi dipilih di form Tambah/Edit — SATU dropdown ini
    // yang sekarang jadi "Master Kategori" (flat), menggantikan toggle
    // Laptop/Aksesoris yang lama.
    const [selectedCategoryId, setSelectedCategoryId] = useState("");
    const [laptopForm, setLaptopForm] = useState(EMPTY_LAPTOP_FORM);
    // Checklist tes kondisi — khusus kategori Laptop & Monitor.
    const [conditionChecks, setConditionChecks] = useState<ConditionChecks>({});
    const [accForm, setAccForm] = useState(EMPTY_ACC_FORM);
    const [saving, setSaving] = useState(false);

    const [deleteRow, setDeleteRow] = useState<UnifiedRow | null>(null);
    const [deleting, setDeleting] = useState(false);

    const [auditingId, setAuditingId] = useState<string | null>(null);
    const [soingId, setSoingId] = useState<string | null>(null);
    const [soConfirmTarget, setSoConfirmTarget] = useState<UnifiedRow | null>(null);
    const [soConfirmNotes, setSoConfirmNotes] = useState("");
    const [auditConfirmTarget, setAuditConfirmTarget] = useState<UnifiedRow | null>(null);
    const [auditConfirmNotes, setAuditConfirmNotes] = useState("");
    const [pedagangSavingId, setPedagangSavingId] = useState<string | null>(null);
    // Target row yang mau di-"Perbaiki Tipe"-nya (Laptop → Aksesoris) — lihat
    // convertToAccessory() & ConvertToAccessoryModal di bawah.
    const [convertTarget, setConvertTarget] = useState<UnifiedRow | null>(null);
    const [converting, setConverting] = useState(false);
    const [archivingId, setArchivingId] = useState<string | null>(null);
    // ── State untuk fitur "Perlu di QC" — kirim semua unit aktif model laptop
    // ini balik ke antrian Team QC. Status unit diubah ke BELUM_SIAP + NEEDS_QC
    // (mirror flow unit baru), field unit TETAP (bukan reset), Team QC tinggal
    // isi ulang via QcEditModal. Edit spek laptop sekarang HANYA lewat Team QC.
    const [perluQcTarget, setPerluQcTarget] = useState<UnifiedRow | null>(null);
    const [perluQcing, setPerluQcing] = useState(false);
    // ── State untuk tombol Reset SO manual
    const [resetSoConfirm, setResetSoConfirm] = useState(false);
    const [resettingSo, setResettingSo] = useState(false);
    // Target row untuk modal "Tes Kondisi" — edit checklist kondisi laptop
    // (level model) TANPA harus buka form Edit penuh.
    const [conditionChecksTarget, setConditionChecksTarget] = useState<UnifiedRow | null>(null);
    const [conditionChecksDraft, setConditionChecksDraft] = useState<ConditionChecks>({});
    const [conditionChecksSaving, setConditionChecksSaving] = useState(false);

    const [historyTarget, setHistoryTarget] = useState<{ row: UnifiedRow; kind: "audit" | "so" } | null>(null);
    const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);

    const [barcodeTarget, setBarcodeTarget] = useState<{ id: string; name: string; type: ItemType } | null>(null);
    const [addUnitTarget, setAddUnitTarget] = useState<UnifiedRow | null>(null);
    const [unitDetailTarget, setUnitDetailTarget] = useState<{ unit: UnitDetailData; row: UnifiedRow } | null>(null);
    const [unitDetailLoading, setUnitDetailLoading] = useState(false);
    const [addUnitAccessoryTarget, setAddUnitAccessoryTarget] = useState<UnifiedRow | null>(null);
    const [unitDetailAccessoryTarget, setUnitDetailAccessoryTarget] = useState<{ unit: AccessoryUnitDetailData; row: UnifiedRow } | null>(null);
    const [unitDetailAccessoryLoading, setUnitDetailAccessoryLoading] = useState(false);
    // SN-first modal (Fase 1) — 1 form bikin unit lengkap dgn identitas,
    // parent auto-dedup di endpoint /api/data-barang/units/create.
    const [showAddUnitSnFirst, setShowAddUnitSnFirst] = useState(false);
    // Folder-only modal (Rework 2026-11-20) — modal minimal yg CUMA minta
    // Type + Kategori. Parent tercipta kosong (identitas detail NULL),
    // adopt identitas dari SN pertama yang masuk lewat flow "+ Unit/SN".
    const [showAddFolderOnly, setShowAddFolderOnly] = useState(false);

    // Set berisi key row ("TIPE-id") yang kartunya sedang dibuka detailnya — khusus mode mobile.
    const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
    const toggleExpand = (key: string) => setExpandedIds(prev => {
        const next = new Set(prev);
        next.has(key) ? next.delete(key) : next.add(key);
        return next;
    });

    const { can: matrixCanBarang } = usePagePermission("data-barang");
    const { can: matrixCanLaptop } = usePagePermission("laptops");

    const canSeePrivate = hasAnyRole(userRoles, BARANG_PRIVATE_VIEW_ROLES);
    // Harga Modal lebih ketat dari canSeePrivate: hanya ADMIN & KEPALA_ADMIN_BARANG.
    // Dipakai untuk sembunyikan kolom/sel Harga Modal + Modal Sparepart.
    const canSeeHargaModal = canViewHargaModal(userRoles);
    // KEPALA_PENYEDIA_BARANG: mode "lihat kolom dasar saja" (No–Spek).
    // Semua kolom sensitif + tombol aksi disembunyikan lewat flag ini.
    const canOnlyViewBasic = isBarangBasicViewOnly(userRoles);
    const canCreateLaptop = hasAnyRole(userRoles, PERMISSIONS.CREATE_LAPTOP) || matrixCanLaptop.create;
    const canEditLaptop = hasAnyRole(userRoles, PERMISSIONS.EDIT_LAPTOP) || matrixCanLaptop.edit;
    const canDeleteLaptop = hasAnyRole(userRoles, LAPTOP_DELETE_ROLES) || matrixCanLaptop.delete;
    const canViewUnits = hasAnyRole(userRoles, PERMISSIONS.VIEW_UNITS);
    const canViewBarcode = hasAnyRole(userRoles, PERMISSIONS.VIEW_BARCODE);
    const canAddUnit = hasAnyRole(userRoles, PERMISSIONS.CREATE_UNITS);
    const canFullAccessBarang = hasAnyRole(userRoles, BARANG_FULL_ACCESS_ROLES);
    // Guard tombol Reset SO — hanya Admin, Kepala Admin Barang, Admin Barang
    const canResetSo = hasAnyRole(userRoles, SO_RESET_ROLES);
    // PKL Pengelola Barang: mode lihat-saja — cuma daftar barang + filter
    // kategori. Tombol Export & Tambah Barang disembunyikan untuk role ini.
    // Kalau user juga punya role Full Access Barang (dobel role), privilege
    // lebih tinggi menang → tombol tetap tampil seperti biasa.
    const isPklPengelolaViewOnly =
        hasAnyRole(userRoles, ["PKL_PENGELOLA_BARANG"] as UserRole[]) && !canFullAccessBarang;
    const canEditChecklist = canEditConditionChecks(userId, userRoles);
    const canManageSo = hasAnyRole(userRoles, SO_ROLES) || SO_LIMITED_USER_IDS.includes(userId ?? "");
    const canDoSo = (row: UnifiedRow) => {
        if (!canManageSo) return false;
        if (row.tipe === "LAPTOP") return canSoLaptop(userRoles, userId, row.siap_jual ?? 0);
        const stok = row.stok ?? 0;
        if (stok > 1) return false;
        return stok > 0;
    };
    const canCreateAcc = hasAnyRole(userRoles, ACCESSORY_CREATE_ROLES) || matrixCanBarang.create;
    const canEditAcc = hasAnyRole(userRoles, ACCESSORY_EDIT_ROLES) || matrixCanBarang.edit;
    const canDeleteAcc = hasAnyRole(userRoles, ACCESSORY_DELETE_ROLES) || matrixCanBarang.delete;

    const canAuditAccessory = hasAnyRole(userRoles, ACCESSORY_AUDIT_ROLES);
    const canToggleAudit = (row: UnifiedRow) => row.tipe === "LAPTOP" ? canSeePrivate : canAuditAccessory;
    // ⬅️ Point 4 (2026-12-01): Tombol "Riwayat Tes Kondisi" HANYA muncul di row
    // Data Barang kalau folder cuma punya ≤1 unit aktif (langsung representasi
    // SN itu). Folder >1 unit → tombol pindah ke halaman Kelola Unit per-SN.
    // Folder kosong → tidak ada unit, jadi tombol di-hide.
    const canShowConditionChecks = (row: UnifiedRow) =>
        row.tipe === "LAPTOP" && isConditionCheckCategory(row.kategori) && canEditChecklist
        && row.unit_count <= 1 && !row.is_empty_folder;

    const fetchAll = useCallback(async (opts?: { silent?: boolean }) => {
        if (!opts?.silent) setLoading(true);
        try {
            // cache: 'no-store' + cache-buster _t=${Date.now()} — paksa setiap
            // fetch selalu hit endpoint, tidak pakai HTTP cache browser maupun
            // Next.js route cache. Wajib untuk data yang diubah banyak user
            // bersamaan (SO barang, audit, pedagang listing, dll).
            const _t = Date.now();
            const [lapRes, accRes, lepasRes] = await Promise.all([
                fetch(`/api/laptops?_t=${_t}`, { cache: "no-store" }),
                fetch(`/api/accessories?page=1&limit=9999&_t=${_t}`, { cache: "no-store" }),
                fetch(`/api/data-barang/sn-lepas?_t=${_t}`, { cache: "no-store" }),
            ]);
            const lapJson = await lapRes.json();
            const accJson = await accRes.json();
            const lepasJson = await lepasRes.json();
            // Barang terarsip (archived_at terisi) TIDAK muncul di Data Barang —
            // ditampilkan di tab Arsip. Disaring di sini, bukan di endpoint,
            // supaya halaman lain yang pakai /api/laptops & /api/accessories aman.
            const laptopRows = (lapJson.success ? lapJson.data : []).filter((l: any) => !l.archived_at).map(normalizeLaptop);
            const accessoryRows = (accJson.success ? accJson.data : []).filter((a: any) => !a.archived_at).map(normalizeAccessory);
            // SN Lepas (laptop_id/accessory_id=NULL) → convert jadi pseudo-row UnifiedRow
            // dgn flag is_sn_lepas=true. Tampil di section terpisah di bawah main list.
            const lepasLaptopRows: UnifiedRow[] = lepasJson.success
                ? (lepasJson.data?.laptop_units ?? []).map((u: any) => normalizeSnLepas(u, "LAPTOP"))
                : [];
            const lepasAccRows: UnifiedRow[] = lepasJson.success
                ? (lepasJson.data?.accessory_units ?? []).map((u: any) => normalizeSnLepas(u, "AKSESORIS"))
                : [];
            const merged = [...laptopRows, ...accessoryRows, ...lepasLaptopRows, ...lepasAccRows];
            setRows(merged);
            writeBarangCache(merged);
        } catch {
            if (!opts?.silent) toast.error("Gagal memuat data barang");
        } finally {
            if (!opts?.silent) setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (bootCache) {
            fetchAll({ silent: true });
        } else {
            fetchAll();
        }
    }, [fetchAll, bootCache]);

    useEffect(() => {
        (async () => {
            try {
                const res = await fetch("/api/categories");
                const json = await res.json();
                if (json.success) setCategories(json.data);
            } catch { /* dropdown kosong kalau gagal, tidak fatal */ }
            finally { setCategoriesReady(true); }
        })();
    }, []);

    // Fetch unit yang sedang dipinjam → Set<unit_id>. Dipakai untuk hitung
    // progress "Di Pinjam" X/Y per baris (penanda saja, tidak mengubah stok).
    useEffect(() => {
        (async () => {
            try {
                const res = await fetch("/api/item-loans/active-units");
                const json = await res.json();
                if (json.success) setBorrowedUnitIds(new Set(json.data as string[]));
            } catch { /* kalau gagal, kolom DP cuma kosong — tidak fatal */ }
        })();
    }, []);

    useEffect(() => {
        (async () => {
            try {
                const u = await getAuthUser();
                const roles: string[] = Array.isArray((u as any)?.roles) && (u as any).roles.length > 0
                    ? (u as any).roles : u?.role ? [u.role] : [];
                setUserRoles(roles as UserRole[]);
                setUserId((u as any)?.id ?? null);
            } catch { setUserRoles([]); }
        })();
    }, []);

    // Auto-refetch saat tab/window kembali aktif. Scenario nyata: Chalista
    // buka Data Barang di tab A, lalu pindah tab/halaman. Sementara itu
    // Diki SO barang. Saat Chalista balik ke tab Data Barang, tanpa effect
    // ini dia akan tetap lihat data snapshot sessionStorage yang stale.
    // Visibility/focus → fetchAll non-silent supaya user tahu data lagi di-sync.
    useEffect(() => {
        const refresh = () => fetchAll({ silent: true });
        const onVisibility = () => {
            if (document.visibilityState === "visible") refresh();
        };
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            window.removeEventListener("focus", refresh);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [fetchAll]);

    useEffect(() => {
        writeBarangFilter({
            tipeFilter, kategoriFilter, brandFilter, stokFilter,
            minPrice, maxPrice, statusAuditSoFilter, sortBy, search,
        });
    }, [tipeFilter, kategoriFilter, brandFilter, stokFilter, minPrice, maxPrice, statusAuditSoFilter, sortBy, search]);

    // ?tipe= = deep-link SEKALI pakai. Setelah diterapkan, param dibuang dari
    // URL supaya refresh/back tidak menimpa ulang filter tersimpan user.
    // Aman di Strict Mode: run kedua tidak menemukan param lagi → no-op.
    useEffect(() => {
        const url = new URL(window.location.href);
        const t = url.searchParams.get("tipe");
        if (t === "LAPTOP" || t === "AKSESORIS") setTipeFilter(t);
        if (t !== null) {
            url.searchParams.delete("tipe");
            window.history.replaceState(null, "", url.toString());
        }
    }, []);

    useEffect(() => {
        if (!isMaximized) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setIsMaximized(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => {
            document.body.style.overflow = prevOverflow;
            window.removeEventListener("keydown", onKeyDown);
        };
    }, [isMaximized]);

    const laptopCategories = useMemo(
        () => categories.filter(c => isLaptopCategoryType(c.type, c.name)),
        [categories],
    );
    const accessoryCategories = useMemo(
        () => categories.filter(c => !isLaptopCategoryType(c.type, c.name)),
        [categories],
    );
    const creatableCategories = useMemo(
        () => categories.filter(c => (isLaptopCategoryType(c.type, c.name) ? canCreateLaptop : canCreateAcc)),
        [categories, canCreateLaptop, canCreateAcc],
    );
    const selectedCategoryIsPc = useMemo(() => {
        const cat = categories.find(c => c.id === selectedCategoryId);
        if (!cat) return false;
        if ((cat.type ?? "").trim().toUpperCase() === "PC") return true;
        return (cat.name ?? "").trim().toUpperCase() === "PC";
    }, [categories, selectedCategoryId]);
    const selectedCategoryHasChecklist = useMemo(
        () => isConditionCheckCategory(categories.find(c => c.id === selectedCategoryId)?.name),
        [categories, selectedCategoryId],
    );
    const filterCategories = tipeFilter === "LAPTOP" ? laptopCategories
        : tipeFilter === "AKSESORIS" ? accessoryCategories
            : categories;

    // Pengganti efek "reset kategori saat tipe berubah". Bukan mengosongkan
    // total — hanya membuang ID kategori yang TIDAK cocok dengan tipe aktif
    // (atau kategorinya sudah dihapus). Baru jalan setelah kategori termuat,
    // jadi filter hasil restore dari sessionStorage tidak ikut terhapus,
    // dan aman di React Strict Mode (idempotent, tidak bergantung run pertama).
    useEffect(() => {
        if (!categoriesReady || categories.length === 0 || kategoriFilter.length === 0) return;
        const allowed = new Set(filterCategories.map(c => c.id));
        const pruned = kategoriFilter.filter(id => allowed.has(id));
        if (pruned.length !== kategoriFilter.length) setKategoriFilter(pruned);
    }, [categoriesReady, categories, filterCategories, kategoriFilter]);

    // Filter kategori aktif tapi daftar kategori belum ada → tahan tampilan di
    // state loading, jangan tampilkan hasil filter yang belum valid.
    const waitingCategoryFilter = kategoriFilter.length > 0 && !categoriesReady;

    const availableBrands = useMemo(() => {
        const set = new Set<string>();
        rows.forEach(r => {
            if (r.brand && r.brand.trim()) {
                if (tipeFilter === "ALL" || r.tipe === tipeFilter) {
                    set.add(r.brand.trim());
                }
            }
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, "id-ID"));
    }, [rows, tipeFilter]);

    const filteredRows = useMemo(() => {
        // Hitung ulang pinjam_done dari borrowedUnitIds: jumlah unit aktif model
        // ini yang unit_id-nya ada di set pinjaman aktif. Dikerjakan di sini
        // (bukan di normalizer) karena data pinjaman datang terpisah/asinkron.
        let list = rows.map(r => {
            // Samakan basis "unit aktif" dengan normalizer (OUT_STATUSES) supaya
            // X/Y pinjam konsisten dengan angka stok yang ditampilkan di tabel.
            const rawUnits = r.tipe === "LAPTOP"
                ? ((r.raw as LaptopRaw).laptop_units ?? [])
                    .filter(u => !OUT_STATUSES.has(u.status))
                : ((r.raw as AccessoryRaw).accessory_units ?? [])
                    .filter(u => !OUT_STATUSES.has(u.status));
            const pinjamDone = rawUnits.filter(u => borrowedUnitIds.has(u.id)).length;
            return pinjamDone === r.pinjam_done ? r : { ...r, pinjam_done: pinjamDone };
        });

        // ⬅️ UPDATE (2026-12-07): generalisasi dari "fully returned only" ke
        // "fully OUT (semua OUT_STATUSES)". Konsisten dengan prinsip Rayhan —
        // unit keluar fisik (SOLD/TERJUAL/dll) WAJIB hide, bukan cuma RETURNED.
        // Folder kosong (is_empty_folder) sengaja tetap tampil biar bisa adopt unit baru.
        list = list.filter(r => !isFullyOut(r));

        if (tipeFilter !== "ALL") list = list.filter(r => r.tipe === tipeFilter);

        if (kategoriFilter.length > 0) {
            const selectedIds = new Set(kategoriFilter);
            const selectedNames = new Set(
                kategoriFilter.map(id => (categories.find(c => c.id === id)?.name || "").toUpperCase())
            );
            list = list.filter(r => {
                if (r.tipe === "LAPTOP") {
                    // Prioritas: cocokkan via FK category_id.
                    // Fallback: laptop lama yang category_id-nya NULL tapi punya
                    // text field `kategori` (category_name) → cocokkan via nama.
                    if (r.kategori_id != null) return selectedIds.has(r.kategori_id);
                    return selectedNames.has((r.kategori || "").toUpperCase());
                }
                return selectedNames.has((r.kategori || "").toUpperCase());
            });
        }


        if (brandFilter) {
            const b = brandFilter.toLowerCase();
            list = list.filter(r => (r.brand || "").toLowerCase() === b);
        }

        if (stokFilter !== "ALL") {
            list = list.filter(r => {
                const stokVal = r.tipe === "LAPTOP" ? (r.stok_tersedia ?? 0) : (r.stok ?? 0);
                if (stokFilter === "READY") return stokVal > 0;
                if (stokFilter === "EMPTY") return stokVal === 0;
                if (stokFilter === "SIAP_JUAL") return r.tipe === "LAPTOP" && (r.siap_jual ?? 0) > 0;
                if (stokFilter === "MINUS") return r.tipe === "LAPTOP" && (r.minus ?? 0) > 0;
                if (stokFilter === "MINUS_SIAP_JUAL") return r.tipe === "LAPTOP" && (r.minus_siap_jual ?? 0) > 0;
                return true;
            });
        }

        const pMin = minPrice.trim() !== "" ? parseFloat(minPrice) : null;
        const pMax = maxPrice.trim() !== "" ? parseFloat(maxPrice) : null;
        if (pMin !== null && !isNaN(pMin)) {
            list = list.filter(r => (r.harga_jual || 0) >= pMin);
        }
        if (pMax !== null && !isNaN(pMax)) {
            list = list.filter(r => (r.harga_jual || 0) <= pMax);
        }

        if (statusAuditSoFilter !== "ALL") {
            list = list.filter(r => {
                // ✅ FIX: pakai isModelSoActive (agregasi unit), bukan flag level model
                if (statusAuditSoFilter === "SO_TODAY") return isModelSoActive(r);
                if (statusAuditSoFilter === "SO_NEED") return !isModelSoActive(r);
                if (statusAuditSoFilter === "AUDIT_ACTIVE") return isAuditActive(r);
                return true;
            });
        }

        if (deferredSearch.trim()) {
            const t = deferredSearch.toLowerCase();
            list = list.filter(r => {
                const matchString = (
                    r.nama?.toLowerCase().includes(t) ||
                    r.brand?.toLowerCase().includes(t) ||
                    r.cpu?.toLowerCase().includes(t) ||
                    r.ram?.toLowerCase().includes(t) ||
                    r.storage?.toLowerCase().includes(t) ||
                    r.spek?.toLowerCase().includes(t) ||
                    r.sn?.toLowerCase().includes(t)
                );

                if (matchString) return true;

                if (r.tipe === "LAPTOP" && r.raw && "laptop_units" in r.raw) {
                    const units = (r.raw as LaptopRaw).laptop_units;
                    if (units && units.some(u => u.serial_number?.toLowerCase().includes(t))) {
                        return true;
                    }
                }

                // ✅ FIX: SN aksesoris ikut dicari juga. Sebelumnya hanya laptop
                // yang menelusuri unit-nya, jadi SN aksesoris yang punya >1 unit
                // ber-SN tidak pernah kebaca lewat kotak pencarian.
                if (r.tipe === "AKSESORIS" && r.raw && "accessory_units" in r.raw) {
                    const units = (r.raw as AccessoryRaw).accessory_units;
                    if (units && units.some(u => u.serial_number?.toLowerCase().includes(t))) {
                        return true;
                    }
                }

                return false;
            });
        }

        return [...list].sort((a, b) => {
            // ⬅️ Step 3: Folder Kosong + SN Lepas selalu di BAWAH list (secondary section)
            const aSecondary = (a.is_sn_lepas ?? false) || (a.is_empty_folder ?? false);
            const bSecondary = (b.is_sn_lepas ?? false) || (b.is_empty_folder ?? false);
            if (aSecondary !== bSecondary) return aSecondary ? 1 : -1;
            // SN Lepas paling bawah (di bawah folder kosong)
            if ((a.is_sn_lepas ?? false) !== (b.is_sn_lepas ?? false)) return a.is_sn_lepas ? 1 : -1;
            if (sortBy === "NAMA_ASC") return a.nama.trim().localeCompare(b.nama.trim(), "id-ID", { sensitivity: "base", numeric: true });
            if (sortBy === "NAMA_DESC") return b.nama.trim().localeCompare(a.nama.trim(), "id-ID", { sensitivity: "base", numeric: true });
            if (sortBy === "HARGA_DESC") return (b.harga_jual || 0) - (a.harga_jual || 0);
            if (sortBy === "HARGA_ASC") return (a.harga_jual || 0) - (b.harga_jual || 0);
            if (sortBy === "STOK_DESC") {
                const stokA = a.tipe === "LAPTOP" ? (a.stok_tersedia ?? 0) : (a.stok ?? 0);
                const stokB = b.tipe === "LAPTOP" ? (b.stok_tersedia ?? 0) : (b.stok ?? 0);
                return stokB - stokA;
            }
            if (sortBy === "STOK_ASC") {
                const stokA = a.tipe === "LAPTOP" ? (a.stok_tersedia ?? 0) : (a.stok ?? 0);
                const stokB = b.tipe === "LAPTOP" ? (b.stok_tersedia ?? 0) : (b.stok ?? 0);
                return stokA - stokB;
            }
            if (sortBy === "NEWEST") {
                const dateA = a.tanggal_masuk ? new Date(a.tanggal_masuk).getTime() : 0;
                const dateB = b.tanggal_masuk ? new Date(b.tanggal_masuk).getTime() : 0;
                return dateB - dateA;
            }
            return 0;
        });
    }, [rows, borrowedUnitIds, tipeFilter, kategoriFilter, brandFilter, stokFilter, minPrice, maxPrice, statusAuditSoFilter, deferredSearch, categories, sortBy]); const visibleRows = filteredRows;

    const counts = useMemo(() => ({
        total: rows.length,
        laptop: rows.filter(r => r.tipe === "LAPTOP").length,
        aksesoris: rows.filter(r => r.tipe === "AKSESORIS").length,
    }), [rows]);

    // ── Export Excel: RINGKAS (1 baris per model) ──────────────────────────
    const handleExportRingkas = useCallback(() => {
        try {
            const exportRows: Record<string, string | number>[] = [];
            let no = 1;

            filteredRows.forEach((row) => {
                const auditLabel = isAuditActive(row) ? "Sudah" : "Belum";
                const soLabel = isModelSoActive(row) ? "Sudah" : "Belum";

                if (row.tipe === "LAPTOP") {
                    // Total Modal = jumlah modal unit aktif (basis OUT_STATUSES, sama
                    // dengan normalizer & Kelola Unit) supaya kolom Stok di export
                    // konsisten dengan Total Modal — unit RESERVED/HELD/PACKING/PENDING
                    // sudah tidak dihitung stok, jadi modalnya juga tidak dihitung.
                    const aktif = ((row.raw as LaptopRaw).laptop_units ?? [])
                        .filter(u => !OUT_STATUSES.has(u.status));
                    const totalModal = aktif.reduce((s, u) => s + (u.purchase_price ?? 0), 0);
                    exportRows.push({
                        No: no++, Tipe: "LAPTOP", "Nama Barang": row.nama,
                        Kategori: row.kategori ?? "-", Merk: row.brand ?? "-",
                        CPU: row.cpu ?? "-", RAM: row.ram ?? "-", Storage: row.storage ?? "-", Spek: "-",
                        "Harga Jual": row.harga_jual,
                        "Total Modal": totalModal,
                        "Total Jual": row.total_jual ?? (row.harga_jual * (row.stok_tersedia ?? 0)),
                        Stok: row.stok_tersedia ?? 0,
                        "Status Audit": auditLabel, "Status SO": soLabel,
                    });
                } else {
                    const acc = row.raw as AccessoryRaw;
                    // Basis sama dengan normalizer — unit RESERVED/HELD/PACKING/PENDING
                    // tidak dihitung stok, jadi modalnya juga tidak masuk Total Modal.
                    const accAktif = (acc.accessory_units ?? [])
                        .filter(u => !OUT_STATUSES.has(u.status));
                    // Punya unit ber-SN → jumlahkan modal tiap unit. Belum pakai SN →
                    // buy_price model × stok manual.
                    const totalModal = accAktif.length > 0
                        ? accAktif.reduce((s, u) => s + (u.buy_price ?? acc.buy_price ?? 0), 0)
                        : (acc.buy_price ?? 0) * (row.stok ?? 0);
                    exportRows.push({
                        No: no++, Tipe: "AKSESORIS", "Nama Barang": row.nama,
                        Kategori: row.kategori ?? "-", Merk: row.brand ?? "-",
                        CPU: "-", RAM: "-", Storage: "-", Spek: row.spek ?? "-",
                        "Harga Jual": row.harga_jual,
                        "Total Modal": totalModal,
                        "Total Jual": row.harga_jual * (row.stok ?? 0),
                        Stok: row.stok ?? 0,
                        "Status Audit": auditLabel, "Status SO": soLabel,
                    });
                }
            });

            const cols = [
                { wch: 5 }, { wch: 10 }, { wch: 28 }, { wch: 14 }, { wch: 12 },
                { wch: 18 }, { wch: 8 }, { wch: 10 }, { wch: 16 },
                { wch: 13 }, { wch: 13 }, { wch: 13 }, { wch: 6 },
                { wch: 11 }, { wch: 10 },
            ];
            writeStyledExcel(exportRows, cols, "Ringkas Barang", "Data-Barang-Ringkas",
                ["Harga Jual", "Total Modal", "Total Jual"]);
            toast.success(`Export ringkas berhasil — ${exportRows.length} baris`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal export Excel");
        }
    }, [filteredRows]);

    // ── Export Excel: PER-SN (tiap SN 1 baris + modal per-SN) ──────────────
    const handleExportPerSn = useCallback(() => {
        try {
            const exportRows: Record<string, string | number>[] = [];
            let no = 1;

            filteredRows.forEach((row) => {
                if (row.tipe === "LAPTOP") {
                    // Hanya unit yang masih stok — buang semua yang sudah keluar
                    // (Terjual/Reserved/Held/Packing/Keluar). Barang keluar ≠ payment.
                    const units = ((row.raw as LaptopRaw).laptop_units ?? [])
                        .filter(u => !OUT_STATUSES.has(u.status));

                    if (units.length === 0) {
                        exportRows.push({
                            No: no++, Tipe: "LAPTOP", "Nama Barang": row.nama,
                            Kategori: row.kategori ?? "-", Merk: row.brand ?? "-",
                            CPU: row.cpu ?? "-", RAM: row.ram ?? "-", Storage: row.storage ?? "-", Spek: "-",
                            SN: "-", "Status Unit": "-",
                            "Harga Modal": 0, "Modal Sparepart": 0, "Harga Jual": row.harga_jual,
                            Sumber: "-", "Tgl Masuk": "-", Stok: 0,
                            "Status Audit": "Belum", "Status SO": "Belum",
                        });
                        return;
                    }

                    units.forEach((u) => {
                        exportRows.push({
                            No: no++, Tipe: "LAPTOP", "Nama Barang": row.nama,
                            Kategori: row.kategori ?? "-", Merk: row.brand ?? "-",
                            CPU: row.cpu ?? "-", RAM: row.ram ?? "-", Storage: row.storage ?? "-", Spek: "-",
                            SN: u.serial_number, "Status Unit": statusUnitLabel(u.status),
                            "Harga Modal": u.purchase_price ?? 0, "Modal Sparepart": u.sparepart_cost ?? 0,
                            "Harga Jual": row.harga_jual,
                            Sumber: u.source ?? "-",
                            "Tgl Masuk": u.created_at ? new Date(u.created_at).toLocaleDateString("id-ID") : "-",
                            Stok: 1,
                            "Status Audit": isUnitAuditActiveLaptop(u) ? "Sudah" : "Belum",
                            "Status SO": isUnitSoActive(u.so_at) ? "Sudah" : "Belum",
                        });
                    });
                } else {
                    const acc = row.raw as AccessoryRaw;
                    const accUnits = (acc.accessory_units ?? [])
                        .filter(u => !OUT_STATUSES.has(u.status));

                    if (accUnits.length === 0) {
                        // Aksesoris lama tanpa SN (stok manual) → tetap 1 baris ringkas.
                        exportRows.push({
                            No: no++, Tipe: "AKSESORIS", "Nama Barang": row.nama,
                            Kategori: row.kategori ?? "-", Merk: row.brand ?? "-",
                            CPU: "-", RAM: "-", Storage: "-", Spek: row.spek ?? "-",
                            SN: "-", "Status Unit": "-",
                            "Harga Modal": acc.buy_price ?? 0, "Modal Sparepart": 0, "Harga Jual": row.harga_jual,
                            Sumber: "-", "Tgl Masuk": "-", Stok: row.stok ?? 0,
                            "Status Audit": "Belum", "Status SO": "Belum",
                        });
                        return;
                    }

                    accUnits.forEach((u) => {
                        exportRows.push({
                            No: no++, Tipe: "AKSESORIS", "Nama Barang": row.nama,
                            Kategori: row.kategori ?? "-", Merk: row.brand ?? "-",
                            CPU: "-", RAM: "-", Storage: "-", Spek: row.spek ?? "-",
                            SN: u.serial_number, "Status Unit": statusUnitLabel(u.status),
                            "Harga Modal": u.buy_price ?? acc.buy_price ?? 0, "Modal Sparepart": 0,
                            "Harga Jual": row.harga_jual,
                            Sumber: u.source ?? "-",
                            "Tgl Masuk": u.created_at ? new Date(u.created_at).toLocaleDateString("id-ID") : "-",
                            Stok: 1,
                            "Status Audit": isUnitAuditActiveAccessory(u.audited_at) ? "Sudah" : "Belum",
                            "Status SO": isUnitSoActive(u.so_at) ? "Sudah" : "Belum",
                        });
                    });
                }
            });

            const cols = [
                { wch: 5 }, { wch: 10 }, { wch: 28 }, { wch: 14 }, { wch: 12 },
                { wch: 18 }, { wch: 8 }, { wch: 10 }, { wch: 16 }, { wch: 16 },
                { wch: 12 }, { wch: 13 }, { wch: 13 }, { wch: 13 }, { wch: 12 },
                { wch: 12 }, { wch: 6 }, { wch: 11 }, { wch: 10 },
            ];
            writeStyledExcel(exportRows, cols, "Data Barang per-SN", "Data-Barang-perSN",
                ["Harga Modal", "Modal Sparepart", "Harga Jual"]);
            toast.success(`Export per-SN berhasil — ${exportRows.length} baris`);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal export Excel");
        }
    }, [filteredRows]);

    // ── Audit toggle ───────────────────────────────────────────────────────
    const toggleAudit = async (row: UnifiedRow, note: string = "") => {
        if (!canToggleAudit(row)) return;
        setAuditingId(row.id);
        try {
            const url = row.tipe === "LAPTOP" ? `/api/laptops/${row.id}/audit` : `/api/accessories/${row.id}/audit`;
            const res = await fetch(url, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ notes: note }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || "Gagal update audit");
            setRows(prev => {
                const next = prev.map(r => r.id === row.id ? { ...r, audited_at: json.data.audited_at, audited_by: json.data.audited_by } : r);
                writeBarangCache(next);
                return next;
            });
            toast.success("Status audit diperbarui");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal update audit");
        } finally {
            setAuditingId(null);
        }
    };

    // ── Tes Kondisi (checklist level model laptop) ──────────────────────────
    const openConditionChecks = (row: UnifiedRow) => {
        const l = row.raw as LaptopRaw;
        setConditionChecksDraft(sanitizeConditionChecks(l.condition_checks));
        setConditionChecksTarget(row);
    };

    const saveConditionChecks = async () => {
        if (!conditionChecksTarget) return;
        setConditionChecksSaving(true);
        try {
            const res = await fetch(`/api/laptops/${conditionChecksTarget.id}/condition-checks`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ condition_checks: conditionChecksDraft }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || "Gagal menyimpan tes kondisi");
            setRows(prev => {
                const next = prev.map(r =>
                    r.id === conditionChecksTarget.id
                        ? { ...r, raw: { ...(r.raw as LaptopRaw), condition_checks: conditionChecksDraft } }
                        : r
                );
                writeBarangCache(next);
                return next;
            });
            toast.success("Tes kondisi berhasil diperbarui");
            setConditionChecksTarget(null);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal menyimpan tes kondisi");
        } finally {
            setConditionChecksSaving(false);
        }
    };

    // ── SO toggle (laptop & aksesoris) ──────────────────────────────────────
    const toggleSo = async (row: UnifiedRow, note: string) => {
        setSoingId(row.id);
        try {
            // SN Lepas laptop: row.id = id UNIT, jadi pakai endpoint SO per-unit.
            const url = row.tipe === "LAPTOP"
                ? (row.is_sn_lepas ? `/api/units/${row.id}/so` : `/api/laptops/${row.id}/so`)
                : `/api/accessories/${row.id}/so`;            const res = await fetch(url, {
                method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes: note }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || "Gagal update SO");
            setRows(prev => {
                const { so_at, so_by } = json.data as { so_at: string | null; so_by: string | null };
                const next = prev.map((r): UnifiedRow => {
                    if (r.id !== row.id || r.tipe !== row.tipe) return r;
                    const updated: UnifiedRow = { ...r, so_at, so_by };
                    if (r.tipe !== "LAPTOP") return updated;
                    // Status laptop dibaca dari unit (so_done), jadi unit di state
                    // harus ikut ditandai, sama seperti yang dilakukan API.
                    const raw = r.raw as LaptopRaw;
                    return {
                        ...updated,
                        so_done: isSoActive(so_at) ? r.unit_count : 0,
                        raw: {
                            ...raw,
                            laptop_units: (raw.laptop_units ?? []).map(u =>
                                OUT_STATUSES.has(u.status) ? u : { ...u, so_at, so_by }
                            ),
                        },
                    };
                });                writeBarangCache(next);
                return next;
            });
            toast.success("Status SO diperbarui");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal update SO");
        } finally {
            setSoingId(null);
        }
    };

    // ── Pedagang toggle (laptop — SEMUA unit aktif satu model sekaligus) ─────
    const togglePedagang = async (row: UnifiedRow) => {
        if (row.tipe !== "LAPTOP") return;
        const next = !(row.is_pedagang_listed ?? false);
        setPedagangSavingId(row.id);
        try {
            const res = await fetch(`/api/laptops/${row.id}/pedagang`, {
                method: "PATCH", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ is_pedagang_listed: next }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || "Gagal update status pedagang");
            setRows(prev => {
                const updated = prev.map(r => {
                    if (r.id !== row.id) return r;
                    const rawL = r.raw as LaptopRaw;
                    return {
                        ...r,
                        is_pedagang_listed: next,
                        raw: {
                            ...rawL,
                            laptop_units: (rawL.laptop_units ?? []).map(u =>
                                u.status !== "SOLD" ? { ...u, is_pedagang_listed: next } : u
                            ),
                        },
                    };
                });
                writeBarangCache(updated);
                return updated;
            });
            toast.success(next ? "Laptop masuk Pricelist Pedagang" : "Laptop keluar dari Pricelist Pedagang");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal update status pedagang");
        } finally {
            setPedagangSavingId(null);
        }
    };

    // Arsip MANUAL — langsung pindah ke Arsip Barang (tanpa konfirmasi, sesuai
    // requirement). Baris dihapus dari state lokal + cache biar hilang instan.
    const archiveRow = async (row: UnifiedRow) => {
        setArchivingId(row.id);
        try {
            const url = row.tipe === "LAPTOP" ? `/api/laptops/${row.id}/archive` : `/api/accessories/${row.id}/archive`;
            const res = await fetch(url, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ archived: true }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || "Gagal mengarsipkan");
            setRows(prev => {
                const next = prev.filter(r => !(r.id === row.id && r.tipe === row.tipe));
                writeBarangCache(next);
                return next;
            });
            toast.success("Barang dipindahkan ke Arsip");
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal mengarsipkan");
        } finally {
            setArchivingId(null);
        }
    };

    // ── Perlu di QC — kirim SEMUA unit aktif model laptop ini balik ke antrian
    // Team QC. Validasi di endpoint: unit RESERVED/HELD/PACKING/PENDING ditolak
    // supaya transaksi berjalan tidak kacau. Field unit tetap jadi default di
    // QcEditModal — team cuma koreksi, bukan isi dari nol.
    const requestPerluQc = async () => {
        if (!perluQcTarget) return;
        setPerluQcing(true);
        try {
            const res = await fetch(`/api/laptops/${perluQcTarget.id}/perlu-qc`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || "Gagal mengirim ke Team QC");
            toast.success(`${json.data?.count ?? 0} unit dikirim ke Team QC`);
            setPerluQcTarget(null);
            fetchAll();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal mengirim ke Team QC");
        } finally {
            setPerluQcing(false);
        }
    };

    // ── Reset SO MANUAL — paksa semua "Sudah SO" jadi "SO Ulang".
    //    Master data (nama/harga/stok) & riwayat SO TIDAK terhapus.
    //    so_at di-set ke sentinel (2000-01-01), BUKAN NULL — supaya
    //    badge jadi "SO Ulang" kuning, bukan "SO" merah.
    const handleResetSo = async () => {
        setResettingSo(true);
        try {
            const res = await fetch("/api/so/reset", { method: "POST" });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || "Gagal reset SO");
            toast.success("Semua barang 'Sudah SO' dipaksa jadi 'SO Ulang'");
            setResetSoConfirm(false);
            fetchAll(); // refresh biar badge langsung berubah di UI
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal reset SO");
        } finally {
            setResettingSo(false);
        }
    };

    const convertToAccessory = async (categoryName: string) => {
        if (!convertTarget) return;
        const targetCategory = categories.find(c => c.name === categoryName);
        const targetIsLaptopFamily = isLaptopCategoryType(targetCategory?.type, targetCategory?.name);
        setConverting(true);
        try {
            if (targetIsLaptopFamily) {
                const res = await fetch(`/api/laptops/${convertTarget.id}`, {
                    method: "PUT", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ category_id: targetCategory?.id ?? null }),
                });
                const json = await res.json();
                if (!json.success) throw new Error(json.message || "Gagal memindahkan kategori");
                toast.success("Kategori berhasil diperbarui");
            } else {
                const res = await fetch(`/api/laptops/${convertTarget.id}/convert-to-accessory`, {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ category: categoryName }),
                });
                const json = await res.json();
                if (!json.success) throw new Error(json.error || "Gagal mengonversi barang");
                toast.success("Barang berhasil dipindahkan ke Aksesoris");
            }
            setConvertTarget(null);
            fetchAll();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal memperbarui tipe barang");
        } finally {
            setConverting(false);
        }
    };

    const openUnitDetail = async (row: UnifiedRow) => {
        setUnitDetailLoading(true);
        try {
            const res = await fetch(`/api/laptops/${row.id}/units`);
            const json = await res.json();
            if (!res.ok || json.success === false) throw new Error(json.message || "Gagal memuat detail unit");
            const units = (json.data ?? []) as UnitDetailData[];
            const active = units.find(u => u.status !== "SOLD") ?? units[0];
            if (!active) {
                toast.error("Unit tidak ditemukan untuk laptop ini");
                return;
            }
            setUnitDetailTarget({ unit: active, row });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal memuat detail unit");
        } finally {
            setUnitDetailLoading(false);
        }
    };

    const openAccessoryUnitDetail = async (row: UnifiedRow) => {
        setUnitDetailAccessoryLoading(true);
        try {
            const res = await fetch(`/api/accessory-units?accessory_id=${row.id}`);
            const json = await res.json();
            if (!res.ok || json.success === false) throw new Error(json.message || "Gagal memuat detail unit");
            const units = (json.data ?? []) as AccessoryUnitDetailData[];
            const active = units.find(u => u.status !== "TERJUAL") ?? units[0];
            if (!active) {
                toast.error("Unit tidak ditemukan untuk aksesori ini");
                return;
            }
            setUnitDetailAccessoryTarget({ unit: active, row });
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal memuat detail unit");
        } finally {
            setUnitDetailAccessoryLoading(false);
        }
    };

    // ── Step 3 Helper: construct UnitDetailData untuk SN Lepas (laptop_id/accessory_id=NULL)
    // Return type `any` SENGAJA — bypass strict type check karena UnifiedRow pakai string|null
    // di beberapa field sementara UnitDetailData expect string. Konten runtime aman karena
    // UnitDetailModal handle nullable fields gracefully.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const buildSnLepasUnitData = (row: UnifiedRow): any => {
        const rawUnit = row.raw as any;
        return {
            id: row.unit_id!,
            serial_number: row.sn ?? "",
            status: rawUnit._status ?? "BELUM_SIAP",
            purchase_price: rawUnit._purchase_price ?? row.harga_modal ?? 0,
            sparepart_cost: rawUnit._sparepart_cost ?? 0,
            selling_price: row.harga_jual,
            // ⬅️ FIX: SN Lepas harus ikut bawa official_price ke modal. Ambil nilai
            // asli unit (_official_price), fallback ke Harga Setor + 300.000 biar
            // nggak tampil Rp 0 padahal di DB sudah terisi.
            official_price: rawUnit._official_price ?? (row.harga_jual != null ? row.harga_jual + 300_000 : 0),
            source: row.sumber ?? "",
            branch: row.branch === "CAMPURAN" ? null : row.branch,
            notes: rawUnit._notes ?? "",
            condition_note: rawUnit._condition_note ?? "",
            created_at: row.tanggal_masuk ?? new Date().toISOString(),
            name: row.nama.replace(/^🆓\s*/, ""),
            brand: row.brand ?? "",
            cpu: row.cpu ?? "",
            ram: row.ram ?? "",
            storage: row.storage ?? "",
            grade: rawUnit._grade ?? null,
            condition: rawUnit._condition ?? null,
        };
    };

    // ── Klik baris (desktop) / tap kartu (mobile) ───────────────────────────
    const handleRowClick = (row: UnifiedRow) => {
        if (canOnlyViewBasic) return; // role basic-view: baris tidak bisa diklik
        // ⬅️ Step 3: Folder kosong — tidak ada unit, cuma bisa dihapus manual (klik Hapus)
        if (row.is_empty_folder) return;
        // ⬅️ Step 3: SN Lepas — construct UnitDetailData langsung dari raw data yg udah ada di state.
        // Dibungkus buildSnLepasUnitData() + cast via unknown biar TypeScript strict happy.
        if (row.is_sn_lepas && canViewUnits) {
            const unitData = buildSnLepasUnitData(row);
            if (row.tipe === "LAPTOP") {
                setUnitDetailTarget({ unit: unitData as UnitDetailData, row });
            } else {
                setUnitDetailAccessoryTarget({ unit: unitData as AccessoryUnitDetailData, row });
            }
            return;
        }
        if (row.tipe === "LAPTOP") {
            // Point 2 (2026-12-01): row Folder Kosong tidak clickable — user lewat "+ Unit/SN" primary.
            if (row.unit_count === 0 && canAddUnit && !row.is_empty_folder) {
                setAddUnitTarget(row);
                return;
            }
            if (row.unit_count === 1 && canViewUnits) {
                openUnitDetail(row);
            }
            return;
        }
        if (row.tipe === "AKSESORIS") {
            const action = getAccessoryUnitAction(row);
            if (action === "add" && canAddUnit) {
                setAddUnitAccessoryTarget(row);
                return;
            }
            if (action === "detail" && canViewUnits) {
                openAccessoryUnitDetail(row);
            }
        }
    };

    // ── Riwayat ──────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!historyTarget) return;
        setHistoryLoading(true);
        (async () => {
            try {
                const { row, kind } = historyTarget;
                const url = kind === "so"
                    ? (row.tipe === "LAPTOP"
                        ? (row.is_sn_lepas ? `/api/units/${row.id}/so` : `/api/laptops/${row.id}/so`)
                        : `/api/accessories/${row.id}/so`)                    : (row.tipe === "LAPTOP" ? `/api/laptops/${row.id}/audit` : `/api/accessories/${row.id}/audit`);
                const res = await fetch(url);
                const json = await res.json();
                const raw = json.data?.history ?? [];
                const mapped: HistoryEntry[] = raw.map((h: any) => ({
                    id: h.id,
                    action: kind === "so" ? (h.action === "SO" ? "Ditandai sudah SO" : "SO dibatalkan") : (h.action === "AUDIT" ? "Ditandai sudah diaudit" : "Audit dibatalkan"),
                    by: kind === "so" ? h.so_by : h.audited_by,
                    at: kind === "so" ? h.so_at : h.audited_at,
                    notes: h.notes ?? null,
                }));
                setHistoryEntries(mapped);
            } catch {
                setHistoryEntries([]);
            } finally {
                setHistoryLoading(false);
            }
        })();
    }, [historyTarget]);

    // ── Create / Edit form ───────────────────────────────────────────────────
    const openCreate = () => {
        setLaptopForm(EMPTY_LAPTOP_FORM);
        setConditionChecks({});
        setAccForm(EMPTY_ACC_FORM);
        setSelectedCategoryId("");
        setFormModal({ mode: "create", tipe: null });
    };

    const inferTipeFromCategory = (cat?: { type?: string | null; name?: string }): ItemType =>
        isLaptopCategoryType(cat?.type, cat?.name) ? "LAPTOP" : "AKSESORIS";

    const handleCategoryPick = (categoryId: string) => {
        setSelectedCategoryId(categoryId);
        const cat = categories.find(c => c.id === categoryId);
        const tipe = inferTipeFromCategory(cat);
        setFormModal(prev => prev ? { ...prev, tipe } : prev);
        if (tipe === "LAPTOP") {
            setLaptopForm(p => ({ ...p, category_id: categoryId }));
        } else {
            setAccForm(p => ({ ...p, category: cat?.name ?? "" }));
        }
    };
    const openEdit = (row: UnifiedRow) => {
        if (row.tipe === "LAPTOP") {
            const l = row.raw as LaptopRaw;
            setLaptopForm({
                laptop_name: l.laptop_name || "", category_id: l.category_id || "", brand: l.brand || "",
                cpu: l.cpu || "", ram: l.ram || "", storage: l.storage || "", gpu: l.gpu || "", display: l.display || "",
                selling_price: String(l.selling_price || ""), condition_note: l.condition_note || "", notes: l.notes || "",
            });
            setConditionChecks(sanitizeConditionChecks(l.condition_checks));
            setSelectedCategoryId(l.category_id || "");
        } else {
            // ✅ FIX: baca field dari UNIT (SN Lepas), bukan parent accessories.
            // row.raw untuk SN Lepas punya shadow fields _status, _purchase_price, dll
            // (lihat normalizeSnLepas). Fallback ke parent accessories fields kalau
            // ada (legacy non-SN-Lepas yang masih bisa edit).
            const rawUnit = row.raw as any;
            const a = row.raw as AccessoryRaw;
            setAccForm({
                name: (rawUnit.name ?? a.name ?? "").replace(/^🆓\s*/, "") || row.nama.replace(/^🆓\s*/, ""),
                category: a.category || row.kategori || "",
                brand: rawUnit.brand ?? a.brand ?? row.brand ?? "",
                spec: rawUnit.spec ?? a.spec ?? row.spek ?? "",
                buy_price: String(rawUnit._purchase_price ?? a.buy_price ?? row.harga_modal ?? ""),
                sell_price: String(a.sell_price ?? row.harga_jual ?? ""),
                stock: "", // ✅ dihapus dari UI, tapi field tetap ada supaya type aman
                notes: rawUnit._notes ?? a.notes ?? "",
                status: (rawUnit._status === "TERSEDIA" || rawUnit._status === "BELUM_SIAP" || rawUnit._status === "MINUS_SIAP_JUAL")
                    ? rawUnit._status
                    : "TERSEDIA", // ✅ BARU: baca status dari unit
            });
            setSelectedCategoryId(categories.find(c => c.name.toUpperCase() === (a.category || row.kategori || "").toUpperCase())?.id ?? "");
        }
        setFormModal({ mode: "edit", tipe: row.tipe, row });
    };
    const closeForm = () => { setFormModal(null); setSelectedCategoryId(""); };

    const submitForm = async () => {
        if (!formModal) return;
        if (formModal.mode === "create" && !formModal.tipe) {
            toast.error("Kategori wajib dipilih");
            return;
        }
        setSaving(true);
        try {
            if (formModal.tipe === "LAPTOP") {
                if (!laptopForm.laptop_name.trim()) { toast.error("Nama laptop wajib diisi"); return; }
                const body = {
                    ...laptopForm,
                    selling_price: Number(laptopForm.selling_price) || 0,
                    ...(canEditChecklist && selectedCategoryHasChecklist && { condition_checks: conditionChecks }),
                };
                const url = formModal.mode === "edit" ? `/api/laptops/${formModal.row!.id}` : "/api/laptops/create";
                const res = await fetch(url, {
                    method: formModal.mode === "edit" ? "PUT" : "POST",
                    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
                });
                const json = await res.json();
                if (!json.success) throw new Error(json.message || "Gagal menyimpan laptop");
            } else {
                if (!accForm.name.trim()) { toast.error("Nama aksesori wajib diisi"); return; }
                if (!accForm.category) { toast.error("Kategori wajib dipilih"); return; }

                // ✅ FIX: kalau row SN Lepas (unit tunggal), edit lewat endpoint
                // /api/accessory-units/{unit_id} yang update UNIT, bukan parent.
                // Status + nama + harga di-set ke unit itu sendiri.
                const isSnLepasEdit = formModal.mode === "edit" && formModal.row?.is_sn_lepas;

                if (isSnLepasEdit) {
                    const unitBody = {
                        name: accForm.name.trim(),
                        brand: accForm.brand.trim() || null,
                        spec: accForm.spec.trim() || null,
                        buy_price: Number(accForm.buy_price) || 0,
                        selling_price: Number(accForm.sell_price) || 0,
                        status: accForm.status,
                        notes: accForm.notes.trim() || null,
                    };
                    const res = await fetch(`/api/accessory-units/${formModal.row!.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(unitBody),
                    });
                    const json = await res.json();
                    if (!json.success) throw new Error(json.message || json.error || "Gagal menyimpan unit aksesoris");
                } else {
                    // Flow lama untuk parent aksesoris (legacy / create baru)
                    const body = {
                        ...accForm,
                        buy_price: Number(accForm.buy_price) || 0,
                        sell_price: Number(accForm.sell_price) || 0,
                        stock: formModal.mode === "create" ? 0 : (Number(accForm.stock) || 0),
                    };
                    const url = formModal.mode === "edit" ? `/api/accessories/${formModal.row!.id}` : "/api/accessories";
                    const res = await fetch(url, {
                        method: formModal.mode === "edit" ? "PATCH" : "POST",
                        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
                    });
                    const json = await res.json();
                    if (!json.success) throw new Error(json.error || "Gagal menyimpan aksesori");
                }
            }
            toast.success(formModal.mode === "edit" ? "Berhasil diperbarui" : "Berhasil ditambahkan");
            closeForm();
            fetchAll();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Terjadi kesalahan");
        } finally {
            setSaving(false);
        }
    };

    // ── Delete ────────────────────────────────────────────────────────────
    const confirmDelete = async () => {
        if (!deleteRow) return;
        setDeleting(true);
        try {
            let url: string;

            if (deleteRow.is_sn_lepas) {
                // SN Lepas → id = unit UUID, hapus langsung dari tabel unit
                url = deleteRow.tipe === "LAPTOP"
                    ? `/api/data-barang/sn-lepas/${deleteRow.id}`
                    : `/api/data-barang/sn-lepas/${deleteRow.id}`;
            } else {
                // Normal → id = model UUID, hapus model + semua unit-nya
                url = deleteRow.tipe === "LAPTOP"
                    ? `/api/laptops/${deleteRow.id}`
                    : `/api/accessories/${deleteRow.id}`;
            }

            const res = await fetch(url, { method: "DELETE" });
            const json = await res.json();
            if (!json.success) throw new Error(json.message || json.error || "Gagal menghapus");
            toast.success("Berhasil dihapus");
            setDeleteRow(null);
            fetchAll();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal menghapus");
        } finally {
            setDeleting(false);
        }
    };

    const activeFilterCount = [
        tipeFilter !== "ALL",
        kategoriFilter.length > 0,
        !!brandFilter,
        stokFilter !== "ALL",
        !!minPrice.trim(),
        !!maxPrice.trim(),
        statusAuditSoFilter !== "ALL",
        sortBy !== "NAMA_ASC",
        !!search.trim(),
    ].filter(Boolean).length;

    const hasFilter = activeFilterCount > 0;

    const resetFilter = () => {
        setTipeFilter("ALL");
        setKategoriFilter([]);
        setBrandFilter("");
        setStokFilter("ALL");
        setMinPrice("");
        setMaxPrice("");
        setStatusAuditSoFilter("ALL");
        setSortBy("NAMA_ASC");
        setSearch("");
    };

    return (
        <>
            <style>{`
                @keyframes fadeIn { from{opacity:0} to{opacity:1} }
                @keyframes popIn  { from{opacity:0;transform:scale(0.94) translateY(8px)} to{opacity:1;transform:scale(1) translateY(0)} }
                .animate-fadeIn { animation: fadeIn 0.2s ease-out; }
                .animate-popIn  { animation: popIn 0.25s cubic-bezier(0.34,1.56,0.64,1); }
                                .table-scroll { scrollbar-width: thin; scrollbar-color: #d4d4d8 #fafafa; }
                .table-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
                .table-scroll::-webkit-scrollbar-thumb { background: #d4d4d8; border-radius: 99px; }
                .table-scroll::-webkit-scrollbar-track { background: #fafafa; border-radius: 99px; }
                /* Baris pill kategori di HP: digeser horizontal, scrollbar disembunyikan
                   supaya tidak makan tinggi. Di >= sm balik jadi flex-wrap biasa. */
                .pills-scroll { scrollbar-width: none; -ms-overflow-style: none; }
                .pills-scroll::-webkit-scrollbar { display: none; }
            `}</style>

            <main
                className={
                    isMaximized
                        ? "fixed inset-0 z-[45] bg-zinc-50 p-4 sm:p-6 lg:p-8 overflow-auto"
                        : "min-h-screen bg-zinc-50 p-3 sm:p-6 lg:p-8"
                }
            >
                <div className="max-w-full mx-auto space-y-4 sm:space-y-5">

                    {/* ── FILTER SUB KATEGORI ── */}
                    <div className="bg-white rounded-2xl border border-zinc-100 shadow-sm p-3 sm:p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                            <h3 className="text-[13px] font-bold text-zinc-700">Kategori</h3>
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:flex-shrink-0">
                                <button
                                    onClick={() => setIsMaximized(v => !v)}
                                    title={isMaximized ? "Kembalikan ukuran normal (Esc)" : "Perbesar layar penuh"}
                                    className="h-9 w-9 flex-shrink-0 flex items-center justify-center rounded-xl text-zinc-500 bg-zinc-100 border border-zinc-200 hover:bg-zinc-200 hover:text-zinc-700 transition"
                                >
                                    {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                                </button>
                                {!canOnlyViewBasic && !isPklPengelolaViewOnly && (
                                    <button onClick={handleExportRingkas} disabled={filteredRows.length === 0}
                                        className="h-9 flex-1 sm:flex-none px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-40 transition whitespace-nowrap">
                                        Export Ringkas
                                    </button>
                                )}
                                {!canOnlyViewBasic && !isPklPengelolaViewOnly && (
                                    <button onClick={handleExportPerSn} disabled={filteredRows.length === 0}
                                        className="h-9 flex-1 sm:flex-none px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-semibold text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 disabled:opacity-40 transition whitespace-nowrap">
                                        Export per-SN
                                    </button>
                                )}
                                {canResetSo && (
                                    <button
                                        onClick={() => setResetSoConfirm(true)}
                                        title="Paksa semua 'Sudah SO' jadi 'SO Ulang'"
                                        className="h-9 flex-1 sm:flex-none px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-semibold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition whitespace-nowrap flex items-center justify-center gap-1.5"
                                    >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        Reset SO
                                    </button>
                                )}
                                {!canOnlyViewBasic && !isPklPengelolaViewOnly && (canCreateLaptop || canCreateAcc) && (
                                    <>
                                        {/* Tombol SECONDARY: bikin folder kosong — CUMA minta Type + Kategori.
                                            Identitas detail (nama, brand, cpu, ram, storage, dll + harga + grade)
                                            diisi nanti dari SN pertama yang masuk lewat "+ Unit/SN".
                                            Rework 2026-11-20: ganti dari openCreate (modal besar) ke
                                            AddFolderOnlyModal (modal minimal 2 field). */}
                                        <button
                                            onClick={() => setShowAddFolderOnly(true)}
                                            title="Bikin folder kosong (cuma pilih Type + Kategori)"
                                            className="h-9 flex-1 sm:flex-none px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-semibold text-zinc-700 bg-zinc-100 border border-zinc-200 hover:bg-zinc-200 transition whitespace-nowrap"
                                        >
                                            + Folder
                                        </button>
                                        {/* Tombol PRIMARY: SN-first (flow baru Fase 1) — 1 form langsung bikin
                                            unit lengkap dgn identitas. Parent auto-dedup di backend. */}
                                        <button
                                            onClick={() => setShowAddUnitSnFirst(true)}
                                            title="Tambah unit/SN baru dengan identitas lengkap (SN-first)"
                                            className="h-9 flex-1 sm:flex-none px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 transition whitespace-nowrap"
                                        >
                                            + Unit<span className="hidden sm:inline">/SN</span>
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                        <div className="flex gap-2 overflow-x-auto pills-scroll -mx-1 px-1 pb-0.5 sm:flex-wrap sm:overflow-visible sm:mx-0 sm:px-0 sm:pb-0">
                            <button
                                onClick={() => { setKategoriFilter([]); }}
                                className={`h-9 px-4 flex-shrink-0 whitespace-nowrap rounded-xl text-sm font-semibold transition-all ${kategoriFilter.length === 0 ? "bg-zinc-900 text-white shadow-md shadow-zinc-900/25" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}>
                                Semua Kategori
                            </button>
                            {filterCategories.map(c => (
                                <button
                                    key={c.id}
                                    onClick={() => { setKategoriFilter(prev => (prev.length === 1 && prev[0] === c.id) ? [] : [c.id]); }}
                                    className={`h-9 px-4 flex-shrink-0 whitespace-nowrap rounded-xl text-sm font-semibold transition-all ${kategoriFilter.length === 1 && kategoriFilter[0] === c.id ? "bg-zinc-900 text-white shadow-md shadow-zinc-900/25" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}>
                                    {c.name}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* ── FILTER UTAMA & LANJUTAN ── */}
                    <div className="bg-white rounded-2xl border border-zinc-100 shadow-sm p-3 sm:p-5 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
                            <div className="relative sm:col-span-2 lg:col-span-4">
                                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5 pointer-events-none" />
                                <input
                                    className="w-full h-9 pl-9 pr-8 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 focus:border-zinc-400 transition"
                                    placeholder="Cari nama, brand, spek, SN..."
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                />
                                {search && (
                                    <button onClick={() => setSearch("")} className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600">
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>

                            <div className="lg:col-span-3">
                                <CategoryChecklistDropdown
                                    categories={filterCategories}
                                    selected={kategoriFilter}
                                    onChange={(ids) => { setKategoriFilter(ids); }} />
                            </div>

                            <div className="lg:col-span-2">
                                <select
                                    className="w-full h-9 px-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 text-zinc-700 font-medium"
                                    value={brandFilter}
                                    onChange={e => setBrandFilter(e.target.value)}
                                >
                                    <option value="">Semua Brand</option>
                                    {availableBrands.map(b => <option key={b} value={b}>{b}</option>)}
                                </select>
                            </div>

                            <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2">
                                <button
                                    onClick={() => setShowAdvancedFilter(!showAdvancedFilter)}
                                    className={`flex-1 h-9 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition border ${showAdvancedFilter || activeFilterCount > (tipeFilter !== "ALL" || kategoriFilter.length > 0 || brandFilter || search ? 1 : 0)
                                        ? "bg-zinc-900 text-white border-zinc-900 shadow-sm"
                                        : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                                        }`}
                                >
                                    <SlidersHorizontal className="w-3.5 h-3.5 flex-shrink-0" />
                                    <span className="truncate">Filter Lanjutan</span>
                                    {activeFilterCount > 0 && (
                                        <span className="w-4 h-4 flex-shrink-0 rounded-full bg-amber-400 text-zinc-900 font-bold text-[10px] flex items-center justify-center ml-0.5">
                                            {activeFilterCount}
                                        </span>
                                    )}
                                    {showAdvancedFilter ? <ChevronUp className="w-3.5 h-3.5 flex-shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 flex-shrink-0" />}
                                </button>

                                <button
                                    onClick={resetFilter}
                                    disabled={!hasFilter}
                                    className="h-9 px-3 flex-shrink-0 bg-zinc-100 text-zinc-600 rounded-xl text-xs font-medium hover:bg-zinc-200 disabled:opacity-40 transition flex items-center gap-1.5"
                                    title="Reset Semua Filter"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Reset</span>
                                </button>
                            </div>
                        </div>

                        {showAdvancedFilter && (
                            <div className="pt-3 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 animate-fadeIn">
                                <div>
                                    <label className="block text-[11px] font-semibold text-zinc-500 mb-1">Status Stok</label>
                                    <select
                                        className="w-full h-9 px-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 text-zinc-700"
                                        value={stokFilter}
                                        onChange={e => setStokFilter(e.target.value as any)}
                                    >
                                        <option value="ALL">Semua Stok</option>
                                        <option value="READY">Stok Tersedia (&gt; 0)</option>
                                        <option value="EMPTY">Stok Habis (= 0)</option>
                                        <option value="SIAP_JUAL">Ada Unit Siap Jual</option>
                                        <option value="MINUS">Ada Stock Minus / Service</option>
                                        <option value="MINUS_SIAP_JUAL">Ada Minus Siap Jual</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-semibold text-zinc-500 mb-1">Status Audit / SO</label>
                                    <select
                                        className="w-full h-9 px-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 text-zinc-700"
                                        value={statusAuditSoFilter}
                                        onChange={e => setStatusAuditSoFilter(e.target.value as any)}
                                    >
                                        <option value="ALL">Semua Status Audit &amp; SO</option>
                                        <option value="SO_TODAY">Sudah SO Hari Ini</option>
                                        <option value="SO_NEED">Belum SO Hari Ini</option>
                                        <option value="AUDIT_ACTIVE">Audit Aktif</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-semibold text-zinc-500 mb-1">Harga Jual (Rp)</label>
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            placeholder="Min"
                                            className="w-1/2 h-9 px-2.5 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:outline-none"
                                            value={minPrice}
                                            onChange={e => setMinPrice(e.target.value)}
                                        />
                                        <span className="text-zinc-300 text-xs">-</span>
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            placeholder="Max"
                                            className="w-1/2 h-9 px-2.5 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:outline-none"
                                            value={maxPrice}
                                            onChange={e => setMaxPrice(e.target.value)}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-semibold text-zinc-500 mb-1">Urutkan Berdasarkan</label>
                                    <select
                                        className="w-full h-9 px-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 text-zinc-700 font-medium"
                                        value={sortBy}
                                        onChange={e => setSortBy(e.target.value as any)}
                                    >
                                        <option value="NAMA_ASC">Nama (A - Z)</option>
                                        <option value="NAMA_DESC">Nama (Z - A)</option>
                                        <option value="HARGA_DESC">Harga Jual (Termahal)</option>
                                        <option value="HARGA_ASC">Harga Jual (Termurah)</option>
                                        <option value="STOK_DESC">Stok (Terbanyak)</option>
                                        <option value="STOK_ASC">Stok (Tersedikit)</option>
                                        <option value="NEWEST">Terbaru Masuk</option>
                                    </select>
                                </div>
                            </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100/80 text-xs text-zinc-500">
                            <div className="flex flex-wrap items-center gap-1.5 max-w-full overflow-hidden">
                                <span className="text-[11px] font-medium text-zinc-400">Total:</span>
                                <span className="font-bold text-zinc-800 bg-zinc-100 px-2 py-0.5 rounded-lg text-[11px]">
                                    {filteredRows.length} dari {rows.length} barang
                                </span>

                                {tipeFilter !== "ALL" && (
                                    <span className="inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded-lg text-[11px] font-medium max-w-full">
                                        <span className="truncate">Tipe: {tipeFilter === "LAPTOP" ? "Laptop" : "Aksesoris"}</span>
                                        <button onClick={() => setTipeFilter("ALL")} className="hover:text-rose-600 flex-shrink-0"><X className="w-3 h-3" /></button>
                                    </span>
                                )}
                                {kategoriFilter.length > 0 && (
                                    <span className="inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded-lg text-[11px] font-medium max-w-full">
                                        <span className="truncate">
                                            Kategori: {kategoriFilter.length === 1
                                                ? (categories.find(c => c.id === kategoriFilter[0])?.name || kategoriFilter[0])
                                                : `${kategoriFilter.length} dipilih`}
                                        </span>
                                        <button onClick={() => setKategoriFilter([])} className="hover:text-rose-600 flex-shrink-0"><X className="w-3 h-3" /></button>
                                    </span>
                                )}
                                {brandFilter && (
                                    <span className="inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded-lg text-[11px] font-medium max-w-full">
                                        <span className="truncate">Brand: {brandFilter}</span>
                                        <button onClick={() => setBrandFilter("")} className="hover:text-rose-600 flex-shrink-0"><X className="w-3 h-3" /></button>
                                    </span>
                                )}
                                {stokFilter !== "ALL" && (
                                    <span className="inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded-lg text-[11px] font-medium max-w-full">
                                        <span className="truncate">Stok: {stokFilter}</span>
                                        <button onClick={() => setStokFilter("ALL")} className="hover:text-rose-600 flex-shrink-0"><X className="w-3 h-3" /></button>
                                    </span>
                                )}
                                {(minPrice || maxPrice) && (
                                    <span className="inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded-lg text-[11px] font-medium max-w-full">
                                        <span className="truncate">Harga: {minPrice ? fmt(Number(minPrice)) : "0"} - {maxPrice ? fmt(Number(maxPrice)) : "∞"}</span>
                                        <button onClick={() => { setMinPrice(""); setMaxPrice(""); }} className="hover:text-rose-600 flex-shrink-0"><X className="w-3 h-3" /></button>
                                    </span>
                                )}
                                {statusAuditSoFilter !== "ALL" && (
                                    <span className="inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded-lg text-[11px] font-medium max-w-full">
                                        <span className="truncate">Audit/SO: {statusAuditSoFilter}</span>
                                        <button onClick={() => setStatusAuditSoFilter("ALL")} className="hover:text-rose-600 flex-shrink-0"><X className="w-3 h-3" /></button>
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* ── TABEL / DAFTAR BARANG ── */}
                    {loading || waitingCategoryFilter ? (
                        <div className="bg-white rounded-2xl border border-zinc-100 shadow-sm py-16 text-center text-sm text-zinc-400">Memuat data...</div>
                    ) : filteredRows.length === 0 ? (
                        <div className="bg-white rounded-2xl border border-zinc-100 shadow-sm py-16 text-center px-4">
                            <p className="text-zinc-700 font-bold text-base">Tidak ada barang ditemukan</p>
                            <p className="text-zinc-400 text-sm mt-1">Coba ubah filter atau tambah barang baru</p>
                        </div>
                    ) : (
                        <>
                            {/* ══ MODE HP/TABLET (< lg) — kartu per barang ══════════ */}
                            {!isDesktop && (
                                <div className="lg:hidden space-y-3">
                                    {visibleRows.map((row) => {
                                        const rowKey = `${row.tipe}-${row.id}`;
                                        const auditActive = isAuditActive(row);
                                        const soActive = isModelSoActive(row); // ✅ FIX
                                        const expanded = expandedIds.has(rowKey);
                                        const canEditThis = row.tipe === "LAPTOP" ? canEditLaptop : canEditAcc;
                                        const canDeleteThis = row.tipe === "LAPTOP" ? canDeleteLaptop : canDeleteAcc;
                                        const accAction = getAccessoryUnitAction(row);
                                        const isRowClickable = canOnlyViewBasic ? false : (row.tipe === "LAPTOP"
                                            ? ((row.unit_count === 0 && canAddUnit && !row.is_empty_folder) || (row.unit_count === 1 && canViewUnits))
                                            : row.tipe === "AKSESORIS"
                                                ? ((accAction === "add" && canAddUnit) || (accAction === "detail" && canViewUnits))
                                                : false);
                                        return (
                                            <div
                                                key={rowKey}
                                                onClick={() => handleRowClick(row)}
                                                className={`bg-white rounded-2xl border border-zinc-100 shadow-sm p-3.5 space-y-3 ${isRowClickable ? "cursor-pointer" : ""}`}
                                            >
                                                {/* Header: tipe + nama + harga jual. */}
                                                <div className="flex items-start justify-between gap-2.5">
                                                    <div className="min-w-0 flex-1">
                                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${row.tipe === "LAPTOP" ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600 border border-zinc-200"}`}>
                                                            {row.tipe === "LAPTOP" ? <LaptopIcon size={11} /> : <Wrench size={11} />}
                                                            {row.tipe === "LAPTOP" ? "Laptop" : "Aksesoris"}
                                                        </span>
                                                        <h3 className={`font-bold text-[13.5px] leading-snug mt-1.5 line-clamp-2 ${row.is_empty_folder ? "text-amber-700" : row.is_sn_lepas ? "text-sky-700" : "text-zinc-900"}`} title={row.nama}>{row.nama}</h3>
                                                        <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                                                            {row.is_empty_folder
                                                                ? "Belum ada SN — tambah unit untuk adopt identitas"
                                                                : row.is_sn_lepas
                                                                    ? `SN Lepas · ${row.kategori ?? "Tanpa kategori"}${row.brand ? ` · ${row.brand}` : ""}`
                                                                    : `${row.kategori || "Tanpa kategori"}${row.brand ? ` · ${row.brand}` : ""}`}
                                                        </p>
                                                        <div className="mt-1"><BranchBadge branch={row.branch} /></div>
                                                    </div>
                                                    {!canOnlyViewBasic && (
                                                        <div className="text-right flex-shrink-0 max-w-[42%]">
                                                            <p className="text-[9px] font-semibold text-zinc-400 uppercase tracking-widest">Harga Jual</p>
                                                            <p className="text-[13px] font-black text-zinc-900 tabular-nums whitespace-nowrap">{fmt(row.harga_jual)}</p>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Mode basic-view: tombol Tes Kondisi tetap muncul khusus role
                                                    editor checklist (Penyedia Barang / Kepala Penyedia Barang),
                                                    walau kolom & aksi lain disembunyikan. stopPropagation supaya
                                                    tap tombol tidak memicu handleRowClick. */}
                                                {canOnlyViewBasic && canShowConditionChecks(row) && (
                                                    <div className="pt-2.5 border-t border-zinc-100" onClick={(e) => e.stopPropagation()}>
                                                        <button onClick={() => openConditionChecks(row)}
                                                            title="Isi / lihat tes kondisi barang"
                                                            className={`${cardActionCls} text-sky-700 bg-sky-50 hover:bg-sky-100`}>
                                                            Tes Kondisi
                                                        </button>
                                                    </div>
                                                )}

                                                {/* Chip status stok + toggle detail + panel expand — semua
                                                    disembunyikan untuk role basic-view (KEPALA_PENYEDIA_BARANG). */}
                                                {!canOnlyViewBasic && (<>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {row.tipe === "LAPTOP" ? (
                                                            <>
                                                                <StatChip label="ST" value={row.stok_tersedia} tone={(row.stok_tersedia ?? 0) === 0 ? "red" : "gray"} />
                                                                <StatChip label="SJ" value={row.siap_jual} tone="green" />
                                                                <StatChip label="MSJ" value={row.minus_siap_jual} tone={(row.minus_siap_jual ?? 0) > 0 ? "amber" : "gray"} />
                                                                <StatChip label="M" value={row.minus} tone={(row.minus ?? 0) > 0 ? "red" : "gray"} />
                                                            </>
                                                        ) : (
                                                            <StatChip label="Stok" value={row.stok} tone={(row.stok ?? 0) === 0 ? "red" : "emerald"} />
                                                        )}
                                                        {row.pinjam_done > 0 && (
                                                            <StatChip label="Dipinjam" value={row.pinjam_done} tone="amber" />
                                                        )}
                                                    </div>

                                                    {/* Toggle detail — CPU/RAM/Spek/Sumber/SN/dll disembunyikan di sini,
                                                    BUKAN dihapus, supaya kartu tetap ringkas di layar kecil. */}
                                                    <button type="button" onClick={(e) => { e.stopPropagation(); toggleExpand(rowKey); }}
                                                        className="text-[11px] font-semibold text-zinc-700 hover:text-zinc-900 flex items-center gap-1">
                                                        {expanded ? "Sembunyikan detail" : "Lihat detail lengkap"}
                                                        <svg className={`w-3 h-3 transition-transform ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                                        </svg>
                                                    </button>

                                                    {expanded && (
                                                        <div className="grid grid-cols-2 gap-2 pt-1">
                                                            <DetailItem label="CPU" value={row.cpu} />
                                                            <DetailItem label="RAM" value={row.ram} />
                                                            <DetailItem label="Storage" value={row.storage} />
                                                            <DetailItem label="Spek" value={row.spek} />
                                                            {canSeeHargaModal && (
                                                                <DetailItem label="Harga Modal" value={row.harga_modal != null ? fmt(row.harga_modal) : row.harga_modal_note} />
                                                            )}
                                                            <DetailItem label="Modal Sparepart" value={row.modal_sparepart != null ? fmt(row.modal_sparepart) : null} />
                                                            <DetailItem label="Total Jual" value={row.total_jual != null ? fmt(row.total_jual) : null} />
                                                            <DetailItem label="Gross Profit" value={row.gross_profit != null ? `${row.gross_profit >= 0 ? "+" : ""}${fmt(row.gross_profit)}` : null} />
                                                            <DetailItem label="Sumber" value={row.sumber} />
                                                            <DetailItem label="Tgl Masuk" value={row.tanggal_masuk ? new Date(row.tanggal_masuk).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : null} />
                                                            <DetailItem label="SN" value={row.sn || row.sn_note} />
                                                        </div>
                                                    )}
                                                </>)}

                                                {/* Aksi — status Audit/SO + grid tombol. Seluruhnya disembunyikan
                                                    untuk role basic-view. stopPropagation tetap di wrapper supaya
                                                    tap tombol tidak memicu handleRowClick pada kartu. */}
                                                {!canOnlyViewBasic && (
                                                    <div className="pt-2.5 border-t border-zinc-100 space-y-1.5" onClick={(e) => e.stopPropagation()}>

                                                        {/* (1) BARIS STATUS: Audit + SO.
                                                            Stok > 1 → badge progress X/Y (read-only, cerminan Kelola Unit).
                                                            Stok ≤ 1 → tombol lama, TIDAK diubah. */}
                                                        <div className="flex items-stretch gap-1.5">
                                                            {/* ── Audit ── */}
                                                            {row.unit_count > 1 ? (
                                                                <div className="flex-1 min-w-0 flex items-center justify-center h-8 rounded-lg border border-zinc-100 bg-zinc-50/60 gap-1.5">
                                                                    <span className="text-[10px] font-semibold text-zinc-400 uppercase">Audit</span>
                                                                    <ProgressBadge done={row.audit_done} total={row.unit_count} tone="audit" />
                                                                </div>
                                                            ) : (
                                                                <div className={`flex-1 min-w-0 flex items-stretch h-8 rounded-lg border overflow-hidden ${auditActive ? "bg-emerald-50 border-emerald-200" : "bg-zinc-50 border-zinc-200"}`}>
                                                                    <button onClick={() => { setAuditConfirmNotes(""); setAuditConfirmTarget(row); }} disabled={!canToggleAudit(row) || auditingId === row.id}
                                                                        title={!canToggleAudit(row) ? (row.tipe === "AKSESORIS" ? "Hanya Admin/Accounting yang bisa mengubah status audit" : "Tidak punya akses") : ""}
                                                                        className={`flex-1 min-w-0 truncate px-1 text-[11px] font-semibold disabled:opacity-40 ${auditActive ? "text-emerald-700" : "text-zinc-400"}`}>
                                                                        {auditActive ? "Teraudit" : "Audit"}
                                                                    </button>
                                                                    <button onClick={() => setHistoryTarget({ row, kind: "audit" })} title="Riwayat audit"
                                                                        className={`w-8 flex-shrink-0 flex items-center justify-center border-l transition ${auditActive ? "border-emerald-200 text-emerald-600" : "border-zinc-200 text-zinc-400"}`}>
                                                                        <HistoryIcon size={13} />
                                                                    </button>
                                                                </div>
                                                            )}

                                                            {/* ── SO ── */}
                                                            {row.unit_count > 1 ? (
                                                                <div className="flex-1 min-w-0 flex items-center justify-center h-8 rounded-lg border border-zinc-100 bg-zinc-50/60 gap-1.5">
                                                                    <span className="text-[10px] font-semibold text-zinc-400 uppercase">SO</span>
                                                                    <ProgressBadge done={row.so_done} total={row.unit_count} tone="so" />
                                                                </div>
                                                            ) : canDoSo(row) && (
                                                                <div className={`flex-1 min-w-0 flex items-stretch h-8 rounded-lg border overflow-hidden ${soActive ? "bg-emerald-50 border-emerald-200" : "bg-red-50 border-red-200"}`}>
                                                                    <button onClick={() => { setSoConfirmNotes(""); setSoConfirmTarget(row); }} disabled={soingId === row.id}
                                                                        className={`flex-1 min-w-0 truncate px-1 text-[11px] font-semibold disabled:opacity-40 ${soActive ? "text-emerald-700" : "text-red-600"}`}>
                                                                        {soActive ? "Sudah SO" : "SO"}
                                                                    </button>
                                                                    <button onClick={() => setHistoryTarget({ row, kind: "so" })} title="Riwayat SO"
                                                                        className={`w-8 flex-shrink-0 flex items-center justify-center border-l transition ${soActive ? "border-emerald-200 text-emerald-600" : "border-red-200 text-red-500"}`}>
                                                                        <HistoryIcon size={13} />
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* (2) GRID AKSI — 2 kolom seragam */}
                                                        <div className="grid grid-cols-2 gap-1.5">
                                                            {row.tipe === "LAPTOP" && row.unit_count > 0 && canFullAccessBarang && (
                                                                <button onClick={() => togglePedagang(row)} disabled={pedagangSavingId === row.id}
                                                                    title={row.is_pedagang_listed ? "Keluarkan dari Pricelist Pedagang" : "Masukkan ke Pricelist Pedagang"}
                                                                    className={`${cardActionCls} ${row.is_pedagang_listed ? "text-emerald-700 bg-emerald-50 hover:bg-emerald-100" : "text-zinc-700 bg-zinc-100 hover:bg-zinc-200"}`}>
                                                                    {pedagangSavingId === row.id ? "..." : row.is_pedagang_listed ? "✓ Pedagang" : "+ Pedagang"}
                                                                </button>
                                                            )}
                                                            {/* Point 2 (2026-12-01): tombol "Tambah Unit" hilang untuk Folder Kosong.
                                                                User harus lewat tombol primary "+ Unit/SN" di header. */}
                                                            {row.tipe === "LAPTOP" && row.unit_count === 0 && canAddUnit && !row.is_empty_folder && (
                                                                <button onClick={() => setAddUnitTarget(row)}
                                                                    className={`${cardActionCls} text-white bg-zinc-800 hover:bg-zinc-900`}>
                                                                    Tambah Unit
                                                                </button>
                                                            )}
                                                            {row.tipe === "LAPTOP" && row.unit_count > 1 && canViewUnits && (
                                                                <Link href={`/dashboard/laptops/${row.id}/units`}
                                                                    className={`${cardActionCls} text-zinc-600 bg-zinc-100 hover:bg-zinc-200`}>
                                                                    Kelola Unit ({row.unit_count})
                                                                </Link>
                                                            )}
                                                            {row.tipe === "AKSESORIS" && accAction === "add" && canAddUnit && (
                                                                <button onClick={() => setAddUnitAccessoryTarget(row)}
                                                                    className={`${cardActionCls} text-white bg-zinc-800 hover:bg-zinc-900`}>
                                                                    Tambah Unit
                                                                </button>
                                                            )}
                                                            {row.tipe === "AKSESORIS" && accAction === "units" && canViewUnits && (
                                                                <Link href={`/dashboard/accessories/${row.id}/units`}
                                                                    className={`${cardActionCls} text-zinc-600 bg-zinc-100 hover:bg-zinc-200`}>
                                                                    Kelola Unit ({row.stok ?? 0})
                                                                </Link>
                                                            )}
                                                            {row.tipe === "LAPTOP" && canViewBarcode && (
                                                                <button onClick={() => setBarcodeTarget({ id: row.id, name: row.nama, type: "LAPTOP" })}
                                                                    className={`${cardActionCls} text-zinc-600 bg-zinc-100 hover:bg-zinc-200`}>
                                                                    Barcode
                                                                </button>
                                                            )}
                                                            {row.tipe === "AKSESORIS" && canViewBarcode && accAction !== "add" && (
                                                                <button onClick={() => setBarcodeTarget({ id: row.id, name: row.nama, type: "AKSESORIS" })}
                                                                    className={`${cardActionCls} text-zinc-600 bg-zinc-100 hover:bg-zinc-200`}>
                                                                    Barcode
                                                                </button>
                                                            )}
                                                            {/* Point 1 (2026-12-01): tombol "Perbaiki Tipe" dihapus. */}
                                                            {canFullAccessBarang && isStockEmpty(row) && (
                                                                <button onClick={() => archiveRow(row)} disabled={archivingId === row.id}
                                                                    title="Pindahkan barang ini ke Arsip"
                                                                    className={`${cardActionCls} text-orange-700 bg-orange-50 hover:bg-orange-100`}>
                                                                    {archivingId === row.id ? "..." : "Arsip"}
                                                                </button>
                                                            )}
                                                            {canShowConditionChecks(row) && (
                                                            <button onClick={() => openConditionChecks(row)}
                                                                title="Lihat riwayat tes kondisi terakhir"
                                                                className={`${cardActionCls} text-sky-700 bg-sky-50 hover:bg-sky-100`}>
                                                                Riwayat Tes Kondisi
                                                            </button>
                                                            )}
                                                            {/* LAPTOP: tombol Edit lama diganti "Perlu di QC" — edit spek
                                                                hanya lewat Team QC. AKSESORIS: Edit tetap flow lama. */}
                                                            {/* Stok > 1: tombol disembunyikan, user masuk Kelola Unit dan
                                                                pilih unit via checklist — bulk action "Perlu di QC X Unit". */}
                                                          {/* Point 5 (2026-12-01): Kalau unit sudah di antrian QC, tombol jadi label "Sedang di QC" (disable). */}
                                                          {row.tipe === "LAPTOP" && canFullAccessBarang && row.unit_count === 1 && (
                                                                row.qc_pending >= row.unit_count ? (
                                                                    <span
                                                                        title="Unit sedang di antrian Team QC — tunggu QC selesai"
                                                                        className={`${cardActionCls} text-indigo-800 bg-indigo-100 border border-indigo-200 cursor-not-allowed`}>
                                                                        Sedang di QC
                                                                    </span>
                                                                ) : (
                                                                    <button onClick={() => setPerluQcTarget(row)}
                                                                        title="Kirim unit ini ke antrian Team QC"
                                                                        className={`${cardActionCls} text-indigo-700 bg-indigo-50 hover:bg-indigo-100`}>
                                                                        Perlu di QC
                                                                    </button>
                                                                )
                                                            )}
                                                            {/* ✅ FIX: tombol Edit aksesoris HANYA tampil untuk SN Lepas (unit tunggal).
                                                                Aksesoris yg sudah masuk folder → edit per-unit via "Kelola Unit",
                                                                bukan dari sini. Hindari edit parent yg bikin stok manual rusak. */}
                                                            {row.tipe === "AKSESORIS" && canEditAcc && row.is_sn_lepas && (
                                                                <button onClick={() => openEdit(row)}
                                                                    className={`${cardActionCls} text-zinc-600 bg-zinc-100 hover:bg-zinc-200`}>
                                                                    Edit
                                                                </button>
                                                            )}
                                                            {canDeleteThis && (
                                                                <button onClick={() => setDeleteRow(row)}
                                                                    className={`${cardActionCls} text-red-500 bg-red-50 hover:bg-red-100`}>
                                                                    Hapus
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}

                                    <p className="text-center text-xs text-zinc-400 pt-1">
                                        <span className="text-zinc-700 font-bold">{filteredRows.length}</span> barang ditampilkan
                                    </p>

                                </div>
                            )}

                            {/* ══ MODE DESKTOP (≥ lg) — tabel penuh, sticky header + kolom nama ══ */}
                            {isDesktop && (
                                <div className="hidden lg:block bg-white rounded-2xl border border-zinc-100 shadow-sm overflow-hidden">
                                    <div className="overflow-auto table-scroll max-h-[70vh]">
                                        <table className="w-full text-sm border-collapse">
                                            <thead>
                                                <tr className="whitespace-nowrap">
                                                    {(canOnlyViewBasic
                                                        ? ["No", "Kategori", "Nama Barang", "Cabang", "Merk", "CPU", "RAM", "Storage", "Spek", "Tes Kondisi"]
                                                        : ["No", "Kategori", "Nama Barang", "Cabang", "Merk", "CPU", "RAM", "Storage", "Spek",
                                                            ...(canSeeHargaModal ? ["Harga Modal"] : []),
                                                            "Modal Sparepart", "Harga Jual", "Total Jual", "Gross Profit",
                                                            "Sumber", "Tgl Masuk", "SN", "ST", "SJ", "MSJ", "M", "Stok", "DP", "SO", "Audit", "Aksi"]
                                                    ).map((h, hi) => (
                                                        <th key={h}
                                                            className={`px-3 py-3 text-[10px] font-bold text-zinc-400 uppercase tracking-widest text-left bg-zinc-50 border-b-2 border-zinc-100 sticky top-0 ${hi === 2 ? "left-0 z-20 min-w-[180px]" : "z-10"}`}>
                                                            {h}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {visibleRows.map((row, idx) => {
                                                    const auditActive = isAuditActive(row);
                                                    const soActive = isModelSoActive(row); // ✅ FIX
                                                    const zebra = idx % 2 === 1;
                                                    const rowBg = zebra ? "bg-zinc-50" : "bg-white";
                                                    const accAction = getAccessoryUnitAction(row);
                                                    const isRowClickable = canOnlyViewBasic ? false : (row.tipe === "LAPTOP"
                                                        ? ((row.unit_count === 0 && canAddUnit && !row.is_empty_folder) || (row.unit_count === 1 && canViewUnits))
                                                        : row.tipe === "AKSESORIS"
                                                            ? ((accAction === "add" && canAddUnit) || (accAction === "detail" && canViewUnits))
                                                            : false);
                                                    return (
                                                        <tr
                                                            key={`${row.tipe}-${row.id}`}
                                                            onClick={() => handleRowClick(row)}
                                                            className={`group border-b border-zinc-50 hover:bg-zinc-100 transition-colors ${rowBg} ${isRowClickable ? "cursor-pointer" : ""}`}
                                                        >
                                                            <td className="px-3 py-3 text-xs text-zinc-400 tabular-nums">{idx + 1}</td>
                                                            <td className="px-3 py-3">
                                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${row.tipe === "LAPTOP" ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600 border border-zinc-200"}`}>
                                                                    {row.tipe === "LAPTOP" ? <LaptopIcon size={11} /> : <Wrench size={11} />}
                                                                    {row.kategori || "Tanpa Kategori"}
                                                                </span>
                                                            </td>
                                                            <td className={`sticky left-0 z-[1] min-w-[160px] px-3 py-3 font-semibold max-w-[200px] truncate border-r border-zinc-100 group-hover:bg-zinc-100 dark:group-hover:bg-[#202d42] ${rowBg} ${row.is_empty_folder ? "text-amber-700" : row.is_sn_lepas ? "text-sky-700" : "text-zinc-800"}`} title={row.nama}>
                                                                {row.nama}
                                                                {row.is_empty_folder && <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300">KOSONG</span>}
                                                                {row.is_sn_lepas && <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-sky-100 text-sky-800 border border-sky-300">LEPAS</span>}
                                                            </td>
                                                            <td className="px-3 py-3 whitespace-nowrap"><BranchBadge branch={row.branch} /></td>
                                                            <td className="px-3 py-3 text-xs text-zinc-500">{row.brand || <Dash />}</td>
                                                            <td className="px-3 py-3 text-xs text-zinc-500">{row.cpu || <Dash />}</td>
                                                            <td className="px-3 py-3 text-xs text-zinc-500">{row.ram || <Dash />}</td>
                                                            <td className="px-3 py-3 text-xs text-zinc-500">{row.storage || <Dash />}</td>
                                                            <td className="px-3 py-3 text-xs text-zinc-500 max-w-[140px] truncate">{row.spek || <Dash />}</td>
                                                            {canOnlyViewBasic && (
                                                                <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                                                                    {canShowConditionChecks(row) ? (
                                                                        <button onClick={() => openConditionChecks(row)}
                                                                            title="Isi / lihat tes kondisi barang"
                                                                            className="h-7 px-2 text-[11px] font-semibold text-sky-700 bg-sky-50 rounded-lg hover:bg-sky-100 transition">
                                                                            Tes Kondisi
                                                                        </button>
                                                                    ) : <Dash />}
                                                                </td>
                                                            )}
                                                            {!canOnlyViewBasic && (<>
                                                                {canSeeHargaModal && (
                                                                    <td className="px-3 py-3 text-xs text-zinc-500 whitespace-nowrap">
                                                                        {row.harga_modal != null ? fmt(row.harga_modal) : row.harga_modal_note ? <span className="text-zinc-400">{row.harga_modal_note}</span> : <Dash />}
                                                                    </td>
                                                                )}
                                                                <td className="px-3 py-3 text-xs text-zinc-500 whitespace-nowrap">{row.modal_sparepart != null ? fmt(row.modal_sparepart) : <Dash />}</td>
                                                                <td className="px-3 py-3 text-xs font-bold text-zinc-800 whitespace-nowrap">{fmt(row.harga_jual)}</td>
                                                                <td className="px-3 py-3 text-xs text-zinc-500 whitespace-nowrap">{row.total_jual != null ? fmt(row.total_jual) : <Dash />}</td>
                                                                <td className="px-3 py-3 text-xs whitespace-nowrap">
                                                                    {row.gross_profit != null ? <span className={row.gross_profit >= 0 ? "text-emerald-600 font-bold" : "text-red-500 font-bold"}>{row.gross_profit >= 0 ? "+" : ""}{fmt(row.gross_profit)}</span> : <Dash />}
                                                                </td>
                                                                <td className="px-3 py-3 text-xs text-zinc-500">{row.sumber || <Dash />}</td>
                                                                <td className="px-3 py-3 text-xs text-zinc-500 whitespace-nowrap">{row.tanggal_masuk ? new Date(row.tanggal_masuk).toLocaleDateString("id-ID", { day: "2-digit", month: "short" }) : <Dash />}</td>
                                                                <td className="px-3 py-3 text-xs text-zinc-500">
                                                                    {row.sn || (row.sn_note ? <span className="text-zinc-400">{row.sn_note}</span> : <Dash />)}
                                                                </td>
                                                                <td className="px-3 py-3 text-xs text-center tabular-nums">
                                                                    <span className={(row.stok_tersedia ?? -1) === 0 ? "text-red-500 font-bold" : ""}>{row.stok_tersedia ?? <Dash />}</span>
                                                                </td>
                                                                <td className="px-3 py-3 text-xs text-center tabular-nums">
                                                                    <span className={(row.siap_jual ?? 0) > 0 ? "text-emerald-600 font-bold" : ""}>{row.siap_jual ?? <Dash />}</span>
                                                                </td>
                                                                <td className="px-3 py-3 text-xs text-center tabular-nums">
                                                                    <span className={(row.minus_siap_jual ?? 0) > 0 ? "text-amber-600 font-bold" : ""}>{row.minus_siap_jual ?? <Dash />}</span>
                                                                </td>
                                                                <td className="px-3 py-3 text-xs text-center tabular-nums">
                                                                    <span className={(row.minus ?? 0) > 0 ? "text-red-500 font-bold" : ""}>{row.minus ?? <Dash />}</span>
                                                                </td>
                                                                <td className="px-3 py-3 text-xs text-center tabular-nums">
                                                                    <span className={(row.stok ?? -1) === 0 ? "text-red-500 font-bold" : ""}>{row.stok ?? <Dash />}</span>
                                                                </td>
                                                                <td className="px-3 py-3 text-center tabular-nums">
                                                                    {row.pinjam_done > 0
                                                                        ? (row.unit_count > 1
                                                                            ? <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg text-[11px] font-bold border bg-amber-50 text-amber-700 border-amber-200 tabular-nums" title={`${row.pinjam_done} dari ${row.unit_count} unit sedang dipinjam`}>{row.pinjam_done}/{row.unit_count}</span>
                                                                            : <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-bold border bg-amber-50 text-amber-700 border-amber-200">Di Pinjam</span>)
                                                                        : <Dash />}
                                                                </td>
                                                                <td className="px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                                                                    {row.unit_count > 1 ? (
                                                                        <ProgressBadge done={row.so_done} total={row.unit_count} tone="so" />
                                                                    ) : canDoSo(row) ? (
                                                                        <div className="flex items-center justify-center gap-1">
                                                                            <button onClick={() => { setSoConfirmNotes(""); setSoConfirmTarget(row); }} disabled={soingId === row.id}
                                                                                className={`h-7 px-2 rounded-lg text-[11px] font-semibold border transition disabled:opacity-40 ${soActive ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100" : "bg-red-50 text-red-600 border-red-200 hover:bg-red-100"}`}>
                                                                                {soActive ? "Sudah SO" : "SO"}
                                                                            </button>
                                                                            <button onClick={() => setHistoryTarget({ row, kind: "so" })} title="Riwayat SO" className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg transition">
                                                                                <HistoryIcon size={13} />
                                                                            </button>
                                                                        </div>
                                                                    ) : <Dash />}
                                                                </td>
                                                                <td className="px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                                                                    {row.unit_count > 1 ? (
                                                                        // Laptop & Aksesoris: badge progress audit X/Y (R3 selesai).
                                                                        <ProgressBadge done={row.audit_done} total={row.unit_count} tone="audit" />
                                                                    ) : (
                                                                        <div className="flex items-center justify-center gap-1">
                                                                            <button onClick={() => { setAuditConfirmNotes(""); setAuditConfirmTarget(row); }} disabled={!canToggleAudit(row) || auditingId === row.id}
                                                                                title={!canToggleAudit(row) ? (row.tipe === "AKSESORIS" ? "Hanya Admin yang bisa mengubah status audit" : "Tidak punya akses") : ""}
                                                                                className={`h-7 px-2 rounded-lg text-[11px] font-semibold border disabled:opacity-40 ${auditActive ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-zinc-50 text-zinc-400 border-zinc-200"}`}>
                                                                                {auditActive ? "Teraudit" : "Audit"}
                                                                            </button>
                                                                            <button onClick={() => setHistoryTarget({ row, kind: "audit" })} title="Riwayat audit" className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg transition">
                                                                                <HistoryIcon size={13} />
                                                                            </button>
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                                                                    <div className="flex items-center gap-1 flex-nowrap min-w-max">
                                                                        {row.tipe === "LAPTOP" && row.unit_count > 0 && canFullAccessBarang && (
                                                                            <button onClick={() => togglePedagang(row)} disabled={pedagangSavingId === row.id}
                                                                                title={row.is_pedagang_listed ? "Keluarkan dari Pricelist Pedagang" : "Masukkan ke Pricelist Pedagang"}
                                                                                className={`h-7 px-2 text-[11px] font-semibold rounded-lg transition disabled:opacity-40 ${row.is_pedagang_listed ? "text-emerald-700 bg-emerald-50 hover:bg-emerald-100" : "text-zinc-700 bg-zinc-100 hover:bg-zinc-200"}`}>
                                                                                {pedagangSavingId === row.id ? "..." : row.is_pedagang_listed ? "✓ Pedagang" : "+ Pedagang"}
                                                                            </button>
                                                                        )}
                                                                        {/* Point 2 (2026-12-01): tombol "Tambah Unit" hilang untuk Folder Kosong. */}
                                                                        {row.tipe === "LAPTOP" && row.unit_count === 0 && canAddUnit && !row.is_empty_folder && (
                                                                            <button onClick={() => setAddUnitTarget(row)}
                                                                                className="h-7 px-2 text-[11px] font-semibold text-white bg-zinc-800 rounded-lg hover:bg-zinc-900 transition">
                                                                                Tambah Unit
                                                                            </button>
                                                                        )}
                                                                        {row.tipe === "LAPTOP" && row.unit_count > 1 && canViewUnits && (
                                                                            <Link href={`/dashboard/laptops/${row.id}/units`} className="h-7 px-2 inline-flex items-center text-[11px] font-semibold text-zinc-600 bg-zinc-100 rounded-lg hover:bg-zinc-200 transition">
                                                                                Kelola Unit ({row.unit_count})
                                                                            </Link>
                                                                        )}
                                                                        {row.tipe === "AKSESORIS" && accAction === "add" && canAddUnit && (
                                                                            <button onClick={() => setAddUnitAccessoryTarget(row)}
                                                                                className="h-7 px-2 text-[11px] font-semibold text-white bg-zinc-800 rounded-lg hover:bg-zinc-900 transition">
                                                                                Tambah Unit
                                                                            </button>
                                                                        )}
                                                                        {row.tipe === "AKSESORIS" && accAction === "units" && canViewUnits && (
                                                                            <Link href={`/dashboard/accessories/${row.id}/units`} className="h-7 px-2 inline-flex items-center text-[11px] font-semibold text-zinc-600 bg-zinc-100 rounded-lg hover:bg-zinc-200 transition">
                                                                                Kelola Unit ({row.stok ?? 0})
                                                                            </Link>
                                                                        )}
                                                                        {row.tipe === "LAPTOP" && canViewBarcode && (
                                                                            <button onClick={() => setBarcodeTarget({ id: row.id, name: row.nama, type: "LAPTOP" })} className="h-7 px-2 text-[11px] font-semibold text-zinc-600 bg-zinc-100 rounded-lg hover:bg-zinc-200 transition">Barcode</button>
                                                                        )}
                                                                        {row.tipe === "AKSESORIS" && canViewBarcode && accAction !== "add" && (
                                                                            <button onClick={() => setBarcodeTarget({ id: row.id, name: row.nama, type: "AKSESORIS" })} className="h-7 px-2 text-[11px] font-semibold text-zinc-600 bg-zinc-100 rounded-lg hover:bg-zinc-200 transition">Barcode</button>
                                                                        )}
                                                                        {/* Point 1 (2026-12-01): tombol "Perbaiki Tipe" dihapus. */}
                                                                        {canFullAccessBarang && isStockEmpty(row) && (
                                                                            <button onClick={() => archiveRow(row)} disabled={archivingId === row.id}
                                                                                title="Pindahkan barang ini ke Arsip"
                                                                                className="h-7 px-2 text-[11px] font-semibold text-orange-700 bg-orange-50 rounded-lg hover:bg-orange-100 transition disabled:opacity-40">
                                                                                {archivingId === row.id ? "..." : "Arsip"}
                                                                            </button>
                                                                        )}
                                                                        {canShowConditionChecks(row) && (
                                                                        <button onClick={() => openConditionChecks(row)}
                                                                            title="Lihat riwayat tes kondisi terakhir"
                                                                            className="h-7 px-2 text-[11px] font-semibold text-sky-700 bg-sky-50 rounded-lg hover:bg-sky-100 transition">Riwayat Tes Kondisi</button>
                                                                        )}
                                                                        {/* LAPTOP: tombol Edit lama diganti "Perlu di QC" — edit spek
                                                                            hanya lewat Team QC. AKSESORIS: Edit tetap flow lama. */}
                                                                        {/* Stok > 1: tombol disembunyikan, user masuk Kelola Unit dan
                                                                            pilih unit via checklist — bulk action "Perlu di QC X Unit". */}
                                                                      {/* Point 5 (2026-12-01): Kalau unit sudah di antrian QC, tombol jadi label "Sedang di QC" (disable). */}
                                                                      {row.tipe === "LAPTOP" && canFullAccessBarang && row.unit_count === 1 && (
                                                                            row.qc_pending >= row.unit_count ? (
                                                                                <span
                                                                                    title="Unit sedang di antrian Team QC — tunggu QC selesai"
                                                                                    className="h-7 px-2 inline-flex items-center text-[11px] font-semibold text-indigo-800 bg-indigo-100 border border-indigo-200 rounded-lg cursor-not-allowed">
                                                                                    Sedang di QC
                                                                                </span>
                                                                            ) : (
                                                                                <button onClick={() => setPerluQcTarget(row)}
                                                                                    title="Kirim unit ini ke antrian Team QC"
                                                                                    className="h-7 px-2 text-[11px] font-semibold text-indigo-700 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition">Perlu di QC</button>
                                                                            )
                                                                        )}
                                                                        {/* ✅ FIX: tombol Edit aksesoris HANYA tampil untuk SN Lepas (unit tunggal).
                                                                            Aksesoris folder → edit per-unit di Kelola Unit, bukan dari sini. */}
                                                                        {row.tipe === "AKSESORIS" && canEditAcc && row.is_sn_lepas && (
                                                                            <button onClick={() => openEdit(row)} className="h-7 px-2 text-[11px] font-semibold text-zinc-600 bg-zinc-100 rounded-lg hover:bg-zinc-200 transition">Edit</button>
                                                                        )}
                                                                      {((row.tipe === "LAPTOP" && canDeleteLaptop) || (row.tipe === "AKSESORIS" && canDeleteAcc)) && (
                                                                            <button onClick={() => setDeleteRow(row)} className="h-7 px-2 text-[11px] font-semibold text-red-500 bg-red-50 rounded-lg hover:bg-red-100 transition">Hapus</button>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                            </>)}
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                    <div className="px-5 py-3 border-t border-zinc-100 bg-zinc-50/60 text-xs text-zinc-400 flex items-center justify-between gap-3">
                                        <span>
                                            <span className="text-zinc-700 font-bold">{filteredRows.length}</span> barang ditampilkan
                                        </span>
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </main>

            {/* ── MODAL CREATE / EDIT ─────────────────────────────────── */}
            {formModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-md" onClick={closeForm} />
                    <div className="relative bg-white w-full max-w-lg shadow-2xl rounded-2xl overflow-hidden animate-popIn max-h-[90vh] flex flex-col">
                        <div className="h-0.5 w-full bg-gradient-to-r from-zinc-300 via-zinc-600 to-black" />
                        <div className="px-5 sm:px-6 py-4 border-b border-zinc-100 flex items-center justify-between">
                            <h2 className="font-bold text-zinc-900 text-[15px]">
                                {formModal.mode === "edit" ? "Edit" : "Tambah"} {formModal.tipe === "LAPTOP" ? (selectedCategoryIsPc ? "PC" : "Laptop") : formModal.tipe === "AKSESORIS" ? "Aksesori" : "Barang"}
                            </h2>
                            <button onClick={closeForm} className="text-zinc-400 hover:text-zinc-700">✕</button>
                        </div>

                        <div className="overflow-y-auto flex-1 px-5 sm:px-6 py-5 space-y-3">
                            <Field label="Kategori" required>
                                <select
                                    className={inputCls}
                                    value={selectedCategoryId}
                                    onChange={e => {
                                        if (formModal.mode === "create") {
                                            handleCategoryPick(e.target.value);
                                        } else {
                                            const catId = e.target.value;
                                            setSelectedCategoryId(catId);
                                            const cat = categories.find(c => c.id === catId);
                                            if (formModal.tipe === "LAPTOP") setLaptopForm(p => ({ ...p, category_id: catId }));
                                            else setAccForm(p => ({ ...p, category: cat?.name ?? "" }));
                                        }
                                    }}
                                >
                                    {formModal.mode === "create" ? (
                                        <option value="">-- Pilih Kategori --</option>
                                    ) : formModal.tipe === "LAPTOP" ? (
                                        <option value="">Tanpa Kategori</option>
                                    ) : null}
                                    {(formModal.mode === "edit"
                                        ? (formModal.tipe === "LAPTOP" ? laptopCategories : accessoryCategories)
                                        : creatableCategories
                                    ).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </Field>

                            {formModal.tipe === null ? (
                                <p className="text-xs text-zinc-400 text-center py-6">
                                    Pilih kategori dulu untuk menampilkan form barangnya.
                                </p>
                            ) : formModal.tipe === "LAPTOP" ? (
                                <>
                                    <Field label={selectedCategoryIsPc ? "Nama PC" : "Nama Laptop"} required>
                                        <input className={inputCls} value={laptopForm.laptop_name} onChange={e => setLaptopForm(p => ({ ...p, laptop_name: e.target.value }))} />
                                    </Field>
                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label="Brand"><input className={inputCls} value={laptopForm.brand} onChange={e => setLaptopForm(p => ({ ...p, brand: e.target.value }))} /></Field>
                                        <Field label="CPU"><input className={inputCls} value={laptopForm.cpu} onChange={e => setLaptopForm(p => ({ ...p, cpu: e.target.value }))} /></Field>
                                        <Field label="RAM"><input className={inputCls} value={laptopForm.ram} onChange={e => setLaptopForm(p => ({ ...p, ram: e.target.value }))} /></Field>
                                        <Field label="Storage"><input className={inputCls} value={laptopForm.storage} onChange={e => setLaptopForm(p => ({ ...p, storage: e.target.value }))} /></Field>
                                        <Field label="GPU"><input className={inputCls} value={laptopForm.gpu} onChange={e => setLaptopForm(p => ({ ...p, gpu: e.target.value }))} /></Field>
                                        <Field label="Display"><input className={inputCls} value={laptopForm.display} onChange={e => setLaptopForm(p => ({ ...p, display: e.target.value }))} /></Field>
                                    </div>
                                    <Field label="Harga Store" required><input type="number" inputMode="numeric" className={inputCls} value={laptopForm.selling_price} onChange={e => setLaptopForm(p => ({ ...p, selling_price: e.target.value }))} /></Field>
                                    <Field label="Kondisi Umum"><input className={inputCls} value={laptopForm.condition_note} onChange={e => setLaptopForm(p => ({ ...p, condition_note: e.target.value }))} /></Field>
                                    {selectedCategoryHasChecklist && (
                                        <Field label="Tes Kondisi">
                                            <ConditionChecklist value={conditionChecks} onChange={setConditionChecks} readOnly={!canEditChecklist} />
                                        </Field>
                                    )}
                                    <Field label="Catatan"><textarea rows={2} className={inputCls} value={laptopForm.notes} onChange={e => setLaptopForm(p => ({ ...p, notes: e.target.value }))} /></Field>
                                </>
                            ) : (
                                <>
                                    <Field label="Nama Aksesori" required><input className={inputCls} value={accForm.name} onChange={e => setAccForm(p => ({ ...p, name: e.target.value }))} /></Field>
                                    <Field label="Merk"><input className={inputCls} value={accForm.brand} onChange={e => setAccForm(p => ({ ...p, brand: e.target.value }))} /></Field>
                                    <Field label="Spesifikasi"><input className={inputCls} value={accForm.spec} onChange={e => setAccForm(p => ({ ...p, spec: e.target.value }))} /></Field>
                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label="Harga Modal"><input type="number" inputMode="numeric" className={inputCls} value={accForm.buy_price} onChange={e => setAccForm(p => ({ ...p, buy_price: e.target.value }))} /></Field>
                                        <Field label="Harga Jual" required><input type="number" inputMode="numeric" className={inputCls} value={accForm.sell_price} onChange={e => setAccForm(p => ({ ...p, sell_price: e.target.value }))} /></Field>
                                    </div>
                                    {/* ✅ FIX: field Stok DIHAPUS. Stok sekarang murni dari jumlah unit ber-SN —
                                        edit stok manual bikin desync dengan accessory_units. */}

                                    {/* ✅ BARU: field Status (3 pilihan) untuk Edit SN Lepas Aksesoris.
                                        Hanya muncul kalau sedang edit SN Lepas — parent legacy tidak punya kolom status unit. */}
                                    {formModal.mode === "edit" && formModal.row?.is_sn_lepas && (
                                        <Field label="Status" required>
                                            <div className="grid grid-cols-3 gap-2">
                                                {([
                                                    { v: "TERSEDIA", label: "✓ Siap Jual", activeCls: "bg-emerald-600 text-white border-emerald-600" },
                                                    { v: "BELUM_SIAP", label: "◷ Belum Siap", activeCls: "bg-amber-500 text-white border-amber-500" },
                                                    { v: "MINUS_SIAP_JUAL", label: "⚠ Minus SJ", activeCls: "bg-rose-500 text-white border-rose-500" },
                                                ] as const).map(o => (
                                                    <button key={o.v} type="button"
                                                        onClick={() => setAccForm(p => ({ ...p, status: o.v }))}
                                                        className={`h-10 rounded-xl text-xs font-semibold border transition ${
                                                            accForm.status === o.v
                                                                ? o.activeCls
                                                                : "bg-white text-zinc-500 border-zinc-200 hover:bg-zinc-50"
                                                        }`}>
                                                        {o.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </Field>
                                    )}

                                    <Field label="Keterangan"><textarea rows={2} className={inputCls} value={accForm.notes} onChange={e => setAccForm(p => ({ ...p, notes: e.target.value }))} /></Field>
                                </>
                            )}
                        </div>
                        <div className="flex gap-3 px-5 sm:px-6 py-4 border-t border-zinc-100">
                            <button onClick={closeForm} disabled={saving} className="flex-1 h-11 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-semibold hover:bg-zinc-200 transition">Batal</button>
                            <button onClick={submitForm} disabled={saving || (formModal.mode === "create" && !formModal.tipe)} className="flex-1 h-11 bg-gradient-to-r from-zinc-800 to-zinc-900 text-white rounded-xl text-sm font-semibold hover:from-zinc-900 hover:to-black transition disabled:opacity-50">
                                {saving ? "Menyimpan..." : "Simpan"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <DeleteConfirm row={deleteRow} onClose={() => setDeleteRow(null)} onConfirm={confirmDelete} loading={deleting} />

            {historyTarget && (
                <HistoryModal
                    title={historyTarget.kind === "so" ? "Riwayat SO" : "Riwayat Audit"}
                    subtitle={historyTarget.row.nama}
                    entries={historyEntries}
                    loading={historyLoading}
                    onClose={() => setHistoryTarget(null)}
                />
            )}

            {barcodeTarget && (
                <BarcodeModal
                    laptopId={barcodeTarget.id}
                    laptopName={barcodeTarget.name}
                    itemType={barcodeTarget.type === "AKSESORIS" ? "ACCESSORY" : "LAPTOP"}
                    onClose={() => setBarcodeTarget(null)}
                />
            )}

            {soConfirmTarget && (
                <SoConfirmModal
                    row={soConfirmTarget}
                    notes={soConfirmNotes}
                    onNotesChange={setSoConfirmNotes}
                    loading={soingId === soConfirmTarget.id}
                    onCancel={() => { if (soingId !== soConfirmTarget.id) setSoConfirmTarget(null); }}
                    onConfirm={async () => {
                        await toggleSo(soConfirmTarget, soConfirmNotes);
                        setSoConfirmTarget(null);
                    }}
                />
            )}

            {auditConfirmTarget && (
                <AuditConfirmModal
                    row={auditConfirmTarget}
                    notes={auditConfirmNotes}
                    onNotesChange={setAuditConfirmNotes}
                    loading={auditingId === auditConfirmTarget.id}
                    onCancel={() => { if (auditingId !== auditConfirmTarget.id) setAuditConfirmTarget(null); }}
                    onConfirm={async () => {
                        await toggleAudit(auditConfirmTarget, auditConfirmNotes);
                        setAuditConfirmTarget(null);
                    }}
                />
            )}

            {convertTarget && (
                <ConvertToAccessoryModal
                    row={convertTarget}
                    categories={categories}
                    loading={converting}
                    onClose={() => { if (!converting) setConvertTarget(null); }}
                    onConfirm={convertToAccessory}
                />
            )}

            {conditionChecksTarget && (
                <ConditionChecksModal
                    row={conditionChecksTarget}
                    value={conditionChecksDraft}
                    onChange={setConditionChecksDraft}
                    canEdit={canEditChecklist}
                    loading={conditionChecksSaving}
                    onClose={() => { if (!conditionChecksSaving) setConditionChecksTarget(null); }}
                    onConfirm={saveConditionChecks}
                />
            )}

            {addUnitTarget && (
                <AddUnitModal
                    laptopId={addUnitTarget.id}
                    laptopName={addUnitTarget.nama}
                    defaultSellingPrice={addUnitTarget.harga_jual}
                    onClose={() => setAddUnitTarget(null)}
                    onCreated={(unit: CreatedUnit) => {
                        setAddUnitTarget(null);
                        fetchAll();
                        toast.success(`Unit dengan SN "${unit.serial_number}" berhasil ditambahkan`);
                    }}
                />
            )}

            {unitDetailLoading && (
                <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/20 backdrop-blur-[2px]">
                    <div className="w-8 h-8 border-2 border-zinc-200 border-t-zinc-900 rounded-full animate-spin" />
                </div>
            )}

            {unitDetailTarget && (
                <UnitDetailModal
                    unit={unitDetailTarget.unit}
                    laptopName={unitDetailTarget.row.nama}
                    category={unitDetailTarget.row.kategori}
                    laptopMeta={[unitDetailTarget.row.brand, unitDetailTarget.row.cpu, unitDetailTarget.row.ram, unitDetailTarget.row.storage].filter(Boolean).join(" · ")}
                    laptopSpecs={[
                        { label: "Brand", value: unitDetailTarget.row.brand },
                        { label: "CPU", value: unitDetailTarget.row.cpu },
                        { label: "RAM", value: unitDetailTarget.row.ram },
                        { label: "Storage", value: unitDetailTarget.row.storage },
                    ]}
                    // canEdit & canEditChecklist sengaja false — konsisten dengan
                    // Kelola Unit: edit laptop sekarang HANYA lewat Team QC.
                    // Modal detail cuma untuk VIEW. Kalau mau ubah, user pencet
                    // "Perlu di QC" dulu di baris Data Barang / Kelola Unit.
                    // canManageUnit TETAP — tambah unit baru boleh (auto masuk
                    // antrian Team QC), tidak melanggar aturan edit-via-QC.
                    canEdit={false}
                    canManageUnit={canAddUnit}
                    canEditChecklist={false}
                    canSeePrivate={canSeePrivate}
                    canSeeHargaModal={canSeeHargaModal}
                    // Tombol "Pindah Unit" — Admin Barang only (Rework 2026-11-20).
                    canMoveUnit={canFullAccessBarang}
                    defaultSellingPrice={unitDetailTarget.row.harga_jual}
                    onClose={() => setUnitDetailTarget(null)}
                    onSaved={() => {
                        setUnitDetailTarget(null);
                        fetchAll();
                        toast.success("Data unit berhasil diperbarui");
                    }}
                    onCreated={(created: UnitDetailData) => {
                        setUnitDetailTarget(null);
                        fetchAll();
                        toast.success(`Unit dengan SN "${created.serial_number}" berhasil ditambahkan`);
                    }}
                    onMoved={() => {
                        setUnitDetailTarget(null);
                        fetchAll();
                        toast.success("Unit berhasil dipindahkan");
                    }}
                />
            )}

            {addUnitAccessoryTarget && (
                <AddUnitModalAccessory
                    accessoryId={addUnitAccessoryTarget.id}
                    accessoryName={addUnitAccessoryTarget.nama}
                    defaultSellingPrice={addUnitAccessoryTarget.harga_jual}
                    onClose={() => setAddUnitAccessoryTarget(null)}
                    onCreated={(unit) => {
                        setAddUnitAccessoryTarget(null);
                        fetchAll();
                        toast.success(`Unit dengan SN "${unit.serial_number}" berhasil ditambahkan`);
                    }}
                />
            )}

            {unitDetailAccessoryLoading && (
                <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/20 backdrop-blur-[2px]">
                    <div className="w-8 h-8 border-2 border-zinc-200 border-t-zinc-900 rounded-full animate-spin" />
                </div>
            )}

            {unitDetailAccessoryTarget && (
                <AccessoryUnitDetailModal
                    unit={unitDetailAccessoryTarget.unit}
                    accessoryName={unitDetailAccessoryTarget.row.nama}
                    accessoryMeta={[unitDetailAccessoryTarget.row.brand, unitDetailAccessoryTarget.row.spek].filter(Boolean).join(" · ")}
                    canEdit={canAddUnit}
                    canSeePrivate={canSeePrivate}
                    defaultSellingPrice={unitDetailAccessoryTarget.row.harga_jual}
                    onClose={() => setUnitDetailAccessoryTarget(null)}
                    onSaved={() => {
                        setUnitDetailAccessoryTarget(null);
                        fetchAll();
                        toast.success("Data unit berhasil diperbarui");
                    }}
                    onCreated={(created) => {
                        setUnitDetailAccessoryTarget(null);
                        fetchAll();
                        toast.success(`Unit dengan SN "${created.serial_number}" berhasil ditambahkan`);
                    }}
                />
            )}


            {/* ── MODAL: Tambah Unit/SN SN-first (flow baru Fase 1) ──────────────── */}
            {/* ⬅️ UPDATED: Modal sekarang support 2 mode (SINGLE + BULK).
                SINGLE return { unit, was_existing_parent, ... }, BULK return { bulk: {inserted, failed}, tipe, ... }.
                Guard `unit` biar TS strict happy + fallback message untuk bulk mode. */}
            {showAddUnitSnFirst && (
                <AddUnitSnFirstModal
                    categories={categories}
                    onClose={() => setShowAddUnitSnFirst(false)}
                    onCreated={({ unit, was_existing_parent, message, bulk, tipe }) => {
                        setShowAddUnitSnFirst(false);
                        fetchAll();
                        const defaultMsg = unit
                            ? `Unit SN "${unit.serial_number}" ditambahkan` +
                            (was_existing_parent ? " (masuk folder existing)" : " (folder baru dibuat)")
                            : bulk
                                ? `${bulk.inserted} unit ${tipe === "LAPTOP" ? "laptop" : "aksesoris"} ditambahkan`
                                : "Berhasil ditambahkan";
                        toast.success(message || defaultMsg);
                    }}
                />
            )}

            {/* ── MODAL: Buat Folder Kosong (Rework 2026-11-20) ──────────────────── */}
            {/* Modal minimal CUMA minta Type (Laptop/Aksesoris) + Kategori (dari master
                data laptop_categories). Folder tercipta kosong, identitas detail
                (nama/spek/harga/grade) adopt dari SN pertama yang masuk nanti. */}
            <AddFolderOnlyModal
                open={showAddFolderOnly}
                onClose={() => setShowAddFolderOnly(false)}
                onCreated={() => {
                    fetchAll();
                }}
            />

            {/* ── MODAL: Konfirmasi Reset SO manual ──────────────────── */}
            {resetSoConfirm && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
                    <div
                        className="absolute inset-0 bg-black/50 backdrop-blur-md"
                        onClick={() => !resettingSo && setResetSoConfirm(false)}
                    />
                    <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-popIn">
                        <div className="h-1 w-full bg-gradient-to-r from-amber-400 via-amber-600 to-amber-800" />
                        <div className="bg-gradient-to-r from-amber-600 to-amber-700 px-6 py-5">
                            <p className="font-bold text-white text-sm">Reset SO Manual</p>
                            <p className="text-xs text-white/70 mt-0.5">Semua "Sudah SO" akan jadi "SO Ulang"</p>
                        </div>
                        <div className="p-6">
                            <p className="text-sm text-zinc-600 text-center mb-3">
                                Yakin reset semua status SO?
                            </p>
                            <p className="text-xs text-amber-700 text-center mb-4 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                                Badge 🔵 <b>"Sudah SO"</b> akan berubah jadi 🟡 <b>"SO Ulang"</b>.<br />
                                Riwayat SO tetap aman. Unit yang belum pernah SO tidak terpengaruh.
                            </p>
                            <div className="flex gap-3 mt-4">
                                <button
                                    onClick={() => setResetSoConfirm(false)}
                                    disabled={resettingSo}
                                    className="flex-1 h-11 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-medium hover:bg-zinc-200 transition disabled:opacity-50"
                                >
                                    Batal
                                </button>
                                <button
                                    onClick={handleResetSo}
                                    disabled={resettingSo}
                                    className="flex-1 h-11 bg-amber-600 text-white rounded-xl text-sm font-semibold hover:bg-amber-700 transition disabled:opacity-50 flex items-center justify-center gap-2"
                                >
                                    {resettingSo && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                                    {resettingSo ? "Memproses..." : "Reset SO"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL: Konfirmasi Perlu di QC ─────────────────────── */}
            {perluQcTarget && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
                    <div
                        className="absolute inset-0 bg-black/50 backdrop-blur-md"
                        onClick={() => !perluQcing && setPerluQcTarget(null)}
                    />
                    <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-popIn">
                        <div className="h-1 w-full bg-gradient-to-r from-indigo-400 via-indigo-600 to-indigo-800" />
                        <div className="bg-gradient-to-r from-indigo-600 to-indigo-700 px-6 py-5">
                            <p className="font-bold text-white text-sm">Kirim ke Team QC</p>
                            <p className="text-xs text-white/70 mt-0.5 truncate">{perluQcTarget.nama}</p>
                        </div>
                        <div className="p-6">
                            <p className="text-sm text-zinc-600 text-center mb-3">
                                Unit ini akan dikirim ke antrian Team QC.
                            </p>
                            <p className="text-xs text-indigo-700 text-center mb-4 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2 leading-relaxed">
                                Status unit akan diubah jadi <b>Belum Siap Jual</b>, field terisi dipertahankan sebagai default. Team QC isi ulang di halaman Team QC.
                                Unit yang sedang transaksi (Reserved/Held/Packing/Pending) tidak akan diikutkan.
                            </p>
                            <div className="flex gap-3 mt-4">
                                <button
                                    onClick={() => setPerluQcTarget(null)}
                                    disabled={perluQcing}
                                    className="flex-1 h-11 bg-zinc-100 text-zinc-600 rounded-xl text-sm font-medium hover:bg-zinc-200 transition disabled:opacity-50"
                                >
                                    Batal
                                </button>
                                <button
                                    onClick={requestPerluQc}
                                    disabled={perluQcing}
                                    className="flex-1 h-11 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 transition disabled:opacity-50 flex items-center justify-center gap-2"
                                >
                                    {perluQcing && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                                    {perluQcing ? "Mengirim..." : "Kirim ke QC"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

// ═══════════════════════════════════════════════════════════════════════════
// Helper Export Excel — styling tabel dipakai BERSAMA kedua tombol export
// (Ringkas & per-SN), biar tidak ada duplikasi logika border/header/autofilter.
// ═══════════════════════════════════════════════════════════════════════════
function writeStyledExcel(
    exportRows: Record<string, string | number>[],
    colWidths: { wch: number }[],
    sheetName: string,
    filePrefix: string,
    moneyColumnKeys: string[] = [],
) {
    const ws = XLSX.utils.json_to_sheet(exportRows);
    ws["!cols"] = colWidths;

    const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
    const borderTipis = { style: "thin", color: { rgb: "D4D4D8" } } as const;

    // Kolom mana yang diformat Rupiah (dicocokkan dari judul di baris header).
    const headers = exportRows[0] ? Object.keys(exportRows[0]) : [];
    const moneyColIdx = new Set(
        moneyColumnKeys.map(k => headers.indexOf(k)).filter(i => i >= 0)
    );

    for (let R = range.s.r; R <= range.e.r; R++) {
        const isHeader = R === 0;
        const isBanded = !isHeader && R % 2 === 0;
        for (let C = range.s.c; C <= range.e.c; C++) {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            if (!ws[addr]) continue;
            // Format Rupiah untuk sel data (bukan header) di kolom uang.
            if (!isHeader && moneyColIdx.has(C) && typeof ws[addr].v === "number") {
                ws[addr].z = '"Rp "#,##0';
            }
            ws[addr].s = {
                font: isHeader
                    ? { bold: true, sz: 10, color: { rgb: "FFFFFF" } }
                    : { sz: 10, color: { rgb: "27272A" } },
                fill: isHeader
                    ? { fgColor: { rgb: "18181B" } }
                    : isBanded ? { fgColor: { rgb: "F4F4F5" } } : undefined,
                alignment: { vertical: "center", horizontal: isHeader ? "center" : (moneyColIdx.has(C) ? "right" : "left") },
                border: { top: borderTipis, bottom: borderTipis, left: borderTipis, right: borderTipis },
            };
        }
    }

    ws["!autofilter"] = {
        ref: XLSX.utils.encode_range({ s: { r: 0, c: range.s.c }, e: { r: 0, c: range.e.c } }),
    };

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);

    const stamp = new Date().toLocaleDateString("id-ID").replace(/\//g, "-");
    XLSX.writeFile(wb, `${filePrefix}-${stamp}.xlsx`);
}

const inputCls = "w-full h-10 border border-zinc-200 rounded-xl px-3 text-sm bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-500/20 focus:border-zinc-400";

const cardActionCls = "h-8 w-full inline-flex items-center justify-center px-2 rounded-lg text-[11px] font-semibold truncate transition disabled:opacity-40";

function Field({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
    return (
        <div>
            <label className="block text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-1">
                {label}{required && <span className="text-red-400 ml-0.5">*</span>}
            </label>
            {children}
        </div>
    );
}

// Badge progress X/Y untuk kolom SO & Audit saat stok > 1 unit. Read-only —
// angka murni cerminan status per-unit dari halaman Kelola Unit. "done" =
// unit yang sudah SO/Audit aktif, "total" = total unit aktif (= Stok Tersedia).
function ProgressBadge({ done, total, tone }: { done: number; total: number; tone: "so" | "audit" }) {
    const complete = total > 0 && done >= total;
    const started = done > 0;
    // Penuh (semua unit) → warna solid; sebagian → warna muda; belum sama sekali → abu.
    const cls = !started
        ? "bg-zinc-50 text-zinc-400 border-zinc-200"
        : complete
            ? (tone === "so" ? "bg-emerald-100 text-emerald-700 border-emerald-300" : "bg-sky-100 text-sky-700 border-sky-300")
            : (tone === "so" ? "bg-emerald-50 text-emerald-600 border-emerald-200" : "bg-sky-50 text-sky-600 border-sky-200");
    return (
        <span title={`${done} dari ${total} unit sudah di-${tone === "so" ? "SO" : "audit"} — proses di halaman Kelola Unit`}
            className={`inline-flex items-center justify-center px-2 py-0.5 rounded-lg text-[11px] font-bold border tabular-nums ${cls}`}>
            {done}/{total}
        </span>
    );
}

function StatChip({ label, value, tone = "gray" }: { label: string; value: number | null; tone?: "gray" | "green" | "red" | "emerald" | "amber" }) {
    if (value == null) return null;
    const toneCls: Record<string, string> = {
        gray: "bg-zinc-50 text-zinc-500 border-zinc-200",
        green: "bg-emerald-50 text-emerald-700 border-emerald-200",
        red: "bg-red-50 text-red-600 border-red-200",
        emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
        amber: "bg-amber-50 text-amber-700 border-amber-200",
    };
    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border tabular-nums ${toneCls[tone]}`}>
            {label} <span className="font-black">{value}</span>
        </span>
    );
}

function DetailItem({ label, value }: { label: string; value?: string | number | null }) {
    const hasValue = value !== undefined && value !== null && value !== "";
    return (
        <div className="bg-zinc-50 rounded-lg px-2.5 py-1.5 border border-zinc-100">
            <p className="text-[9px] font-bold text-zinc-400 uppercase tracking-widest">{label}</p>
            <p className="text-[11px] font-semibold text-zinc-700 truncate">
                {hasValue ? value : <span className="text-zinc-300 font-normal">-</span>}
            </p>
        </div>
    );
}
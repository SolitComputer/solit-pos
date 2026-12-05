"use client";
// src/components/akutansi/JurnalUmum.tsx

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Inbox, Pencil, Clock, Trash2, X, Check, Search, GripVertical, ArrowUpDown, AlertTriangle, ChevronDown, ChevronsUpDown, Plus, Calendar, Layers, MoreVertical, Undo2, Sparkles, RefreshCw, Bookmark, BookmarkCheck } from "lucide-react";
import { DragDropContext, Droppable, Draggable, DropResult, DragStart } from "@hello-pangea/dnd";
import {
    ACCOUNTS,
    ACCOUNT_TYPE_LABEL,
    ACCOUNT_TYPE_ORDER,
    AKUN,
    DraftLine,
    JournalSide,
    MANUAL_TEMPLATES,
    accountName,
    getModalAccountsForEntry,
    isBalanced,
    jakartaDate,
    sumSide,
} from "@/lib/accounting";
import TargetUserSelect from "@/components/kasbon/TargetUserSelect";
// NotifRecipientsModal dipindah ke AkuntansiTabs (lihat Perubahan #5-8) —
// tombol "Kelola Notif" sekarang hidup di header sejajar Export Excel.

interface JournalLine {
    id: string;
    account_code: string;
    account_name: string;
    side: JournalSide;
    nominal: number;
    keterangan?: string | null;
    line_order: number;
    checked?: boolean;
    checked_at?: string | null;
    checked_by_user?: { id: string; name: string } | null;
}

interface WarningLog {
    id: string;
    action: "ACTIVATE" | "DEACTIVATE";
    reason: string | null;
    created_at: string;
    created_by_user?: { id: string; name: string } | null;
}

interface JournalEntry {
    id: string;
    period: string;
    tanggal: string;
    keterangan: string;
    ref: string | null;
    journal_no?: string | null; // ⬅️ BARU — kode jurnal GJ-YYYYMMDD-NNN (entry baru)
    source_type: "TRANSACTION" | "SERVICE" | "CASHFLOW" | "MANUAL" | "KEBUTUHAN" | "SALARY";
    source_id: string | null;
    branch?: "UTAMA" | "JOGJA" | null;
    target_user_id?: string | null; // ⬅️ BARU — karyawan terkait untuk akun Kasbon/Cicilan
    total: number;
    is_edited: boolean;
    is_closing?: boolean; // flag jurnal penutup (dari API; sinkron sama field DB)
    is_adjusting?: boolean; // ⬅️ BARU — flag jurnal penyesuaian; TETAP masuk Laba Rugi
    sync_available?: boolean;
    sync_preview?: { keterangan: string; lines: SyncSnapshotLine[] } | null;
    lines: JournalLine[];
    created_by_user?: { id: string; name: string } | null;
    updated_by_user?: { id: string; name: string } | null;
    created_at?: string;
    updated_at?: string;
    trx_meta?: {
        company_name: string | null;
        cpu: string | null;
        ram: string | null;
        storage: string | null;
        modal_missing?: boolean;
        nama?: string | null;
        source_type?: string | null;
    } | null;
    has_warning: boolean;
    warning_logs: WarningLog[];
}

interface PendingDraft {
    source_type: "TRANSACTION" | "SERVICE" | "CASHFLOW" | "KEBUTUHAN" | "SALARY";
    source_id: string;
    branch?: "UTAMA" | "JOGJA"; // ⬅️ BARU — tag cabang dari draft
    tanggal: string;
    sort_ts: string;
    keterangan: string;
    total: number;
    lines: DraftLine[];
    meta?: {
        company_name?: string | null;
        cpu?: string | null;
        ram?: string | null;
        storage?: string | null;
        modal_missing?: boolean;
        [key: string]: unknown;
    };
}

interface CustomTemplate {
    id: string;
    name: string;
    lines: DraftLine[];
    created_by_user?: { id: string; name: string } | null;
}

const rp = (n: number) => `Rp${Math.round(Number(n || 0)).toLocaleString("id-ID")}`;
const fmtTgl = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "2-digit" });
const fmtWaktu = (iso?: string) =>
    iso ? new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const fmtJam = (iso?: string | null) =>
    iso ? new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : null;

const FALLBACK_BADGE: { label: string; color: string } = { label: "Lainnya", color: "bg-gray-100 text-gray-600 border-gray-200" };

const SOURCE_BADGE: Record<string, { label: string; color: string }> = {
    TRANSACTION: { label: "Transaksi", color: "bg-blue-50 text-blue-700 border-blue-200" },
    SERVICE: { label: "Service", color: "bg-violet-50 text-violet-700 border-violet-200" },
    CASHFLOW: { label: "Cashflow", color: "bg-amber-50 text-amber-700 border-amber-200" },
    MANUAL: { label: "Manual", color: "bg-gray-100 text-gray-600 border-gray-200" },
    // Sparepart service: disimpan sbg MANUAL di DB (biar tidak ganggu draft
    // SERVICE), tapi ditampilkan sebagai badge Service.
    SPAREPART_SERVICE: { label: "Service", color: "bg-violet-50 text-violet-700 border-violet-200" },
    // Kebutuhan: modal aksesoris pindah ke laptop (Pengambilan Barang).
    KEBUTUHAN: { label: "Kebutuhan", color: "bg-cyan-50 text-cyan-700 border-cyan-200" },
    // Gaji: draft dari slip gaji karyawan yang sudah Final.
    SALARY: { label: "Gaji", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    // Return: retur transaksi (pengembalian barang/dana).
    RETURN: { label: "Retur", color: "bg-rose-50 text-rose-700 border-rose-200" },
};

const getSourceBadge = (key: string): { label: string; color: string } =>
    SOURCE_BADGE[key] ?? FALLBACK_BADGE;

const SOURCE_GROUP_RANK: Record<string, number> = {
    MANUAL: 0,
    SERVICE: 1,
    TRANSACTION: 2,
    CASHFLOW: 3,
    KEBUTUHAN: 4,
    SALARY: 5,
    RETURN: 6,
};

const key = (d: { source_type: string; source_id: string }) => `${d.source_type}:${d.source_id}`;

// Badge sumber: entry sparepart service disimpan sbg MANUAL tapi ditandai
// lewat source_category "SPAREPART_SERVICE" → tampil sebagai badge Service.
const badgeKeyOf = (e: { source_type: string; source_category?: string | null }) =>
    e.source_type === "MANUAL" && e.source_category === "SPAREPART_SERVICE"
        ? "SPAREPART_SERVICE"
        : e.source_type;

type SyncSnapshotLine = { account_code: string; account_name?: string; side: string; nominal: number | string };

function computeLineDiff(beforeLines: SyncSnapshotLine[], afterLines: SyncSnapshotLine[]) {
    const map = new Map<string, { account_code: string; account_name: string; side: string; before: number; after: number }>();

    for (const l of beforeLines ?? []) {
        const k = `${l.account_code}-${l.side}`;
        const row = map.get(k) ?? { account_code: l.account_code, account_name: l.account_name || accountName(l.account_code), side: l.side, before: 0, after: 0 };
        row.before += Number(l.nominal || 0);
        map.set(k, row);
    }
    for (const l of afterLines ?? []) {
        const k = `${l.account_code}-${l.side}`;
        const row = map.get(k) ?? { account_code: l.account_code, account_name: l.account_name || accountName(l.account_code), side: l.side, before: 0, after: 0 };
        row.after += Number(l.nominal || 0);
        if (!row.account_name) row.account_name = l.account_name || accountName(l.account_code);
        map.set(k, row);
    }

    return Array.from(map.values())
        .map((r) => ({ ...r, changed: r.before !== r.after }))
        .sort((a, b) => (a.side === b.side ? a.account_code.localeCompare(b.account_code) : a.side === "DEBIT" ? -1 : 1));
}

function sumLinesBySide(lines: { side: string; nominal: number | string }[], side: "DEBIT" | "KREDIT"): number {
    return lines.filter((l) => l.side === side).reduce((s, l) => s + Number(l.nominal || 0), 0);
}

type SyncDiffRow = ReturnType<typeof computeLineDiff>[number] & {
    delta: number;
    status: "new" | "removed" | "changed" | "same";
};

function computeSyncDiffRows(beforeLines: SyncSnapshotLine[], afterLines: SyncSnapshotLine[]): SyncDiffRow[] {
    return computeLineDiff(beforeLines, afterLines).map((d) => {
        let status: SyncDiffRow["status"] = "same";
        if (d.before === 0 && d.after > 0) status = "new";
        else if (d.before > 0 && d.after === 0) status = "removed";
        else if (d.changed) status = "changed";
        return { ...d, delta: d.after - d.before, status };
    });
}

function AuditLineList({ lines, tone }: { lines: SyncSnapshotLine[]; tone: "red" | "emerald" | "gray" }) {
    if (!lines || lines.length === 0) return null;
    const border = tone === "red" ? "border-red-100" : tone === "emerald" ? "border-emerald-100" : "border-gray-200";
    return (
        <div className={`mt-1 rounded-lg border ${border} divide-y divide-gray-100 overflow-hidden`}>
            {lines.map((l, i) => (
                <div key={`${l.account_code}-${l.side}-${i}`} className="flex items-center justify-between px-2 py-1 bg-white text-[11px]">
                    <span className="text-gray-600 truncate pr-2">
                        <span className="font-mono font-bold text-gray-400 mr-1">{l.account_code}</span>
                        {l.account_name || accountName(l.account_code)}
                        <span className={`ml-1.5 text-[9px] font-bold ${l.side === "DEBIT" ? "text-blue-600" : "text-emerald-600"}`}>
                            {l.side === "DEBIT" ? "D" : "K"}
                        </span>
                    </span>
                    <span className="font-mono font-bold text-gray-800 shrink-0">{rp(Number(l.nominal || 0))}</span>
                </div>
            ))}
        </div>
    );
}

function AuditLineDiffTable({ diff }: { diff: ReturnType<typeof computeLineDiff> }) {
    if (diff.length === 0) return null;
    return (
        <div className="mt-1 rounded-lg border border-gray-100 divide-y divide-gray-100 overflow-hidden">
            {diff.map((d) => (
                <div
                    key={`${d.account_code}-${d.side}`}
                    className={`flex items-center justify-between px-2 py-1 text-[11px] ${d.changed ? "bg-amber-50/60" : "bg-white"}`}
                >
                    <span className="text-gray-600 truncate pr-2">
                        <span className="font-mono font-bold text-gray-400 mr-1">{d.account_code}</span>
                        {d.account_name}
                        <span className={`ml-1.5 text-[9px] font-bold ${d.side === "DEBIT" ? "text-blue-600" : "text-emerald-600"}`}>
                            {d.side === "DEBIT" ? "D" : "K"}
                        </span>
                    </span>
                    <span className="font-mono shrink-0">
                        {d.changed ? (
                            <>
                                <span className="text-red-500 line-through">{rp(d.before)}</span>
                                {" → "}
                                <span className="text-emerald-600 font-bold">{rp(d.after)}</span>
                            </>
                        ) : (
                            <span className="text-gray-400">{rp(d.after)}</span>
                        )}
                    </span>
                </div>
            ))}
        </div>
    );
}

function SyncDiffDetailTable({ rows }: { rows: SyncDiffRow[] }) {
    if (rows.length === 0) return <p className="text-xs text-gray-400 italic">Tidak ada baris akun.</p>;

    const STATUS_LABEL: Record<SyncDiffRow["status"], { label: string; color: string }> = {
        new: { label: "Baris Baru", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
        removed: { label: "Baris Dihapus", color: "bg-red-50 text-red-700 border-red-200" },
        changed: { label: "Berubah", color: "bg-amber-50 text-amber-700 border-amber-200" },
        same: { label: "Tetap", color: "bg-gray-50 text-gray-400 border-gray-200" },
    };

    return (
        <div className="rounded-xl border border-gray-200 overflow-hidden overflow-x-auto">
            <table className="w-full text-xs min-w-[560px]">
                <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                        <th className="px-3 py-2 text-left font-bold text-gray-500 uppercase tracking-wide text-[10px]">Akun</th>
                        <th className="px-3 py-2 text-center font-bold text-gray-500 uppercase tracking-wide text-[10px]">Sisi</th>
                        <th className="px-3 py-2 text-right font-bold text-gray-500 uppercase tracking-wide text-[10px]">Sebelum</th>
                        <th className="px-3 py-2 text-right font-bold text-gray-500 uppercase tracking-wide text-[10px]">Sesudah</th>
                        <th className="px-3 py-2 text-right font-bold text-gray-500 uppercase tracking-wide text-[10px]">Selisih</th>
                        <th className="px-3 py-2 text-center font-bold text-gray-500 uppercase tracking-wide text-[10px]">Status</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                    {rows.map((r) => {
                        const st = STATUS_LABEL[r.status];
                        return (
                            <tr key={`${r.account_code}-${r.side}`} className={r.status === "same" ? "opacity-50" : ""}>
                                <td className="px-3 py-2">
                                    <span className="font-mono font-bold text-gray-400 mr-1.5">{r.account_code}</span>
                                    <span className="text-gray-700">{r.account_name}</span>
                                </td>
                                <td className="px-3 py-2 text-center">
                                    <span className={`text-[9px] font-bold ${r.side === "DEBIT" ? "text-blue-600" : "text-emerald-600"}`}>
                                        {r.side === "DEBIT" ? "DEBIT" : "KREDIT"}
                                    </span>
                                </td>
                                <td className="px-3 py-2 text-right font-mono text-gray-500">{rp(r.before)}</td>
                                <td className="px-3 py-2 text-right font-mono font-bold text-gray-900">{rp(r.after)}</td>
                                <td className={`px-3 py-2 text-right font-mono font-bold ${r.delta > 0 ? "text-emerald-600" : r.delta < 0 ? "text-red-600" : "text-gray-300"}`}>
                                    {r.delta > 0 ? "+" : ""}{rp(r.delta)}
                                </td>
                                <td className="px-3 py-2 text-center">
                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${st.color}`}>{st.label}</span>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

function getCompanyBadge(company?: string | null): { label: string; color: string } | null {
    if (!company) return null;
    const cn = company.toLowerCase();
    if (cn.includes("sotech")) return { label: "Sotech", color: "bg-orange-50 text-orange-700 border-orange-200" };
    if (cn.includes("solit")) return { label: "Solit 03", color: "bg-blue-50 text-blue-700 border-blue-200" };
    if (cn.includes("on point") || cn.includes("onpoint")) return { label: "On Point", color: "bg-purple-50 text-purple-700 border-purple-200" };
    if (cn.includes("zenit.id")) return { label: "Zenit.id", color: "bg-indigo-50 text-indigo-700 border-indigo-200" };
    if (cn.includes("zenit")) return { label: "Zenit", color: "bg-teal-50 text-teal-700 border-teal-200" };
    return { label: company.trim(), color: "bg-gray-50 text-gray-600 border-gray-200" };
}

// Badge cabang — hanya muncul untuk JOGJA. UTAMA/null → null (tidak ditampilkan,
// biar tampilan gabungan tidak penuh badge di tiap baris Cabang Utama).
function getBranchBadge(branch?: string | null): { label: string; color: string } | null {
    return branch === "JOGJA"
        ? { label: "📍 Jogja", color: "bg-rose-50 text-rose-700 border-rose-200" }
        : null;
}
// ─── Main ─────────────────────────────────────────────────────────────────────
export default function JurnalUmum({ period, branch = "ALL" }: { period: string; branch?: "ALL" | "JOGJA" }) {
    const [entries, setEntries] = useState<JournalEntry[]>([]);
    const [pending, setPending] = useState<PendingDraft[]>([]);
    const [pendingSummary, setPendingSummary] = useState<{
        transaction: number; service: number; cashflow: number;
    } | null>(null); const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [search, setSearch] = useState("");
    const [searchNominal, setSearchNominal] = useState("");
    const [pendingSearch, setPendingSearch] = useState("");
    const deferredSearch = React.useDeferredValue(search);
    const deferredSearchNominal = React.useDeferredValue(searchNominal);
    const deferredPendingSearch = React.useDeferredValue(pendingSearch);
    const [displayLimit, setDisplayLimit] = useState(50);
    const [accountCodeFilter, setAccountCodeFilter] = useState<Set<string>>(new Set());
    const [allAccounts, setAllAccounts] = useState<{ code: string; name: string; type: string }[]>(ACCOUNTS);
    const [showAccountFilter, setShowAccountFilter] = useState(false);
    const [accountFilterSearch, setAccountFilterSearch] = useState("");
    const accountFilterRef = useRef<HTMLDivElement>(null);
    const accountFilterButtonRef = useRef<HTMLButtonElement>(null);
    const [filterDropdownPos, setFilterDropdownPos] = useState<{ top: number; left: number } | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(new Set());
    const [isDraggingGroup, setIsDraggingGroup] = useState(false);
    const [showBulkWarningInput, setShowBulkWarningInput] = useState(false);
    const [bulkWarningReason, setBulkWarningReason] = useState("");
    const [showBulkMoveModal, setShowBulkMoveModal] = useState(false);
    const [targetMoveDate, setTargetMoveDate] = useState("");
    const [bulkBusy, setBulkBusy] = useState(false);
    const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
    const [expandAll, setExpandAll] = useState(false); // buka/tutup SEMUA detail akun sekaligus
    const [showOnlyWarnings, setShowOnlyWarnings] = useState(false);
    const [showOnlyOutOfSync, setShowOnlyOutOfSync] = useState(false);
    const [showOnlyAdjusting, setShowOnlyAdjusting] = useState(false); // ⬅️ BARU — filter tab Penyesuaian
    const [showSortSourceModal, setShowSortSourceModal] = useState(false);
    const [showSyncAllModal, setShowSyncAllModal] = useState(false);
    const [syncAllBusy, setSyncAllBusy] = useState(false);
    const [undoState, setUndoState] = useState<{ previousEntries: JournalEntry[]; batches: { date: string; orderedIds: string[] }[] } | null>(null);
    const [reorderingBusy, setReorderingBusy] = useState(false);
    const [editEntry, setEditEntry] = useState<JournalEntry | null>(null);
    const [showManual, setShowManual] = useState(false);
    const [logEntry, setLogEntry] = useState<JournalEntry | null>(null);
    const [toast, setToast] = useState<string | null>(null);
    const [showPending, setShowPending] = useState(false);
    // notifRecipientsOpen di-lift ke AkuntansiTabs (lihat Perubahan #6)
    const hasHydratedPending = useRef(false);

    // ── Penanda Baca (bookmark baris terakhir dibaca) ──
    // Disimpan di localStorage per periode (bulan). Yang disimpan cuma 1 entryId —
    // nandain entry lain otomatis mengganti yang lama.
    const [bookmarkedId, setBookmarkedId] = useState<string | null>(null);
    // Ref ke tiap baris entry (desktop) & kartu (mobile) supaya bisa di-scroll saat tombol "Ke Penanda" diklik.
    const entryRefs = useRef<Map<string, HTMLElement>>(new Map());
    // Flag highlight sekejap setelah scroll (ring menyala ~2 detik lalu hilang).
    const [flashId, setFlashId] = useState<string | null>(null);
    // Penanda "sedang melompat ke bookmark" — supaya useEffect reset displayLimit TIDAK
    // ikut mengecilkan tampilan balik ke 50 saat scrollToBookmark mengosongkan filter.
    const isJumpingToBookmark = useRef(false);
    // Penanda tujuan yang "ditunda" — diisi saat tombol diklik tapi barisnya belum ter-render.
    const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);

    useEffect(() => {
        const saved = localStorage.getItem("jurnal-show-pending");
        if (saved !== null) {
            setShowPending(saved === "true");
        }
        hasHydratedPending.current = true;
    }, []);

    // Muat penanda baca untuk periode yang sedang dibuka. Dibaca di useEffect (bukan saat
    // render) supaya tidak terjadi hydration mismatch. Ganti periode → penanda ikut ganti.
    useEffect(() => {
        try {
            const saved = localStorage.getItem(`jurnal-bookmark-${period}`);
            setBookmarkedId(saved || null);
        } catch {
            setBookmarkedId(null);
        }
    }, [period]);

    // FASE 2: hitung badge "Nominal Berubah" di belakang layar, lalu merge ke entries
    // yang sudah tampil (match by id). Gagalnya diabaikan — tabel tetap jalan.
    const loadSyncStatus = useCallback(async () => {
        try {
            const branchQS = branch === "JOGJA" ? "&branch=JOGJA" : "";
            const res = await fetch(`/api/akutansi/jurnal?period=${period}&sort=${sortOrder}${branchQS}`); // sync default ON
            const j = await res.json();
            if (!j.success || !Array.isArray(j.data)) return;
            const byId = new Map<string, any>(j.data.map((e: any) => [e.id, e]));
            setEntries((prev) =>
                prev.map((e) => {
                    const full = byId.get(e.id);
                    // Fase 2 bawa SEMUA field (warning_logs/Penanda, nama pembuat/pengedit,
                    // trx_meta, sync_available) yang sengaja dilewat di fase cepat.
                    // Ambil semua field fase 2, TAPI pertahanin `lines` dari fase cepat
                    // biar centang optimistic yang baru diklik nggak ketimpa.
                    return full ? { ...e, ...full, lines: e.lines } : e;
                })
            );
        } catch {
            /* badge sync opsional — kalau gagal, tabel tetap jalan */
        }
    }, [period, sortOrder, branch]);

    // Pending (baris "Draft") DIPISAH dari skeleton — endpoint /pending ngebangun
    // ulang semua draft sebulan dari sumber (berat), jadi jangan nahan tabel utama.
    const loadPending = useCallback(async () => {
        try {
            const res = await fetch(`/api/akutansi/jurnal/pending?period=${period}`);
            const p = await res.json();
            const pendingSorted = (p.success ? p.data ?? [] : []).slice().sort((a: PendingDraft, b: PendingDraft) => {
                if (a.tanggal !== b.tanggal) return b.tanggal.localeCompare(a.tanggal);
                return (b.sort_ts ?? "").localeCompare(a.sort_ts ?? "");
            });
            setPending(pendingSorted);
            setPendingSummary(p.success ? p.summary ?? null : null);
        } catch {
            /* pending opsional — kalau gagal, tabel utama tetap jalan */
        }
    }, [period]);

    const load = useCallback(async (showLoader = true) => {
        if (showLoader) setLoading(true);
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 25000);
        let ok = false;
        try {
            const branchQS = branch === "JOGJA" ? "&branch=JOGJA" : "";
            // FASE 1 (cepat): cuma entry yang SUDAH diposting, &sync=0.
            // Pending & badge "Nominal Berubah" nyusul di belakang — skeleton nggak nungguin.
            const jRes = await fetch(`/api/akutansi/jurnal?period=${period}&sort=${sortOrder}${branchQS}&sync=0`, { signal: controller.signal });
            const j = await jRes.json();
            setEntries(j.success ? j.data ?? [] : []);
            if (showLoader) setSelected(new Set());
            ok = j.success;
        } catch (e: any) {
            setToast(e?.name === "AbortError" ? "Server terlalu lama merespon, coba lagi" : "Gagal memuat data jurnal");
        } finally {
            clearTimeout(timeoutId);
            if (showLoader) setLoading(false);
        }
        // Background (nggak nahan skeleton): baris Draft + badge Nominal Berubah
        if (ok) {
            loadPending();
            loadSyncStatus();
        }
    }, [period, sortOrder, branch, loadPending, loadSyncStatus]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        if (!hasHydratedPending.current) return;
        localStorage.setItem("jurnal-show-pending", String(showPending));
    }, [showPending]);

    useEffect(() => {
        fetch("/api/akutansi/accounts")
            .then((r) => r.json())
            .then((j) => { if (j.success) setAllAccounts(j.data); })
            .catch(() => { });
    }, []);

    useEffect(() => {
        if (!showAccountFilter) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (accountFilterRef.current && !accountFilterRef.current.contains(e.target as Node)) {
                setShowAccountFilter(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [showAccountFilter]);

    const confirmItems = async (items: PendingDraft[]) => {
        if (items.length === 0 || busy) return;
        setBusy(true);
        try {
            const res = await fetch("/api/akutansi/jurnal/confirm", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    period,
                    items: items.map((i) => ({ source_type: i.source_type, source_id: i.source_id })),
                }),
            });
            const json = await res.json();
            if (!json.success) { setToast(json.message ?? "Gagal konfirmasi"); return; }
            const insertedCount = json.data?.inserted ?? 0;
            const skippedCount = json.data?.skipped ?? 0;
            setToast(
                skippedCount > 0
                    ? `${insertedCount} data masuk jurnal umum (${skippedCount} sudah pernah dikonfirmasi sebelumnya)`
                    : `${insertedCount} data masuk jurnal umum`
            );
            await load();
        } catch {
            setToast("Koneksi bermasalah");
        } finally {
            setBusy(false);
        }
    };

    const handleDelete = async (entry: JournalEntry) => {
        if (!confirm(`Hapus jurnal "${entry.keterangan}"?\n\nData ini akan kembali ke daftar pending (jika berasal dari sistem).`)) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/akutansi/jurnal/${entry.id}`, { method: "DELETE" });
            const json = await res.json();
            if (!json.success) { setToast(json.message ?? "Gagal hapus"); return; }
            setToast("Jurnal dihapus");
            setSelectedEntryIds((prev) => {
                if (!prev.has(entry.id)) return prev;
                const next = new Set(prev);
                next.delete(entry.id);
                return next;
            });
            await load(false);
        } finally {
            setBusy(false);
        }
    };

    // Reset display limit saat period/filter berubah.
    // Dikecualikan saat sedang melompat ke bookmark (scrollToBookmark mengosongkan filter
    // dengan sengaja — jangan ikut mengecilkan tampilan balik ke 50).
    useEffect(() => {
        if (isJumpingToBookmark.current) {
            isJumpingToBookmark.current = false;
            return;
        }
        setDisplayLimit(50);
    }, [period, search, searchNominal, accountCodeFilter, showOnlyWarnings, showOnlyOutOfSync, showOnlyAdjusting, sortOrder]);

    const toggleEntrySelected = useCallback((id: string) => {
        setSelectedEntryIds((prev) => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
        });
    }, []);

    const clearEntrySelection = useCallback(() => setSelectedEntryIds(new Set()), []);

    // Tandai / lepas penanda baca. Cuma 1 penanda — nandain entry lain otomatis mengganti
    // yang lama. Klik entry yang sama = lepas penanda.
    const toggleBookmark = useCallback((entryId: string) => {
        setBookmarkedId((prev) => {
            const next = prev === entryId ? null : entryId;
            try {
                if (next) localStorage.setItem(`jurnal-bookmark-${period}`, next);
                else localStorage.removeItem(`jurnal-bookmark-${period}`);
            } catch { /* abaikan kalau localStorage tidak tersedia */ }
            setToast(next ? "Penanda baca disimpan di baris ini" : "Penanda baca dihapus");
            return next;
        });
    }, [period]);

    // Scroll sesungguhnya ke entry penanda + highlight kedip 2 detik.
    const doScrollToBookmark = useCallback((id: string) => {
        const el = entryRefs.current.get(id);
        if (!el) return false;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setFlashId(id);
        setTimeout(() => setFlashId(null), 2000);
        isJumpingToBookmark.current = false;
        return true;
    }, []);

    // Klik "Lompat ke sini": selalu ketemu, berapapun urutannya & lagi difilter atau tidak.
    const scrollToBookmark = useCallback(() => {
        if (!bookmarkedId) return;
        isJumpingToBookmark.current = true;

        setSearch("");
        setSearchNominal("");
        setAccountCodeFilter(new Set());
        setShowOnlyWarnings(false);
        setShowOnlyOutOfSync(false);

        const idx = entries.findIndex((e) => e.id === bookmarkedId);
        if (idx >= 0 && idx + 1 > displayLimit) {
            setDisplayLimit(Math.ceil((idx + 1) / 100) * 100);
        }

        if (!doScrollToBookmark(bookmarkedId)) {
            setPendingScrollId(bookmarkedId);
        }
    }, [bookmarkedId, entries, displayLimit, doScrollToBookmark]);

    const handleUpdated = useCallback(() => { load(false); }, [load]);
    // ✅ B: dipanggil setelah klik Sinkronkan — loncat + flash ke entry yg disinkronkan,
    // memanfaatkan mekanisme pendingScrollId/doScrollToBookmark yg sudah ada.
    const handleAfterSync = useCallback((entryId: string) => {
        setPendingScrollId(entryId);
    }, []);
    const handleToggleWarningState = useCallback((entryId: string, hasWarn: boolean) => {
        setEntries((prev) =>
            prev.map((e) => (e.id === entryId ? { ...e, has_warning: hasWarn } : e))
        );
    }, []);

    const handleDragStart = (start: DragStart) => {
        setIsDraggingGroup(selectedEntryIds.has(start.draggableId) && selectedEntryIds.size > 1);
    };

    const computeGroupInsertIndex = (
        list: JournalEntry[],
        sourceIndex: number,
        destinationIndex: number,
        idsToMoveSet: Set<string>
    ): number => {
        const singleMoved = Array.from(list);
        const [movedEntry] = singleMoved.splice(sourceIndex, 1);
        singleMoved.splice(destinationIndex, 0, movedEntry);

        const pivotPos = singleMoved.findIndex((e) => e.id === movedEntry.id);
        let anchorId: string | null = null;
        for (let i = pivotPos + 1; i < singleMoved.length; i++) {
            if (!idsToMoveSet.has(singleMoved[i].id)) { anchorId = singleMoved[i].id; break; }
        }

        const remaining = list.filter((e) => !idsToMoveSet.has(e.id));
        if (!anchorId) return remaining.length;
        const idx = remaining.findIndex((e) => e.id === anchorId);
        return idx === -1 ? remaining.length : idx;
    };

    const handleDragEnd = async (result: DropResult) => {
        setIsDraggingGroup(false);
        if (!result.destination) return;
        const sourceIndex = result.source.index;
        const destinationIndex = result.destination.index;
        if (sourceIndex === destinationIndex) return;

        if (search.trim() !== "" || searchNominal.trim() !== "" || accountCodeFilter.size > 0 || showOnlyWarnings) {
            setToast("Harap kosongkan pencarian dan filter sebelum mengubah urutan.");
            return;
        }

        const draggedEntry = entries[sourceIndex];
        if (!draggedEntry) return;

        const isGroupDrag = selectedEntryIds.has(draggedEntry.id) && selectedEntryIds.size > 1;
        const idsToMoveSet = isGroupDrag
            ? new Set(entries.filter((e) => selectedEntryIds.has(e.id)).map((e) => e.id))
            : new Set([draggedEntry.id]);

        const insertAt = computeGroupInsertIndex(entries, sourceIndex, destinationIndex, idsToMoveSet);
        const remaining = entries.filter((e) => !idsToMoveSet.has(e.id));
        const moving = entries.filter((e) => idsToMoveSet.has(e.id));

        const neighborBefore = remaining[insertAt - 1];
        const neighborAfter = remaining[insertAt];
        const targetDate = neighborAfter?.tanggal || neighborBefore?.tanggal || draggedEntry.tanggal;

        const dateChanged = moving.some((e) => e.tanggal !== targetDate);
        if (dateChanged) {
            try {
                const res = await fetch("/api/akutansi/jurnal/move", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ids: Array.from(idsToMoveSet), targetDate }),
                });
                const json = await res.json();
                if (!json.success) {
                    setToast(json.message ?? "Gagal memindahkan jurnal.");
                    load(false);
                    return;
                }
            } catch {
                setToast("Gagal memindahkan jurnal.");
                load(false);
                return;
            }
        }

        const updatedMoving = moving.map((e) => ({ ...e, tanggal: targetDate }));
        const newEntries = [...remaining.slice(0, insertAt), ...updatedMoving, ...remaining.slice(insertAt)];
        setEntries(newEntries);

        const sameDateEntries = newEntries.filter((e) => e.tanggal === targetDate);

        try {
            const res = await fetch("/api/akutansi/jurnal/reorder", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    date: targetDate,
                    orderedIds: sameDateEntries.map((e) => e.id),
                    sortOrder,
                }),
            });
            const json = await res.json();
            if (!json.success) {
                setToast(json.message ?? "Gagal menyimpan urutan.");
                load(false);
            } else if (isGroupDrag) {
                setToast(`${idsToMoveSet.size} entry dipindahkan ke ${fmtTgl(targetDate)}`);
            } else if (dateChanged) {
                setToast(`1 entry dipindahkan ke ${fmtTgl(targetDate)}`);
            }
        } catch (e) {
            setToast("Gagal menyimpan urutan.");
            load(false);
        }
    };
    const handleSortBySource = async (scope: "all" | "today" | "custom", fromDate: string, toDate: string) => {
        if (entries.length === 0 || reorderingBusy) return;
        setReorderingBusy(true);

        const today = jakartaDate(new Date().toISOString());
        const inScope = (tgl: string) => {
            if (scope === "all") return true;
            if (scope === "today") return tgl === today;
            if (scope === "custom") {
                if (fromDate && tgl < fromDate) return false;
                if (toDate && tgl > toDate) return false;
                return true;
            }
            return true;
        };

        const dateGroups = new Map<string, JournalEntry[]>();
        for (const e of entries) {
            if (!dateGroups.has(e.tanggal)) {
                dateGroups.set(e.tanggal, []);
            }
            dateGroups.get(e.tanggal)!.push(e);
        }

        const changedBatches: { date: string; orderedIds: string[] }[] = [];
        const revertBatches: { date: string; orderedIds: string[] }[] = [];
        const newEntries: JournalEntry[] = [];

        for (const [date, list] of dateGroups.entries()) {
            if (inScope(date)) {
                const originalIds = list.map((e) => e.id);
                const sortedList = [...list].sort((a, b) => {
                    const caA = a.created_at || "";
                    const caB = b.created_at || "";
                    if (caA !== caB) {
                        return caB.localeCompare(caA);
                    }
                    const idA = a.source_id || a.id || "";
                    const idB = b.source_id || b.id || "";
                    return idB.localeCompare(idA);
                });
                const sortedIds = sortedList.map((e) => e.id);

                const isChanged = originalIds.some((id, idx) => id !== sortedIds[idx]);
                if (isChanged) {
                    changedBatches.push({ date, orderedIds: sortedIds });
                    revertBatches.push({ date, orderedIds: originalIds });
                }
                newEntries.push(...sortedList);
            } else {
                newEntries.push(...list);
            }
        }

        if (changedBatches.length === 0) {
            setToast("Urutan sumber pada tanggal yang dipilih sudah rapi.");
            setReorderingBusy(false);
            setShowSortSourceModal(false);
            return;
        }

        const previousEntriesSnapshot = [...entries];
        setUndoState({
            previousEntries: previousEntriesSnapshot,
            batches: revertBatches,
        });

        setEntries(newEntries);
        setShowSortSourceModal(false);

        try {
            const res = await fetch("/api/akutansi/jurnal/reorder", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    batches: changedBatches,
                    sortOrder,
                }),
            });
            const json = await res.json();
            if (!json.success) {
                setToast(json.message ?? "Gagal menyimpan perapian urutan.");
                setEntries(previousEntriesSnapshot);
                setUndoState(null);
            } else {
                setToast(`Urutan sumber berhasil dirapikan (${changedBatches.length} tanggal diperbarui).`);
            }
        } catch {
            setToast("Koneksi bermasalah saat merapikan urutan.");
            setEntries(previousEntriesSnapshot);
            setUndoState(null);
        } finally {
            setReorderingBusy(false);
        }
    };

    const handleUndoReorder = async () => {
        if (!undoState || reorderingBusy) return;
        setReorderingBusy(true);
        const { previousEntries, batches } = undoState;

        setEntries(previousEntries);
        setUndoState(null);

        try {
            const res = await fetch("/api/akutansi/jurnal/reorder", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    batches,
                    sortOrder,
                }),
            });
            const json = await res.json();
            if (!json.success) {
                setToast(json.message ?? "Gagal mengembalikan urutan.");
                load(false);
            } else {
                setToast("Urutan berhasil dikembalikan ke semula.");
            }
        } catch {
            setToast("Gagal mengembalikan urutan.");
            load(false);
        } finally {
            setReorderingBusy(false);
        }
    };

    const handleBulkMove = async () => {
        if (selectedEntryIds.size === 0 || !targetMoveDate || bulkBusy) return;
        setBulkBusy(true);
        try {
            const ids = Array.from(selectedEntryIds);
            const res = await fetch("/api/akutansi/jurnal/move", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ids, targetDate: targetMoveDate }),
            });
            const json = await res.json();
            if (!json.success) {
                setToast(json.message ?? "Gagal memindahkan jurnal");
                return;
            }
            setToast(`${json.count ?? ids.length} jurnal dipindahkan ke ${fmtTgl(targetMoveDate)}`);
            setShowBulkMoveModal(false);
            setSelectedEntryIds(new Set());
            await load(false);
        } catch {
            setToast("Koneksi bermasalah saat memindahkan jurnal");
        } finally {
            setBulkBusy(false);
        }
    };

    const handleBulkDelete = async () => {
        if (selectedEntryIds.size === 0 || bulkBusy) return;
        if (!confirm(`Hapus ${selectedEntryIds.size} jurnal terpilih?\n\nData yang berasal dari sistem akan kembali ke daftar pending.`)) return;
        setBulkBusy(true);
        try {
            const ids = Array.from(selectedEntryIds);
            const results = await Promise.all(
                ids.map((id) =>
                    fetch(`/api/akutansi/jurnal/${id}`, { method: "DELETE" })
                        .then((r) => r.json())
                        .catch(() => ({ success: false }))
                )
            );
            const gagal = results.filter((r: any) => !r.success).length;
            setToast(gagal > 0 ? `${ids.length - gagal} dihapus, ${gagal} gagal` : `${ids.length} jurnal dihapus`);
            setSelectedEntryIds(new Set());
            await load(false);
        } finally {
            setBulkBusy(false);
        }
    };

    const handleBulkWarning = async () => {
        if (selectedEntryIds.size === 0 || bulkBusy || !bulkWarningReason.trim()) return;
        setBulkBusy(true);
        try {
            const ids = Array.from(selectedEntryIds);
            const results = await Promise.all(
                ids.map((id) =>
                    fetch(`/api/akutansi/jurnal/${id}/warning`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ reason: bulkWarningReason.trim() }),
                    })
                        .then((r) => r.json())
                        .catch(() => ({ success: false }))
                )
            );
            const gagal = results.filter((r: any) => !r.success).length;
            setToast(gagal > 0 ? `${ids.length - gagal} ditandai, ${gagal} gagal` : `${ids.length} jurnal ditandai`);
            setBulkWarningReason("");
            setShowBulkWarningInput(false);
            await load(false);
        } finally {
            setBulkBusy(false);
        }
    };

    const toggleEntryChecked = useCallback(async (entry: JournalEntry, next: boolean) => {
        const validLines = entry.lines.filter((l) => !l.id.endsWith("-missing"));
        if (validLines.length === 0) return;

        const validLineIds = new Set(validLines.map((l) => l.id));

        setEntries((prev) =>
            prev.map((e) =>
                e.id === entry.id
                    ? {
                        ...e,
                        lines: e.lines.map((l) =>
                            validLineIds.has(l.id)
                                ? { ...l, checked: next, checked_at: next ? new Date().toISOString() : null }
                                : l
                        ),
                    }
                    : e
            )
        );

        try {
            await Promise.all(
                validLines.map(async (l) => {
                    const res = await fetch("/api/akutansi/jurnal/check", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ line_id: l.id, checked: next }),
                    });
                    if (!res.ok) throw new Error("Failed to check");
                    const json = await res.json();
                    if (!json.success) throw new Error(json.message);
                })
            );
            load(false);
        } catch {
            load(false);
        }
    }, [load]);

    const hasWarning = useCallback((e: JournalEntry) => Boolean(e.has_warning), []);
    const warningCount = useMemo(() => entries.filter(hasWarning).length, [entries, hasWarning]);

    const isOutOfSync = useCallback((e: JournalEntry) => Boolean(e.sync_available), []);
    const outOfSyncCount = useMemo(() => entries.filter(isOutOfSync).length, [entries, isOutOfSync]);
    const outOfSyncEntries = useMemo(() => entries.filter(isOutOfSync), [entries, isOutOfSync]);

    // ⬅️ BARU — jurnal penyesuaian (end-of-month adjustments: sewa dibayar di muka,
    // beban accrual, penyusutan, dll). Flagnya tetap ikut ke Laba Rugi periode berjalan.
    const isAdjusting = useCallback((e: JournalEntry) => Boolean(e.is_adjusting), []);
    const adjustingCount = useMemo(() => entries.filter(isAdjusting).length, [entries, isAdjusting]);

    // Sinkronkan BANYAK entry sekaligus (dipakai modal "Sinkronisasi Jurnal").
    // Pakai ulang endpoint sync per-entry yang sudah ada (/[id]/sync) — dibatasi
    // 4 request paralel sekaligus biar tidak membanjiri Supabase saat entry banyak.
    const handleSyncMany = useCallback(async (ids: string[]) => {
        if (ids.length === 0 || syncAllBusy) return;
        setSyncAllBusy(true);
        try {
            const CONCURRENCY = 4;
            const results: { success?: boolean }[] = [];
            for (let i = 0; i < ids.length; i += CONCURRENCY) {
                const chunk = ids.slice(i, i + CONCURRENCY);
                const chunkRes = await Promise.all(
                    chunk.map((id) =>
                        fetch(`/api/akutansi/jurnal/${id}/sync`, { method: "POST" })
                            .then((r) => r.json())
                            .catch(() => ({ success: false }))
                    )
                );
                results.push(...chunkRes);
            }
            const gagal = results.filter((r) => !r?.success).length;
            const ok = ids.length - gagal;
            setToast(gagal > 0 ? `${ok} jurnal disinkronkan, ${gagal} gagal` : `${ok} jurnal disinkronkan`);
            setShowSyncAllModal(false);
            await load(false);
        } catch {
            setToast("Koneksi bermasalah saat sinkronisasi massal");
        } finally {
            setSyncAllBusy(false);
        }
    }, [syncAllBusy, load]);

    const filtered = useMemo(() => {
        const q = deferredSearch.trim().toLowerCase();
        const qNom = deferredSearchNominal.trim();
        let result = entries;

        if (showOnlyWarnings) {
            result = result.filter(hasWarning);
        }

        if (showOnlyOutOfSync) {
            result = result.filter(isOutOfSync);
        }

        if (showOnlyAdjusting) {
            result = result.filter(isAdjusting);
        }

        if (q || qNom) {
            const qNomDigits = qNom.replace(/[^0-9]/g, "");
            result = result.filter((e) => {
                const isPengajuan = e.source_type === "CASHFLOW" && e.trx_meta?.source_type === "PENGAJUAN_DANA";
                const matchText = !q || (
                    e.keterangan.toLowerCase().includes(q) ||
                    (e.ref ?? "").toLowerCase().includes(q) ||
                    (e.journal_no ?? "").toLowerCase().includes(q) ||
                    (isPengajuan && "pengajuan dana".includes(q)) ||
                    (e.trx_meta?.nama ?? "").toLowerCase().includes(q) ||
                    e.lines.some((l) =>
                        l.account_code.includes(q) ||
                        l.account_name.toLowerCase().includes(q) ||
                        (l.keterangan ?? "").toLowerCase().includes(q)
                    )
                );
                const matchNominal = !qNomDigits || e.lines.some((l) => String(Math.round(Number(l.nominal))).startsWith(qNomDigits));
                return matchText && matchNominal;
            });
        }

        if (accountCodeFilter.size > 0) {
            result = result.filter((e) => {
                const modalMissing = e.source_type === "TRANSACTION" && e.trx_meta?.modal_missing === true;
                const { debitAccount, kreditAccount } = getModalAccountsForEntry(e.lines);
                const allCodes = modalMissing
                    ? [...e.lines.map((l) => l.account_code), debitAccount, kreditAccount]
                    : e.lines.map((l) => l.account_code);
                return allCodes.some((code) => accountCodeFilter.has(code));
            });
        }

        return result;
    }, [entries, deferredSearch, deferredSearchNominal, accountCodeFilter, showOnlyWarnings, hasWarning, showOnlyOutOfSync, isOutOfSync, showOnlyAdjusting, isAdjusting]);

    const visibleEntries = useMemo(() => {
        return filtered.slice(0, displayLimit);
    }, [filtered, displayLimit]);

    // Jalankan scroll yang tertunda setelah React selesai me-render baris barunya.
    useEffect(() => {
        if (!pendingScrollId) return;
        if (doScrollToBookmark(pendingScrollId)) {
            setPendingScrollId(null);
        }
    }, [pendingScrollId, visibleEntries, doScrollToBookmark]);

    // ⬅️ BARU — Auto-scroll ke entry dari query param `?entry=<id>` (dari klik "Buka Jurnal" di notif).
    // Kalau entry ada di periode ini tapi di luar displayLimit, auto-expand dulu baru scroll.
    const searchParams = useSearchParams();
    const entryIdFromQuery = searchParams.get("entry");
    const hasHandledEntryQuery = useRef(false);
    useEffect(() => {
        if (!entryIdFromQuery || loading || entries.length === 0) return;
        if (hasHandledEntryQuery.current) return;
        const idx = entries.findIndex((e) => e.id === entryIdFromQuery);
        if (idx < 0) return; // entry tidak ada di periode ini
        hasHandledEntryQuery.current = true;
        // Expand display limit kalau entry di luar jangkauan awal
        if (idx + 1 > displayLimit) {
            setDisplayLimit(Math.ceil((idx + 1) / 100) * 100);
        }
        // Trigger scroll via existing mechanism (pending → doScrollToBookmark setelah render)
        setPendingScrollId(entryIdFromQuery);
    }, [entryIdFromQuery, loading, entries, displayLimit]);

    const filteredPending = useMemo(() => {
        let pendingResult = pending;
        if (showOnlyWarnings) {
            pendingResult = [];
        }
        const q = deferredPendingSearch.trim().toLowerCase();
        if (!q) return pendingResult;
        return pendingResult.filter((d) => {
            const badge = getSourceBadge(d.source_type);
            const companyBadge = d.source_type === "TRANSACTION" ? getCompanyBadge(d.meta?.company_name) : null;
            const specParts = [d.meta?.cpu, d.meta?.ram, d.meta?.storage].filter(Boolean) as string[];
            const isPengajuan = d.meta?.source_type === "PENGAJUAN_DANA";
            return (
                d.keterangan.toLowerCase().includes(q) ||
                badge.label.toLowerCase().includes(q) ||
                (isPengajuan && "pengajuan dana".includes(q)) ||
                (companyBadge?.label.toLowerCase().includes(q) ?? false) ||
                specParts.some((s) => s.toLowerCase().includes(q)) ||
                d.lines.some((l) =>
                    (l.keterangan ?? "").toLowerCase().includes(q) ||
                    accountName(l.account_code).toLowerCase().includes(q) ||
                    l.account_code.includes(q)
                )
            );
        });
    }, [pending, deferredPendingSearch, showOnlyWarnings]);

    // Draft (data pending) yang tampil sebagai baris di tabel desktop — ikut
    // search & filter akun yang sama dengan baris Approved.
    const filteredDrafts = useMemo(() => {
        if (showOnlyWarnings || showOnlyOutOfSync) return [];
        let result = pending;
        if (accountCodeFilter.size > 0) {
            result = result.filter((d) => d.lines.some((l) => accountCodeFilter.has(l.account_code)));
        }
        const q = deferredSearch.trim().toLowerCase();
        const qNom = deferredSearchNominal.trim().replace(/[^0-9]/g, "");
        if (!q && !qNom) return result;
        return result.filter((d) => {
            const badgeLabel = SOURCE_BADGE[d.source_type]?.label ?? "";
            const isPengajuan = d.meta?.source_type === "PENGAJUAN_DANA";
            const matchText = !q || (
                d.keterangan.toLowerCase().includes(q) ||
                badgeLabel.toLowerCase().includes(q) ||
                (isPengajuan && "pengajuan dana".includes(q)) ||
                d.lines.some((l) =>
                    l.account_code.includes(q) ||
                    accountName(l.account_code).toLowerCase().includes(q) ||
                    (l.keterangan ?? "").toLowerCase().includes(q)
                )
            );
            const matchNom = !qNom || d.lines.some((l) => String(Math.round(Number(l.nominal))).includes(qNom));
            return matchText && matchNom;
        });
    }, [pending, deferredSearch, deferredSearchNominal, accountCodeFilter, showOnlyWarnings, showOnlyOutOfSync]);

    const openAccountFilterDropdown = () => {
        const btn = accountFilterButtonRef.current;
        if (btn) {
            const rect = btn.getBoundingClientRect();
            setFilterDropdownPos({ top: rect.bottom + 6, left: Math.max(8, rect.right - 288) });
        }
        setShowAccountFilter((v) => !v);
    };

    const toggleAccountCodeFilter = (code: string) => {
        setAccountCodeFilter((prev) => {
            const next = new Set(prev);
            next.has(code) ? next.delete(code) : next.add(code);
            return next;
        });
    };

    const accountsForDropdown = useMemo(() => {
        const q = accountFilterSearch.trim().toLowerCase();
        if (!q) return allAccounts;
        return allAccounts.filter((a) => a.code.includes(q) || a.name.toLowerCase().includes(q));
    }, [allAccounts, accountFilterSearch]);

    const totalDebit = useMemo(() => {
        return filtered.reduce((s, e) => {
            const modalMissing = e.source_type === "TRANSACTION" && e.trx_meta?.modal_missing === true;
            const { debitAccount, kreditAccount } = getModalAccountsForEntry(e.lines);
            const displayLines: JournalLine[] = modalMissing
                ? [
                    ...e.lines,
                    { id: `${e.id}-modal-debit-missing`, account_code: debitAccount, account_name: accountName(debitAccount), side: "DEBIT", nominal: 0, keterangan: "Harga modal belum diinput", line_order: 999 },
                    { id: `${e.id}-modal-kredit-missing`, account_code: kreditAccount, account_name: accountName(kreditAccount), side: "KREDIT", nominal: 0, keterangan: null, line_order: 1000 },
                ]
                : e.lines;
            const lines = accountCodeFilter.size > 0 ? displayLines.filter((l) => accountCodeFilter.has(l.account_code)) : displayLines;
            return s + sumSide(lines, "DEBIT");
        }, 0);
    }, [filtered, accountCodeFilter]);

    const totalKredit = useMemo(() => {
        return filtered.reduce((s, e) => {
            const modalMissing = e.source_type === "TRANSACTION" && e.trx_meta?.modal_missing === true;
            const { debitAccount, kreditAccount } = getModalAccountsForEntry(e.lines);
            const displayLines: JournalLine[] = modalMissing
                ? [
                    ...e.lines,
                    { id: `${e.id}-modal-debit-missing`, account_code: debitAccount, account_name: accountName(debitAccount), side: "DEBIT", nominal: 0, keterangan: "Harga modal belum diinput", line_order: 999 },
                    { id: `${e.id}-modal-kredit-missing`, account_code: kreditAccount, account_name: accountName(kreditAccount), side: "KREDIT", nominal: 0, keterangan: null, line_order: 1000 },
                ]
                : e.lines;
            const lines = accountCodeFilter.size > 0 ? displayLines.filter((l) => accountCodeFilter.has(l.account_code)) : displayLines;
            return s + sumSide(lines, "KREDIT");
        }, 0);
    }, [filtered, accountCodeFilter]);

    const totalLinesAll = useMemo(() => {
        return entries.reduce((s, e) => {
            const modalMissing = e.source_type === "TRANSACTION" && e.trx_meta?.modal_missing === true;
            return s + (modalMissing ? e.lines.length + 2 : e.lines.length);
        }, 0);
    }, [entries]);

    const totalLinesFiltered = useMemo(() => {
        return filtered.reduce((s, e) => {
            const modalMissing = e.source_type === "TRANSACTION" && e.trx_meta?.modal_missing === true;
            const { debitAccount, kreditAccount } = getModalAccountsForEntry(e.lines);
            const displayLines = modalMissing
                ? [...e.lines, { account_code: debitAccount }, { account_code: kreditAccount }]
                : e.lines;
            const linesToRender = accountCodeFilter.size > 0
                ? displayLines.filter((l) => accountCodeFilter.has(l.account_code))
                : displayLines;
            return s + linesToRender.length;
        }, 0);
    }, [filtered, accountCodeFilter]);

    const isFiltered = search.trim() !== "" || searchNominal.trim() !== "" || accountCodeFilter.size > 0 || showOnlyWarnings || showOnlyOutOfSync || showOnlyAdjusting;

    useEffect(() => {
        if (!toast) return;
        const duration = undoState ? 6000 : 3000;
        const t = setTimeout(() => setToast(null), duration);
        return () => clearTimeout(t);
    }, [toast, undoState]);

    const registerEntryRef = useCallback((id: string, el: HTMLElement | null) => {
        if (el) entryRefs.current.set(id, el);
        else entryRefs.current.delete(id);
    }, []);
    return (
        <div className="space-y-4">
            {toast && (
                <div className={`fixed top-6 left-1/2 -translate-x-1/2 z-[80] text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg toast-in flex items-center gap-2.5 ${/gagal|bermasalah|error|terlalu lama|tidak balance/i.test(toast) ? "bg-red-600" : "bg-emerald-600"}`}>
                    {/gagal|bermasalah|error|terlalu lama|tidak balance/i.test(toast)
                        ? <AlertTriangle className="w-4 h-4 shrink-0" />
                        : <Check className="w-4 h-4 shrink-0" />}
                    <span>{toast}</span>
                    {undoState && (
                        <button
                            onClick={handleUndoReorder}
                            disabled={reorderingBusy}
                            className="px-2.5 py-1 rounded-lg bg-white/90 text-slate-900 font-bold hover:bg-white active:scale-95 transition text-[11px] flex items-center gap-1 shadow-xs shrink-0"
                        >
                            <Undo2 className="w-3 h-3" />
                            Undo
                        </button>
                    )}
                </div>
            )}

            {/* ── Pending panel ── */}
            {pending.length > 0 && (
                <div className="md:hidden bg-amber-50/60 rounded-2xl border border-amber-200/80 overflow-hidden transition-all">
                    <button
                        onClick={() => setShowPending((v) => !v)}
                        className="w-full px-4 sm:px-5 py-3 flex items-center justify-between hover:bg-amber-100/40 active:scale-[0.995] transition-all duration-150"
                    >
                        <div className="flex flex-col items-start gap-1">
                            <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-amber-900 inline-flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5" /> {pending.length} data menunggu konfirmasi
                                </span>
                                <span className="text-[10px] text-amber-600 font-semibold">
                                    (belum masuk jurnal umum)
                                </span>
                            </div>
                        </div>
                        <span className={`text-amber-600 text-xs transition-transform duration-200 ${showPending ? "" : "-rotate-90"}`}>▲</span>
                    </button>

                    {showPending && (
                        <>
                            <div className="px-3 sm:px-4 py-2.5 border-b border-amber-100 bg-amber-50/40">
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-amber-400/70 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        value={pendingSearch}
                                        onChange={(e) => setPendingSearch(e.target.value)}
                                        placeholder="Cari data pending (keterangan, toko, spek)..."
                                        className="w-full h-9 border border-amber-200 rounded-lg pl-8 pr-3 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-amber-400/30 focus:border-amber-400 transition"
                                    />
                                </div>
                                {pendingSearch.trim() !== "" && (
                                    <p className="text-[10px] text-amber-700/70 font-semibold mt-1">
                                        {filteredPending.length} dari {pending.length} data cocok
                                    </p>
                                )}
                            </div>
                            <div className="max-h-[320px] overflow-y-auto divide-y divide-gray-100">
                                {filteredPending.map((d) => {
                                    const k = key(d);
                                    const checked = selected.has(k);
                                    const badge = getSourceBadge(d.source_type);
                                    const companyBadge = d.source_type === "TRANSACTION" ? getCompanyBadge(d.meta?.company_name) : null;
                                    const specParts = [d.meta?.cpu, d.meta?.ram, d.meta?.storage].filter(Boolean) as string[];
                                    const modalMissing = d.source_type === "TRANSACTION" && d.meta?.modal_missing === true;
                                    return (
                                        <label
                                            key={k}
                                            className={`flex flex-wrap items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 hover:bg-gray-50 cursor-pointer transition-colors ${checked ? "bg-blue-50/40" : ""}`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() =>
                                                    setSelected((prev) => {
                                                        const next = new Set(prev);
                                                        next.has(k) ? next.delete(k) : next.add(k);
                                                        return next;
                                                    })
                                                }
                                                className="w-4 h-4 rounded border-gray-300 accent-[#1a1545] shrink-0"
                                            />
                                            <span className="text-[10px] text-gray-400 font-mono w-14 sm:w-16 shrink-0">
                                                {fmtTgl(d.tanggal)}
                                            </span>
                                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${badge.color}`}>
                                                {badge.label}
                                            </span>
                                            {d.branch === "JOGJA" && (
                                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 bg-rose-50 text-rose-700 border-rose-200">
                                                    📍 Jogja
                                                </span>
                                            )}
                                            {d.meta?.source_type === "PENGAJUAN_DANA" && (
                                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 bg-teal-50 text-teal-700 border-teal-200">
                                                    Pengajuan Dana
                                                </span>
                                            )}
                                            {companyBadge && (
                                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${companyBadge.color}`}>
                                                    {companyBadge.label}
                                                </span>
                                            )}
                                            {modalMissing && (
                                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 bg-amber-50 text-amber-700 border-amber-200 inline-flex items-center gap-1" title="Harga modal belum diinput di transaksi ini">
                                                    <AlertTriangle className="w-2.5 h-2.5 text-amber-600" /> Modal Rp0
                                                </span>
                                            )}
                                            <div className="w-full sm:contents">
                                                <div className="flex items-center justify-between gap-3 sm:flex-1 sm:min-w-0">
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs text-gray-700 truncate">{d.keterangan}</p>
                                                        {specParts.length > 0 && (
                                                            <p className="text-[10px] text-gray-400 truncate mt-0.5">{specParts.join(" · ")}</p>
                                                        )}
                                                    </div>
                                                    <span className="text-xs font-bold text-gray-900 font-mono shrink-0">{rp(d.total)}</span>
                                                </div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>

                            <div className="px-4 py-3 border-t border-amber-100 bg-amber-50/50">
                                <button
                                    onClick={() => confirmItems(pending.filter((d) => selected.has(key(d))))}
                                    disabled={busy || selected.size === 0}
                                    className="w-full h-9 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 active:scale-[0.98] transition-all duration-150 disabled:opacity-40 disabled:active:scale-100 shadow-xs"
                                >
                                    Konfirmasi Terpilih ({selected.size})
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* ── Sticky Toolbar, Filter & Summary Bar ── */}
            <div className="sticky top-12 lg:top-0 z-20 bg-white/95 backdrop-blur-md -mx-4 sm:-mx-6 px-4 sm:px-6 pt-2 pb-3 space-y-2 border-b border-slate-100 shadow-xs transition-all">
                {/* ── Penanda Baca — ikon di pojok KIRI; klik → popover detail entry + tombol lompat ── */}
                {bookmarkedId && (
                    <div className="flex justify-start">
                        <BookmarkJumpButton
                            entry={entries.find((e) => e.id === bookmarkedId) ?? null}
                            onJump={scrollToBookmark}
                        />
                    </div>
                )}

                {/* ── Toolbar ── */}
                <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex-1 flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Cari keterangan, keterangan baris, akun, ref, kode GJ..."
                                className="w-full h-10 border border-slate-200 bg-white rounded-xl pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 transition"
                            />
                        </div>
                        <div className="relative flex-1">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                value={searchNominal}
                                onChange={(e) => setSearchNominal(e.target.value)}
                                placeholder="Cari nominal..."
                                className="w-full h-10 border border-slate-200 bg-white rounded-xl pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 transition"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <div className="flex items-center gap-1 border border-slate-200/80 bg-slate-100/80 rounded-xl p-1 shrink-0">
                            <button
                                onClick={() => setShowOnlyWarnings((v) => !v)}
                                title={showOnlyWarnings ? "Tampilkan semua data" : "Filter hanya data dengan penanda (Modal Rp0 / diedit)"}
                                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all duration-150 ${showOnlyWarnings ? "bg-red-600 text-white shadow-2xs font-bold ring-2 ring-red-300" : warningCount > 0 ? "bg-red-50 text-red-700 border border-red-200 hover:bg-red-100" : "text-slate-500 hover:text-slate-800 hover:bg-white/50"}`}
                            >
                                <AlertTriangle className={`w-3.5 h-3.5 ${showOnlyWarnings ? "text-white" : warningCount > 0 ? "text-red-600" : "text-slate-400"}`} />
                                <span>Penanda</span>
                                {warningCount > 0 && (
                                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${showOnlyWarnings ? "bg-white/20 text-white" : "bg-red-600 text-white"}`}>
                                        {warningCount}
                                    </span>
                                )}
                            </button>
                            <button
                                onClick={() => setShowOnlyOutOfSync((v) => !v)}
                                title={showOnlyOutOfSync ? "Tampilkan semua data" : "Filter hanya data yang nominalnya berubah di sumber (Transaksi/Cashflow/Service)"}
                                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all duration-150 ${showOnlyOutOfSync ? "bg-blue-600 text-white shadow-2xs font-bold ring-2 ring-blue-300" : outOfSyncCount > 0 ? "bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100" : "text-slate-500 hover:text-slate-800 hover:bg-white/50"}`}
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${showOnlyOutOfSync ? "text-white" : outOfSyncCount > 0 ? "text-blue-600" : "text-slate-400"}`} />
                                <span>Nominal Berubah</span>
                                {outOfSyncCount > 0 && (
                                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${showOnlyOutOfSync ? "bg-white/20 text-white" : "bg-blue-600 text-white"}`}>
                                        {outOfSyncCount}
                                    </span>
                                )}
                            </button>
                            {/* ⬅️ BARU — tab filter jurnal penyesuaian */}
                            <button
                                onClick={() => setShowOnlyAdjusting((v) => !v)}
                                title={showOnlyAdjusting ? "Tampilkan semua data" : "Filter hanya jurnal penyesuaian (sewa dibayar di muka, accrual, penyusutan, dll)"}
                                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all duration-150 ${showOnlyAdjusting ? "bg-violet-600 text-white shadow-2xs font-bold ring-2 ring-violet-300" : adjustingCount > 0 ? "bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-100" : "text-slate-500 hover:text-slate-800 hover:bg-white/50"}`}
                            >
                                <Sparkles className={`w-3.5 h-3.5 ${showOnlyAdjusting ? "text-white" : adjustingCount > 0 ? "text-violet-600" : "text-slate-400"}`} />
                                <span>Penyesuaian</span>
                                {adjustingCount > 0 && (
                                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${showOnlyAdjusting ? "bg-white/20 text-white" : "bg-violet-600 text-white"}`}>
                                        {adjustingCount}
                                    </span>
                                )}
                            </button>
                            <div ref={accountFilterRef} className="inline-block">
                                <button
                                    ref={accountFilterButtonRef}
                                    type="button"
                                    onClick={openAccountFilterDropdown}
                                    title="Filter per akun"
                                    className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all duration-150 ${accountCodeFilter.size > 0 ? "bg-blue-600 text-white shadow-2xs" : "text-slate-700 bg-white border border-slate-200/90 hover:bg-slate-50 hover:border-slate-300 shadow-2xs"}`}
                                >
                                    <Layers className="w-3.5 h-3.5" />
                                    <span>Filter Akun</span>
                                    {accountCodeFilter.size > 0 && (
                                        <span className="text-[10px] px-1.5 rounded-full font-bold bg-white/20">{accountCodeFilter.size}</span>
                                    )}
                                </button>
                                {showAccountFilter && filterDropdownPos && (
                                    <div className="fixed z-[90] w-72 bg-white border border-gray-200 rounded-xl shadow-2xl overflow-hidden text-left normal-case" style={{ top: filterDropdownPos.top, left: filterDropdownPos.left }}>
                                        <div className="p-2 border-b border-gray-100">
                                            <div className="relative">
                                                <Search className="w-3.5 h-3.5 text-gray-300 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                                <input autoFocus value={accountFilterSearch} onChange={(e) => setAccountFilterSearch(e.target.value)} placeholder="Cari akun..." className="w-full h-8 border border-gray-200 rounded-lg pl-8 pr-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 transition" />
                                            </div>
                                        </div>
                                        <div className="max-h-64 overflow-y-auto py-1">
                                            {accountsForDropdown.length === 0 ? (
                                                <p className="px-3 py-4 text-xs text-gray-400 text-center">Akun tidak ditemukan</p>
                                            ) : (
                                                ACCOUNT_TYPE_ORDER.map((type) => {
                                                    const group = accountsForDropdown.filter((a) => a.type === type);
                                                    if (group.length === 0) return null;
                                                    return (
                                                        <div key={type}>
                                                            <p className="px-3 pt-2 pb-1 text-[9px] font-bold text-gray-400 uppercase tracking-wider">{ACCOUNT_TYPE_LABEL[type as keyof typeof ACCOUNT_TYPE_LABEL] ?? type}</p>
                                                            {group.map((a) => {
                                                                const checked = accountCodeFilter.has(a.code);
                                                                return (
                                                                    <label key={a.code} className={`flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-gray-50 ${checked ? "bg-blue-50/60" : ""}`}>
                                                                        <input type="checkbox" checked={checked} onChange={() => toggleAccountCodeFilter(a.code)} className="w-3.5 h-3.5 rounded border-gray-300 accent-[#1a1545] shrink-0" />
                                                                        <span className="font-mono font-bold text-gray-400 shrink-0">{a.code}</span>
                                                                        <span className="text-gray-700 truncate">{a.name}</span>
                                                                    </label>
                                                                );
                                                            })}
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>
                                        <div className="flex items-center justify-between px-3 py-2 border-t border-gray-100 bg-gray-50">
                                            <button onClick={() => setAccountCodeFilter(new Set())} disabled={accountCodeFilter.size === 0} className="text-[11px] font-semibold text-gray-500 hover:text-gray-700 disabled:opacity-40 disabled:cursor-not-allowed">Hapus semua</button>
                                            <button onClick={() => setShowAccountFilter(false)} className="text-[11px] font-bold text-blue-600 hover:underline">Selesai</button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                        {outOfSyncCount > 0 && (
                            <button
                                onClick={() => setShowSyncAllModal(true)}
                                title="Lihat & sinkronkan semua entri yang nominal/keterangannya berubah di sumber"
                                className="flex-1 sm:flex-none h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs hover:shadow active:scale-[0.97] transition-all whitespace-nowrap inline-flex items-center justify-center gap-1.5"
                            >
                                <RefreshCw className="w-3.5 h-3.5" /> Sinkronkan Semua ({outOfSyncCount})
                            </button>
                        )}
                        <button
                            onClick={() => setShowManual(true)}
                            className="flex-1 sm:flex-none h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs hover:shadow active:scale-[0.97] transition-all whitespace-nowrap"
                        >
                            + Buat Baru
                        </button>
                    </div>
                </div>

                {selected.size > 0 && (
                    <div className="hidden md:flex flex-wrap items-center gap-2 bg-amber-500 text-white rounded-xl px-4 py-2.5">
                        <span className="text-xs font-bold shrink-0">{selected.size} draft dipilih</span>
                        <button
                            onClick={() => confirmItems(pending.filter((d) => selected.has(key(d))))}
                            disabled={busy}
                            className="h-8 px-3 rounded-lg bg-white text-amber-700 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all duration-150 disabled:opacity-40"
                        >
                            <Check className="w-3.5 h-3.5" /> {busy ? "Memposting..." : "Posting Terpilih"}
                        </button>
                        <button
                            onClick={() => setSelected(new Set(filteredDrafts.map((d) => key(d))))}
                            className="h-8 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold active:scale-95 transition-all duration-150"
                        >
                            Pilih Semua Draft ({filteredDrafts.length})
                        </button>
                        <button
                            onClick={() => setSelected(new Set())}
                            className="h-8 px-3 rounded-lg text-xs font-semibold text-white/80 hover:text-white ml-auto"
                        >
                            Batal Pilih
                        </button>
                    </div>
                )}

                {selectedEntryIds.size > 0 && (
                    <div className="flex flex-wrap items-center gap-2 bg-slate-900 text-white rounded-xl px-4 py-2.5">
                        <span className="text-xs font-bold shrink-0">{selectedEntryIds.size} entry dipilih</span>

                        {showBulkWarningInput ? (
                            <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
                                <input
                                    autoFocus
                                    value={bulkWarningReason}
                                    onChange={(e) => setBulkWarningReason(e.target.value)}
                                    placeholder="Alasan penanda untuk semua yang dipilih..."
                                    className="h-8 flex-1 min-w-[140px] rounded-lg px-2.5 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-400/50"
                                />
                                <button
                                    onClick={handleBulkWarning}
                                    disabled={bulkBusy || !bulkWarningReason.trim()}
                                    className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-bold disabled:opacity-40 shrink-0"
                                >
                                    Terapkan
                                </button>
                                <button
                                    onClick={() => { setShowBulkWarningInput(false); setBulkWarningReason(""); }}
                                    className="h-8 px-2 text-xs font-semibold text-slate-300 hover:text-white shrink-0"
                                >
                                    Batal
                                </button>
                            </div>
                        ) : (
                            <>
                                <button
                                    onClick={() => setSelectedEntryIds(new Set(filtered.map((e) => e.id)))}
                                    className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold active:scale-95 transition-all duration-150"
                                >
                                    Pilih Semua ({filtered.length})
                                </button>
                                <button
                                    onClick={() => {
                                        const firstSelected = entries.find((e) => selectedEntryIds.has(e.id));
                                        setTargetMoveDate(firstSelected?.tanggal ?? `${period}-01`);
                                        setShowBulkMoveModal(true);
                                    }}
                                    disabled={bulkBusy}
                                    className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all duration-150 disabled:opacity-40"
                                >
                                    <Calendar className="w-3.5 h-3.5" /> Pindah Tanggal
                                </button>
                                <button
                                    onClick={() => setShowBulkWarningInput(true)}
                                    disabled={bulkBusy}
                                    className="h-8 px-3 rounded-lg bg-amber-500/90 hover:bg-amber-500 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all duration-150 disabled:opacity-40"
                                >
                                    <AlertTriangle className="w-3.5 h-3.5" /> Beri Penanda
                                </button>
                                <button
                                    onClick={handleBulkDelete}
                                    disabled={bulkBusy}
                                    className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all duration-150 disabled:opacity-40"
                                >
                                    <Trash2 className="w-3.5 h-3.5" /> Hapus Terpilih
                                </button>
                                <button
                                    onClick={clearEntrySelection}
                                    className="h-8 px-3 rounded-lg text-xs font-semibold text-slate-300 hover:text-white ml-auto"
                                >
                                    Batal Pilih
                                </button>
                            </>
                        )}
                    </div>
                )}

                {(accountCodeFilter.size > 0 || showOnlyWarnings || showOnlyOutOfSync || showOnlyAdjusting) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50/50 border border-blue-100 rounded-xl px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-bold text-blue-900/60 uppercase tracking-wider">Filter aktif:</span>
                            {showOnlyWarnings && (
                                <button
                                    onClick={() => setShowOnlyWarnings(false)}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold bg-red-600 text-white px-2.5 py-0.5 rounded-full hover:bg-red-700 active:scale-95 transition-all duration-150 shadow-sm"
                                >
                                    <AlertTriangle className="w-3 h-3 text-white" /> Penanda Only ({warningCount}) <X className="w-3 h-3" />
                                </button>
                            )}
                            {showOnlyOutOfSync && (
                                <button
                                    onClick={() => setShowOnlyOutOfSync(false)}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold bg-blue-600 text-white px-2.5 py-0.5 rounded-full hover:bg-blue-700 active:scale-95 transition-all duration-150 shadow-sm"
                                >
                                    <RefreshCw className="w-3 h-3 text-white" /> Nominal Berubah Only ({outOfSyncCount}) <X className="w-3 h-3" />
                                </button>
                            )}
                            {/* ⬅️ BARU — chip filter Penyesuaian aktif */}
                            {showOnlyAdjusting && (
                                <button
                                    onClick={() => setShowOnlyAdjusting(false)}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold bg-violet-600 text-white px-2.5 py-0.5 rounded-full hover:bg-violet-700 active:scale-95 transition-all duration-150 shadow-sm"
                                >
                                    <Sparkles className="w-3 h-3 text-white" /> Penyesuaian Only ({adjustingCount}) <X className="w-3 h-3" />
                                </button>
                            )}
                            {Array.from(accountCodeFilter).map((code) => (
                                <button
                                    key={code}
                                    onClick={() => toggleAccountCodeFilter(code)}
                                    className="inline-flex items-center gap-1 text-[11px] font-mono font-bold bg-blue-600 text-white px-2.5 py-0.5 rounded-full hover:bg-blue-700 active:scale-95 transition-all duration-150 shadow-sm"
                                >
                                    {code} <X className="w-3 h-3" />
                                </button>
                            ))}
                            <button
                                onClick={() => { setAccountCodeFilter(new Set()); setShowOnlyWarnings(false); setShowOnlyOutOfSync(false); setShowOnlyAdjusting(false); }}
                                className="text-[10px] font-semibold text-blue-600 hover:text-blue-800 underline ml-1"
                            >
                                Hapus semua
                            </button>
                        </div>
                        <span className="text-[11px] font-semibold text-blue-900 bg-white border border-blue-200 rounded-lg px-2.5 py-1 shadow-2xs">
                            Tampil <b>{filtered.length}</b> dari <b>{entries.length}</b> entry ({totalLinesFiltered} baris)
                        </span>
                    </div>
                )}

                {!loading && filtered.length > 0 && (
                    <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl px-5 py-3 flex flex-wrap items-center justify-between gap-x-4 sm:gap-x-6 gap-y-2">
                        <span className="text-xs font-semibold text-slate-500">
                            {isFiltered
                                ? `Menampilkan ${visibleEntries.length} dari ${filtered.length} entry (${totalLinesFiltered} / ${totalLinesAll} baris)`
                                : `Menampilkan ${visibleEntries.length} dari ${entries.length} entry (${totalLinesAll} total baris)`}
                        </span>
                        <div className="flex items-center gap-x-4 sm:gap-x-6 flex-wrap gap-y-1">
                            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">TOTAL</span>
                            <span className="text-xs sm:text-sm font-bold text-slate-900 font-mono">
                                Debit&nbsp; <span className="font-extrabold text-slate-900">{rp(totalDebit)}</span>
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-slate-900 font-mono">
                                Kredit&nbsp; <span className="font-extrabold text-slate-900">{rp(totalKredit)}</span>
                            </span>
                            <span className={`text-xs font-bold px-3 py-1 rounded-full inline-flex items-center gap-1.5 shrink-0 ${totalDebit === totalKredit ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80" : "bg-red-50 text-red-700 border border-red-200/80"}`}>
                                {totalDebit === totalKredit ? (<>Balance <Check className="w-3.5 h-3.5 text-emerald-600" /></>) : ("Tidak Balance")}
                            </span>
                        </div>
                    </div>
                )}
            </div>

            {/* ── Mobile: kartu per entry ── */}
            <div className="md:hidden space-y-2.5">
                {loading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="bg-white rounded-xl border border-gray-200 p-3.5 space-y-2 animate-pulse">
                            <div className="h-3 bg-gray-100 rounded w-1/3" />
                            <div className="h-3 bg-gray-100 rounded w-2/3" />
                            <div className="h-8 bg-gray-50 rounded" />
                        </div>
                    ))
                ) : filtered.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200/80 py-16 text-center">
                        <div className="flex justify-center mb-3 opacity-40"><Inbox className="w-10 h-10" /></div>
                        <p className="text-sm text-gray-500 font-medium">Belum ada jurnal di periode ini</p>
                        <p className="text-xs text-gray-400 mt-1 px-6">
                            Konfirmasi data pending di atas, atau buat jurnal manual.
                        </p>
                    </div>
                ) : (
                    visibleEntries.map((entry) => (
                        <JournalEntryCardMobile
                            key={entry.id}
                            entry={entry}
                            isSelected={selectedEntryIds.has(entry.id)}
                            accountCodeFilter={accountCodeFilter}
                            isBookmarked={bookmarkedId === entry.id}
                            isFlashing={flashId === entry.id}
                            onToggleBookmark={toggleBookmark}
                            registerRef={(el) => registerEntryRef(entry.id, el)}
                            onToggleSelect={toggleEntrySelected}
                            onEdit={setEditEntry}
                            onLog={setLogEntry}
                            onDelete={handleDelete}
                            onToggleChecked={toggleEntryChecked}
                            onUpdated={handleUpdated}
                            onSynced={handleAfterSync}
                            onToggleWarningState={handleToggleWarningState}
                            setToast={setToast}
                        />
                    ))
                )}
            </div>

            {/* ── Desktop/tablet: Tabel Jurnal Umum (drag-and-drop reorder) ── */}
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="overflow-auto max-h-[70vh]">
                    <DragDropContext onDragEnd={handleDragEnd} onDragStart={handleDragStart}>
                        <Droppable droppableId="journal-entries">
                            {(provided) => (
                                <table
                                    className="w-full border-collapse relative"
                                    style={{ minWidth: "900px" }}
                                    ref={provided.innerRef}
                                    {...provided.droppableProps}
                                >
                                    <thead className="sticky top-0 z-20 bg-slate-50">
                                        <tr className="border-b border-slate-200/80 bg-slate-50">
                                            <th className="px-3 py-3 w-[44px] text-center">
                                                <input
                                                    type="checkbox"
                                                    checked={filtered.length > 0 && filtered.every((e) => selectedEntryIds.has(e.id))}
                                                    onChange={(e) => setSelectedEntryIds(e.target.checked ? new Set(filtered.map((x) => x.id)) : new Set())}
                                                    className="w-5 h-5 rounded border-gray-300 accent-[#1a1545] cursor-pointer align-middle"
                                                    title="Pilih semua entry"
                                                />
                                            </th>
                                            <th className="px-2 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider w-[95px]">
                                                <button
                                                    onClick={() => setSortOrder((o) => (o === "desc" ? "asc" : "desc"))}
                                                    title={sortOrder === "desc" ? "Terbaru dulu — klik untuk terlama" : "Terlama dulu — klik untuk terbaru"}
                                                    className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-slate-800 transition-colors"
                                                >
                                                    Tanggal
                                                    <ArrowUpDown className={`w-3 h-3 ${sortOrder === "asc" ? "text-blue-600" : "text-slate-400"}`} />
                                                </button>
                                            </th>
                                            <th className="px-2 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider w-[120px]">Sumber</th>
                                            <th className="px-2 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider">Keterangan</th>
                                            <th className="px-2 py-3 text-right text-[11px] font-bold text-slate-500 uppercase tracking-wider w-[150px]">Nominal</th>
                                            <th className="px-2 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider w-[130px]">Status</th>
                                            <th className="px-2 py-3 text-right text-[11px] font-bold text-slate-500 uppercase tracking-wider w-[90px]">
                                                <div className="flex items-center justify-end gap-1">
                                                    <span>Aksi</span>
                                                    <button
                                                        onClick={() => setExpandAll((v) => !v)}
                                                        title={expandAll ? "Tutup semua detail akun" : "Buka semua detail akun"}
                                                        className={`p-1.5 rounded-lg active:scale-90 transition-all duration-150 ${expandAll ? "bg-slate-200 text-slate-700" : "text-slate-400 hover:text-slate-700 hover:bg-slate-100"}`}
                                                    >
                                                        <ChevronsUpDown className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </th>
                                        </tr>
                                    </thead>

                                    {/* ── Baris DRAFT (belum diposting), tampil di atas, di luar drag-reorder ── */}
                                    {!loading && filteredDrafts.map((d) => (
                                        <JournalDraftRow
                                            key={key(d)}
                                            draft={d}
                                            selected={selected.has(key(d))}
                                            busy={busy}
                                            forceOpen={expandAll}
                                            accountCodeFilter={accountCodeFilter}
                                            onToggleSelect={() => setSelected((prev) => { const n = new Set(prev); n.has(key(d)) ? n.delete(key(d)) : n.add(key(d)); return n; })}
                                            onPost={() => confirmItems([d])}
                                        />
                                    ))}

                                    {loading ? (
                                        <tbody>
                                            {Array.from({ length: 4 }).map((_, i) => (
                                                <tr key={i} className="border-b border-gray-50">
                                                    {Array.from({ length: 7 }).map((__, j) => (
                                                        <td key={j} className="px-4 py-4">
                                                            <div className="h-3 bg-gray-100 rounded animate-pulse" />
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))}
                                        </tbody>
                                    ) : filtered.length === 0 && filteredDrafts.length === 0 ? (
                                        <tbody>
                                            <tr>
                                                <td colSpan={7} className="py-16 text-center">
                                                    <div className="flex justify-center mb-3 opacity-40"><Inbox className="w-10 h-10" /></div>
                                                    <p className="text-sm text-gray-500 font-medium">Belum ada jurnal di periode ini</p>
                                                    <p className="text-xs text-gray-400 mt-1">
                                                        Konfirmasi data pending di atas, atau buat jurnal manual.
                                                    </p>
                                                </td>
                                            </tr>
                                        </tbody>
                                    ) : (
                                        visibleEntries.map((entry, index) => (
                                            <JournalEntryRow
                                                key={entry.id}
                                                entry={entry}
                                                index={index}
                                                isSelected={selectedEntryIds.has(entry.id)}
                                                isDraggingGroup={isDraggingGroup}
                                                accountCodeFilter={accountCodeFilter}
                                                forceOpen={expandAll}
                                                isBookmarked={bookmarkedId === entry.id}
                                                isFlashing={flashId === entry.id}
                                                onToggleBookmark={toggleBookmark}
                                                registerRef={(el) => registerEntryRef(entry.id, el)}
                                                onToggleSelect={toggleEntrySelected}
                                                onEdit={setEditEntry}
                                                onLog={setLogEntry}
                                                onDelete={handleDelete}
                                                onToggleChecked={toggleEntryChecked}
                                                onUpdated={handleUpdated}
                                                onToggleWarningState={handleToggleWarningState}
                                                setToast={setToast}
                                            />
                                        ))
                                    )}
                                    {provided.placeholder}
                                </table>
                            )}
                        </Droppable>
                    </DragDropContext>
                </div>
            </div>

            {!loading && visibleEntries.length < filtered.length && (
                <div className="flex justify-center">
                    <button
                        onClick={() => setDisplayLimit((prev) => prev + 100)}
                        className="h-9 px-5 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] transition-all duration-150 shadow-xs"
                    >
                        Tampilkan 100 Lagi ({filtered.length - visibleEntries.length} tersisa)
                    </button>
                </div>
            )}

            {/* ── Modals ── */}
            {showManual && (
                <EntryFormModal
                    period={period}
                    onClose={() => setShowManual(false)}
                    onSaved={() => { setShowManual(false); setToast("Jurnal manual dibuat"); load(false); }}
                />
            )}
            {editEntry && (
                <EntryFormModal
                    period={period}
                    entry={editEntry}
                    onClose={() => setEditEntry(null)}
                    onSaved={() => { setEditEntry(null); setToast("Jurnal diperbarui"); load(false); }}
                />
            )}
            {logEntry && <AuditLogModal entry={logEntry} onClose={() => setLogEntry(null)} />}
            {showBulkMoveModal && (
                <BulkMoveModal
                    count={selectedEntryIds.size}
                    targetDate={targetMoveDate}
                    setTargetDate={setTargetMoveDate}
                    onClose={() => setShowBulkMoveModal(false)}
                    onConfirm={handleBulkMove}
                    busy={bulkBusy}
                />
            )}
            {showSortSourceModal && (
                <SortBySourceModal
                    period={period}
                    onClose={() => setShowSortSourceModal(false)}
                    onConfirm={handleSortBySource}
                    busy={reorderingBusy}
                />
            )}
            {showSyncAllModal && (
                <SyncAllModal
                    entries={outOfSyncEntries}
                    busy={syncAllBusy}
                    onClose={() => setShowSyncAllModal(false)}
                    onSyncMany={handleSyncMany}
                />
            )}
            {/* NotifRecipientsModal dipindah ke AkuntansiTabs (Perubahan #8) */}

            <style jsx global>{`
                @keyframes toastIn {
                                      from { opacity: 0; transform: translate(-50%, -8px); }
                    to { opacity: 1; transform: translate(-50%, 0); }
                }
                .toast-in { animation: toastIn 0.25s ease-out backwards; }
                @media (prefers-reduced-motion: reduce) {
                    .toast-in { animation: none !important; }
                }
            `}</style>
        </div>
    );
}

// ─── Tombol + popover "Penanda Baca" (pojok kiri atas toolbar) ───────────────
// Klik ikon → popover kecil berisi detail entry yang ditandai + tombol "Lompat ke sini".
function BookmarkJumpButton({ entry, onJump }: { entry: JournalEntry | null; onJump: () => void }) {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (!open) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [open]);

    const badge = entry ? getSourceBadge(badgeKeyOf(entry)) : null;
    const companyBadge = entry?.source_type === "TRANSACTION" ? getCompanyBadge(entry.trx_meta?.company_name) : null;

    const handleJump = () => {
        setOpen(false);
        onJump();
    };

    return (
        <div ref={wrapperRef} className="relative inline-block">
            <button
                onClick={() => setOpen((v) => !v)}
                title="Penanda baca — klik untuk lihat & lompat"
                aria-label="Penanda baca"
                className={`w-8 h-8 rounded-lg shadow-xs active:scale-90 transition-all duration-150 flex items-center justify-center ${open ? "bg-amber-600 text-white" : "bg-amber-500 hover:bg-amber-600 text-white"}`}
            >
                <BookmarkCheck className="w-4 h-4" />
            </button>

            {open && (
                <div className="absolute left-0 top-full mt-1.5 z-[90] w-72 bg-white border border-amber-200 rounded-xl shadow-xl p-3.5 text-left">
                    <div className="flex items-center gap-1.5 pb-2.5 mb-2.5 border-b border-gray-100">
                        <Bookmark className="w-3.5 h-3.5 text-amber-600" />
                        <span className="text-[10.5px] font-bold text-amber-700 uppercase tracking-wider">Penanda Baca</span>
                    </div>

                    {!entry ? (
                        <p className="text-[11px] text-gray-400">
                            Entry yang ditandai tidak ditemukan (mungkin sudah dihapus atau pindah bulan).
                        </p>
                    ) : (
                        <>
                            <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                                {badge && (
                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${badge.color}`}>
                                        {badge.label}
                                    </span>
                                )}
                                {companyBadge && (
                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${companyBadge.color}`}>
                                        {companyBadge.label}
                                    </span>
                                )}
                            </div>

                            <p className="text-sm font-bold text-gray-900 leading-snug mb-0.5">{entry.keterangan}</p>
                            <p className="text-[11px] text-gray-400 font-mono mb-3">
                                {fmtTgl(entry.tanggal)}{fmtJam(entry.created_at) ? ` · Masuk ${fmtJam(entry.created_at)}` : ""}
                            </p>

                            <button
                                onClick={handleJump}
                                className="w-full h-9 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[13px] font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.97] transition-all duration-150 shadow-2xs"
                            >
                                <BookmarkCheck className="w-4 h-4" /> Lompat ke sini
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
// ─── Warning toggle — ikon warning + form alasan + riwayat (kolom Aksi) ───────
function WarningToggle({
    entry,
    onUpdated,
    onToggleWarningState,
    setToast,
}: {
    entry: JournalEntry;
    onUpdated: () => void;
    onToggleWarningState?: (entryId: string, hasWarning: boolean) => void;
    setToast: (msg: string) => void;
}) {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const [popPos, setPopPos] = useState<{ top: number; left: number } | null>(null);
    const [showPopover, setShowPopover] = useState(false);
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);

    const computePos = () => {
        const btn = btnRef.current;
        if (!btn) return;
        const rect = btn.getBoundingClientRect();
        const POPOVER_HEIGHT = 420;
        const spaceBelow = window.innerHeight - rect.bottom;
        const top = spaceBelow < POPOVER_HEIGHT ? Math.max(8, rect.top - POPOVER_HEIGHT - 6) : rect.bottom + 6;
        setPopPos({ top, left: Math.max(8, rect.right - 256) });
    };

    useEffect(() => {
        if (!showPopover) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
                setShowPopover(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [showPopover]);

    const activate = async () => {
        if (!reason.trim() || busy) return;
        setBusy(true);
        onToggleWarningState?.(entry.id, true);
        setShowPopover(false);
        try {
            const res = await fetch(`/api/akutansi/jurnal/${entry.id}/warning`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reason: reason.trim() }),
            });
            const json = await res.json();
            if (!json.success) {
                onToggleWarningState?.(entry.id, false);
                setToast(json.message ?? "Gagal mengaktifkan warning");
                return;
            }
            setReason("");
            onUpdated();
        } catch {
            onToggleWarningState?.(entry.id, false);
            setToast("Koneksi bermasalah");
        } finally {
            setBusy(false);
        }
    };

    const deactivate = async (e?: React.MouseEvent) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        if (busy) return;
        setBusy(true);
        onToggleWarningState?.(entry.id, false);
        setShowPopover(false);
        try {
            const res = await fetch(`/api/akutansi/jurnal/${entry.id}/warning`, { method: "DELETE" });
            const json = await res.json();
            if (!json.success) {
                onToggleWarningState?.(entry.id, true);
                setToast(json.message ?? "Gagal menonaktifkan warning");
                return;
            }
            onUpdated();
        } catch {
            onToggleWarningState?.(entry.id, true);
            setToast("Koneksi bermasalah");
        } finally {
            setBusy(false);
        }
    };

    if (entry.has_warning) {
        return (
            <div ref={wrapperRef} className="inline-block">
                <button
                    ref={btnRef}
                    onClick={() => { computePos(); setShowPopover((v) => !v); }}
                    disabled={busy}
                    title="Klik untuk hapus atau tandai ulang penanda"
                    className={`p-1.5 rounded-lg border active:scale-90 transition-all duration-150 ${showPopover ? "bg-red-100 text-red-700 border-red-300" : "text-red-600 bg-red-50 border-red-200 hover:bg-red-100"}`}
                >
                    <AlertTriangle className="w-4 h-4 text-red-600" />
                </button>
                {showPopover && popPos && (
                    <div
                        className="fixed z-[95] w-72 max-h-[80vh] overflow-y-auto bg-white border border-red-200 rounded-xl shadow-xl p-3 text-left"
                        style={{ top: popPos.top, left: popPos.left }}
                    >
                        <div className="flex justify-between items-center mb-2 pb-1.5 border-b border-gray-100">
                            <p className="text-[10.5px] font-bold text-red-700 uppercase tracking-wider flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" /> Ditandai Bermasalah
                            </p>
                            <button
                                onClick={deactivate}
                                disabled={busy}
                                className="text-[10px] bg-red-600 hover:bg-red-700 text-white px-2 py-1 rounded-md font-bold shadow-2xs active:scale-95 transition-all"
                            >
                                Hapus Penanda
                            </button>
                        </div>

                        <div className="mb-3">
                            <p className="text-[10px] font-bold text-slate-500 mb-1">Tandai Ulang / Tambah Catatan Baru:</p>
                            <textarea
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder="Alasan / catatan baru..."
                                rows={2}
                                className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-red-400/30 focus:border-red-400 transition resize-none"
                            />
                            {reason.trim() && (
                                <button
                                    onClick={activate}
                                    disabled={busy}
                                    className="w-full mt-1.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shadow-2xs"
                                >
                                    Simpan Catatan Baru
                                </button>
                            )}
                        </div>

                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Riwayat Penanda</p>
                        <div className="space-y-2 max-h-40 overflow-y-auto">
                            {!entry.warning_logs || entry.warning_logs.length === 0 ? (
                                <p className="text-[11px] text-gray-400">Belum ada riwayat.</p>
                            ) : (
                                [...entry.warning_logs].reverse().map((w) => (
                                    <div key={w.id} className="text-[11px] border-b border-gray-50 pb-1.5 last:border-0 last:pb-0">
                                        <p className={`font-bold ${w.action === "ACTIVATE" ? "text-red-700" : "text-gray-400"}`}>
                                            {w.action === "ACTIVATE" ? "Diaktifkan" : "Dinonaktifkan"} · {w.created_by_user?.name ?? "—"}
                                        </p>
                                        {w.reason && <p className="text-gray-600 mt-0.5">{w.reason}</p>}
                                        <p className="text-[9px] text-gray-300 mt-0.5">{fmtWaktu(w.created_at)}</p>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div ref={wrapperRef} className="inline-block opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
            <button
                ref={btnRef}
                onClick={() => { computePos(); setShowPopover((v) => !v); }}
                title="Beri tanda penanda"
                className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 active:scale-90 transition-all duration-150"
            >
                <AlertTriangle className="w-4 h-4" />
            </button>
            {showPopover && popPos && (
                <div
                    className="fixed z-[95] w-64 bg-white border border-red-200 rounded-xl shadow-xl p-3"
                    style={{ top: popPos.top, left: popPos.left }}
                >
                    <p className="text-[10px] font-bold text-red-700 uppercase tracking-wider mb-1.5">Alasan Penanda</p>
                    <textarea
                        autoFocus
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Tulis alasan penanda..."
                        rows={2}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-red-400/30 focus:border-red-400 transition resize-none"
                    />
                    <div className="flex gap-2 mt-2">
                        <button
                            onClick={() => { setShowPopover(false); setReason(""); }}
                            className="flex-1 h-7 text-[11px] font-semibold text-slate-400 hover:text-slate-600"
                        >
                            Batal
                        </button>
                        <button
                            onClick={activate}
                            disabled={busy || !reason.trim()}
                            className="flex-1 h-7 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold disabled:opacity-40 shadow-2xs"
                        >
                            Simpan
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
// ─── Sync history toggle — badge + popover riwayat sinkronisasi nominal (kolom Aksi) ───
function SyncHistoryToggle({
    entry,
    onUpdated,
    onSynced,
    setToast,
}: {
    entry: JournalEntry;
    onUpdated: () => void;
    onSynced?: (entryId: string) => void;
    setToast: (msg: string) => void;
}) {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const [popPos, setPopPos] = useState<{ top: number; left: number } | null>(null);
    const [showPopover, setShowPopover] = useState(false);
    const [logs, setLogs] = useState<any[]>([]);
    const [loadingLogs, setLoadingLogs] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [showDetailModal, setShowDetailModal] = useState(false);

    const computePos = () => {
        const btn = btnRef.current;
        if (!btn) return;
        const rect = btn.getBoundingClientRect();
        const POPOVER_HEIGHT = 380;
        const spaceBelow = window.innerHeight - rect.bottom;
        const top = spaceBelow < POPOVER_HEIGHT ? Math.max(8, rect.top - POPOVER_HEIGHT - 6) : rect.bottom + 6;
        setPopPos({ top, left: Math.max(8, rect.right - 320) });
    };

    useEffect(() => {
        if (!showPopover) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
                setShowPopover(false);
                setConfirming(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [showPopover]);

    const numAccountsChanged = entry.sync_preview
        ? computeLineDiff(entry.lines, entry.sync_preview.lines).filter((d) => d.changed).length
        : 0;
    const ketChanged = entry.sync_preview ? entry.keterangan !== entry.sync_preview.keterangan : false;
    const headerTitle =
        numAccountsChanged > 0 && ketChanged
            ? "Nominal & Keterangan Berubah"
            : numAccountsChanged > 0
                ? "Nominal Berubah"
                : "Keterangan Berubah";

    const loadLogs = useCallback(async () => {
        setLoadingLogs(true);
        try {
            const res = await fetch(`/api/akutansi/jurnal/${entry.id}/logs`);
            const json = await res.json();
            const all = json.success ? json.data ?? [] : [];
            setLogs(all.filter((l: any) => l.action === "SYNC" || l.action === "EDIT"));
        } catch {
            setLogs([]);
        } finally {
            setLoadingLogs(false);
        }
    }, [entry.id]);

    const openPopover = () => {
        computePos();
        const next = !showPopover;
        setShowPopover(next);
        if (next) loadLogs();
    };

    const doSync = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const res = await fetch(`/api/akutansi/jurnal/${entry.id}/sync`, { method: "POST" });
            const json = await res.json();
            if (!json.success) {
                setToast(json.message ?? "Gagal sinkronisasi");
                return;
            }
            setToast(
                numAccountsChanged > 0 && ketChanged
                    ? "Nominal & keterangan jurnal disinkronkan"
                    : numAccountsChanged > 0
                        ? "Nominal jurnal disinkronkan"
                        : "Keterangan jurnal disinkronkan"
            );
            setShowPopover(false);
            setConfirming(false);
            setShowDetailModal(false);
            onUpdated();
            onSynced?.(entry.id); // ✅ B: loncat + highlight ke entry ini (posisi tidak diubah)
        } catch {
            setToast("Koneksi bermasalah saat sinkronisasi");
        } finally {
            setBusy(false);
        }
    };

    if (!entry.sync_available) return null;

    return (
        <div ref={wrapperRef} className="inline-block">
            <button
                ref={btnRef}
                onClick={openPopover}
                title="Nominal/keterangan berubah di sumber — klik untuk lihat & sinkronkan"
                className={`p-1.5 rounded-lg border active:scale-90 transition-all duration-150 ${showPopover ? "bg-blue-100 text-blue-700 border-blue-300" : "text-blue-600 bg-blue-50 border-blue-200 hover:bg-blue-100"}`}
            >
                <RefreshCw className="w-4 h-4 text-blue-600" />
            </button>
            {showPopover && popPos && (
                <div
                    className="fixed z-[95] w-80 max-h-[80vh] overflow-y-auto bg-white border border-blue-200 rounded-xl shadow-xl p-3 text-left"
                    style={{ top: popPos.top, left: popPos.left }}
                >
                    <p className="text-[10.5px] font-bold text-blue-700 uppercase tracking-wider flex items-center gap-1 mb-2 pb-1.5 border-b border-gray-100">
                        <RefreshCw className="w-3.5 h-3.5" /> {headerTitle}
                    </p>

                    <p className="text-[11px] text-gray-500 mb-2">
                        {ketChanged && numAccountsChanged === 0
                            ? "Keterangan jurnal ini belum sama dengan data sumber (Transaksi/Cashflow/Service) terbaru."
                            : "Nominal dan/atau keterangan jurnal ini belum sama dengan data sumber (Transaksi/Cashflow/Service) terbaru."}
                    </p>

                    {entry.sync_preview && (
                        <div className="mb-3 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                            <div className="flex items-center justify-between mb-1.5">
                                <p className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Preview Perubahan</p>
                                <span className="text-[10px] font-bold text-blue-600 whitespace-nowrap">{numAccountsChanged} akun berubah</span>
                            </div>
                            {ketChanged && (
                                <div className="mb-2 bg-white p-2 rounded border border-slate-200/80 text-[10px]">
                                    <span className="text-gray-400 font-bold block text-[9px] uppercase tracking-wider mb-0.5">Perubahan Keterangan:</span>
                                    <p className="text-red-500 line-through leading-tight">{entry.keterangan}</p>
                                    <p className="text-emerald-600 font-bold leading-tight mt-1">→ {entry.sync_preview.keterangan}</p>
                                </div>
                            )}
                            <button
                                onClick={() => setShowDetailModal(true)}
                                className="w-full h-7 rounded-lg bg-white border border-blue-200 text-blue-700 text-[11px] font-bold hover:bg-blue-50 active:scale-95 transition-all"
                            >
                                Lihat Detail Lengkap →
                            </button>
                        </div>
                    )}

                    {!confirming ? (
                        <button
                            onClick={() => setConfirming(true)}
                            className="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shadow-2xs mb-3"
                        >
                            Sinkronkan Sekarang
                        </button>
                    ) : (
                        <div className="flex items-center gap-1.5 mb-3">
                            <button
                                onClick={doSync}
                                disabled={busy}
                                className="flex-1 h-8 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold disabled:opacity-40"
                            >
                                {busy ? "Menyinkronkan..." : "Ya, Sinkronkan"}
                            </button>
                            <button
                                onClick={() => setConfirming(false)}
                                disabled={busy}
                                className="h-8 px-3 text-[11px] font-semibold text-slate-400 hover:text-slate-600"
                            >
                                Batal
                            </button>
                        </div>
                    )}

                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Riwayat Sinkronisasi & Edit</p>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                        {loadingLogs ? (
                            <p className="text-[11px] text-gray-400">Memuat...</p>
                        ) : logs.length === 0 ? (
                            <p className="text-[11px] text-gray-400">Belum pernah disinkronkan atau diedit sebelumnya.</p>
                        ) : (
                            logs.map((l) => {
                                const isSync = l.action === "SYNC";
                                const diff = computeLineDiff(l.before_data?.lines ?? [], l.after_data?.lines ?? []).filter((d) => d.changed);
                                const keteranganChanged = (l.before_data?.keterangan ?? "") !== (l.after_data?.keterangan ?? "");
                                return (
                                    <div key={l.id} className="text-[11px] border-b border-gray-100 pb-2 last:border-0 last:pb-0">
                                        <div className="flex items-center justify-between gap-1 mb-0.5">
                                            <span className={`font-bold text-[10px] px-1.5 py-0.5 rounded border ${isSync ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>
                                                {isSync ? "Sinkronisasi" : "Edit Manual"}
                                            </span>
                                            <span className="text-[9px] text-gray-400 font-mono">{fmtWaktu(l.changed_at)}</span>
                                        </div>
                                        <p className="text-[10px] text-gray-500 mb-1">
                                            oleh <b className="text-gray-700">{l.changed_by_user?.name ?? "—"}</b>
                                        </p>
                                        {keteranganChanged && (
                                            <div className="text-[10px] mb-1 bg-white p-1.5 rounded border border-gray-200">
                                                <span className="text-gray-400 font-bold block text-[9px] uppercase tracking-wider mb-0.5">Keterangan:</span>
                                                <p className="text-red-500 line-through leading-tight">{l.before_data?.keterangan || "—"}</p>
                                                <p className="text-emerald-600 font-bold leading-tight mt-0.5">→ {l.after_data?.keterangan || "—"}</p>
                                            </div>
                                        )}
                                        {diff.map((d) => (
                                            <p key={`${d.account_code}-${d.side}`} className="text-gray-500 font-mono text-[10px]">
                                                {d.account_code} · {d.account_name}: {rp(d.before)} → <span className="text-emerald-600 font-bold">{rp(d.after)}</span>
                                            </p>
                                        ))}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
            {showDetailModal && entry.sync_preview && (
                <SyncPreviewModal
                    entry={entry}
                    busy={busy}
                    onClose={() => setShowDetailModal(false)}
                    onSync={doSync}
                />
            )}
        </div>
    );
}

function SyncPreviewModal({
    entry,
    busy,
    onClose,
    onSync,
}: {
    entry: JournalEntry;
    busy: boolean;
    onClose: () => void;
    onSync: () => void;
}) {
    const [confirming, setConfirming] = useState(false);

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    if (!entry.sync_preview) return null;

    const rows = computeSyncDiffRows(entry.lines, entry.sync_preview.lines);
    const changedRows = rows.filter((r) => r.status !== "same");
    const keteranganChanged = entry.keterangan !== entry.sync_preview.keterangan;

    const totalDebitBefore = sumLinesBySide(entry.lines, "DEBIT");
    const totalKreditBefore = sumLinesBySide(entry.lines, "KREDIT");
    const totalDebitAfter = sumLinesBySide(entry.sync_preview.lines, "DEBIT");
    const totalKreditAfter = sumLinesBySide(entry.sync_preview.lines, "KREDIT");

    const badge = getSourceBadge(badgeKeyOf(entry));

    return (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-xs" onClick={onClose} />
            <div className="relative bg-white w-full max-w-2xl rounded-2xl shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
                <div className="h-1 bg-gradient-to-r from-blue-500 to-blue-700 shrink-0" />
                <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between shrink-0">
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${badge.color}`}>{badge.label}</span>
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 inline-flex items-center gap-1">
                                <RefreshCw className="w-2.5 h-2.5" /> Preview Sinkronisasi
                            </span>
                        </div>
                        <h3 className="font-bold text-gray-900 text-sm truncate">{entry.keterangan}</h3>
                        <p className="text-[11px] text-gray-400">{fmtTgl(entry.tanggal)}{entry.ref ? ` · Ref: ${entry.ref}` : ""}</p>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-full text-gray-400 hover:bg-gray-100 active:scale-90 transition-all duration-150 flex items-center justify-center shrink-0">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="overflow-y-auto flex-1 p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border border-gray-200 p-3">
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">Total Debit</p>
                            <p className="text-xs text-gray-400 line-through">{rp(totalDebitBefore)}</p>
                            <p className="text-base font-black text-gray-900 font-mono">{rp(totalDebitAfter)}</p>
                            {totalDebitAfter !== totalDebitBefore && (
                                <p className={`text-[11px] font-bold mt-0.5 ${totalDebitAfter > totalDebitBefore ? "text-emerald-600" : "text-red-600"}`}>
                                    {totalDebitAfter > totalDebitBefore ? "+" : ""}{rp(totalDebitAfter - totalDebitBefore)}
                                </p>
                            )}
                        </div>
                        <div className="rounded-xl border border-gray-200 p-3">
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">Total Kredit</p>
                            <p className="text-xs text-gray-400 line-through">{rp(totalKreditBefore)}</p>
                            <p className="text-base font-black text-gray-900 font-mono">{rp(totalKreditAfter)}</p>
                            {totalKreditAfter !== totalKreditBefore && (
                                <p className={`text-[11px] font-bold mt-0.5 ${totalKreditAfter > totalKreditBefore ? "text-emerald-600" : "text-red-600"}`}>
                                    {totalKreditAfter > totalKreditBefore ? "+" : ""}{rp(totalKreditAfter - totalKreditBefore)}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${totalDebitAfter === totalKreditAfter ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-red-50 text-red-700 border-red-200"}`}>
                            {totalDebitAfter === totalKreditAfter ? "Balance Setelah Sync" : "Tidak Balance Setelah Sync"}
                        </span>
                        <span className="text-[11px] font-semibold text-gray-500">
                            {changedRows.length} dari {rows.length} baris akun berubah
                        </span>
                    </div>

                    {keteranganChanged && (
                        <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">Keterangan</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                                <div className="bg-red-50 border border-red-100 rounded-lg p-2.5">
                                    <p className="text-red-500 font-bold mb-0.5">Sebelum</p>
                                    <p className="text-gray-700">{entry.keterangan}</p>
                                </div>
                                <div className="bg-emerald-50 border border-emerald-100 rounded-lg p-2.5">
                                    <p className="text-emerald-600 font-bold mb-0.5">Sesudah</p>
                                    <p className="text-gray-700">{entry.sync_preview.keterangan}</p>
                                </div>
                            </div>
                        </div>
                    )}

                    <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">Rincian Per Akun</p>
                        <SyncDiffDetailTable rows={rows} />
                    </div>
                </div>

                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50 shrink-0">
                    <button onClick={onClose} disabled={busy} className="flex-1 h-10 bg-white border border-gray-300 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 active:scale-[0.97] transition-all duration-150 disabled:opacity-50">
                        Tutup
                    </button>
                    {!confirming ? (
                        <button onClick={() => setConfirming(true)} disabled={busy} className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold active:scale-[0.97] transition-all duration-150 disabled:opacity-40">
                            Sinkronkan Sekarang
                        </button>
                    ) : (
                        <button onClick={onSync} disabled={busy} className="flex-1 h-10 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-sm font-bold active:scale-[0.97] transition-all duration-150 disabled:opacity-40">
                            {busy ? "Menyinkronkan..." : "Ya, Konfirmasi Sinkronkan"}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
// ─── Modal "Sinkronisasi Jurnal" — semua entri out-of-sync dalam satu tampilan ───
// Menampilkan SEMUA entry yang sync_available=true sekaligus beserta preview
// before→after per akun (pakai ulang computeSyncDiffRows + SyncDiffDetailTable),
// plus checklist + tombol sinkronkan massal. Tidak mengubah data sumber — cuma
// menyamakan baris jurnal dengan draft terbaru, persis seperti sync per-entry.
function SyncAllModal({
    entries,
    busy,
    onClose,
    onSyncMany,
}: {
    entries: JournalEntry[];
    busy: boolean;
    onClose: () => void;
    onSyncMany: (ids: string[]) => void;
}) {
    const [selected, setSelected] = useState<Set<string>>(() => new Set(entries.map((e) => e.id)));
    const [expanded, setExpanded] = useState<Set<string>>(new Set());

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

    const toggleSelect = (id: string) =>
        setSelected((prev) => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
        });

    const toggleExpand = (id: string) =>
        setExpanded((prev) => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
        });

    const allSelected = entries.length > 0 && entries.every((e) => selected.has(e.id));
    // Hanya id yang MASIH ada di daftar (jaga-jaga daftar berubah saat modal terbuka).
    const selectedIds = useMemo(
        () => entries.filter((e) => selected.has(e.id)).map((e) => e.id),
        [entries, selected]
    );

    return (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-xs" onClick={onClose} />
            <div className="relative bg-white w-full max-w-3xl rounded-2xl shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
                <div className="h-1 bg-gradient-to-r from-blue-500 to-blue-700 shrink-0" />

                <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between shrink-0">
                    <div className="min-w-0">
                        <h3 className="font-bold text-gray-900 text-sm inline-flex items-center gap-1.5">
                            <RefreshCw className="w-4 h-4 text-blue-600" /> Sinkronisasi Jurnal
                        </h3>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                            {entries.length} entri nominal/keterangannya berbeda dari data sumber terbaru
                        </p>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-full text-gray-400 hover:bg-gray-100 active:scale-90 transition-all duration-150 flex items-center justify-center shrink-0">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="px-5 py-2.5 border-b border-gray-100 bg-gray-50 flex items-center justify-between shrink-0">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={(e) => setSelected(e.target.checked ? new Set(entries.map((x) => x.id)) : new Set())}
                            className="w-4 h-4 rounded border-gray-300 accent-blue-600"
                        />
                        Pilih semua
                    </label>
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => {
                                const allExpanded = entries.length > 0 && entries.every((e) => expanded.has(e.id));
                                setExpanded(allExpanded ? new Set() : new Set(entries.map((e) => e.id)));
                            }}
                            className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 inline-flex items-center gap-1 hover:bg-gray-200/60 px-2 py-1 rounded-lg active:scale-95 transition-all"
                        >
                            <ChevronsUpDown className="w-3.5 h-3.5" />
                            {entries.length > 0 && entries.every((e) => expanded.has(e.id)) ? "Tutup Semua" : "Buka Semua"}
                        </button>
                        <span className="text-[11px] font-bold text-blue-600">{selectedIds.length} dipilih</span>
                    </div>
                </div>

                <div className="overflow-y-auto flex-1 divide-y divide-gray-100">
                    {entries.length === 0 ? (
                        <div className="py-16 text-center">
                            <div className="flex justify-center mb-3 opacity-40"><Check className="w-10 h-10" /></div>
                            <p className="text-sm text-gray-500 font-medium">Semua jurnal sudah sinkron</p>
                        </div>
                    ) : (
                        entries.map((entry) => {
                            if (!entry.sync_preview) return null;
                            const rows = computeSyncDiffRows(entry.lines, entry.sync_preview.lines);
                            const changedCount = rows.filter((r) => r.status !== "same").length;
                            const ketChanged = entry.keterangan !== entry.sync_preview.keterangan;
                            const totalBefore = sumLinesBySide(entry.lines, "DEBIT");
                            const totalAfter = sumLinesBySide(entry.sync_preview.lines, "DEBIT");
                            const delta = totalAfter - totalBefore;
                            const badge = getSourceBadge(badgeKeyOf(entry));
                            const isOpen = expanded.has(entry.id);
                            const isSel = selected.has(entry.id);

                            return (
                                <div key={entry.id} className={isSel ? "bg-blue-50/30" : ""}>
                                    <div className="flex items-center gap-3 px-5 py-3">
                                        <input
                                            type="checkbox"
                                            checked={isSel}
                                            onChange={() => toggleSelect(entry.id)}
                                            className="w-4 h-4 rounded border-gray-300 accent-blue-600 shrink-0"
                                        />
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${badge.color}`}>{badge.label}</span>
                                                <span className="text-[10px] text-gray-400 font-mono">{fmtTgl(entry.tanggal)}</span>
                                            </div>
                                            <p className="text-xs font-semibold text-gray-800 truncate mt-0.5">{entry.keterangan}</p>
                                        </div>
                                        <div className="flex flex-col items-end shrink-0">
                                            <span className="text-[10px] font-bold text-blue-600 whitespace-nowrap">{changedCount} baris berubah</span>
                                            {delta !== 0 && (
                                                <span className={`text-[11px] font-mono font-bold ${delta > 0 ? "text-emerald-600" : "text-red-600"}`}>
                                                    {delta > 0 ? "+" : ""}{rp(delta)}
                                                </span>
                                            )}
                                        </div>
                                        <button
                                            onClick={() => toggleExpand(entry.id)}
                                            aria-expanded={isOpen}
                                            title={isOpen ? "Tutup detail" : "Lihat detail per akun"}
                                            className="p-1.5 rounded-lg text-gray-400 hover:text-slate-700 hover:bg-slate-100 active:scale-90 transition-all shrink-0"
                                        >
                                            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? "rotate-180 text-slate-700" : ""}`} />
                                        </button>
                                    </div>

                                    {isOpen && (
                                        <div className="px-5 pb-4 space-y-2">
                                            {ketChanged && (
                                                <div className="bg-white border border-slate-200 rounded-lg p-2 text-[10px]">
                                                    <span className="text-gray-400 font-bold block text-[9px] uppercase tracking-wider mb-0.5">Keterangan</span>
                                                    <p className="text-red-500 line-through leading-tight">{entry.keterangan}</p>
                                                    <p className="text-emerald-600 font-bold leading-tight mt-0.5">→ {entry.sync_preview.keterangan}</p>
                                                </div>
                                            )}
                                            <SyncDiffDetailTable rows={rows} />
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>

                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50 shrink-0">
                    <button onClick={onClose} disabled={busy} className="flex-1 h-10 bg-white border border-gray-300 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 active:scale-[0.97] transition-all duration-150 disabled:opacity-50">
                        Tutup
                    </button>
                    <button
                        onClick={() => onSyncMany(selectedIds)}
                        disabled={busy || selectedIds.length === 0}
                        className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold active:scale-[0.97] transition-all duration-150 disabled:opacity-40"
                    >
                        {busy ? "Menyinkronkan..." : `Sinkronkan Terpilih (${selectedIds.length})`}
                    </button>
                </div>
            </div>
        </div>
    );
}

function EntryFormModal({
    period,
    entry,
    onClose,
    onSaved,
}: {
    period: string;
    entry?: JournalEntry;
    onClose: () => void;
    onSaved: () => void;
}) {
    const isEdit = !!entry;
    const modalMissing =
        isEdit && entry!.source_type === "TRANSACTION" && entry!.trx_meta?.modal_missing === true;

    const [tanggal, setTanggal] = useState(() => {
        if (entry?.tanggal) return entry.tanggal;
        const today = jakartaDate(new Date().toISOString());
        return today.startsWith(period) ? today : `${period}-01`;
    });
    const [keterangan, setKeterangan] = useState(entry?.keterangan ?? "");
    const [ref, setRef] = useState(entry?.ref ?? "");
    const [template, setTemplate] = useState("CUSTOM");
    const [isClosing, setIsClosing] = useState<boolean>(entry?.is_closing === true); // ⬅️ tandai jurnal penutup; saat edit ambil nilai dari entry
    const [isAdjusting, setIsAdjusting] = useState<boolean>(entry?.is_adjusting === true); // ⬅️ BARU — tandai jurnal penyesuaian
    const [autoFilling, setAutoFilling] = useState(false); // ⬅️ BARU — proses tarik saldo jurnal penutup otomatis

    const [customTemplates, setCustomTemplates] = useState<CustomTemplate[]>([]);
    const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
    const [showSaveTemplateForm, setShowSaveTemplateForm] = useState(false);
    const [newTemplateName, setNewTemplateName] = useState("");
    const [savingTemplate, setSavingTemplate] = useState(false);

    const loadTemplates = useCallback(async () => {
        try {
            const res = await fetch("/api/akutansi/jurnal-templates");
            const json = await res.json();
            setCustomTemplates(json.success ? json.data ?? [] : []);
        } catch {
            setCustomTemplates([]);
        }
    }, []);
    useEffect(() => { loadTemplates(); }, [loadTemplates]);

    const [allAccounts, setAllAccounts] = useState<{ code: string; name: string; type: string }[]>(ACCOUNTS);
    useEffect(() => {
        fetch("/api/akutansi/accounts")
            .then((r) => r.json())
            // Hanya akun AKTIF yang bisa dipilih di jurnal manual. Akun arsip
            // (is_active=false) disembunyikan dari dropdown — tapi tetap muncul
            // di Buku Besar/Neraca/Filter Akun (histori utuh).
            .then((j) => { if (j.success) setAllAccounts((j.data ?? []).filter((a: any) => a.is_active !== false)); })
            .catch(() => { });
    }, []);

    const [lines, setLines] = useState<(DraftLine & { _id: string })[]>(() => {
        const baseLines = entry?.lines.map((l) => ({
            account_code: l.account_code,
            side: l.side,
            nominal: Number(l.nominal),
            keterangan: l.keterangan ?? "",
            _id: crypto.randomUUID(),
        })) ?? [
                { account_code: "110", side: "DEBIT", nominal: 0, keterangan: "", _id: crypto.randomUUID() },
                { account_code: "410", side: "KREDIT", nominal: 0, keterangan: "", _id: crypto.randomUUID() },
            ];

        if (!modalMissing) return baseLines;

        const { debitAccount, kreditAccount } = getModalAccountsForEntry(entry?.lines ?? []);
        return [
            ...baseLines,
            { account_code: debitAccount, side: "DEBIT", nominal: 0, keterangan: "Harga modal belum diinput", _id: crypto.randomUUID() },
            { account_code: kreditAccount, side: "KREDIT", nominal: 0, keterangan: "", _id: crypto.randomUUID() },
        ];
    });
    const [saving, setSaving] = useState(false);
    const [targetUserId, setTargetUserId] = useState(entry?.target_user_id ?? "");
    const [error, setError] = useState("");

    // ⬅️ BARU — Deteksi apakah ada baris dengan akun Kasbon (141) / Cicilan (142)
    const hasKasbonCicilan = useMemo(
        () => lines.some((l) => l.account_code === AKUN.KASBON || l.account_code === AKUN.CICILAN),
        [lines]
    );

    const applyTemplate = (key: string) => {
        setTemplate(key);
        setEditingTemplateId(null);
        const t = MANUAL_TEMPLATES.find((x) => x.key === key);
        if (!t || t.lines.length === 0) return;
        setLines(t.lines.map((l) => ({ ...l, nominal: 0, keterangan: "", _id: crypto.randomUUID() })));
    };

    const applyCustomTemplate = (t: CustomTemplate) => {
        setTemplate("CUSTOM");
        setEditingTemplateId(t.id);
        setLines(t.lines.map((l) => ({ ...l, _id: crypto.randomUUID() })));
    };

    const saveAsTemplate = async () => {
        if (!newTemplateName.trim()) return setError("Nama template wajib diisi");
        setSavingTemplate(true);
        setError("");
        try {
            const res = await fetch("/api/akutansi/jurnal-templates", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: newTemplateName.trim(), lines: lines.map(({ _id, ...rest }) => rest) }),
            });
            const json = await res.json();
            if (!json.success) { setError(json.message ?? "Gagal menyimpan template"); return; }
            setNewTemplateName("");
            setShowSaveTemplateForm(false);
            await loadTemplates();
        } catch {
            setError("Koneksi bermasalah saat menyimpan template");
        } finally {
            setSavingTemplate(false);
        }
    };

    const updateTemplate = async () => {
        if (!editingTemplateId) return;
        setSavingTemplate(true);
        setError("");
        try {
            const res = await fetch(`/api/akutansi/jurnal-templates/${editingTemplateId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ lines: lines.map(({ _id, ...rest }) => rest) }),
            });
            const json = await res.json();
            if (!json.success) { setError(json.message ?? "Gagal memperbarui template"); return; }
            await loadTemplates();
        } catch {
            setError("Koneksi bermasalah saat memperbarui template");
        } finally {
            setSavingTemplate(false);
        }
    };

    const deleteTemplate = async (t: CustomTemplate) => {
        if (!confirm(`Hapus template "${t.name}"?`)) return;
        try {
            const res = await fetch(`/api/akutansi/jurnal-templates/${t.id}`, { method: "DELETE" });
            const json = await res.json();
            if (!json.success) { setError(json.message ?? "Gagal menghapus template"); return; }
            if (editingTemplateId === t.id) setEditingTemplateId(null);
            await loadTemplates();
        } catch {
            setError("Koneksi bermasalah saat menghapus template");
        }
    };

    const patch = (i: number, p: Partial<DraftLine>) =>
        setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...p } : l)));

    const handleLineDragEnd = (result: DropResult) => {
        if (!result.destination) return;
        const from = result.source.index;
        const to = result.destination.index;
        if (from === to) return;
        setLines((prev) => {
            const next = [...prev];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved);
            return next;
        });
    };

    const debit = sumSide(lines, "DEBIT");
    const kredit = sumSide(lines, "KREDIT");
    const balanced = isBalanced(lines);

    // ⬅️ BARU — tarik saldo semua akun Pendapatan/Beban & rakit jurnal penutup otomatis.
    const autoFillClosing = async () => {
        if (autoFilling) return;
        if (lines.some((l) => Number(l.nominal) > 0) && !confirm("Ganti semua baris saat ini dengan jurnal penutup otomatis?")) return;
        setAutoFilling(true);
        setError("");
        try {
            const res = await fetch(`/api/akutansi/jurnal/closing-draft?period=${period}`);
            const json = await res.json();
            if (!json.success) { setError(json.message ?? "Gagal menghitung jurnal penutup"); return; }
            const d = json.data;
            const built: (DraftLine & { _id: string })[] = (d.nominal_lines ?? []).map((l: any) => ({
                account_code: l.account_code, side: l.side, nominal: l.nominal, keterangan: "", _id: crypto.randomUUID(),
            }));
            if (d.laba_line) {
                built.push({ account_code: d.laba_line.account_code, side: d.laba_line.side, nominal: d.laba_line.nominal, keterangan: "Laba bersih periode", _id: crypto.randomUUID() });
            }
            if (built.length < 2) { setError("Tidak ada saldo Pendapatan/Beban untuk ditutup di periode ini."); return; }
            setLines(built);
            setTanggal(d.tanggal);
            setIsClosing(true);
            if (!keterangan.trim()) setKeterangan(d.keterangan);
            if (!d.laba_account_found) setError("Akun Laba belum ketemu — isi akun di baris terakhir (Laba) sebelum simpan.");
        } catch {
            setError("Koneksi bermasalah saat menghitung jurnal penutup");
        } finally {
            setAutoFilling(false);
        }
    };

    const submit = async () => {
        setError("");
        if (!keterangan.trim()) return setError("Keterangan wajib diisi");
        if (!balanced) return setError("Total debit harus sama dengan total kredit");
        if (hasKasbonCicilan && !targetUserId) return setError("Pilih karyawan dulu untuk akun Kasbon/Cicilan");

        setSaving(true);
        try {
            const url = isEdit ? `/api/akutansi/jurnal/${entry!.id}` : "/api/akutansi/jurnal";
            const res = await fetch(url, {
                method: isEdit ? "PUT" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    tanggal,
                    keterangan: keterangan.trim(),
                    ref: ref.trim() || null,
                    source_category: isEdit ? undefined : template,
                    is_closing: isClosing,
                    is_adjusting: isAdjusting,
                    target_user_id: hasKasbonCicilan ? targetUserId || null : null, // ⬅️ BARU
                    lines: lines.map(({ _id, ...rest }) => rest),
                }),
            });
            const json = await res.json();
            if (!json.success) { setError(json.message ?? "Gagal menyimpan"); return; }
            onSaved();
        } catch {
            setError("Koneksi bermasalah");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden">
                <div className="h-1 bg-gradient-to-r from-[#0f0c29] to-[#1a1545] dark:from-indigo-600 dark:to-violet-600shrink-0" />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
                    <div>
                        <h3 className="font-bold text-gray-900 text-sm">{isEdit ? "Edit Jurnal" : "Jurnal Manual"}</h3>
                        {isEdit && (
                            <p className="text-[11px] text-gray-400 mt-0.5">
                                Perubahan di sini <b>tidak</b> mengubah data transaksi/service/cashflow asli.
                            </p>
                        )}
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-full text-gray-400 hover:bg-gray-100 active:scale-90 transition-all duration-150 flex items-center justify-center"><X className="w-4 h-4" /></button>
                </div>

                <div className="overflow-y-auto flex-1 p-5 space-y-4">
                    {!isEdit && (
                        <div>
                            <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Kategori / Template</label>
                            <div className="flex flex-wrap gap-1.5">
                                {MANUAL_TEMPLATES.map((t) => (
                                    <button
                                        key={t.key}
                                        onClick={() => applyTemplate(t.key)}
                                        className={`h-8 px-3 rounded-lg text-xs font-semibold border active:scale-[0.96] transition-all duration-150 ${template === t.key ? "bg-gradient-to-br from-[#0f0c29] to-[#1a1545] text-white border-transparent" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}
                                    >
                                        {t.label}
                                    </button>
                                ))}

                                {customTemplates.map((t) => (
                                    <div
                                        key={t.id}
                                        className={`group relative h-8 rounded-lg border active:scale-[0.96] transition-all duration-150 flex items-stretch overflow-hidden ${editingTemplateId === t.id ? "bg-gradient-to-br from-[#0f0c29] to-[#1a1545] border-transparent" : "bg-white border-gray-200 hover:bg-gray-50"}`}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => applyCustomTemplate(t)}
                                            title={t.created_by_user?.name ? `Dibuat oleh ${t.created_by_user.name}` : undefined}
                                            className={`px-3 text-xs font-semibold whitespace-nowrap ${editingTemplateId === t.id ? "text-white" : "text-gray-500"}`}
                                        >
                                            {t.name}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => deleteTemplate(t)}
                                            title="Hapus template"
                                            className={`px-1.5 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity ${editingTemplateId === t.id ? "text-white/70 hover:text-white" : "text-gray-300 hover:text-red-500"}`}
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </div>
                                ))}

                                <button
                                    type="button"
                                    onClick={() => setShowSaveTemplateForm((v) => !v)}
                                    title="Simpan baris saat ini sebagai template baru"
                                    className="h-8 w-8 rounded-lg border border-dashed border-gray-300 text-gray-400 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50 active:scale-[0.96] transition-all duration-150 flex items-center justify-center"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            {showSaveTemplateForm && (
                                <div className="mt-2 flex items-center gap-2">
                                    <input
                                        autoFocus
                                        value={newTemplateName}
                                        onChange={(e) => setNewTemplateName(e.target.value)}
                                        placeholder="Nama template baru (mis. Sewa Gudang Bulanan)"
                                        className="flex-1 h-9 border border-gray-200 rounded-lg px-3 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 transition"
                                    />
                                    <button
                                        type="button"
                                        onClick={saveAsTemplate}
                                        disabled={savingTemplate}
                                        className="h-9 px-3 rounded-lg bg-gradient-to-br from-[#0f0c29] to-[#1a1545] text-white text-xs font-bold hover:opacity-90 active:scale-95 transition-all duration-150 disabled:opacity-40 whitespace-nowrap"
                                    >
                                        {savingTemplate ? "Menyimpan..." : "Simpan Template"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setShowSaveTemplateForm(false); setNewTemplateName(""); }}
                                        className="h-9 px-2 text-xs font-semibold text-gray-400 hover:text-gray-600"
                                    >
                                        Batal
                                    </button>
                                </div>
                            )}

                            {editingTemplateId && (
                                <button
                                    type="button"
                                    onClick={updateTemplate}
                                    disabled={savingTemplate}
                                    className="mt-2 text-[11px] font-bold text-blue-600 hover:underline disabled:opacity-40"
                                >
                                    {savingTemplate ? "Memperbarui..." : "Update isi template ini dengan baris saat ini"}
                                </button>
                            )}
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Tanggal</label>
                            <input
                                type="date"
                                value={tanggal}
                                onChange={(e) => setTanggal(e.target.value)}
                                className="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 transition"
                            />
                        </div>
                        <div>
                            <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Ref (opsional)</label>
                            <input
                                value={ref}
                                onChange={(e) => setRef(e.target.value)}
                                placeholder="No. bukti"
                                className="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 transition"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-semibold text-gray-500 mb-1.5 block">Keterangan</label>
                        <input
                            value={keterangan}
                            onChange={(e) => setKeterangan(e.target.value)}
                            placeholder="Tipe laptop - SN - Nama customer"
                            className="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 transition"
                        />
                    </div>

                    {/* ⬅️ Jurnal Penutup — tampil saat buat baru DAN saat edit (biar flag bisa
                        dilihat & dikoreksi). Baris penutup di-exclude dari Laba Rugi periode
                        berjalan, jadi pendapatan/beban bulan ini tetap tampil utuh walau
                        akun-akunnya sudah di-nol-kan di Buku Besar. */}
                    <label className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50/60 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={isClosing}
                            onChange={(e) => {
                                setIsClosing(e.target.checked);
                                if (e.target.checked) setIsAdjusting(false); // mutually exclusive
                            }}
                            className="w-4 h-4 mt-0.5 rounded border-amber-300 accent-amber-600 shrink-0"
                        />
                        <span className="text-[11.5px] leading-snug">
                            <b className="text-amber-800">Tandai sebagai Jurnal Penutup</b>
                            <span className="block text-amber-700/80 mt-0.5">
                                Dipakai saat tutup buku (biasanya akhir tahun) untuk me-nol-kan akun
                                Pendapatan &amp; Beban ke akun Laba. Baris penutup tidak mengurangi Laba
                                Rugi periode berjalan.
                            </span>
                        </span>
                    </label>

                    {/* ⬅️ BARU — checkbox jurnal penyesuaian. Mutually exclusive dgn Jurnal Penutup
                        (satu entry nggak mungkin jadi dua-duanya). Beda perlakuan di Laba Rugi:
                        - is_closing = EXCLUDED dari L/R periode berjalan
                        - is_adjusting = TETAP ikut L/R (karena memang beban/pendapatan asli) */}
                    <label className="flex items-start gap-2.5 p-3 rounded-xl border border-violet-200 bg-violet-50/60 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={isAdjusting}
                            onChange={(e) => {
                                setIsAdjusting(e.target.checked);
                                if (e.target.checked) setIsClosing(false); // mutually exclusive
                            }}
                            className="w-4 h-4 mt-0.5 rounded border-violet-300 accent-violet-600 shrink-0"
                        />
                        <span className="text-[11.5px] leading-snug">
                            <b className="text-violet-800">Tandai sebagai Jurnal Penyesuaian</b>
                            <span className="block text-violet-700/80 mt-0.5">
                                Dipakai akhir periode untuk mencatat yang jalan karena waktu
                                (bukan karena transaksi) — contoh: sewa dibayar di muka yang dicicil
                                jadi beban, listrik terpakai yang belum dibayar, penyusutan aset.
                                <b> Tetap</b> dihitung di Laba Rugi periode berjalan.
                            </span>
                        </span>
                    </label>

                    {!isEdit && (
                        <button
                            type="button"
                            onClick={autoFillClosing}
                            disabled={autoFilling}
                            className="w-full h-10 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-xs font-bold hover:bg-amber-100 active:scale-[0.98] transition-all duration-150 disabled:opacity-40 inline-flex items-center justify-center gap-1.5"
                        >
                            {autoFilling ? "Menghitung saldo akun..." : "⚡ Isi Otomatis Jurnal Penutup (tarik saldo Pendapatan & Beban)"}
                        </button>
                    )}

                    <div>
                        <div className="flex items-center justify-between mb-1.5">
                            <label className="text-xs font-semibold text-gray-500">Baris Jurnal</label>
                            <button
                                onClick={() => setLines((p) => [...p, { account_code: "110", side: "DEBIT", nominal: 0, keterangan: "", _id: crypto.randomUUID() }])}
                                className="text-[11px] font-bold text-blue-600 hover:underline"
                            >
                                + Tambah baris
                            </button>
                        </div>

                        <DragDropContext onDragEnd={handleLineDragEnd}>
                            <Droppable droppableId="jurnal-manual-lines">
                                {(dropProvided) => (
                                    <div className="space-y-2.5" ref={dropProvided.innerRef} {...dropProvided.droppableProps}>
                                        {lines.map((l, i) => (
                                            <Draggable key={l._id} draggableId={l._id} index={i}>
                                                {(dragProvided, dragSnapshot) => (
                                                    <div
                                                        ref={dragProvided.innerRef}
                                                        {...dragProvided.draggableProps}
                                                        className={`p-2.5 rounded-lg border space-y-1.5 transition-colors ${dragSnapshot.isDragging ? "border-blue-300 bg-white shadow-lg ring-2 ring-blue-200" : "border-gray-100 bg-gray-50/50"}`}
                                                    >
                                                        <div className="flex flex-wrap gap-2 items-center">
                                                            <div
                                                                {...dragProvided.dragHandleProps}
                                                                title="Tahan & geser untuk pindah urutan"
                                                                className="shrink-0 w-6 h-9 flex items-center justify-center rounded-lg text-gray-300 hover:text-gray-500 hover:bg-gray-100 cursor-grab active:cursor-grabbing transition-colors"
                                                            >
                                                                <GripVertical className="w-4 h-4" />
                                                            </div>
                                                            <select
                                                                value={l.side}
                                                                onChange={(e) => patch(i, { side: e.target.value as JournalSide })}
                                                                className={`h-9 w-20 sm:w-24 shrink-0 border rounded-lg px-2 text-xs font-bold ${l.side === "DEBIT" ? "border-blue-200 bg-blue-50 text-blue-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
                                                            >
                                                                <option value="DEBIT">Debit</option>
                                                                <option value="KREDIT">Kredit</option>
                                                            </select>

                                                            <select
                                                                value={l.account_code}
                                                                onChange={(e) => patch(i, { account_code: e.target.value })}
                                                                className="h-9 flex-1 min-w-[140px] border border-gray-200 rounded-lg px-2 text-xs bg-white"
                                                            >
                                                                {ACCOUNT_TYPE_ORDER.map((type) => (
                                                                    <optgroup key={type} label={ACCOUNT_TYPE_LABEL[type]}>
                                                                        {allAccounts.filter((a) => a.type === type).map((a) => (
                                                                            <option key={a.code} value={a.code}>
                                                                                {a.code} · {a.name}
                                                                            </option>
                                                                        ))}
                                                                    </optgroup>
                                                                ))}
                                                            </select>

                                                            <input
                                                                type="number"
                                                                min={0}
                                                                value={l.nominal || ""}
                                                                onChange={(e) => patch(i, { nominal: Math.max(0, Number(e.target.value)) })}
                                                                onWheel={(e) => e.currentTarget.blur()}
                                                                placeholder="0"
                                                                className="h-9 w-28 sm:w-36 shrink-0 border border-gray-200 rounded-lg px-2 text-xs font-mono text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />

                                                            <button
                                                                onClick={() => setLines((p) => p.filter((_, idx) => idx !== i))}
                                                                disabled={lines.length <= 2}
                                                                className="w-8 h-9 shrink-0 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 active:scale-90 transition-all duration-150 disabled:opacity-30 flex items-center justify-center"
                                                            >
                                                                <X className="w-4 h-4" />
                                                            </button>
                                                        </div>

                                                        <input
                                                            value={l.keterangan ?? ""}
                                                            onChange={(e) => patch(i, { keterangan: e.target.value })}
                                                            placeholder="Keterangan khusus baris ini (opsional)"
                                                            className="w-full h-8 border border-gray-200 rounded-lg px-2 text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition placeholder:text-gray-300"
                                                        />
                                                    </div>
                                                )}
                                            </Draggable>
                                        ))}
                                        {dropProvided.placeholder}
                                    </div>
                                )}
                            </Droppable>
                        </DragDropContext>
                    </div>

                    {/* ⬅️ BARU — Dropdown karyawan untuk akun Kasbon (141) / Cicilan (142) */}
                    {hasKasbonCicilan && (
                        <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/60">
                            <TargetUserSelect
                                value={targetUserId}
                                onChange={setTargetUserId}
                                selectClassName="w-full h-10 border border-gray-200 rounded-lg px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 transition"
                                label="Untuk Karyawan (Kasbon/Cicilan)"
                            />
                        </div>
                    )}

                    <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${balanced ? "bg-emerald-50 border-emerald-200" : "bg-red-50 border-red-200"}`}>
                        <span className={`text-xs font-bold inline-flex items-center gap-1 ${balanced ? "text-emerald-700" : "text-red-700"}`}>
                            {balanced ? <><Check className="w-3.5 h-3.5" /> Balance</> : <><X className="w-3.5 h-3.5" /> Tidak balance</>}
                        </span>
                        {!balanced && (
                            <span className="text-xs font-mono font-bold text-red-700 bg-red-100 px-2.5 py-0.5 rounded-full">
                                Selisih {rp(Math.abs(debit - kredit))}
                            </span>
                        )}
                        <span className="text-xs font-mono font-bold text-gray-700">
                            D {rp(debit)} &nbsp;·&nbsp; K {rp(kredit)}
                        </span>
                    </div>

                    {error && (
                        <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">{error}</div>
                    )}
                </div>

                <div className="px-5 py-4 border-t border-gray-100 flex gap-3 bg-gray-50 shrink-0">
                    <button onClick={onClose} className="flex-1 h-10 bg-white border border-gray-300 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-50 active:scale-[0.97] transition-all duration-150">
                        Batal
                    </button>
                    <button
                        onClick={submit}
                        disabled={saving || !balanced}
                        className="flex-1 h-10 bg-gradient-to-br from-[#0f0c29] to-[#1a1545] text-white rounded-xl text-sm font-bold hover:opacity-90 active:scale-[0.97] transition-all duration-150 disabled:opacity-40 disabled:active:scale-100"
                    >
                        {saving ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Simpan Jurnal"}
                    </button>
                </div>
            </div>
        </div>
    );
}
// ─── Audit Log Modal ──────────────────────────────────────────────────────────
function AuditLogModal({ entry, onClose }: { entry: JournalEntry; onClose: () => void }) {
    const [logs, setLogs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetch(`/api/akutansi/jurnal/${entry.id}/logs`)
            .then((r) => r.json())
            .then((j) => setLogs(j.success ? j.data ?? [] : []))
            .finally(() => setLoading(false));
    }, [entry.id]);

    const ACTION_LABEL: Record<string, string> = {
        CONFIRM: "Dikonfirmasi dari sistem",
        CREATE: "Dibuat manual",
        EDIT: "Diedit Manual",
        DELETE: "Dihapus",
        ACTIVATE: "Ditandai Bermasalah",
        DEACTIVATE: "Tanda Bermasalah Dicabut",
        SYNC: "Disinkronkan dari Sumber",
    };

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
            <div className="relative bg-white w-full max-w-3xl rounded-2xl shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
                <div className="h-1 bg-gradient-to-r from-[#0f0c29] to-[#1a1545] shrink-0" />
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
                    <div>
                        <h3 className="font-bold text-gray-900 text-sm">Riwayat Perubahan</h3>
                        <p className="text-[11px] text-gray-400 truncate max-w-[420px]">{entry.keterangan}</p>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-full text-gray-400 hover:bg-gray-100 active:scale-90 transition-all duration-150 flex items-center justify-center"><X className="w-4 h-4" /></button>
                </div>

                <div className="overflow-y-auto flex-1 p-5 space-y-2">
                    {loading ? (
                        <p className="text-xs text-gray-400">Memuat...</p>
                    ) : logs.length === 0 ? (
                        <p className="text-xs text-gray-400">Belum ada riwayat.</p>
                    ) : (
                        logs.map((l) => (
                            <div key={l.id} className="border border-gray-100 rounded-xl p-3 bg-gray-50">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-gray-800">{ACTION_LABEL[l.action] ?? l.action}</span>
                                    <span className="text-[10px] text-gray-400 font-mono">{fmtWaktu(l.changed_at)}</span>
                                </div>
                                <p className="text-[11px] text-gray-500 mt-1">
                                    oleh <b className="text-gray-700">{l.changed_by_user?.name ?? "—"}</b>
                                </p>
                                {l.action === "EDIT" && l.before_data && (
                                    <div className="mt-2 space-y-2">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                                            <div className="bg-white border border-red-100 rounded-lg p-2">
                                                <p className="text-red-500 font-bold mb-0.5">Sebelum</p>
                                                <p className="text-gray-600">{l.before_data.keterangan}</p>
                                                <p className="text-gray-400 mt-0.5">{fmtTgl(l.before_data.tanggal)}{l.before_data.ref ? ` · Ref: ${l.before_data.ref}` : ""}</p>
                                                <p className="font-mono text-gray-500 mt-0.5">{rp(Number(l.before_data.total ?? 0))}</p>
                                            </div>
                                            <div className="bg-white border border-emerald-100 rounded-lg p-2">
                                                <p className="text-emerald-600 font-bold mb-0.5">Sesudah</p>
                                                <p className="text-gray-600">{l.after_data?.keterangan}</p>
                                                <p className="text-gray-400 mt-0.5">{l.after_data?.tanggal ? fmtTgl(l.after_data.tanggal) : "—"}{l.after_data?.ref ? ` · Ref: ${l.after_data.ref}` : ""}</p>
                                                <p className="font-mono text-gray-500 mt-0.5">{rp(Number(l.after_data?.total ?? 0))}</p>
                                            </div>
                                        </div>
                                        <div>
                                            <p className="text-[10px] font-bold text-amber-700 mb-1">Rincian Per Akun (Sebelum → Sesudah):</p>
                                            <AuditLineDiffTable diff={computeLineDiff(l.before_data.lines ?? [], l.after_data?.lines ?? [])} />
                                        </div>
                                    </div>
                                )}
                                {l.action === "CREATE" && l.after_data && (
                                    <div className="mt-2">
                                        <p className="text-[10px] font-bold text-emerald-700 mb-1">Rincian Akun:</p>
                                        <AuditLineList lines={l.after_data.lines ?? []} tone="emerald" />
                                    </div>
                                )}
                                {l.action === "DELETE" && l.before_data && (
                                    <div className="mt-2">
                                        <p className="text-[10px] font-bold text-red-700 mb-1">Rincian Akun yang Dihapus:</p>
                                        <AuditLineList lines={l.before_data.lines ?? []} tone="red" />
                                    </div>
                                )}
                                {l.action === "CONFIRM" && (l.after_data?.lines?.length ?? 0) > 0 && (
                                    <div className="mt-2">
                                        <p className="text-[10px] font-bold text-blue-700 mb-1">Rincian Akun:</p>
                                        <AuditLineList lines={l.after_data.lines ?? []} tone="gray" />
                                    </div>
                                )}
                                {l.action === "SYNC" && l.before_data && (
                                    <div className="mt-2 space-y-1">
                                        {(l.before_data?.keterangan ?? "") !== (l.after_data?.keterangan ?? "") && (
                                            <div className="mb-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                                                <div className="bg-white border border-red-100 rounded-lg p-2">
                                                    <p className="text-red-500 font-bold mb-0.5">Keterangan Sebelum</p>
                                                    <p className="text-gray-600">{l.before_data?.keterangan}</p>
                                                </div>
                                                <div className="bg-white border border-emerald-100 rounded-lg p-2">
                                                    <p className="text-emerald-600 font-bold mb-0.5">Keterangan Sesudah</p>
                                                    <p className="text-gray-600">{l.after_data?.keterangan}</p>
                                                </div>
                                            </div>
                                        )}
                                        <p className="text-[10px] font-bold text-blue-600 mb-1">Rincian Per Akun (Sebelum → Sesudah):</p>
                                        <AuditLineDiffTable diff={computeLineDiff(l.before_data.lines ?? [], l.after_data?.lines ?? [])} />
                                    </div>
                                )}
                                {(l.action === "ACTIVATE" || l.action === "DEACTIVATE") && l.reason && (
                                    <div className="mt-2 bg-red-50 border border-red-200 rounded-lg p-2 text-[10px]">
                                        <p className="text-red-700 font-bold mb-0.5">Alasan:</p>
                                        <p className="text-red-600/80">{l.reason}</p>
                                    </div>
                                )}
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
}

// ─── Bulk Move Modal ─────────────────────────────────────────────────────────
function BulkMoveModal({
    count,
    targetDate,
    setTargetDate,
    onClose,
    onConfirm,
    busy,
}: {
    count: number;
    targetDate: string;
    setTargetDate: (d: string) => void;
    onClose: () => void;
    onConfirm: () => void;
    busy: boolean;
}) {
    return (
        <div className="fixed inset-0 z-[95] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                            <Calendar className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-900 leading-tight">Pindahkan Entry Jurnal</h3>
                            <p className="text-xs text-slate-500">{count} entry jurnal dipilih</p>
                        </div>
                    </div>
                    <button onClick={onClose} disabled={busy} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="space-y-3">
                    <label className="block">
                        <span className="text-xs font-bold text-slate-700 block mb-1">Tanggal Tujuan</span>
                        <input
                            type="date"
                            value={targetDate}
                            onChange={(e) => setTargetDate(e.target.value)}
                            className="w-full h-10 border border-slate-200 rounded-xl px-3 text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition"
                        />
                    </label>
                    <p className="text-[11.5px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-100 leading-relaxed">
                        Entry jurnal yang dipilih akan dipindahkan ke tanggal ini. Jika tanggal tujuan berada di periode (bulan) lain, entry akan otomatis disesuaikan ke periode tersebut.
                    </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button type="button" onClick={onClose} disabled={busy} className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors">
                        Batal
                    </button>
                    <button type="button" onClick={onConfirm} disabled={busy || !targetDate} className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all disabled:opacity-40 flex items-center gap-1.5">
                        {busy ? "Memindahkan..." : `Pindahkan (${count} Jurnal)`}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─── Sort By Source Modal ───────────────────────────────────────────────────
interface SortBySourceModalProps {
    period: string;
    onClose: () => void;
    onConfirm: (scope: "all" | "today" | "custom", fromDate: string, toDate: string) => Promise<void>;
    busy: boolean;
}

function SortBySourceModal({ period, onClose, onConfirm, busy }: SortBySourceModalProps) {
    const today = jakartaDate(new Date().toISOString());
    const [scope, setScope] = useState<"all" | "today" | "custom">("all");
    const [fromDate, setFromDate] = useState(today);
    const [toDate, setToDate] = useState(today);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onConfirm(scope, fromDate, toDate);
    };

    return (
        <div className="fixed inset-0 z-[95] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                            <Sparkles className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-900 leading-tight">Rapikan Urutan Sumber</h3>
                            <p className="text-xs text-slate-500">Manual → Service → Transaksi → Cashflow</p>
                        </div>
                    </div>
                    <button onClick={onClose} disabled={busy} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3.5">
                    <div className="space-y-2">
                        <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${scope === "all" ? "bg-blue-50/60 border-blue-300 ring-1 ring-blue-300" : "bg-slate-50 border-slate-200 hover:bg-slate-100/70"}`}>
                            <input type="radio" name="sort_scope" checked={scope === "all"} onChange={() => setScope("all")} className="mt-0.5 accent-blue-600" />
                            <div>
                                <p className="text-xs font-bold text-slate-800">Semua Tanggal di Periode Ini</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">Rapikan seluruh tanggal pada periode yang sedang dibuka ({period})</p>
                            </div>
                        </label>

                        <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${scope === "today" ? "bg-blue-50/60 border-blue-300 ring-1 ring-blue-300" : "bg-slate-50 border-slate-200 hover:bg-slate-100/70"}`}>
                            <input type="radio" name="sort_scope" checked={scope === "today"} onChange={() => setScope("today")} className="mt-0.5 accent-blue-600" />
                            <div>
                                <p className="text-xs font-bold text-slate-800">Hari Ini Saja ({fmtTgl(today)})</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">Hanya susun ulang entry pada tanggal hari ini</p>
                            </div>
                        </label>

                        <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${scope === "custom" ? "bg-blue-50/60 border-blue-300 ring-1 ring-blue-300" : "bg-slate-50 border-slate-200 hover:bg-slate-100/70"}`}>
                            <input type="radio" name="sort_scope" checked={scope === "custom"} onChange={() => setScope("custom")} className="mt-0.5 accent-blue-600" />
                            <div className="flex-1">
                                <p className="text-xs font-bold text-slate-800">Pilih Rentang Tanggal</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">Tentukan rentang tanggal yang ingin dirapikan</p>
                            </div>
                        </label>
                    </div>

                    {scope === "custom" && (
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 animate-in fade-in duration-150">
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <span className="text-[11px] font-bold text-slate-700 block mb-1">Dari Tanggal</span>
                                    <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} max={toDate || undefined} className="w-full h-9 border border-slate-200 bg-white rounded-lg px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition" />
                                </div>
                                <div>
                                    <span className="text-[11px] font-bold text-slate-700 block mb-1">Sampai Tanggal</span>
                                    <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} min={fromDate || undefined} className="w-full h-9 border border-slate-200 bg-white rounded-lg px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition" />
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        <button type="button" onClick={onClose} disabled={busy} className="h-9 px-4 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors">
                            Batal
                        </button>
                        <button type="submit" disabled={busy || (scope === "custom" && (!fromDate || !toDate))} className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs active:scale-95 transition-all duration-150 disabled:opacity-40">
                            <Sparkles className="w-3.5 h-3.5" />
                            {busy ? "Merapikan..." : "Rapikan Sekarang"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

interface JournalEntryRowProps {
    entry: JournalEntry;
    index: number;
    isSelected: boolean;
    isDraggingGroup: boolean;
    accountCodeFilter: Set<string>;
    forceOpen?: boolean;
    isBookmarked: boolean;
    isFlashing: boolean;
    onToggleBookmark: (entryId: string) => void;
    registerRef: (el: HTMLElement | null) => void;
    onToggleSelect: (id: string) => void;
    onEdit: (entry: JournalEntry) => void;
    onLog: (entry: JournalEntry) => void;
    onDelete: (entry: JournalEntry) => void;
    onToggleChecked: (entry: JournalEntry, checked: boolean) => void;
    onUpdated: (showLoader?: boolean) => void;
    onSynced?: (entryId: string) => void;
    onToggleWarningState: (entryId: string, hasWarn: boolean) => void;
    setToast: (msg: string) => void;
}

function useJournalEntryDerived(entry: JournalEntry, accountCodeFilter: Set<string>) {
    const badge = getSourceBadge(badgeKeyOf(entry));
    const companyBadge = entry.source_type === "TRANSACTION" ? getCompanyBadge(entry.trx_meta?.company_name) : null;
    const branchBadge = getBranchBadge(entry.branch); // ⬅️ BARU
    const specParts = [entry.trx_meta?.cpu, entry.trx_meta?.ram, entry.trx_meta?.storage].filter(Boolean) as string[];
    const modalMissing = entry.source_type === "TRANSACTION" && entry.trx_meta?.modal_missing === true;
    const cashflowNama = (entry.source_type === "CASHFLOW" || entry.source_type === "MANUAL")
        ? entry.trx_meta?.nama ?? null
        : null; const isPengajuanDana = entry.source_type === "CASHFLOW" && entry.trx_meta?.source_type === "PENGAJUAN_DANA";

    const displayLines: JournalLine[] = useMemo(() => {
        if (!modalMissing) return entry.lines;
        const { debitAccount, kreditAccount } = getModalAccountsForEntry(entry.lines);
        return [
            ...entry.lines,
            { id: `${entry.id}-modal-debit-missing`, account_code: debitAccount, account_name: accountName(debitAccount), side: "DEBIT", nominal: 0, keterangan: "Harga modal belum diinput", line_order: 999 },
            { id: `${entry.id}-modal-kredit-missing`, account_code: kreditAccount, account_name: accountName(kreditAccount), side: "KREDIT", nominal: 0, keterangan: null, line_order: 1000 },
        ];
    }, [entry.lines, entry.id, modalMissing]);

    const linesToRender = useMemo(() => {
        if (accountCodeFilter.size === 0) return displayLines;
        return displayLines.filter((l) => accountCodeFilter.has(l.account_code));
    }, [displayLines, accountCodeFilter]);

    const validLinesForCheck = useMemo(
        () => entry.lines.filter((l) => !l.id.endsWith("-missing")),
        [entry.lines]
    );
    const isEntryChecked = useMemo(
        () => validLinesForCheck.length > 0 && validLinesForCheck.every((l) => l.checked),
        [validLinesForCheck]
    );

    const latestCheckedAt = useMemo(() => {
        const timestamps = validLinesForCheck.map((l) => l.checked_at).filter((t): t is string => Boolean(t));
        if (timestamps.length === 0) return null;
        return timestamps.reduce((max, t) => (t > max ? t : max));
    }, [validLinesForCheck]);

    const checkedByName = useMemo(() => {
        const withUser = validLinesForCheck.find((l) => l.checked && l.checked_by_user?.name);
        return withUser?.checked_by_user?.name ?? null;
    }, [validLinesForCheck]);

    const entryJam = useMemo(() => fmtJam(entry.created_at), [entry.created_at]);

    return {
        badge, companyBadge, branchBadge, specParts, modalMissing, cashflowNama, isPengajuanDana,
        displayLines, linesToRender, validLinesForCheck, isEntryChecked, latestCheckedAt,
        checkedByName, entryJam,
    };
}
// ─── Menu aksi (⋮) untuk baris jurnal ────────────────────────────────────────
function RowActionsMenu({
    entry, isBookmarked, isEntryChecked,
    onToggleBookmark, onEdit, onLog, onToggleChecked, onDelete,
}: {
    entry: JournalEntry;
    isBookmarked: boolean;
    isEntryChecked: boolean;
    onToggleBookmark: (id: string) => void;
    onEdit: (e: JournalEntry) => void;
    onLog: (e: JournalEntry) => void;
    onToggleChecked: (e: JournalEntry, checked: boolean) => void;
    onDelete: (e: JournalEntry) => void;
}) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", onDown);
        return () => document.removeEventListener("mousedown", onDown);
    }, [open]);

    const toggle = () => {
        const r = btnRef.current?.getBoundingClientRect();
        if (r) {
            const MENU_H = 230;
            const below = window.innerHeight - r.bottom;
            const top = below < MENU_H ? Math.max(8, r.top - MENU_H - 6) : r.bottom + 6;
            setPos({ top, left: Math.max(8, r.right - 196) });
        }
        setOpen((v) => !v);
    };
    const run = (fn: () => void) => () => { setOpen(false); fn(); };

    return (
        <div ref={wrapRef} className="inline-block">
            <button
                ref={btnRef}
                onClick={toggle}
                title="Aksi lain"
                className={`p-1.5 rounded-lg active:scale-90 transition-all duration-150 ${open ? "bg-slate-200 text-slate-700" : "text-gray-400 hover:text-slate-700 hover:bg-slate-100"}`}
            >
                <MoreVertical className="w-4 h-4" />
            </button>
            {open && pos && (
                <div className="fixed z-[90] w-48 bg-white border border-gray-200 rounded-xl shadow-xl py-1 text-left" style={{ top: pos.top, left: pos.left }}>
                    <button onClick={run(() => onToggleChecked(entry, !isEntryChecked))} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-gray-700 hover:bg-gray-50">
                        <Check className={`w-4 h-4 ${isEntryChecked ? "text-emerald-600" : "text-gray-400"}`} />
                        {isEntryChecked ? "Batalkan tanda dicek" : "Tandai sudah dicek"}
                    </button>
                    <button onClick={run(() => onToggleBookmark(entry.id))} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-gray-700 hover:bg-gray-50">
                        {isBookmarked ? <BookmarkCheck className="w-4 h-4 text-amber-600" /> : <Bookmark className="w-4 h-4 text-gray-400" />}
                        {isBookmarked ? "Hapus penanda baca" : "Tandai penanda baca"}
                    </button>
                    <button onClick={run(() => onEdit(entry))} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-gray-700 hover:bg-gray-50">
                        <Pencil className="w-4 h-4 text-gray-400" /> Edit jurnal
                    </button>
                    <button onClick={run(() => onLog(entry))} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-gray-700 hover:bg-gray-50">
                        <Clock className="w-4 h-4 text-gray-400" /> Riwayat perubahan
                    </button>
                    <div className="h-px bg-gray-100 my-1" />
                    <button onClick={run(() => onDelete(entry))} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-red-600 hover:bg-red-50">
                        <Undo2 className="w-4 h-4" /> Batalkan posting
                    </button>
                </div>
            )}
        </div>
    );
}

const JournalEntryRow = React.memo(function JournalEntryRow({
    entry,
    index,
    isSelected,
    isDraggingGroup,
    accountCodeFilter,
    forceOpen,
    isBookmarked,
    isFlashing,
    onToggleBookmark,
    registerRef,
    onToggleSelect,
    onEdit,
    onLog,
    onDelete,
    onToggleChecked,
    onUpdated,
    onSynced,
    onToggleWarningState,
    setToast,
}: JournalEntryRowProps) {
    const {
        badge, companyBadge, branchBadge, specParts, modalMissing, cashflowNama, isPengajuanDana,
        linesToRender, isEntryChecked, latestCheckedAt, checkedByName, entryJam,
    } = useJournalEntryDerived(entry, accountCodeFilter);

    const [expanded, setExpanded] = useState(false);
    const open = expanded || accountCodeFilter.size > 0 || !!forceOpen;

    const totalDebit = sumSide(entry.lines, "DEBIT");
    const totalKredit = sumSide(entry.lines, "KREDIT");
    const seimbang = totalDebit === totalKredit;
    const hasTerkait = isPengajuanDana || !!cashflowNama || !!companyBadge || entry.is_edited || modalMissing;

    return (
        <Draggable draggableId={entry.id} index={index}>
            {(provided, snapshot) => (
                <tbody
                    ref={(el) => { provided.innerRef(el); registerRef(el); }}
                    {...provided.draggableProps}
                    className={`group ${snapshot.isDragging
                        ? "bg-white shadow-lg z-50 relative ring-2 ring-blue-400"
                        : isDraggingGroup && isSelected
                            ? "opacity-50 ring-2 ring-blue-200"
                            : isFlashing
                                ? "ring-2 ring-amber-400 bg-amber-50/40"
                                : isBookmarked
                                    ? "bg-amber-50/40"
                                    : ""
                        }`}
                    style={provided.draggableProps.style}
                >
                    {/* ── Baris ringkas ── */}
                    <tr
                        className={`border-t-2 border-gray-200 hover:bg-blue-50/30 transition ${isSelected ? "bg-blue-50/50" : ""}`}
                    >
                        {/* checkbox + grip */}
                        <td className={`px-3 py-3 align-top relative ${isBookmarked ? "before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1 before:bg-amber-500" : ""}`}>
                            <div className="flex items-center gap-1">
                                <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => onToggleSelect(entry.id)}
                                    className="w-5 h-5 rounded border-gray-300 accent-[#1a1545] shrink-0 cursor-pointer"
                                    title="Pilih entry ini"
                                />
                                <div
                                    {...provided.dragHandleProps}
                                    className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 opacity-0 group-hover:opacity-100 transition-opacity"
                                    title="Tahan & geser untuk ubah urutan"
                                >
                                    <GripVertical className="w-3.5 h-3.5" />
                                </div>
                            </div>
                        </td>

                        {/* Tanggal */}
                        <td className="px-2 py-3 align-top">
                            <div className="text-[12px] font-bold text-gray-800 whitespace-nowrap">{fmtTgl(entry.tanggal)}</div>
                            {entryJam && <div className="text-[10px] text-gray-400 font-mono">{entryJam}</div>}
                        </td>

                        {/* Sumber */}
                        <td className="px-2 py-3 align-top">
                            <div className="flex flex-col items-start gap-1">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${badge.color}`}>
                                    {badge.label}
                                </span>
                                {branchBadge && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${branchBadge.color}`}>{branchBadge.label}</span>}
                            </div>
                        </td>

                        {/* Keterangan + kode GJ inline */}
                        <td className="px-2 py-3 align-top">
                            <div className="text-sm text-gray-900 leading-snug">
                                {(entry.journal_no || entry.ref) && (
                                    <span className="text-[11px] font-mono text-gray-400 mr-2">{entry.journal_no ?? entry.ref}</span>
                                )}
                                <span className="font-bold">{entry.keterangan}</span>
                            </div>
                            {specParts.length > 0 && <div className="text-[10px] text-gray-400 mt-0.5">{specParts.join(" · ")}</div>}
                        </td>

                        {/* Nominal */}
                        <td className="px-2 py-3 text-right align-top">
                            <span className="text-[13px] font-bold text-gray-900 font-mono tabular-nums whitespace-nowrap">{rp(entry.total)}</span>
                        </td>

                        {/* Status */}
                        <td className="px-2 py-3 align-top">
                            <div className="flex flex-col items-start gap-1">
                                <span className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Approved
                                </span>
                                {entry.has_warning && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-600 inline-flex items-center gap-1"><AlertTriangle className="w-2.5 h-2.5 text-red-600" />Penanda</span>}
                                {entry.sync_available && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 inline-flex items-center gap-1"><RefreshCw className="w-2.5 h-2.5 text-blue-600" />Nominal Berubah</span>}
                                {entry.is_adjusting && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-violet-200 bg-violet-50 text-violet-700 inline-flex items-center gap-1"><Sparkles className="w-2.5 h-2.5 text-violet-600" />Penyesuaian</span>}
                                {entry.is_closing && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-700 inline-flex items-center gap-1">Tutup Buku</span>}
                                {isEntryChecked && <span className="text-[9px] font-semibold text-emerald-600 inline-flex items-center gap-1"><Check className="w-2.5 h-2.5" />dicek</span>}
                            </div>
                        </td>

                        {/* Aksi: ⋮ + expand */}
                        <td className="px-2 py-3 align-top">
                            <div className="flex items-center justify-end gap-0.5">
                                <RowActionsMenu
                                    entry={entry}
                                    isBookmarked={isBookmarked}
                                    isEntryChecked={isEntryChecked}
                                    onToggleBookmark={onToggleBookmark}
                                    onEdit={onEdit}
                                    onLog={onLog}
                                    onToggleChecked={onToggleChecked}
                                    onDelete={onDelete}
                                />
                                <button
                                    onClick={() => setExpanded((v) => !v)}
                                    aria-expanded={open}
                                    title={open ? "Tutup detail" : "Lihat detail akun"}
                                    className="p-1.5 rounded-lg text-gray-400 hover:text-slate-700 hover:bg-slate-100 active:scale-90 transition-all duration-150"
                                >
                                    <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${open ? "rotate-180 text-slate-700" : ""}`} />
                                </button>
                            </div>
                        </td>
                    </tr>

                    {/* ── Panel detail ── */}
                    {open && (
                        <tr className={isSelected ? "bg-blue-50/40" : "bg-slate-50/50"}>
                            <td colSpan={7} className="px-4 pb-4 pt-0">
                                <div className="flex items-center justify-between gap-3 flex-wrap mb-2.5">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        {hasTerkait && <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mr-1">Terkait</span>}
                                        {isPengajuanDana && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full border bg-teal-50 text-teal-700 border-teal-200">Pengajuan Dana</span>}
                                        {cashflowNama && (
                                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full border bg-slate-50 text-slate-600 border-slate-200 inline-flex items-center gap-1">
                                                <span className="w-3.5 h-3.5 rounded-full bg-[#1a1545] text-white text-[7px] font-black flex items-center justify-center">{cashflowNama.charAt(0)}</span>{cashflowNama}
                                            </span>
                                        )}
                                        {companyBadge && <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${companyBadge.color}`}>{companyBadge.label}</span>}
                                        {entry.is_edited && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-orange-600 border border-orange-200">diedit · {entry.updated_by_user?.name ?? "—"}</span>}
                                        {modalMissing && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-700 inline-flex items-center gap-1"><AlertTriangle className="w-2.5 h-2.5 text-amber-600" />Modal Rp0</span>}
                                    </div>
                                    <span className="text-[11px] text-gray-400 font-mono">Input {fmtTgl(entry.tanggal)}{entryJam ? ` · ${entryJam}` : ""}</span>
                                </div>

                                <div className="rounded-lg border border-gray-200 overflow-hidden bg-white">
                                    <table className="w-full border-collapse">
                                        <thead>
                                            <tr className="bg-gray-50 border-b border-gray-100">
                                                <th className="px-3 py-1.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wider w-[70px]">Kode</th>
                                                <th className="px-3 py-1.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wider">Nama Akun</th>
                                                <th className="px-3 py-1.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wider">Keterangan</th>
                                                <th className="px-3 py-1.5 text-right text-[9px] font-bold text-gray-400 uppercase tracking-wider w-[120px]">Debit</th>
                                                <th className="px-3 py-1.5 text-right text-[9px] font-bold text-gray-400 uppercase tracking-wider w-[120px]">Kredit</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {linesToRender.map((line) => {
                                                const isKredit = line.side === "KREDIT";
                                                return (
                                                    <tr key={line.id} className="border-b border-gray-50 last:border-0">
                                                        <td className="px-3 py-1.5 align-top">
                                                            <span className={`text-[10px] font-mono font-bold rounded px-1 py-0.5 ${accountCodeFilter.has(line.account_code) ? "bg-blue-50 text-blue-700" : "text-gray-400"}`}>{line.account_code}</span>
                                                        </td>
                                                        <td className="px-3 py-1.5 align-top">
                                                            <span className={`text-[11px] font-medium ${isKredit ? "pl-6 text-emerald-800" : "text-blue-800"}`}>{line.account_name}</span>
                                                        </td>
                                                        <td className="px-3 py-1.5 align-top text-[10px] text-gray-500">{line.keterangan || "—"}</td>
                                                        <td className="px-3 py-1.5 text-right align-top text-[11px] font-mono font-bold text-gray-900 tabular-nums">{!isKredit ? rp(line.nominal) : ""}</td>
                                                        <td className="px-3 py-1.5 text-right align-top text-[11px] font-mono font-bold text-gray-900 tabular-nums">{isKredit ? rp(line.nominal) : ""}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                        <tfoot>
                                            <tr className="bg-gray-50 border-t border-gray-200">
                                                <td className="px-3 py-1.5" />
                                                <td className="px-3 py-1.5 text-[11px] font-bold text-gray-600">Total</td>
                                                <td className="px-3 py-1.5" />
                                                <td className="px-3 py-1.5 text-right text-[11px] font-mono font-black text-gray-900 tabular-nums">{rp(totalDebit)}</td>
                                                <td className="px-3 py-1.5 text-right text-[11px] font-mono font-black text-gray-900 tabular-nums">{rp(totalKredit)}</td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>

                                <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                                    <button onClick={() => onEdit(entry)} className="h-8 px-3 rounded-lg border border-gray-200 bg-white text-gray-600 text-[12px] font-semibold hover:bg-gray-50 active:scale-95 transition inline-flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5" />Edit</button>
                                    <button onClick={() => onDelete(entry)} className="h-8 px-3 rounded-lg border border-gray-200 bg-white text-gray-600 text-[12px] font-semibold hover:bg-red-50 hover:text-red-600 hover:border-red-200 active:scale-95 transition inline-flex items-center gap-1.5"><Undo2 className="w-3.5 h-3.5" />Batalkan posting</button>
                                    <SyncHistoryToggle entry={entry} onUpdated={() => onUpdated(false)} onSynced={onSynced} setToast={setToast} />
                                    <WarningToggle entry={entry} onUpdated={() => onUpdated(false)} onToggleWarningState={onToggleWarningState} setToast={setToast} />
                                    {seimbang ? (
                                        <span className="text-[11px] font-bold text-emerald-600 inline-flex items-center gap-1 ml-auto"><Check className="w-3.5 h-3.5" />Debit = Kredit, seimbang</span>
                                    ) : (
                                        <span className="text-[11px] font-bold text-red-600 inline-flex items-center gap-1 ml-auto"><AlertTriangle className="w-3.5 h-3.5" />Tidak seimbang</span>
                                    )}
                                </div>
                                {isEntryChecked && (
                                    <p className="text-[10px] text-emerald-600 font-semibold mt-1.5 inline-flex items-center gap-1"><Check className="w-2.5 h-2.5" />Dicek {checkedByName ?? "—"} · {fmtWaktu(latestCheckedAt ?? undefined)}</p>
                                )}
                            </td>
                        </tr>
                    )}
                </tbody>
            )}
        </Draggable>
    );
});

// ─── Menu aksi (⋮) untuk baris DRAFT ─────────────────────────────────────────
function DraftActionsMenu({ busy, onPost }: { busy: boolean; onPost: () => void }) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener("mousedown", onDown);
        return () => document.removeEventListener("mousedown", onDown);
    }, [open]);
    const toggle = () => {
        const r = btnRef.current?.getBoundingClientRect();
        if (r) { const below = window.innerHeight - r.bottom; const top = below < 120 ? Math.max(8, r.top - 120) : r.bottom + 6; setPos({ top, left: Math.max(8, r.right - 180) }); }
        setOpen((v) => !v);
    };
    return (
        <div ref={wrapRef} className="inline-block">
            <button ref={btnRef} onClick={toggle} title="Aksi" className={`p-1.5 rounded-lg active:scale-90 transition-all duration-150 ${open ? "bg-slate-200 text-slate-700" : "text-gray-400 hover:text-slate-700 hover:bg-slate-100"}`}>
                <MoreVertical className="w-4 h-4" />
            </button>
            {open && pos && (
                <div className="fixed z-[90] w-44 bg-white border border-gray-200 rounded-xl shadow-xl py-1 text-left" style={{ top: pos.top, left: pos.left }}>
                    <button onClick={() => { setOpen(false); onPost(); }} disabled={busy} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40">
                        <Check className="w-4 h-4" /> Posting jurnal
                    </button>
                </div>
            )}
        </div>
    );
}

// ─── Baris DRAFT (data pending) untuk tabel desktop ──────────────────────────
function JournalDraftRow({
    draft, selected, busy, forceOpen, accountCodeFilter, onToggleSelect, onPost,
}: {
    draft: PendingDraft;
    selected: boolean;
    busy: boolean;
    forceOpen: boolean;
    accountCodeFilter: Set<string>;
    onToggleSelect: () => void;
    onPost: () => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const open = expanded || accountCodeFilter.size > 0 || forceOpen;
    const badge = getSourceBadge(draft.source_type);
    const branchBadge = getBranchBadge(draft.branch);
    const companyBadge = draft.source_type === "TRANSACTION" ? getCompanyBadge(draft.meta?.company_name) : null;
    const specParts = [draft.meta?.cpu, draft.meta?.ram, draft.meta?.storage].filter(Boolean) as string[];
    const isPengajuan = draft.meta?.source_type === "PENGAJUAN_DANA";
    const modalMissing = draft.source_type === "TRANSACTION" && draft.meta?.modal_missing === true;
    const lines = accountCodeFilter.size > 0 ? draft.lines.filter((l) => accountCodeFilter.has(l.account_code)) : draft.lines;
    const totalDebit = sumSide(draft.lines, "DEBIT");
    const totalKredit = sumSide(draft.lines, "KREDIT");

    return (
        <tbody className="bg-amber-50/20">
            <tr
                className={`border-t-2 border-amber-200/60 hover:bg-amber-50/40 transition ${selected ? "bg-amber-50/70" : ""}`}
            >
                <td className="px-3 py-3 align-top">
                    <input type="checkbox" checked={selected} onChange={onToggleSelect} className="w-5 h-5 rounded border-gray-300 accent-amber-600 shrink-0 cursor-pointer" title="Pilih draft ini untuk diposting" />
                </td>
                <td className="px-2 py-3 align-top">
                    <div className="text-[12px] font-bold text-gray-800 whitespace-nowrap">{fmtTgl(draft.tanggal)}</div>
                </td>
                <td className="px-2 py-3 align-top">
                    <div className="flex flex-col items-start gap-1">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${badge.color}`}>
                            {badge.label}
                        </span>
                        {branchBadge && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${branchBadge.color}`}>{branchBadge.label}</span>}
                    </div>
                </td>
                <td className="px-2 py-3 align-top">
                    <div className="text-sm font-bold text-gray-900 leading-snug">{draft.keterangan}</div>
                    {specParts.length > 0 && <div className="text-[10px] text-gray-400 mt-0.5">{specParts.join(" · ")}</div>}
                </td>
                <td className="px-2 py-3 text-right align-top">
                    <span className="text-[13px] font-bold text-gray-900 font-mono tabular-nums whitespace-nowrap">{rp(draft.total)}</span>
                </td>
                <td className="px-2 py-3 align-top">
                    <div className="flex flex-col items-start gap-1">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-700 inline-flex items-center">
                            Draft
                        </span>
                        {modalMissing && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-700 inline-flex items-center gap-1"><AlertTriangle className="w-2.5 h-2.5 text-amber-600" />Modal Rp0</span>}
                    </div>
                </td>
                <td className="px-2 py-3 align-top">
                    <div className="flex items-center justify-end gap-0.5">
                        <DraftActionsMenu busy={busy} onPost={onPost} />
                        <button onClick={() => setExpanded((v) => !v)} aria-expanded={open} title={open ? "Tutup detail" : "Lihat detail akun"} className="p-1.5 rounded-lg text-gray-400 hover:text-slate-700 hover:bg-slate-100 active:scale-90 transition-all duration-150">
                            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${open ? "rotate-180 text-slate-700" : ""}`} />
                        </button>
                    </div>
                </td>
            </tr>

            {open && (
                <tr className="bg-amber-50/30">
                    <td colSpan={7} className="px-4 pb-4 pt-0">
                        {(isPengajuan || companyBadge || modalMissing) && (
                            <div className="flex items-center gap-1.5 flex-wrap mb-2.5">
                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mr-1">Terkait</span>
                                {isPengajuan && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full border bg-teal-50 text-teal-700 border-teal-200">Pengajuan Dana</span>}
                                {companyBadge && <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${companyBadge.color}`}>{companyBadge.label}</span>}
                                {modalMissing && <span className="text-[9px] font-bold px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-700 inline-flex items-center gap-1"><AlertTriangle className="w-2.5 h-2.5 text-amber-600" />Modal Rp0</span>}
                            </div>
                        )}
                        <div className="rounded-lg border border-gray-200 overflow-hidden bg-white">
                            <table className="w-full border-collapse">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-100">
                                        <th className="px-3 py-1.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wider w-[70px]">Kode</th>
                                        <th className="px-3 py-1.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wider">Nama Akun</th>
                                        <th className="px-3 py-1.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wider">Keterangan</th>
                                        <th className="px-3 py-1.5 text-right text-[9px] font-bold text-gray-400 uppercase tracking-wider w-[120px]">Debit</th>
                                        <th className="px-3 py-1.5 text-right text-[9px] font-bold text-gray-400 uppercase tracking-wider w-[120px]">Kredit</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {lines.map((line, i) => {
                                        const isKredit = line.side === "KREDIT";
                                        return (
                                            <tr key={`${line.account_code}-${line.side}-${i}`} className="border-b border-gray-50 last:border-0">
                                                <td className="px-3 py-1.5 align-top"><span className={`text-[10px] font-mono font-bold rounded px-1 py-0.5 ${accountCodeFilter.has(line.account_code) ? "bg-blue-50 text-blue-700" : "text-gray-400"}`}>{line.account_code}</span></td>
                                                <td className="px-3 py-1.5 align-top"><span className={`text-[11px] font-medium ${isKredit ? "pl-6 text-emerald-800" : "text-blue-800"}`}>{accountName(line.account_code)}</span></td>
                                                <td className="px-3 py-1.5 align-top text-[10px] text-gray-500">{line.keterangan || "—"}</td>
                                                <td className="px-3 py-1.5 text-right align-top text-[11px] font-mono font-bold text-gray-900 tabular-nums">{!isKredit ? rp(line.nominal) : ""}</td>
                                                <td className="px-3 py-1.5 text-right align-top text-[11px] font-mono font-bold text-gray-900 tabular-nums">{isKredit ? rp(line.nominal) : ""}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-gray-50 border-t border-gray-200">
                                        <td className="px-3 py-1.5" />
                                        <td className="px-3 py-1.5 text-[11px] font-bold text-gray-600">Total</td>
                                        <td className="px-3 py-1.5" />
                                        <td className="px-3 py-1.5 text-right text-[11px] font-mono font-black text-gray-900 tabular-nums">{rp(totalDebit)}</td>
                                        <td className="px-3 py-1.5 text-right text-[11px] font-mono font-black text-gray-900 tabular-nums">{rp(totalKredit)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                        <div className="flex items-center gap-2 mt-2.5">
                            <button onClick={onPost} disabled={busy} className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[12px] font-bold inline-flex items-center gap-1.5 active:scale-95 transition disabled:opacity-40"><Check className="w-3.5 h-3.5" />{busy ? "Memposting..." : "Posting ke jurnal"}</button>
                            {totalDebit === totalKredit ? (
                                <span className="text-[11px] font-bold text-emerald-600 inline-flex items-center gap-1 ml-auto"><Check className="w-3.5 h-3.5" />Debit = Kredit, seimbang</span>
                            ) : (
                                <span className="text-[11px] font-bold text-red-600 inline-flex items-center gap-1 ml-auto"><AlertTriangle className="w-3.5 h-3.5" />Tidak seimbang</span>
                            )}
                        </div>
                    </td>
                </tr>
            )}
        </tbody>
    );
}

// ─── Kartu entry jurnal untuk layout mobile ──────────────────────────────────
const JournalEntryCardMobile = React.memo(function JournalEntryCardMobile({
    entry,
    isSelected,
    accountCodeFilter,
    forceOpen,
    isBookmarked,
    isFlashing,
    onToggleBookmark,
    registerRef,
    onToggleSelect,
    onEdit,
    onLog,
    onDelete,
    onToggleChecked,
    onUpdated,
    onToggleWarningState,
    setToast,
}: Omit<JournalEntryRowProps, "index" | "isDraggingGroup">) {
    const {
        badge, companyBadge, branchBadge, specParts, modalMissing, cashflowNama, isPengajuanDana,
        linesToRender, isEntryChecked, latestCheckedAt, checkedByName, entryJam,
    } = useJournalEntryDerived(entry, accountCodeFilter);

    return (
        <div
            ref={registerRef}
            className={`rounded-xl border p-3.5 transition-colors ${isFlashing
                ? "border-amber-400 bg-amber-50/60 ring-2 ring-amber-400"
                : isBookmarked
                    ? "border-amber-300 bg-amber-50/40"
                    : isSelected
                        ? "border-blue-300 bg-blue-50/50"
                        : "border-gray-200 bg-white"
                }`}
        >
            <div className="flex items-start gap-2.5 mb-2">
                <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelect(entry.id)}
                    className="w-5 h-5 mt-0.5 rounded border-gray-300 accent-[#1a1545] shrink-0 cursor-pointer"
                    title="Pilih entry ini"
                />
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-semibold text-gray-700">{fmtTgl(entry.tanggal)}</span>
                        {entryJam && (
                            <span className="text-[9px] text-gray-400 font-mono" title="Jam data ini masuk ke jurnal">Masuk {entryJam}</span>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5 mb-1 mt-1 flex-wrap">
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${badge.color}`}>{badge.label}</span>
                        {branchBadge && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${branchBadge.color}`}>{branchBadge.label}</span>
                        )}
                        {companyBadge && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${companyBadge.color}`}>{companyBadge.label}</span>
                        )}
                        {isPengajuanDana && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border bg-teal-50 text-teal-700 border-teal-200">Pengajuan Dana</span>
                        )}
                        {cashflowNama && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border bg-slate-50 text-slate-600 border-slate-200">{cashflowNama}</span>
                        )}
                        {entry.is_edited && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-50 text-orange-600 border border-orange-200">diedit · {entry.updated_by_user?.name ?? "—"}</span>
                        )}
                        {entry.has_warning && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-600 inline-flex items-center gap-1">
                                <AlertTriangle className="w-2.5 h-2.5 text-red-600" /> Penanda
                            </span>
                        )}
                        {entry.sync_available && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-600 inline-flex items-center gap-1" title="Nominal berbeda dari data sumber terbaru">
                                <RefreshCw className="w-2.5 h-2.5 text-blue-600" /> Nominal Berubah
                            </span>
                        )}
                        {entry.is_adjusting && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-violet-200 bg-violet-50 text-violet-700 inline-flex items-center gap-1" title="Jurnal penyesuaian akhir periode">
                                <Sparkles className="w-2.5 h-2.5 text-violet-600" /> Penyesuaian
                            </span>
                        )}
                        {entry.is_closing && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-700 inline-flex items-center gap-1" title="Jurnal penutup tutup buku">
                                Tutup Buku
                            </span>
                        )}
                        {modalMissing && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-700 inline-flex items-center gap-1" title="Harga modal belum diinput di transaksi ini">
                                <AlertTriangle className="w-2.5 h-2.5 text-amber-600" /> Modal Rp0
                            </span>
                        )}
                    </div>
                    <p className="text-sm font-bold text-gray-900 leading-snug break-words">{entry.keterangan}</p>
                    {specParts.length > 0 && (
                        <p className="text-[10px] text-gray-400 mt-0.5">{specParts.join(" · ")}</p>
                    )}
                    {entry.journal_no && (
                        <p className="text-[9px] text-slate-500 font-mono font-bold mt-0.5 break-all">{entry.journal_no}</p>
                    )}
                    {entry.ref && (
                        <p className="text-[9px] text-gray-300 font-mono mt-0.5 break-all">Ref: {entry.ref}</p>
                    )}
                    {isEntryChecked && (
                        <p className="text-[9px] text-emerald-600 font-semibold flex items-center gap-1 mt-1">
                            <Check className="w-2.5 h-2.5" />
                            Dicek {checkedByName ?? "—"} · {fmtJam(latestCheckedAt)}
                        </p>
                    )}
                </div>
            </div>

            <div className="rounded-lg border border-gray-100 divide-y divide-gray-100 overflow-hidden">
                {linesToRender.map((line) => {
                    const isKredit = line.side === "KREDIT";
                    return (
                        <div key={line.id} className="flex items-start justify-between gap-2 px-2.5 py-1.5 bg-gray-50/40">
                            <div className="min-w-0">
                                <div className={`text-[11px] font-medium ${isKredit ? "pl-4 text-emerald-800" : "text-blue-800"}`}>
                                    <span className={`text-[9px] font-mono font-bold rounded px-1 py-0.5 mr-1 ${accountCodeFilter.has(line.account_code) ? "bg-blue-50 text-blue-700" : "text-gray-400"}`}>
                                        {line.account_code}
                                    </span>
                                    {line.account_name}
                                </div>
                                {line.keterangan && (
                                    <div className={`text-[10px] italic text-gray-400 mt-0.5 ${isKredit ? "pl-4" : ""}`}>{line.keterangan}</div>
                                )}
                            </div>
                            <span className="text-[12px] font-bold text-gray-900 font-mono shrink-0">
                                {isKredit ? "K " : "D "}{rp(line.nominal)}
                            </span>
                        </div>
                    );
                })}
            </div>

            <div className="flex items-center justify-end gap-1 mt-2.5 pt-2.5 border-t border-gray-100">
                <button
                    onClick={() => onToggleBookmark(entry.id)}
                    title={isBookmarked ? "Hapus penanda baca" : "Tandai sebagai baris terakhir dibaca"}
                    className={`p-2 rounded-lg active:scale-90 transition-all duration-150 ${isBookmarked ? "text-amber-600 bg-amber-50 hover:bg-amber-100" : "text-gray-400 hover:text-amber-600 hover:bg-amber-50"}`}
                >
                    {isBookmarked ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                </button>
                <button onClick={() => onEdit(entry)} className="p-2 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-amber-50 active:scale-90 transition-all duration-150" title="Edit jurnal">
                    <Pencil className="w-4 h-4" />
                </button>
                <SyncHistoryToggle entry={entry} onUpdated={() => onUpdated(false)} setToast={setToast} />
                <button onClick={() => onLog(entry)} className="p-2 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 active:scale-90 transition-all duration-150" title="Riwayat perubahan">
                    <Clock className="w-4 h-4" />
                </button>
                <WarningToggle entry={entry} onUpdated={() => onUpdated(false)} onToggleWarningState={onToggleWarningState} setToast={setToast} />
                <button onClick={() => onDelete(entry)} className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 active:scale-90 transition-all duration-150" title="Hapus">
                    <Trash2 className="w-4 h-4" />
                </button>
                <button
                    onClick={() => onToggleChecked(entry, !isEntryChecked)}
                    title={isEntryChecked ? `Sudah dicek pada ${fmtWaktu(latestCheckedAt ?? undefined)} (Tap untuk batalkan)` : "Tandai sudah dicek"}
                    className={`w-8 h-8 rounded-md border flex items-center justify-center active:scale-90 transition-all duration-150 ${isEntryChecked ? "bg-green-600 border-green-600 text-white shadow-2xs" : "bg-white border-gray-300 text-gray-300"}`}
                >
                    <Check className="w-4 h-4 mx-auto" />
                </button>
            </div>
        </div>
    );
});
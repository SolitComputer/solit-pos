// app/dashboard/data-barang/QcPrintModal.tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Printer, Search, X, Check, CheckSquare, Square, Loader2 } from "lucide-react";
import type { ConditionChecks } from "@/lib/conditionChecks";

// Deteksi dark mode (html.dark) — modal ini aslinya dark-only, dibikin ikut tema
function useIsDark() {
    const [isDark, setIsDark] = useState(false);
    useEffect(() => {
        const el = document.documentElement;
        const update = () => setIsDark(el.classList.contains("dark"));
        update();
        const obs = new MutationObserver(update);
        obs.observe(el, { attributes: true, attributeFilter: ["class"] });
        return () => obs.disconnect();
    }, []);
    return isDark;
}

/* ────────────────────────────────────────────────────────────────────────
   KONFIGURASI SUMBER DATA
   Ambil data dari tab Team QC (unit qc_status = NEEDS_QC), BUKAN dari Siap Jual.
   Endpoint GET /api/laptops/qc = daftar yang sama persis dengan tab Team QC.
   Parser `mapToPrintUnit` sengaja longgar supaya tetap jalan walau nama field
   dari API agak beda (misal `sn` vs `serial_number`).
   ──────────────────────────────────────────────────────────────────────── */
const QC_DONE_ENDPOINT = "/api/laptops/qc";
// ⬅️ BARU: sumber kedua — Data Barang (semua laptop, per-folder → di-flatten jadi per-unit).
//    Aksesoris TIDAK ikut karena endpoint ini khusus laptop (/api/accessories terpisah).
const DATA_BARANG_ENDPOINT = "/api/laptops";

export interface QcPrintUnit {
    id: string;
    serial_number: string | null;
    grade: string | null;
    source: string | null;
    condition_note: string | null;
    purchase_price: number | null;
    sparepart_cost: number | null;
    selling_price: number | null;
    official_price: number | null;
    branch: string | null;
    category: string | null;
    condition_checks?: ConditionChecks | null;
    created_at?: string | null;
    qc_printed_at?: string | null; // ⬅️ penanda: hasil QC unit ini sudah dicetak
    qc_tested_by?: string | null;  // ⬅️ nama orang yang nyimpen tes kondisi
    laptop: {
        laptop_name: string | null;
        brand: string | null;
        cpu: string | null;
        ram: string | null;
        storage: string | null;
        gpu?: string | null;
        display?: string | null;
    };
}

// ─── Helpers kecil ──────────────────────────────────────────────────────
const num = (v: unknown): number | null => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
};
const str = (v: unknown): string | null => {
    if (v == null) return null;
    const s = String(v).trim();
    return s === "" ? null : s;
};
const esc = (v: unknown): string =>
    v == null ? "" : String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Mapper longgar: terima bentuk API apa pun, kembalikan QcPrintUnit yang rapi.
// ⚠️ Kalau nama field dari backend beda, cukup sesuaikan di sini (1 tempat).
function mapToPrintUnit(raw: Record<string, unknown>): QcPrintUnit {
    const lap = (raw.laptop ?? {}) as Record<string, unknown>;
    return {
        id: str(raw.id ?? raw.unit_id) ?? crypto.randomUUID(),
        serial_number: str(raw.serial_number ?? raw.sn),
        grade: str(raw.grade),
        source: str(raw.source ?? raw.sumber),
        condition_note: str(raw.condition_note ?? raw.catatan),
        purchase_price: num(raw.purchase_price),
        sparepart_cost: num(raw.sparepart_cost),
        selling_price: num(raw.selling_price),
        official_price: num(raw.official_price),
        branch: str(raw.branch),
        category: str(raw.category),
        condition_checks: (raw.condition_checks ?? null) as ConditionChecks | null,
        created_at: str(raw.created_at),
        qc_printed_at: str(raw.qc_printed_at), // ⬅️ dari kolom baru laptop_units
        qc_tested_by: str(raw.qc_tested_by),   // ⬅️ penyimpan tes kondisi → "DI-QC OLEH"
        laptop: {
            // ready-units ngasih field effective_* (hybrid unit/folder) — pakai itu dulu.
                       laptop_name: str(raw.effective_laptop_name ?? lap.laptop_name ?? raw.name ?? raw.laptop_name),
            brand: str(raw.effective_brand ?? lap.brand ?? raw.brand),
            cpu: str(raw.effective_cpu ?? lap.cpu ?? raw.cpu),
            ram: str(raw.effective_ram ?? lap.ram ?? raw.ram),
            storage: str(raw.effective_storage ?? lap.storage ?? raw.storage),
            gpu: str(lap.gpu ?? raw.gpu), // route nggak ngirim gpu — bakal kosong (lihat catatan)
            display: str(raw.effective_display ?? lap.display ?? raw.display),
        },
    };
}

// Urutkan by SN (numerik kalau angka, string kalau bukan, null ke bawah).
function compareBySn(a: QcPrintUnit, b: QcPrintUnit): number {
    const sa = a.serial_number ?? "";
    const sb = b.serial_number ?? "";
    if (sa === "" && sb === "") return 0;
    if (sa === "") return 1;
    if (sb === "") return -1;
    if (/^\d+$/.test(sa) && /^\d+$/.test(sb)) return Number(sa) - Number(sb);
    return sa.localeCompare(sb, undefined, { numeric: true });
}

const chunk = <T,>(arr: T[], size: number): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
};

// ═══ SUMBER KEDUA: DATA BARANG (laptop per-folder → flatten per-unit) ════════
// Status unit yang dianggap "keluar" dari stok fisik — disamakan dengan Data
// Barang supaya daftar Print QC = barang yang benar-benar masih ada.
const OUT_STATUSES = new Set([
    "SOLD", "TERJUAL", "KELUAR", "RETURNED", "RESERVED", "HELD", "PACKING", "PENDING",
]);

// Ambil array data dari bentuk response apa pun ({data:[]}, {units:[]}, atau array langsung).
function extractList(json: unknown): unknown[] {
    if (Array.isArray(json)) return json;
    if (json && typeof json === "object") {
        const o = json as Record<string, unknown>;
        if (Array.isArray(o.data)) return o.data;
        if (Array.isArray(o.units)) return o.units;
    }
    return [];
}

// Flatten response /api/laptops (array folder) → array unit mentah berbentuk
// SAMA dengan yang dipahami mapToPrintUnit. condition_checks & condition_note
// ada di LEVEL FOLDER (model), jadi diwariskan ke tiap unit.
function flattenDataBarang(folders: unknown[]): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    for (const f of folders) {
        const folder = f as Record<string, unknown>;
        const units = Array.isArray(folder.laptop_units) ? folder.laptop_units : [];
        for (const raw of units) {
            const u = raw as Record<string, unknown>;
            if (OUT_STATUSES.has(String(u.status ?? ""))) continue; // sudah keluar → skip
            out.push({
                id: u.id,
                serial_number: u.serial_number,
                grade: u.grade,
                source: u.source,
                condition_note: u.condition_note ?? folder.condition_note,
                purchase_price: u.purchase_price,
                sparepart_cost: u.sparepart_cost,
                selling_price: u.selling_price,
                official_price: u.official_price,
                branch: u.branch,
                category: folder.category_name ?? folder.category,
                condition_checks: u.condition_checks ?? folder.condition_checks, // ⬅️ FIX: hasil Tes Kondisi QC per-unit, fallback folder
                created_at: u.created_at,
                qc_printed_at: u.qc_printed_at ?? null,
                qc_tested_by: u.qc_tested_by ?? null, // ⬅️ FIX: "DI-QC OLEH" dari unit
                laptop: {
                    laptop_name: folder.laptop_name,
                    brand: folder.brand,
                    cpu: folder.cpu,
                    ram: folder.ram,
                    storage: folder.storage,
                    gpu: folder.gpu,
                    display: folder.display,
                },
            });
        }
    }
    return out;
}

// Gabung 2 sumber tanpa duplikat. Kunci = SN (case-insensitive) kalau ada, else
// id unit. `primary` menang saat SN sama — dipakai untuk memprioritaskan versi
// Team QC (yang punya hasil QC lengkap) di atas versi Data Barang.
function dedupeUnits(primary: QcPrintUnit[], secondary: QcPrintUnit[]): QcPrintUnit[] {
    const keyOf = (u: QcPrintUnit) => u.serial_number?.trim().toLowerCase() || `id:${u.id}`;
    const seen = new Set<string>();
    const merged: QcPrintUnit[] = [];
    for (const u of [...primary, ...secondary]) {
        const k = keyOf(u);
        if (seen.has(k)) continue;
        seen.add(k);
        merged.push(u);
    }
    return merged;
}

// ─── Pencocokan hasil Tes Kondisi (condition_checks) ────────────────────
// Longgar: kalau backend kirim condition_checks, nilai tes keisi otomatis;
// kalau nggak ada, sel dibiarkan kosong (siap dicentang manual).
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

// Baca status 1 item tes → true (Oke), false (Tidak Oke), null (belum diisi).
// Longgar: dukung boolean, string ("ok"/"oke"/"tidak oke"/"not_ok"/dll),
// atau object { status/ok/result: ..., note: ... } apa pun bentuknya dari backend.
function readStatus(raw: unknown): boolean | null {
    if (raw == null) return null;
    if (typeof raw === "boolean") return raw;
    if (typeof raw === "string") {
        const s = norm(raw); // "tidak oke" -> "TIDAKOKE", "not_ok" -> "NOTOK"
        if (!s) return null;
        if (["OK", "OKE", "YA", "YES", "PASS", "LULUS", "TRUE", "1", "BAIK", "NORMAL", "GOOD", "BAGUS"].includes(s)) return true;
        if (["NOTOK", "NOTOKE", "TIDAK", "TIDAKOKE", "NO", "FAIL", "GAGAL", "FALSE", "0", "X", "RUSAK", "MINUS", "JELEK"].includes(s)) return false;
        return null;
    }
    if (typeof raw === "object") {
        const o = raw as Record<string, unknown>;
        for (const key of ["status", "result", "value", "ok", "oke", "pass", "state", "kondisi", "cond", "hasil"]) {
            if (o[key] != null) {
                const r = readStatus(o[key]);
                if (r !== null) return r;
            }
        }
        for (const val of Object.values(o)) if (typeof val === "boolean") return val;
    }
    return null;
}

// Cari value item tes di condition_checks (nested-aware) berdasarkan label.
function findCheckRaw(node: unknown, base: string, depth = 0): unknown {
    if (!node || typeof node !== "object" || depth > 3) return undefined;
    const entries = Object.entries(node as Record<string, unknown>);
    for (const [k, v] of entries) {
        const nk = norm(k.replace(/TES|TEST/gi, ""));
        if (nk && (nk === base || nk.includes(base) || base.includes(nk))) return v;
    }
    for (const [, v] of entries) {
        if (v && typeof v === "object") {
            const found = findCheckRaw(v, base, depth + 1);
            if (found !== undefined) return found;
        }
    }
    return undefined;
}

// Baca note/catatan dari 1 item tes (bentuk { result, note } sesuai conditionChecks.ts).
// Longgar: dukung beberapa nama field biar aman kalau backend pakai istilah beda.
function readNote(raw: unknown): string {
    if (!raw || typeof raw !== "object") return "";
    const o = raw as Record<string, unknown>;
    for (const key of ["note", "catatan", "keterangan", "notes", "ket"]) {
        const v = o[key];
        if (typeof v === "string" && v.trim() !== "") return v.trim();
    }
    return "";
}

// Hasil cetak: ✓ (Oke) / ✗ (Tidak Oke) / kosong, PLUS note kalau diisi.
function tesMark(checks: unknown, label: string): string {
    const base = norm(label.replace(/TES/gi, "")); // "KEY TES" -> "KEY"
    if (!base) return "";
    const node = findCheckRaw(checks, base); // ⬅️ ambil sekali, dipakai status + note
    const status = readStatus(node);
    const note = readNote(node);             // ⬅️ BARU: note per item tes

    let mark = "";
    if (status === true) mark = '<span class="mk ok">✓</span>';
    else if (status === false) mark = '<span class="mk no">✗</span>';

    // Note tetap muncul walau status kosong (user cuma nulis catatan, belum pilih Oke/Tidak Oke).
    const noteHtml = note ? `<span class="note">${esc(note)}</span>` : "";
    return mark + noteHtml;
}

// ─── Satu lembar QC (1/8 A4, grid 2×4) — layout tabel sesuai foto referensi ──
function buildCellHtml(u: QcPrintUnit): string {
    const t = (label: string) => tesMark(u.condition_checks, label); // ✓ / ✗ / kosong 
    const v = (x: unknown) => esc(x == null || x === "" ? "" : String(x));

    return `
  <div class="sheet">
    <table class="qc">
      <colgroup><col style="width:27%"><col style="width:23%"><col style="width:27%"><col style="width:23%"></colgroup>
      <tbody>
        <tr><td class="lbl">TYPE LAPTOP</td><td class="val" colspan="3">${v(u.laptop.laptop_name)}</td></tr>
        <tr><td class="lbl">CPU</td><td class="val" colspan="3">${v(u.laptop.cpu)}</td></tr>
        <tr><td class="lbl">GPU</td><td class="val" colspan="3">${v(u.laptop.gpu)}</td></tr>
        <tr><td class="lbl">RAM</td><td class="val" colspan="3">${v(u.laptop.ram)}</td></tr>
        <tr><td class="lbl">SSD/HDD</td><td class="val" colspan="3">${v(u.laptop.storage)}</td></tr>

              <tr class="tsec"><td class="lbl">BH/WL</td><td class="val">${t("BH WL")}</td><td class="lbl">CAS TES</td><td class="val">${t("CAS")}</td></tr>
        <tr><td class="lbl">KEY TES</td><td class="val">${t("KEY")}</td><td class="lbl">TP TES</td><td class="val">${t("TP")}</td></tr>
        <tr><td class="lbl">LCD TES</td><td class="val">${t("LCD")}</td><td class="lbl">BODY TES</td><td class="val">${t("BODY")}</td></tr>
        <tr><td class="lbl">CAM TES</td><td class="val">${t("CAM")}</td><td class="lbl">SPEAKER TES</td><td class="val">${t("SPEAKER")}</td></tr>
        <tr><td class="lbl">MIC TES</td><td class="val">${t("MIC")}</td><td class="lbl">BLUETOOTH TES</td><td class="val">${t("BLUETOOTH")}</td></tr>
        <tr><td class="lbl">USB TES</td><td class="val">${t("USB")}</td><td class="lbl">HDMI TES</td><td class="val">${t("HDMI")}</td></tr>
        <tr><td class="lbl">FINGER TES</td><td class="val">${t("FINGER")}</td><td class="lbl">WIFI TES</td><td class="val">${t("WIFI")}</td></tr>

             <tr class="fsec"><td class="lbl minus">MINUS</td><td class="val" colspan="3">${v(u.condition_note)}</td></tr>
        <tr><td class="lbl">SN</td><td class="val">${v(u.serial_number)}</td><td class="lbl">DI-QC OLEH</td><td class="val">${v(u.qc_tested_by)}</td></tr>
      </tbody>
    </table>
  </div>`;
}

// Dokumen A4 penuh: tiap halaman grid 2×4 (8 lembar), sisa sel dibiarkan kosong.
function buildPrintDocument(units: QcPrintUnit[]): string {
    const pages = chunk(units, 6)
        .map((group) => {
            const cells = group.map((u) => `<div class="cell">${buildCellHtml(u)}</div>`).join("");
            const empties = Array.from({ length: 6 - group.length })
                .map(() => `<div class="cell"></div>`)
                .join("");
            return `<div class="page">${cells}${empties}</div>`;
        })
        .join("");

    return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><title>Print QC</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; background:#fff; font-family: Arial, Helvetica, sans-serif; color:#000; }
  .page { width: 297mm; height: 210mm; padding: 6mm 6mm 12mm 6mm; background:#fff; display: grid;
    grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr 1fr; gap: 20mm;
    overflow: hidden; page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .cell { padding: 1.5mm; background:#fff; overflow: hidden; min-width: 0; min-height: 0; }
  .sheet { width:100%; height:100%; background:#fff; }
  table.qc { width:100%; height:100%; border-collapse:collapse; table-layout:fixed; background:#fff; }
  table.qc td { border:0.3mm solid #000; padding:0.35mm 1.4mm; font-size:6.5pt; line-height:1.1; vertical-align:middle; overflow:hidden; background:#fff; }
  td.lbl { font-weight:800; font-size:6.3pt; letter-spacing:0.2px; background:#ededed; white-space:nowrap; }
  td.val { font-weight:600; word-break:break-word; background:#fff; }
  td.minus { color:#e00000; }
  /* Garis tebal pemisah antar blok: Spesifikasi | Tes Kondisi | Footer */
  tr.tsec td, tr.fsec td { border-top:0.7mm solid #000; }
  /* Sel hasil tes: ✓/✗ + note SEBARIS & di tengah → baris gak ketinggian, footer gak kepotong */
  table.qc td.val:has(.mk), table.qc td.val:has(.note) { text-align:center; }
  .mk { font-weight:900; font-size:7.5pt; line-height:1; }
  .mk.ok { color:#0a7a28; }
  .mk.no { color:#c00000; }
  .note { font-size:4.6pt; font-style:italic; color:#444; margin-left:0.6mm; }
  @media screen {
    html, body { background:#fff; }
    body { display:flex; flex-direction:column; align-items:center; gap:14px; padding:20px 24px 20px 160px; }
    .page { outline:1px solid #ddd; }
  }
</style></head>
<body>${pages}</body></html>`;
}
// Cetak via hidden iframe — aman dari konflik CSS & popup blocker.
function printViaIframe(html: string) {
    const iframe = document.createElement("iframe");
    Object.assign(iframe.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    const doc = win?.document;
    if (!win || !doc) { iframe.remove(); return; }
    doc.open(); doc.write(html); doc.close();
    win.onafterprint = () => setTimeout(() => iframe.remove(), 500);
    setTimeout(() => { win.focus(); win.print(); }, 350); // beri waktu paint dulu
}

// ─── Modal ──────────────────────────────────────────────────────────────
export default function QcPrintModal({ onClose }: { onClose: () => void }) {
    const [units, setUnits] = useState<QcPrintUnit[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [previewHtml, setPreviewHtml] = useState<string | null>(null); // ⬅️ preview sebelum print

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [onClose]);

     const fetchDone = useCallback(async () => {
        setLoading(true);
        try {
            // 2 sumber paralel. allSettled → kalau salah satu gagal, yang lain
            // tetap jalan (Team QC lama tidak ikut mati kalau Data Barang error).
            const [qcRes, barangRes] = await Promise.allSettled([
                fetch(QC_DONE_ENDPOINT),
                fetch(DATA_BARANG_ENDPOINT, { cache: "no-store" }),
            ]);

            // ── Sumber 1: Team QC (unit per-SN, qc_status = NEEDS_QC) ──
            let qcRaw: unknown[] = [];
            if (qcRes.status === "fulfilled" && qcRes.value.ok) {
                qcRaw = extractList(await qcRes.value.json());
            } else {
                toast.error("Gagal memuat daftar Team QC");
            }

            // ── Sumber 2: Data Barang (laptop per-folder → flatten per-unit) ──
            let barangRaw: unknown[] = [];
            if (barangRes.status === "fulfilled" && barangRes.value.ok) {
                barangRaw = flattenDataBarang(extractList(await barangRes.value.json()));
            } else {
                toast.error("Gagal memuat daftar Data Barang");
            }

            const qcUnits = qcRaw.map((r) => mapToPrintUnit(r as Record<string, unknown>));
            const barangUnits = barangRaw.map((r) => mapToPrintUnit(r as Record<string, unknown>));

            // Gabung tanpa duplikat (SN sama → ambil versi Team QC), lalu urut SN.
            const merged = dedupeUnits(qcUnits, barangUnits).sort(compareBySn);

            if (merged.length === 0) {
                toast("Kedua sumber kebaca, tapi tidak ada laptop — cek filter status di backend");
            }
            setUnits(merged);
        } catch (err) {
            console.error("[QcPrintModal] fetch gagal:", err);
            toast.error("Gagal memuat daftar laptop untuk Print QC");
            setUnits([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchDone(); }, [fetchDone]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return units;
        return units.filter(
            (u) =>
                u.serial_number?.toLowerCase().includes(q) ||
                u.laptop.laptop_name?.toLowerCase().includes(q) ||
                u.laptop.brand?.toLowerCase().includes(q)
        );
    }, [units, search]);

    const allFilteredSelected = filtered.length > 0 && filtered.every((u) => selected.has(u.id));

    const toggle = (id: string) =>
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });

    const toggleAllFiltered = () =>
        setSelected((prev) => {
            const next = new Set(prev);
            if (allFilteredSelected) filtered.forEach((u) => next.delete(u.id));
            else filtered.forEach((u) => next.add(u.id));
            return next;
        });

    // Buka PREVIEW dulu (bukan langsung print) — user bisa lihat & bandingin.
    const handleOpenPreview = () => {
        const chosen = units.filter((u) => selected.has(u.id)).sort(compareBySn);
        if (chosen.length === 0) { toast.error("Pilih minimal 1 laptop dulu"); return; }
        setPreviewHtml(buildPrintDocument(chosen));
    };
    // Print beneran dari dalam preview + tandai unitnya "sudah diprint" (best-effort).
    const handlePrintFromPreview = async () => {
        if (!previewHtml) return;
        const ids = Array.from(selected);
        printViaIframe(previewHtml); // cetak dulu, jangan nunggu network
        if (ids.length === 0) return;
        try {
            const res = await fetch("/api/laptops/qc/mark-printed", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ unit_ids: ids }),
            });
            if (res.ok) {
                const printedAt = new Date().toISOString();
                // update state lokal biar badge langsung nongol tanpa reload
                setUnits((prev) =>
                    prev.map((u) => (ids.includes(u.id) ? { ...u, qc_printed_at: printedAt } : u))
                );
                toast.success(`${ids.length} laptop ditandai sudah diprint`);
            }
        } catch {
            /* gagal nandai — cetak tetap jalan, nggak fatal */
        }
    };

    const selectedCount = selected.size;
    const pageCount = Math.ceil(selectedCount / 6);

    // ── Tema: modal ikut light/dark (cabang DARK = kelas asli → dark mode identik) ──
    const isDark = useIsDark();
    const panelBg = isDark ? "bg-[#0e1424]" : "bg-white";
    const panelBorder = isDark ? "border-white/10" : "border-gray-200";
    const tPrimary = isDark ? "text-white" : "text-gray-900";
    const iconBox = isDark ? "bg-indigo-500/15 border-indigo-400/30" : "bg-indigo-50 border-indigo-200";
    const iconTxt = isDark ? "text-indigo-300" : "text-indigo-600";
    const closeBtn = isDark ? "text-gray-400 hover:bg-white/10 hover:text-white" : "text-gray-400 hover:bg-gray-100 hover:text-gray-700";
    const banner = isDark ? "border-amber-500/30 bg-amber-500/10" : "border-amber-200 bg-amber-50";
    const bannerTxt = isDark ? "text-amber-200/90" : "text-amber-800";
    const inputCls = isDark ? "border-white/10 bg-white/5 text-gray-100 placeholder-gray-500" : "border-gray-200 bg-gray-50 text-gray-800 placeholder-gray-400";
    const selectAllTxt = isDark ? "text-indigo-300 hover:text-indigo-200" : "text-indigo-600 hover:text-indigo-700";
    const itemSel = isDark ? "border-indigo-400/50 bg-indigo-500/10" : "border-indigo-300 bg-indigo-50";
    const itemUnsel = isDark ? "border-white/5 bg-white/[0.03] hover:bg-white/[0.06]" : "border-gray-200 bg-gray-50 hover:bg-gray-100";
    const itemName = isDark ? "text-gray-100" : "text-gray-800";
    const badgeGreen = isDark ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" : "bg-emerald-50 text-emerald-700 border-emerald-200";
    const checkboxOff = isDark ? "border-gray-600" : "border-gray-300";
    const footerBorder = isDark ? "border-white/10" : "border-gray-200";
    const btnGhost = isDark ? "text-gray-300 bg-white/5 border-white/10 hover:bg-white/10" : "text-gray-600 bg-gray-100 border-gray-200 hover:bg-gray-200";
    const emptyIcon = isDark ? "text-gray-700" : "text-gray-300";
    const emptyHeading = isDark ? "text-gray-300" : "text-gray-700";

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fadeIn">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

            <div className={`relative w-full max-w-md max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border ${panelBorder} ${panelBg} shadow-2xl`}>
                {/* Header */}
                <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 flex-shrink-0">
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${iconBox} flex-shrink-0`}>
                            <Printer className={`w-5 h-5 ${iconTxt}`} />
                        </div>
                        <div>
                            <h2 className={`text-[15px] font-bold ${tPrimary} leading-tight`}>Print Hasil QC</h2>
                            <p className="text-xs text-gray-400 mt-0.5">Pilih laptop yang mau dicetak hasil QC-nya</p>
                        </div>
                    </div>
                    <button onClick={onClose} className={`w-8 h-8 flex items-center justify-center rounded-lg ${closeBtn} transition flex-shrink-0`}>
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Info banner (amber) */}
                <div className="px-5 flex-shrink-0">
                    <div className={`rounded-xl border ${banner} px-3.5 py-2.5`}>
                        <p className={`text-[11px] leading-relaxed ${bannerTxt}`}>
                            Centang satu atau beberapa laptop. Daftar <b>urut otomatis berdasarkan SN</b>.Hasil dicetak di kertas <b>A4 dibagi 6 bagian</b> (2×3), tiap kertas berjarak 2cm.</p>
                    </div>
                </div>

                {/* Search */}
                <div className="px-5 pt-3 flex-shrink-0">
                    <div className="relative">
                        <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            placeholder="Cari SN, nama, atau brand..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className={`w-full h-11 pl-10 pr-3 rounded-xl border text-sm ${inputCls} focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400/50`}
                        />
                    </div>
                </div>

                {/* Pilih semua + count */}
                <div className="px-5 pt-3 pb-2 flex items-center justify-between flex-shrink-0">
                    <button
                        onClick={toggleAllFiltered}
                        disabled={filtered.length === 0}
                        className={`flex items-center gap-1.5 text-xs font-semibold ${selectAllTxt} disabled:opacity-40 transition`}
                    >
                        {allFilteredSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                        {allFilteredSelected ? "Batalkan semua" : "Pilih semua"}
                    </button>
                    <span className="text-[11px] text-gray-500">{filtered.length} laptop di Team QC</span>
                </div>

                {/* List */}
                <div className="overflow-y-auto flex-1 px-5 pb-2 space-y-1.5">
                    {loading ? (
                        <div className="py-14 text-center">
                            <Loader2 className="w-7 h-7 text-indigo-400 animate-spin mx-auto" />
                            <p className="text-xs text-gray-500 mt-2">Memuat daftar...</p>
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="py-14 text-center">
                            <Printer className={`w-11 h-11 ${emptyIcon} mx-auto mb-2`} />
                            <p className={`text-sm font-semibold ${emptyHeading}`}>Belum ada laptop ber-hasil QC</p>
                            <p className="text-xs text-gray-500 mt-1">
                                {search ? "Coba hapus pencarian" : "Pastikan endpoint sumber data sudah benar"}
                            </p>
                        </div>
                    ) : (
                        filtered.map((u) => {
                            const on = selected.has(u.id);
                            return (
                                <button
                                    key={u.id}
                                    onClick={() => toggle(u.id)}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition ${on
                                            ? itemSel
                                            : itemUnsel
                                        }`}
                                >
                                    <div className="flex-1 min-w-0">
                                        <p className={`text-sm font-semibold ${itemName} truncate`}>
                                            {u.laptop.laptop_name || "Tanpa Nama"}
                                        </p>
                                        <p className="text-[11px] text-gray-500 mt-0.5">
                                            <span className="font-mono">{u.serial_number || "no-SN"}</span>
                                            {u.branch ? ` · ${u.branch}` : ""}
                                        </p>
                                        {u.qc_printed_at && (
                                            <span className={`inline-flex items-center gap-1 mt-1 text-[9px] font-bold px-1.5 py-0.5 rounded-md border ${badgeGreen}`}>
                                                ✓ Sudah diprint
                                            </span>
                                        )}
                                    </div>

                                    {u.grade && (
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${badgeGreen} flex-shrink-0`}>
                                            Grade {u.grade}
                                        </span>
                                    )}

                                    <span
                                        className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition ${on ? "bg-violet-600 border-violet-600" : checkboxOff
                                            }`}
                                    >
                                        {on && <Check className="w-3.5 h-3.5 text-white" />}
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>

                {/* Footer */}
                <div className={`px-5 py-4 border-t ${footerBorder} flex items-center gap-3 flex-shrink-0`}>
                    <div className="text-xs text-gray-400">
                        <b className={tPrimary}>{selectedCount}</b> dipilih
                        {selectedCount > 0 && <span className="text-gray-500"> · {pageCount} halaman A4</span>}
                    </div>
                    <div className="flex-1" />
                    <button
                        onClick={onClose}
                        className={`h-10 px-4 rounded-xl text-xs font-semibold border ${btnGhost} transition`}
                    >
                        Tutup
                    </button>
                    <button
                        onClick={handleOpenPreview}
                        disabled={selectedCount === 0}
                        className="h-10 px-5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 transition disabled:opacity-40 flex items-center gap-2"
                    >
                        <Printer className="w-4 h-4" /> Preview ({selectedCount})
                    </button>
                </div>
            </div>

            {/* ⬅️ PREVIEW — tampil sebelum print, bisa dibandingin lalu Print */}
            {previewHtml && (
                <div className="fixed inset-0 z-[70] flex flex-col bg-black/80">
                    <div className={`flex items-center justify-between gap-3 px-5 py-3 ${panelBg} border-b ${panelBorder} flex-shrink-0`}>
                        <div className={`flex items-center gap-2 ${tPrimary} min-w-0`}>
                            <Printer className="w-5 h-5 text-indigo-300 flex-shrink-0" />
                            <div className="min-w-0">
                                <p className="font-bold text-sm truncate">Preview Hasil QC — 6 per A4</p>
                                <p className="text-[11px] text-gray-400">{selectedCount} laptop · {pageCount} halaman A4</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                            <button
                                onClick={() => setPreviewHtml(null)}
                                className={`h-9 px-4 rounded-lg text-xs font-semibold border ${btnGhost} transition`}
                            >
                                Kembali
                            </button>
                            <button
                                onClick={handlePrintFromPreview}
                                className="h-9 px-5 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 transition flex items-center gap-2"
                            >
                                <Printer className="w-4 h-4" /> Print Sekarang
                            </button>
                        </div>
                    </div>
                    <iframe
                        title="Preview Hasil QC"
                        srcDoc={previewHtml}
                        className="flex-1 w-full border-0"
                    />
                </div>
            )}
        </div>
    );
}
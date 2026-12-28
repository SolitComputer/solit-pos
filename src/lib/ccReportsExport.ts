// src/lib/ccReportsExport.ts
//
// Export Excel — Laporan Kerja (Laporan Konten CC).
//
// Isi Excel mengikuti filter BRAND yang sedang aktif di halaman:
//   - "Semua"  → semua konten
//   - "SOLIT"  → hanya konten yang kolom `brands`-nya berisi SOLIT
//     (filternya SAMA dengan GET /api/cc-reports: .contains("brands", [brand]))
//
// Data diambil ulang dari /api/cc-reports per 100 baris (= MAX_LIMIT API) sampai
// habis, jadi yang terekspor SEMUA konten — bukan cuma 20 baris yang tampil.
//
// 2 sheet:
//   1. "Laporan Kerja"  → 1 baris = 1 konten (kolom sama dengan tabel web + kru)
//   2. "Detail Posting" → 1 baris = 1 posting (toko, platform, link, metrik)
//
// exceljs di-import dinamis (sama seperti inventoryExport.ts) supaya library
// besar ini tidak ikut ke bundle awal halaman.

import type ExcelJS from "exceljs";
import {
  type CCReport, type CCPosting, type CCBrand,
  CC_STATUS_META, BRAND_META, platformLabel, computeStatus,
} from "@/lib/ccReports";

const PAGE_SIZE = 100; // = MAX_LIMIT di src/app/api/cc-reports/route.ts
const MAX_PAGES = 200; // pengaman loop (maks 20.000 konten)

type ReportRow = CCReport;

export interface CCExportFilter {
  /** null / "" = Semua brand */
  brand: string | null;
  /** Opsional — kalau mau Excel ikut tab status juga (BELUM_SELESAI, SIAP_POSTING, dst) */
  status?: string | null;
  /** Opsional — kalau mau Excel ikut kotak pencarian judul */
  q?: string;
}

const C = {
  headerBg: "FF1F2937",
  headerFg: "FFFFFFFF",
  titleFg: "FF111827",
  subFg: "FF6B7280",
  rowEven: "FFF8FAFC",
  rowOdd: "FFFFFFFF",
  border: "FFE5E7EB",
  okFg: "FF059669",
  totalBg: "FFF3F4F6",
  violetBg: "FFEDE9FE",
  violetFg: "FF5B21B6",
};

// Warna chip status — disamakan kira-kira dengan badge status di web.
const STATUS_COLOR: Record<string, { bg: string; fg: string }> = {
  BELUM_SELESAI: { bg: "FFF3F4F6", fg: "FF374151" },
  PROSES: { bg: "FFFEF3C7", fg: "FF92400E" },
  REVISI: { bg: "FFFEE2E2", fg: "FF991B1B" },
  SIAP_POSTING: { bg: "FFDBEAFE", fg: "FF1E40AF" },
  POSTED: { bg: "FFEDE9FE", fg: "FF5B21B6" },
  SELESAI: { bg: "FFD1FAE5", fg: "FF065F46" },
  BATAL: { bg: "FFF3F4F6", fg: "FF9CA3AF" },
};

const FONT = "Calibri";
const thin = { style: "thin" as const, color: { argb: C.border } };
const hair = { style: "hair" as const, color: { argb: C.border } };
const DATE_FMT = "dd mmm yyyy hh:mm";

function solid(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function brandName(b: string | null | undefined): string {
  if (!b) return "—";
  return BRAND_META[b as CCBrand]?.label ?? b;
}

function brandsOf(r: ReportRow): string[] {
  return ((r.brands?.length ? r.brands : [r.brand]) ?? []).filter(Boolean) as string[];
}

/**
 * exceljs menyimpan Date sebagai UTC. Kalau Date mentah dimasukkan, jam di Excel
 * mundur 7 jam. Digeser +7 jam supaya yang tampil = jam WIB seperti di web.
 */
function toWib(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return new Date(t + 7 * 60 * 60 * 1000);
}

/** Tgl Posting = posting PALING AKHIR yang punya posted_at — SAMA dengan tabel web (lastPosted). */
function latestPostedAt(postings: CCPosting[]): string | null {
  let best: { iso: string; t: number } | null = null;
  for (const p of postings) {
    if (!p.posted_at) continue;
    const t = new Date(p.posted_at).getTime();
    if (Number.isNaN(t)) continue;
    if (!best || t > best.t) best = { iso: p.posted_at, t };
  }
  return best?.iso ?? null;
}

function styleHeader(ws: ExcelJS.Worksheet, rowNumber: number) {
  const row = ws.getRow(rowNumber);
  row.height = 28;
  row.eachCell((cell) => {
    cell.fill = solid(C.headerBg);
    cell.font = { bold: true, size: 10, color: { argb: C.headerFg }, name: FONT };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = { top: thin, left: thin, bottom: thin, right: thin };
  });
}

/** Blok judul 3 baris di atas tabel — filter aktif ikut tercatat di file. */
function writeTitle(ws: ExcelJS.Worksheet, title: string, subtitle: string, lastCol: number) {
  ws.mergeCells(1, 1, 1, lastCol);
  ws.mergeCells(2, 1, 2, lastCol);

  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 14, color: { argb: C.titleFg }, name: FONT };
  t.alignment = { horizontal: "left", vertical: "middle" };
  ws.getRow(1).height = 24;

  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { size: 9, italic: true, color: { argb: C.subFg }, name: FONT };
  s.alignment = { horizontal: "left", vertical: "middle" };
  ws.getRow(2).height = 16;

  ws.getRow(3).height = 6;
}

/** Ambil SEMUA konten sesuai filter (loop per 100 baris sampai halaman terakhir). */
export async function fetchAllCCReports(filter: CCExportFilter): Promise<ReportRow[]> {
  const all: ReportRow[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= MAX_PAGES; page++) {
    const sp = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (filter.brand) sp.set("brand", filter.brand);
    if (filter.status) sp.set("status", filter.status);
    if (filter.q?.trim()) sp.set("q", filter.q.trim());

    const res = await fetch(`/api/cc-reports?${sp.toString()}`, { cache: "no-store" });
    const json = await res.json().catch(() => ({ success: false }));
    if (!json.success) throw new Error(json.error ?? "Gagal mengambil data konten");

    for (const r of (json.reports ?? []) as ReportRow[]) {
      // anti dobel kalau ada konten baru masuk di tengah proses export
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      all.push(r);
    }

    if (page >= (Number(json.totalPages) || 1)) break;
  }
  return all;
}

/**
 * Export Laporan Kerja ke Excel. Return jumlah konten yang diekspor.
 * @param brandLabel label untuk judul & nama file, mis. "Semua" / "SOLIT"
 */
export async function exportCCReportsExcel(filter: CCExportFilter, brandLabel: string): Promise<number> {
  const reports = await fetchAllCCReports(filter);

  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Solit POS";
  wb.created = new Date();

  const stamp = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  const subtitleParts = [
    `Brand: ${brandLabel}`,
    `${reports.length} konten`,
    `Diekspor ${stamp} WIB`,
  ];
  if (filter.status) subtitleParts.splice(1, 0, `Status: ${CC_STATUS_META[filter.status as keyof typeof CC_STATUS_META]?.label ?? filter.status}`);
  if (filter.q?.trim()) subtitleParts.splice(1, 0, `Pencarian: "${filter.q.trim()}"`);
  const subtitle = subtitleParts.join("  ·  ");

  // ══════════════════════════════════════════════════════════════
  // SHEET 1 — Laporan Kerja (1 baris = 1 konten)
  // ══════════════════════════════════════════════════════════════
  const ws1 = wb.addWorksheet("Laporan Kerja", {
    pageSetup: { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, orientation: "landscape" },
  });

  const cols1: Partial<ExcelJS.Column>[] = [
    { header: "No", key: "no", width: 5 },
    { header: "Judul Konten", key: "judul", width: 38 },
    { header: "Brand", key: "brand", width: 20 },
    { header: "Type", key: "type", width: 12 },
    { header: "Merk", key: "merk", width: 12 },
    { header: "Status", key: "status", width: 16 },
    { header: "Device", key: "device", width: 16 },
    { header: "Take", key: "take", width: 7 },
    { header: "Edit", key: "edit", width: 7 },
    { header: "Platform", key: "platform", width: 10 },
    { header: "Selesai", key: "selesai", width: 9 },
    { header: "Dibuat", key: "dibuat", width: 18 },
    { header: "Tgl Posting", key: "tglPosting", width: 18 },
    { header: "Videographer", key: "videographer", width: 18 },
    { header: "Talent", key: "talent", width: 18 },
    { header: "Editor", key: "editor", width: 18 },
  ];
  ws1.columns = cols1;

  // Header asli dari ws.columns ada di baris 1 — geser ke bawah blok judul.
  ws1.spliceRows(1, 0, [], [], []);
  writeTitle(ws1, `Laporan Kerja Konten (CC) — ${brandLabel}`, subtitle, cols1.length);
  styleHeader(ws1, 4);
  ws1.views = [{ state: "frozen", xSplit: 2, ySplit: 4 }];
  ws1.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols1.length } };

  reports.forEach((r, idx) => {
    const status = r.status ?? computeStatus(r);
    const postings = r.postings ?? [];

    const row = ws1.addRow({
      no: idx + 1,
      judul: r.title ?? "",
      brand: brandsOf(r).map(brandName).join(", ") || "—",
      type: r.content_type || "—",
      merk: r.posting_merk || "—",
      status: CC_STATUS_META[status]?.label ?? status,
      device: r.device || "—",
      take: r.take_done ? "✓" : "—",
      edit: r.edit_done ? "✓" : "—",
      platform: r.posting_count ?? postings.length, // sama dengan kolom Platform di web
      selesai: r.posting_done ? "✓" : "—",
      dibuat: toWib(r.created_at) ?? "—",
      tglPosting: toWib(latestPostedAt(postings)) ?? "—",
      videographer: r.videographer || "—",
      talent: r.talent || "—",
      editor: r.editor_name || "—",
    });

    row.height = 20;
    const bg = idx % 2 === 0 ? C.rowEven : C.rowOdd;

    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
      const key = ws1.getColumn(colNum).key as string;
      cell.fill = solid(bg);
      cell.border = { top: hair, left: hair, bottom: hair, right: hair };
      cell.font = { size: 10, name: FONT };
      cell.alignment = { vertical: "middle" };

      if (key === "no" || key === "platform") {
        cell.alignment = { horizontal: "center", vertical: "middle" };
        if (key === "no") cell.font = { size: 10, name: FONT, color: { argb: C.subFg } };
        else cell.font = { size: 10, name: FONT, bold: true };
      } else if (key === "judul") {
        cell.font = { size: 10, name: FONT, bold: true };
        cell.alignment = { vertical: "middle", wrapText: true };
      } else if (key === "status") {
        const sc = STATUS_COLOR[status];
        cell.alignment = { horizontal: "center", vertical: "middle" };
        if (sc) {
          cell.fill = solid(sc.bg);
          cell.font = { size: 9, name: FONT, bold: true, color: { argb: sc.fg } };
        }
      } else if (key === "take" || key === "edit" || key === "selesai") {
        cell.alignment = { horizontal: "center", vertical: "middle" };
        if (cell.value === "✓") cell.font = { size: 11, name: FONT, bold: true, color: { argb: C.okFg } };
        else cell.font = { size: 10, name: FONT, color: { argb: C.subFg } };
      } else if (key === "dibuat" || key === "tglPosting") {
        cell.alignment = { horizontal: "center", vertical: "middle" };
        if (cell.value instanceof Date) cell.numFmt = DATE_FMT;
        else cell.font = { size: 10, name: FONT, color: { argb: C.subFg } };
      } else if (key === "brand" || key === "type" || key === "merk") {
        cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
      }
    });
  });

  if (reports.length === 0) {
    const empty = ws1.addRow({ judul: "Tidak ada konten untuk filter ini." });
    empty.getCell(2).font = { size: 10, name: FONT, italic: true, color: { argb: C.subFg } };
  }

  // ══════════════════════════════════════════════════════════════
  // SHEET 2 — Detail Posting (1 baris = 1 posting)
  // ══════════════════════════════════════════════════════════════
  const ws2 = wb.addWorksheet("Detail Posting", {
    pageSetup: { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, orientation: "landscape" },
  });

  const metricKeys = ["views", "likes", "comments", "reposts", "shares", "saves"] as const;
  const cols2: Partial<ExcelJS.Column>[] = [
    { header: "No", key: "no", width: 5 },
    { header: "Judul Konten", key: "judul", width: 34 },
    { header: "Toko Posting", key: "brand", width: 15 },
    { header: "Platform", key: "platform", width: 15 },
    { header: "Ads / Organik", key: "ads", width: 12 },
    { header: "Link Posting", key: "link", width: 40 },
    { header: "Tgl Posting", key: "tgl", width: 18 },
    { header: "View", key: "views", width: 10 },
    { header: "Like", key: "likes", width: 10 },
    { header: "Komen", key: "comments", width: 10 },
    { header: "Posting Ulang", key: "reposts", width: 11 },
    { header: "Share", key: "shares", width: 10 },
    { header: "Simpan", key: "saves", width: 10 },
  ];
  ws2.columns = cols2;

  ws2.spliceRows(1, 0, [], [], []);
  writeTitle(ws2, `Detail Posting — ${brandLabel}`, subtitle, cols2.length);
  styleHeader(ws2, 4);
  ws2.views = [{ state: "frozen", xSplit: 2, ySplit: 4 }];
  ws2.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols2.length } };

  const totals: Record<(typeof metricKeys)[number], number> = {
    views: 0, likes: 0, comments: 0, reposts: 0, shares: 0, saves: 0,
  };

  let n = 0;
  reports.forEach((r) => {
    // Kalau filter brand aktif, posting ke toko lain di konten multi-toko tidak ikut.
    // posting.brand kosong (data lama) = toko utama konten → tetap ikut.
    const postings = (r.postings ?? []).filter(
      (p) => !filter.brand || !p.brand || p.brand === filter.brand
    );

    postings.forEach((p) => {
      n++;
      const isFb = p.platform.toLowerCase().includes("facebook");
      const url = p.post_url?.trim() || "";

      const row = ws2.addRow({
        no: n,
        judul: r.title ?? "",
        brand: brandName(p.brand ?? r.brand),
        platform: platformLabel(p.platform),
        ads: isFb ? (p.is_ads ? "Ads" : "Organik") : "—",
        link: url ? { text: url, hyperlink: url } : "—",
        tgl: toWib(p.posted_at) ?? "—",
        // null = belum diisi → sel dikosongkan (beda dengan 0), sama seperti di web
        views: p.views ?? null,
        likes: p.likes ?? null,
        comments: p.comments ?? null,
        reposts: p.reposts ?? null,
        shares: p.shares ?? null,
        saves: p.saves ?? null,
      });

      for (const k of metricKeys) totals[k] += Number(p[k] ?? 0) || 0;

      row.height = 20;
      const bg = n % 2 === 0 ? C.rowEven : C.rowOdd;

      row.eachCell({ includeEmpty: true }, (cell, colNum) => {
        const key = ws2.getColumn(colNum).key as string;
        cell.fill = solid(bg);
        cell.border = { top: hair, left: hair, bottom: hair, right: hair };
        cell.font = { size: 10, name: FONT };
        cell.alignment = { vertical: "middle" };

        if (key === "no") {
          cell.alignment = { horizontal: "center", vertical: "middle" };
          cell.font = { size: 10, name: FONT, color: { argb: C.subFg } };
        } else if (key === "judul") {
          cell.font = { size: 10, name: FONT, bold: true };
        } else if (key === "ads") {
          cell.alignment = { horizontal: "center", vertical: "middle" };
          if (cell.value === "Ads") cell.font = { size: 9, name: FONT, bold: true, color: { argb: "FF2563EB" } };
        } else if (key === "link") {
          if (url) cell.font = { size: 9, name: FONT, underline: true, color: { argb: "FF2563EB" } };
          else cell.font = { size: 10, name: FONT, color: { argb: C.subFg } };
        } else if (key === "tgl") {
          cell.alignment = { horizontal: "center", vertical: "middle" };
          if (cell.value instanceof Date) cell.numFmt = DATE_FMT;
        } else if ((metricKeys as readonly string[]).includes(key)) {
          cell.alignment = { horizontal: "right", vertical: "middle" };
          cell.numFmt = "#,##0";
        }
      });
    });
  });

  if (n === 0) {
    const empty = ws2.addRow({ judul: "Belum ada posting untuk filter ini." });
    empty.getCell(2).font = { size: 10, name: FONT, italic: true, color: { argb: C.subFg } };
  } else {
    // Baris TOTAL pakai rumus SUM (tetap benar kalau angka diedit di Excel).
    // `result` diisi supaya angka langsung tampil di viewer HP/WA yang tidak hitung rumus.
    const firstData = 5;
    const lastData = 4 + n;
    const totalRow = ws2.addRow({ judul: "TOTAL" });
    totalRow.height = 22;
    for (const k of metricKeys) {
      const col = ws2.getColumn(k);
      totalRow.getCell(col.number).value = {
        formula: `SUM(${col.letter}${firstData}:${col.letter}${lastData})`,
        result: totals[k],
      };
    }
    totalRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      const key = ws2.getColumn(colNum).key as string;
      cell.fill = solid(C.violetBg);
      cell.font = { size: 10, name: FONT, bold: true, color: { argb: C.violetFg } };
      cell.border = { top: thin, left: hair, bottom: thin, right: hair };
      cell.alignment = { vertical: "middle" };
      if ((metricKeys as readonly string[]).includes(key)) {
        cell.numFmt = "#,##0";
        cell.alignment = { horizontal: "right", vertical: "middle" };
      }
    });
  }

  // ── Download ───────────────────────────────────────────────────
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const safeLabel = brandLabel.replace(/[^\w-]+/g, "_");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `Laporan_Kerja_CC_${safeLabel}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);

  return reports.length;
}
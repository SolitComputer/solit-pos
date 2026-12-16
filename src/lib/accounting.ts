// src/lib/accounting.ts
import { categoryLabel } from "@/lib/cashflow";

export type AccountType = "ASET" | "HUTANG" | "MODAL" | "PEMASUKAN" | "BEBAN";
export type JournalSide = "DEBIT" | "KREDIT";
export type JournalSourceType = "TRANSACTION" | "SERVICE" | "CASHFLOW" | "MANUAL" | "KEBUTUHAN" | "RETURN" | "SALARY";
export type DerivedSourceType = Exclude<JournalSourceType, "MANUAL">;

export interface Account {
  code: string;
  name: string;
  type: AccountType;
  normal: JournalSide;
}

export const AKUN = {
  KEUNTUNGAN_LAIN_LAIN: "400", // ⬅️ BARU — kategori Keuntungan Lain-Lain (Pemasukan)
  KAS_SALDO: "110",
  KAS_CASH: "120",
  KAS_CASH_JOGJA: "121", // ⬅️ BARU — kas cash fisik Cabang Jogja (bank/saldo tetap 110 shared)
  HPP: "130",
  PIUTANG: "140",
  KASBON: "141",   // ⬅️ BARU
  CICILAN: "142",  // ⬅️ BARU
  INVEST: "150",
  ASET_TETAP: "160",
  AKSESORIS: "170",
  AKSESORIS_SERVICE: "171",
  DOMPET_FINANCE: "180",
  DOMPET_MARKETING: "181",
  DOMPET_CEO: "182",
  DOMPET_LAIN: "190",
  ECOMMERS: "191",

  HUTANG_SUPPLIER: "210",

  MODAL_OWNER: "310",
  MODAL_INVESTOR: "320",

  PENJUALAN_LAPTOP: "410",
  PENJUALAN_AKSESORIS: "420",
  PEMASUKAN_LAIN: "421",
  JASA_SERVICE: "430",
  MODAL_KELUAR: "440",
  BIAYA_PRINTILAN: "450",
  MODAL_SERVICE_KELUAR: "460",

  OPS_MINGGUAN: "510",
  OPS_BULANAN: "520",
  BIAYA_LAIN: "530",
  KEUNTUNGAN_MITRA: "540",
  PENGELUARAN_TAHUNAN: "550",
} as const;

export const ACCOUNTS: Account[] = [
  // ── Aset ──
  { code: AKUN.KAS_SALDO, name: "Kas Saldo", type: "ASET", normal: "DEBIT" },
  { code: AKUN.KAS_CASH, name: "Kas Cash", type: "ASET", normal: "DEBIT" },
  { code: AKUN.KAS_CASH_JOGJA, name: "Kas Cash Jogja", type: "ASET", normal: "DEBIT" }, // ⬅️ BARU
  { code: AKUN.HPP, name: "HPP (Modal)", type: "ASET", normal: "DEBIT" },
  { code: AKUN.PIUTANG, name: "Piutang", type: "ASET", normal: "DEBIT" },
  { code: AKUN.KASBON, name: "Kasbon", type: "ASET", normal: "DEBIT" },
  { code: AKUN.CICILAN, name: "Cicilan", type: "ASET", normal: "DEBIT" },
  { code: AKUN.INVEST, name: "Invest", type: "ASET", normal: "DEBIT" },
  { code: AKUN.ASET_TETAP, name: "Aset Tetap", type: "ASET", normal: "DEBIT" },
  { code: AKUN.AKSESORIS, name: "Aksesoris", type: "ASET", normal: "DEBIT" },
  { code: AKUN.AKSESORIS_SERVICE, name: "Aksesoris Service", type: "ASET", normal: "DEBIT" },
  { code: AKUN.DOMPET_FINANCE, name: "Dompet Finance", type: "ASET", normal: "DEBIT" },
  { code: AKUN.DOMPET_MARKETING, name: "Dompet Marketing", type: "ASET", normal: "DEBIT" },
  { code: AKUN.DOMPET_CEO, name: "Dompet CEO", type: "ASET", normal: "DEBIT" },
  { code: AKUN.DOMPET_LAIN, name: "Dana Pensiun", type: "ASET", normal: "DEBIT" },
  { code: AKUN.ECOMMERS, name: "Ecommerce", type: "ASET", normal: "DEBIT" },

  // ── Hutang ──
  { code: AKUN.HUTANG_SUPPLIER, name: "Hutang Supplier", type: "HUTANG", normal: "KREDIT" },

  // ── Modal ──
  { code: AKUN.MODAL_OWNER, name: "Modal Owner", type: "MODAL", normal: "KREDIT" },
  { code: AKUN.MODAL_INVESTOR, name: "Modal Investor", type: "MODAL", normal: "KREDIT" },
  { code: "330", name: "Laba November 2025", type: "MODAL", normal: "KREDIT" },
  { code: "340", name: "Laba Desember 2025", type: "MODAL", normal: "KREDIT" },
  { code: "350", name: "Laba Januari 2026", type: "MODAL", normal: "KREDIT" },
  { code: "360", name: "Laba Februari 2026", type: "MODAL", normal: "KREDIT" },
  { code: "370", name: "Laba Maret 2026", type: "MODAL", normal: "KREDIT" },
  { code: "380", name: "Laba April 2026", type: "MODAL", normal: "KREDIT" },
  { code: "390", name: "Laba Mei 2026", type: "MODAL", normal: "KREDIT" },

  // ── Pemasukan ──
  { code: AKUN.PENJUALAN_LAPTOP, name: "Penjualan Laptop", type: "PEMASUKAN", normal: "KREDIT" },
  { code: AKUN.PENJUALAN_AKSESORIS, name: "Penjualan Aksesoris", type: "PEMASUKAN", normal: "KREDIT" },
  { code: AKUN.PEMASUKAN_LAIN, name: "Pendapatan Lain-lain", type: "PEMASUKAN", normal: "KREDIT" },
  { code: AKUN.JASA_SERVICE, name: "Jasa Service", type: "PEMASUKAN", normal: "KREDIT" },
  // 440/450/460 = kontra-pemasukan (HPP terjual). Normal balance DEBIT.
  { code: AKUN.MODAL_KELUAR, name: "Modal Keluar (Sold)", type: "PEMASUKAN", normal: "DEBIT" },
  { code: AKUN.BIAYA_PRINTILAN, name: "Biaya Printilan Barang", type: "PEMASUKAN", normal: "DEBIT" },
  { code: AKUN.MODAL_SERVICE_KELUAR, name: "Modal Service Keluar", type: "PEMASUKAN", normal: "DEBIT" },

  // ── Beban ──
  { code: AKUN.OPS_MINGGUAN, name: "Operasional Mingguan Solit", type: "BEBAN", normal: "DEBIT" },
  { code: AKUN.OPS_BULANAN, name: "Operasional Bulanan", type: "BEBAN", normal: "DEBIT" },
  { code: AKUN.BIAYA_LAIN, name: "Biaya Lain-lain", type: "BEBAN", normal: "DEBIT" },
  { code: AKUN.KEUNTUNGAN_MITRA, name: "Keuntungan Mitra / Reseller", type: "BEBAN", normal: "DEBIT" },
  { code: AKUN.PENGELUARAN_TAHUNAN, name: "Pengeluaran Tahunan", type: "BEBAN", normal: "DEBIT" },
];

export const ACCOUNT_MAP: Record<string, Account> = Object.fromEntries(
  ACCOUNTS.map((a) => [a.code, a])
);

export function accountName(code: string): string {
  return ACCOUNT_MAP[code]?.name ?? code;
}
export function isValidAccount(code: string): boolean {
  return !!ACCOUNT_MAP[code];
}

/** Cek apakah akun termasuk Kasbon (141) atau Cicilan (142) — butuh pilih karyawan */
export function isKasbonCicilanAccount(code: string): boolean {
  return code === AKUN.KASBON || code === AKUN.CICILAN;
}


export const ACCOUNT_TYPE_ORDER: AccountType[] = ["ASET", "HUTANG", "MODAL", "PEMASUKAN", "BEBAN"];
export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  ASET: "Aset",
  HUTANG: "Hutang",
  MODAL: "Modal",
  PEMASUKAN: "Pemasukan",
  BEBAN: "Beban (Pengeluaran)",
};

export const ACCOUNT_TYPE_NORMAL_SIDE: Record<AccountType, JournalSide> = {
  ASET: "DEBIT",
  HUTANG: "KREDIT",
  MODAL: "KREDIT",
  PEMASUKAN: "KREDIT",
  BEBAN: "DEBIT",
};

// ─── Periode ──────────────────────────────────────────────────────────────────
export const MONTH_LABELS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

/** period = "YYYY-MM" */
export function isValidPeriod(p: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
}

export function periodLabel(period: string): string {
  const [y, m] = period.split("-");
  return `${MONTH_LABELS[Number(m) - 1]} ${y}`;
}

export function periodFromDate(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/** Rentang periode dalam WIB (UTC+7) */
export function periodRange(period: string) {
  const [y, m] = period.split("-").map(Number);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const pad = (n: number) => String(n).padStart(2, "0");

  const startDate = `${y}-${pad(m)}-01`;
  const endDateExclusive = `${nextY}-${pad(nextM)}-01`;

  return {
    startDate,
    endDateExclusive,
    startISO: `${startDate}T00:00:00+07:00`,
    endISO: `${endDateExclusive}T00:00:00+07:00`,
  };
}

/** ISO timestamp → tanggal WIB (YYYY-MM-DD) */
export function jakartaDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

/** Kode jurnal harian: "GJ-YYYYMMDD-NNN" (reset per tanggal transaksi).
 *  `tanggal` = "YYYY-MM-DD", `seq` = urutan ke-berapa pada tanggal itu (mulai 1). */
export function formatJournalNo(tanggal: string, seq: number): string {
  const ymd = tanggal.replace(/-/g, "");
  return `GJ-${ymd}-${String(seq).padStart(3, "0")}`;
}

// ─── Mapping Kas ──────────────────────────────────────────────────────────────
/** Metode bayar transaksi/service → akun kas.
 *  Tunai/Cash + branch "JOGJA" → 121 (Kas Cash Jogja); Tunai/Cash lain → 120;
 *  sisanya (TF/QRIS/dll) → 110 (Kas Saldo, dipakai bareng semua cabang). */
export function kasAccountFromPaymentMethod(method?: string | null, branch?: string | null): string {
  const m = (method ?? "").toUpperCase();
  // (fix) Metode transfer dicek DULUAN → selalu 110 Kas Saldo (shared semua cabang).
  // Tanpa ini, kode split "TF_CASH" (leg TF dari pembayaran TF+Tunai) kejebak
  // substring "CASH" dan salah masuk ke 120 Kas Cash — bikin bagian TF ilang.
  if (m.startsWith("TF") || m.includes("TRANSFER") || m.includes("QRIS") || m.includes("BANK") || m.includes("SALDO")) {
    return AKUN.KAS_SALDO;
  }
  if (m.includes("TUNAI") || m.includes("CASH")) {
    return branch === "JOGJA" ? AKUN.KAS_CASH_JOGJA : AKUN.KAS_CASH;
  }
  return AKUN.KAS_SALDO;
}

/** Cashflow payment_method hanya "CASH" | "SALDO".
 *  CASH + branch "JOGJA" → kas cash Jogja (121); CASH lain → 120.
 *  SALDO/non-cash SELALU 110 (bank/saldo dipakai bareng semua cabang). */
export function kasAccountFromCashflow(pm?: string | null, branch?: string | null): string {
  if (pm !== "CASH") return AKUN.KAS_SALDO;
  return branch === "JOGJA" ? AKUN.KAS_CASH_JOGJA : AKUN.KAS_CASH;
}

// ─── Mapping Kategori Cashflow → Akun ────────────────────────────────────────
// SATU peta akun dipakai bareng untuk Uang Keluar & Uang Masuk (permintaan
// divisi accounting: kategori & akun harus sama persis di kedua arah).
// Key lama (OPERASIONAL_SOTECH, UTANG, MODAL_SERVICE, dst) sengaja tetap
// dipertahankan sebagai alias — supaya cashflow_entries LAMA di database yang
// category-nya masih pakai nama lama tetap ke-resolve ke akun yang benar.
// Dropdown baru cuma menawarkan 16 key utama (lihat CASHFLOW_CATEGORIES di
// lib/cashflow.ts).
export const CASHFLOW_ACCOUNT: Record<string, string> = {
  // ── 16 kategori baru sesuai daftar divisi accounting ──
  KEUNTUNGAN_LAIN_LAIN: AKUN.KEUNTUNGAN_LAIN_LAIN, // 400 ⬅️ BARU
  BELANJA_LAPTOP: AKUN.HPP,                        // 130
  PIUTANG: AKUN.PIUTANG,                           // 140
  KASBON: AKUN.KASBON,                             // 141 — ⬅️ BARU
  CICILAN: AKUN.CICILAN,                           // 142 — ⬅️ BARU
  INVEST: AKUN.INVEST,                             // 150
  ASET_TETAP: AKUN.ASET_TETAP,                     // 160
  AKSESORIS: AKUN.AKSESORIS,                       // 170
  SPAREPART_SERVICE: AKUN.AKSESORIS_SERVICE,       // 171
  DANA_MARKETING: AKUN.DOMPET_MARKETING,           // 181
  DOMPET_LAIN_LAIN: AKUN.DOMPET_LAIN,              // 190
  HUTANG: AKUN.HUTANG_SUPPLIER,                    // 210
  MODAL_LAPTOP_KELUAR: AKUN.MODAL_KELUAR,          // 440
  BIAYA_PRINTILAN: AKUN.BIAYA_PRINTILAN,           // 450
  MODAL_SERVICE_KELUAR: AKUN.MODAL_SERVICE_KELUAR, // 460
  OPERASIONAL_HARIAN: AKUN.OPS_MINGGUAN,           // 510
  OPERASIONAL_BULANAN: AKUN.OPS_BULANAN,           // 520
  BIAYA_LAIN: AKUN.BIAYA_LAIN,                     // 530
  KEUNTUNGAN_MITRA: AKUN.KEUNTUNGAN_MITRA,         // 540
  PENGELUARAN_TAHUNAN: AKUN.PENGELUARAN_TAHUNAN,   // 550

  // ── 3 kategori Uang Masuk manual (Penjualan Laptop/Aksesoris/Service) ──
  PENJUALAN_LAPTOP_MANUAL: AKUN.PENJUALAN_LAPTOP,  // 410
  PENJUALAN_AKSESORIS: AKUN.PENJUALAN_AKSESORIS,   // 420
  SERVICE_MANUAL: AKUN.JASA_SERVICE,               // 430

  // ⬅️ BARU — 3 kategori Uang KELUAR (cashflow.ts: MANUAL_EXPENSE_ONLY_CATEGORIES),
  // sengaja diarahkan ke akun PENDAPATAN yang SAMA (410/420/430) — bukan ke akun
  // Beban. Ini dipakai untuk retur/koreksi yang perlu mengurangi pendapatan
  // (mis. pembatalan penjualan yang sudah lewat siklus normal), makanya sisi
  // jurnalnya nanti DEBIT ke 410/420/430 (mengurangi saldo Kredit pendapatan),
  // bukan bikin baris Beban baru.
  PENJUALAN_LAPTOP_OUT: AKUN.PENJUALAN_LAPTOP,     // 410
  PENJUALAN_AKSESORIS_OUT: AKUN.PENJUALAN_AKSESORIS, // 420
  JASA_SERVICE_OUT: AKUN.JASA_SERVICE,             // 430

  // ── Alias key LAMA — JANGAN dihapus, cuma tidak ditawarkan lagi di dropdown ──
  OPERASIONAL_SOTECH: AKUN.OPS_MINGGUAN,
  OPERASIONAL_ONPOINT: AKUN.OPS_MINGGUAN,
  OPERASIONAL_DAVID: AKUN.OPS_MINGGUAN,
  OPERASIONAL_KONTEN_KREATOR: AKUN.OPS_MINGGUAN,
  OPERASIONAL_MARKETING: AKUN.DOMPET_MARKETING,
  MODAL_SERVICE: AKUN.AKSESORIS_SERVICE,
  UTANG: AKUN.HUTANG_SUPPLIER,
};

/** @deprecated pakai CASHFLOW_ACCOUNT — nama lama dipertahankan biar import lain tidak pecah */
export const CASHFLOW_OUT_ACCOUNT = CASHFLOW_ACCOUNT;
/** @deprecated pakai CASHFLOW_ACCOUNT — nama lama dipertahankan biar import lain tidak pecah */
export const CASHFLOW_IN_ACCOUNT = CASHFLOW_ACCOUNT;

// ⬅️ UPDATE — tambah parameter opsional `customCategoryMap` (key → account_code)
// supaya kategori custom bisa di-resolve ke akun akuntansi yang benar. Kalau
// tidak di-pass, behavior lama tetap: fallback ke BIAYA_LAIN / PEMASUKAN_LAIN.
export function expenseAccountForCashflow(
  category: string,
  customCategoryMap?: Record<string, string>
): string {
  return (
    CASHFLOW_ACCOUNT[category] ??
    customCategoryMap?.[category] ?? // ⬅️ BARU
    AKUN.BIAYA_LAIN
  );
}

export function incomeAccountForCashflow(
  category: string,
  customCategoryMap?: Record<string, string>
): string {
  return (
    CASHFLOW_ACCOUNT[category] ??
    customCategoryMap?.[category] ?? // ⬅️ BARU
    AKUN.PEMASUKAN_LAIN
  );
}

// ⬅️ UPDATE — terima optional customCategories supaya keterangan Jurnal Umum
// pakai label custom kategori yang benar (bukan raw key "BIAYA_SEWA_RUKO").
export function cashflowKeterangan(
  e: {
    category: string;
    keterangan?: string | null;
    nama?: string | null;
    direction?: "IN" | "OUT";
  },
  customCategories?: import("@/lib/cashflow").CustomCashflowCategory[] // ⬅️ BARU
): string {
  const label = categoryLabel(e.direction ?? "OUT", e.category, customCategories);
  const detail = e.keterangan?.trim() || e.nama?.trim() || "—";
  return `${label} · ${detail}`;
}

/**
 * Akun modal (HPP dan lawan modal keluar) berdasarkan jenis penjualan:
 * - Penjualan Aksesoris (420 murni, tanpa laptop): Beban = 450 (Biaya Printilan Barang), Kredit = 170 (Aksesoris)
 * - Penjualan Laptop / Lainnya: Beban = 440 (Modal Keluar Sold), Kredit = 130 (HPP Modal)
 */
export function getModalAccountsForEntry(lines: { account_code: string }[]): {
  debitAccount: string;
  kreditAccount: string;
} {
  const hasAccessoryRevenue = lines.some((l) => l.account_code === AKUN.PENJUALAN_AKSESORIS);
  const hasLaptopRevenue = lines.some((l) => l.account_code === AKUN.PENJUALAN_LAPTOP);

  if (hasAccessoryRevenue && !hasLaptopRevenue) {
    return {
      debitAccount: AKUN.BIAYA_PRINTILAN, // 450
      kreditAccount: AKUN.AKSESORIS,        // 170
    };
  }

  return {
    debitAccount: AKUN.MODAL_KELUAR,       // 440
    kreditAccount: AKUN.HPP,                // 130
  };
}

export interface DraftLine {
  account_code: string;
  side: JournalSide;
  nominal: number;
  keterangan?: string | null;
}

export function sumSide(lines: DraftLine[], side: JournalSide): number {
  return lines.reduce((s, l) => (l.side === side ? s + Math.round(Number(l.nominal || 0)) : s), 0);
}
export function totalOf(lines: DraftLine[]): number {
  return sumSide(lines, "DEBIT");
}
export function isBalanced(lines: DraftLine[]): boolean {
  const d = sumSide(lines, "DEBIT");
  const k = sumSide(lines, "KREDIT");
  return d === k;
}

/** Gabung baris dengan akun + side yang sama supaya jurnal rapi */
export function mergeLines(lines: DraftLine[]): DraftLine[] {
  const map = new Map<string, DraftLine>();
  for (const l of lines) {
    if (l.nominal <= 0) continue;
    const key = `${l.side}:${l.account_code}`;
    const cur = map.get(key);
    if (cur) cur.nominal += l.nominal;
    else map.set(key, { ...l });
  }
  return Array.from(map.values());
}

export function cleanManualLines(lines: DraftLine[]): DraftLine[] {
  // Nominal 0 kini valid (baris modal yang sengaja dikonfirmasi Rp0, atau baris
  // manual yang belum diisi) — cuma buang yang nilainya tidak valid/negatif.
  return lines.filter((l) => Number.isFinite(Number(l.nominal)) && Number(l.nominal) >= 0).map((l) => ({ ...l }));
}

/** Bandingkan 2 kumpulan baris jurnal (abaikan urutan) — dipakai fitur
 *  Sinkronisasi Nominal untuk mendeteksi apakah baris yang tersimpan di DB
 *  masih sama persis dengan draft yang dihitung ulang dari data sumber. */
export function linesEqual(
  a: { account_code: string; side: string; nominal: number }[],
  b: { account_code: string; side: string; nominal: number }[]
): boolean {
  const toMap = (lines: typeof a) => {
    const m = new Map<string, number>();
    for (const l of lines) {
      const nominal = Math.round(Number(l.nominal || 0));
      if (nominal <= 0) continue;
      const key = `${l.side}:${l.account_code}`;
      m.set(key, (m.get(key) ?? 0) + nominal);
    }
    return m;
  };
  const mapA = toMap(a);
  const mapB = toMap(b);
  if (mapA.size !== mapB.size) return false;
  for (const [key, val] of mapA) {
    if (mapB.get(key) !== val) return false;
  }
  return true;
}



// ─── Sinkronisasi baris jurnal → Buku Besar (per-baris, bukan per-entry) ──────
/**
 * Cocokkan baris lama (sudah tersimpan, punya id) dengan baris hasil edit,
 * pakai kunci (sisi + kode akun + nominal) secara MULTISET / count-aware —
 * supaya akun kembar dalam 1 entry (mis. 170 muncul 2x dengan nominal beda)
 * tetap dibedakan dengan benar.
 *
 * Yang cocok DIPERTAHANKAN apa adanya (id-nya tidak berubah) → ceklis yang
 * nempel ke line_id (journal_line_checks & journal_umum_line_checks) ikut
 * selamat. Baris yang nominalnya berubah / sisinya pindah / dihapus id-nya
 * dibuang → cuma baris itu yang kehilangan ceklis.
 *
 * - toUpdate : baris dipertahankan TAPI keterangan per-barisnya berubah →
 *              di-update tanpa menyentuh akun/sisi/nominal/ceklis.
 * - toInsert : baris baru + line_order aman (di atas line_order lama, supaya
 *              tidak bentrok kalau ada unique (entry_id, line_order)).
 * - deleteIds: id baris lama yang sudah tidak ada di data baru.
 */
export function diffJournalLines<
  T extends { account_code: string; side: string; nominal: number; keterangan?: string | null }
>(
  oldLines: {
    id: string;
    account_code: string;
    side: string;
    nominal: number;
    keterangan?: string | null;
    line_order?: number;
  }[],
  newLines: T[]
): {
  toUpdate: { id: string; keterangan: string | null }[];
  toInsert: { line: T; line_order: number }[];
  deleteIds: string[];
} {
  const keyOf = (l: { account_code: string; side: string; nominal: number }) =>
    `${l.side}:${l.account_code}:${Math.round(Number(l.nominal || 0))}`;
  const norm = (k?: string | null) => {
    const t = (k ?? "").trim();
    return t ? t : null;
  };

  // Antrian {id, keterangan} per-kunci → akun kembar dicocokkan satu per satu.
  const oldByKey = new Map<string, { id: string; keterangan: string | null }[]>();
  let maxOrder = -1;
  for (const l of oldLines) {
    if (typeof l.line_order === "number" && l.line_order > maxOrder) maxOrder = l.line_order;
    if (!l.id) continue;
    const item = { id: l.id, keterangan: norm(l.keterangan) };
    const arr = oldByKey.get(keyOf(l));
    if (arr) arr.push(item);
    else oldByKey.set(keyOf(l), [item]);
  }

  const toUpdate: { id: string; keterangan: string | null }[] = [];
  const toInsert: { line: T; line_order: number }[] = [];
  const usedIds = new Set<string>();
  let nextOrder = maxOrder + 1;

  for (const nl of newLines) {
    const bucket = oldByKey.get(keyOf(nl));
    const match = bucket && bucket.length > 0 ? bucket.shift() : undefined;
    if (match) {
      usedIds.add(match.id);
      const newKet = norm(nl.keterangan);
      if (newKet !== match.keterangan) toUpdate.push({ id: match.id, keterangan: newKet });
    } else {
      toInsert.push({ line: nl, line_order: nextOrder++ });
    }
  }

  const deleteIds = oldLines
    .map((l) => l.id)
    .filter((lid): lid is string => !!lid && !usedIds.has(lid));

  return { toUpdate, toInsert, deleteIds };
}

// ─── Template jurnal manual ───────────────────────────────────────────────────
export const MANUAL_TEMPLATES: {
  key: string;
  label: string;
  lines: { account_code: string; side: JournalSide }[];
}[] = [
    {
      key: "PENJUALAN_LAPTOP",
      label: "Penjualan Laptop",
      lines: [
        { account_code: AKUN.KAS_SALDO, side: "DEBIT" },
        { account_code: AKUN.PENJUALAN_LAPTOP, side: "KREDIT" },
      ],
    },
    {
      key: "SERVICE",
      label: "Service Laptop",
      lines: [
        { account_code: AKUN.KAS_CASH, side: "DEBIT" },
        { account_code: AKUN.JASA_SERVICE, side: "KREDIT" },
      ],
    },
    {
      key: "PENJUALAN_AKSESORIS",
      label: "Penjualan Aksesoris",
      lines: [
        { account_code: AKUN.KAS_CASH, side: "DEBIT" },
        { account_code: AKUN.PENJUALAN_AKSESORIS, side: "KREDIT" },
      ],
    },
    {
      key: "BEBAN",
      label: "Beban / Pengeluaran",
      lines: [
        { account_code: AKUN.BIAYA_LAIN, side: "DEBIT" },
        { account_code: AKUN.KAS_CASH, side: "KREDIT" },
      ],
    },
    { key: "CUSTOM", label: "Kosong (custom)", lines: [] },
  ];

export const PROTECTED_ACCOUNT_CODES: string[] = [
  ...Object.values(AKUN),
  ...Object.values(CASHFLOW_OUT_ACCOUNT),
];

// ─── Laba Rugi ────────────────────────────────────────────────────────────────
export type LabaRugiGroup =
  | "PENDAPATAN"
  | "MODAL_KELUAR"
  | "OPERASIONAL"
  | "LUAR_OPERASIONAL"
  | "LABA_DITAHAN";

export const LABA_RUGI_GROUP_LABEL: Record<LabaRugiGroup, string> = {
  PENDAPATAN: "Pendapatan",
  MODAL_KELUAR: "Modal Keluar",
  OPERASIONAL: "Operasional",
  LUAR_OPERASIONAL: "Di Luar Operasional",
  LABA_DITAHAN: "Laba Ditahan",
};

/** Sisi normal tiap grup — dipakai mengubah saldo bertanda (DEBIT=+, KREDIT=−)
 *  jadi angka positif yang siap ditampilkan di laporan. */
export const LABA_RUGI_GROUP_NORMAL: Record<LabaRugiGroup, JournalSide> = {
  PENDAPATAN: "KREDIT",
  MODAL_KELUAR: "DEBIT",
  OPERASIONAL: "DEBIT",
  LUAR_OPERASIONAL: "DEBIT",
  LABA_DITAHAN: "KREDIT",
};

/** Akun laba ditahan = tipe MODAL & namanya diawali "Laba" (cth: "Laba Juni 2026") */
export function isLabaAccount(acc: { name: string; type: string }): boolean {
  return acc.type === "MODAL" && /^laba\b/i.test(acc.name.trim());
}

/** Nama akun laba untuk sebuah periode, cth: "2026-07" -> "Laba Juli 2026" */
export function labaPeriodAccountName(period: string): string {
  return `Laba ${periodLabel(period)}`;
}

/** Normalisasi nama akun untuk pencocokan (case & spasi ganda diabaikan) */
export function normalizeAccountName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Tentukan akun masuk grup Laba Rugi yang mana. null = tidak masuk laporan
 *  (aset/hutang/modal non-laba). Pakai rentang kode supaya akun CUSTOM buatan
 *  user ikut ke-grup otomatis tanpa perlu hardcode satu-satu. */
export function labaRugiGroup(acc: {
  code: string;
  name: string;
  type: string;
}): LabaRugiGroup | null {
  if (isLabaAccount(acc)) return "LABA_DITAHAN";

  const num = parseInt(acc.code, 10);
  if (!Number.isFinite(num)) return null;

  // Pengecualian: 550 (Pengeluaran Tahunan) dimasukkan ke Beban Operasional
  // walau kodenya ada di rentang 530–599. Keputusan Rayhan — hanya 550 yang
  // pindah; 530 (Biaya Lain-lain) & 540 (Keuntungan Mitra) tetap di Luar Operasional.
  if (num === 550) return "OPERASIONAL";

  if (num >= 410 && num <= 439) return "PENDAPATAN";
  // ⬅️ UPDATE: dulu 410-439. Diperluas jadi 400-439 supaya akun 400 (Keuntungan
  // Lain-Lain) dan akun custom lain di range 400-409 ikut masuk grup PENDAPATAN
  // di Laba Rugi. Tanpa ini, nominal akun 400 jadi "saldo gantung" — kelihatan
  // di Buku Besar tapi hilang dari L/R.
  if (num >= 400 && num <= 439) return "PENDAPATAN";
  if (num >= 440 && num <= 499) return "MODAL_KELUAR";
  if (num >= 500 && num <= 529) return "OPERASIONAL";
  if (num >= 530 && num <= 599) return "LUAR_OPERASIONAL";
  return null;
}
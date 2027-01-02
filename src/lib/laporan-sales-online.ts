// src/lib/laporan-sales-online.ts
// Tipe & helper Laporan Sales Online yang aman dipakai di client maupun server.

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Jakarta = UTC+7
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const MAX_RANGE_DAYS = 366;
export const MAX_COUNT = 100_000;
export const MAX_NILAI_CLOSING = 100_000_000_000;
export const MAX_PRODUK_LENGTH = 1000;

/** Isi laporan yang diketik sales. jumlah_closing 0 = tidak ada closing. */
export interface SalesReportInput {
  jumlah_closing: number;
  nilai_closing: number;
  produk_terjual: string | null;
  prospek_baru: number;
  prospek_follow_up: number;
}

export interface SalesDailyReport extends SalesReportInput {
  id: string;
  user_id: string;
  user_name: string;
  report_date: string; // YYYY-MM-DD (WIB)
  created_at: string;
  updated_at: string;
}

export interface TodayReportData {
  date: string;
  user_name: string;
  report: SalesDailyReport | null;
}

export interface RekapRow {
  user_id: string;
  user_name: string;
  jumlah_laporan: number;
  prospek_baru: number;
  prospek_follow_up: number;
  jumlah_closing: number;
  nilai_closing: number;
}

export type RekapTotals = Omit<RekapRow, "user_id" | "user_name">;

export interface RekapData {
  totals: RekapTotals;
  rows: RekapRow[];
}

export interface DateRange {
  from: string;
  to: string;
}

/** Tanggal WIB (YYYY-MM-DD) dari sebuah waktu. */
export function toWibDate(value: Date): string {
  return new Date(value.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export type RangePreset = "today" | "week" | "month";

export function getPresetRange(preset: RangePreset): DateRange {
  const today = toWibDate(new Date());
  if (preset === "today") return { from: today, to: today };
  if (preset === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  const day = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Minggu
  return { from: addDays(today, day === 0 ? -6 : 1 - day), to: today };
}

function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Pesan error kalau range tidak valid, null kalau valid. */
export function validateRange(range: DateRange): string | null {
  if (!isValidDate(range.from) || !isValidDate(range.to)) return "Tanggal tidak valid";
  if (range.from > range.to) return "Tanggal awal tidak boleh melebihi tanggal akhir";
  const days = (Date.parse(range.to) - Date.parse(range.from)) / DAY_MS + 1;
  if (days > MAX_RANGE_DAYS) return `Rentang tanggal maksimal ${MAX_RANGE_DAYS} hari`;
  return null;
}

export function formatRupiah(value: number): string {
  return `Rp\u00A0${Math.round(value).toLocaleString("id-ID")}`;
}

export function formatTanggal(date: string, style: "long" | "short" = "short"): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("id-ID", {
    weekday: style === "long" ? "long" : undefined,
    day: "numeric",
    month: style === "long" ? "long" : "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatJamWib(iso: string): string {
  return new Date(iso).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
}

/** Fetch JSON dengan format respons standar { success, data, message }. */
export async function fetchApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const json = (await res.json().catch(() => null)) as
    | { success?: boolean; data?: T; message?: string }
    | null;
  if (!res.ok || !json?.success) {
    throw new Error(json?.message || "Gagal memuat data. Coba refresh halaman.");
  }
  return json.data as T;
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Terjadi kesalahan";
}
// src/lib/laporan-sales-online-server.ts
// Konstanta tabel Laporan Sales Online, dipakai bareng oleh API route.
export const REPORT_TABLE = "sales_daily_reports";
export const REPORT_COLUMNS =
  "id, user_id, user_name, report_date, jumlah_closing, nilai_closing, produk_terjual, prospek_baru, prospek_follow_up, created_at, updated_at";
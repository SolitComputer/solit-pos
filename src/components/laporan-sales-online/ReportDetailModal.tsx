// src/components/laporan-sales-online/ReportDetailModal.tsx
"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { formatJamWib, formatRupiah, formatTanggal, type SalesDailyReport } from "@/lib/laporan-sales-online";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_1fr] sm:grid-cols-[12rem_1fr] gap-3 py-2.5 text-sm">
      <dt className="text-gray-500">{label}</dt>
      <dd className="font-semibold text-gray-900 tabular-nums min-w-0 break-words whitespace-pre-wrap">{children}</dd>
    </div>
  );
}

export default function ReportDetailModal({
  report,
  onClose,
}: {
  report: SalesDailyReport;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-laporan-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-gray-200 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
          <div className="min-w-0">
            <h2 id="detail-laporan-title" className="text-base font-bold text-gray-900 truncate">{report.user_name}</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {formatTanggal(report.report_date, "long")}, disimpan pukul {formatJamWib(report.updated_at)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-9 h-9 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <dl className="px-5 py-2 divide-y divide-gray-100">
          <Row label="Ada closing hari ini?">{report.jumlah_closing > 0 ? "Ya" : "Tidak"}</Row>
          <Row label="Jumlah closing">{report.jumlah_closing.toLocaleString("id-ID")}</Row>
          <Row label="Nilai closing">{formatRupiah(report.nilai_closing)}</Row>
          <Row label="Produk yang terjual">{report.produk_terjual || "-"}</Row>
          <Row label="Prospek baru hari ini">{report.prospek_baru.toLocaleString("id-ID")}</Row>
          <Row label="Yang masih follow up">{report.prospek_follow_up.toLocaleString("id-ID")}</Row>
        </dl>
      </div>
    </div>
  );
}
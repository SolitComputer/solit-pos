// src/app/dashboard/laporan-sales-online/riwayat/page.tsx
"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, History, Inbox, Loader2, Search } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import DateRangeFilter from "@/components/laporan-sales-online/DateRangeFilter";
import ReportDetailModal from "@/components/laporan-sales-online/ReportDetailModal";
import { EmptyState, ErrorBox, PageHeader } from "@/components/laporan-sales-online/LaporanUI";
import { useRangeData } from "@/components/laporan-sales-online/useRangeData";
import { formatRupiah, formatTanggal, type SalesDailyReport } from "@/lib/laporan-sales-online";

const ROWS_PER_PAGE = 10;
const COLUMNS = ["Tanggal", "Nama sales", "Prospek baru", "Follow up", "Closing", "Nilai closing", ""];

export default function RiwayatLaporanPage() {
  const { range, data, loading, error, load } = useRangeData<SalesDailyReport[]>(
    "/api/laporan-sales-online",
    "month"
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<SalesDailyReport | null>(null);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return data ?? [];
    return (data ?? []).filter((r) =>
      [r.user_name, formatTanggal(r.report_date, "long")].some((text) =>
        text.toLowerCase().includes(keyword)
      )
    );
  }, [data, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * ROWS_PER_PAGE;
  const rows = filtered.slice(start, start + ROWS_PER_PAGE);

  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-5 p-3 sm:p-6 pb-24">
        <PageHeader
          icon={History}
          title="Riwayat Laporan"
          description="Laporan harian Sales Online yang sudah disimpan."
          loading={loading}
          onRefresh={() => range && load(range)}
        />

        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {range && (
            <DateRangeFilter
              range={range}
              onChange={(next) => {
                setPage(1);
                void load(next);
              }}
            />
          )}
          <div className="relative xl:w-72">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Cari laporan"
              placeholder="Cari nama atau tanggal"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 rounded-xl border border-gray-200 bg-white pl-10 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-400"
            />
          </div>
        </div>

        {error && <ErrorBox message={error} />}

        {!error && (
          <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden transition-opacity ${loading && data ? "opacity-60" : ""}`}>
            {!data ? (
              <div className="flex items-center justify-center py-16 text-gray-500">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : rows.length === 0 ? (
              <EmptyState icon={Inbox}>
                {search.trim() ? "Tidak ada laporan yang cocok dengan pencarian." : "Belum ada laporan pada rentang tanggal ini."}
              </EmptyState>
            ) : (
              <>
                {/* HP: kartu */}
                <ul className="md:hidden divide-y divide-gray-100">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => setSelected(r)} className="w-full text-left px-4 py-3.5 hover:bg-gray-50">
                        <span className="flex items-start justify-between gap-3">
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-gray-900 truncate">{r.user_name}</span>
                            <span className="block text-xs text-gray-500 mt-0.5">{formatTanggal(r.report_date)}</span>
                          </span>
                          <span className="text-right shrink-0">
                            <span className="block text-sm font-bold text-gray-900 tabular-nums">{formatRupiah(r.nilai_closing)}</span>
                            <span className="block text-xs text-gray-500 mt-0.5">{r.jumlah_closing} closing</span>
                          </span>
                        </span>
                        <span className="flex items-center justify-between gap-2 text-xs text-gray-600 mt-2">
                          <span>{r.prospek_baru} prospek baru, {r.prospek_follow_up} follow up</span>
                          <span className="font-semibold text-violet-600 shrink-0">Detail</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>

                {/* Tablet & laptop: tabel */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 border-b border-gray-100">
                      <tr>
                        {COLUMNS.map((label, i) => (
                          <th key={label || "aksi"} scope="col" className={`px-4 py-3 text-xs font-semibold text-gray-500 whitespace-nowrap ${i < 2 ? "text-left" : "text-right"}`}>
                            {label || <span className="sr-only">Aksi</span>}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {rows.map((r) => (
                        <tr key={r.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{formatTanggal(r.report_date)}</td>
                          <td className="px-4 py-3 font-semibold text-gray-900">{r.user_name}</td>
                          <td className="px-4 py-3 text-right text-gray-700 tabular-nums">{r.prospek_baru.toLocaleString("id-ID")}</td>
                          <td className="px-4 py-3 text-right text-gray-700 tabular-nums">{r.prospek_follow_up.toLocaleString("id-ID")}</td>
                          <td className="px-4 py-3 text-right text-gray-700 tabular-nums">{r.jumlah_closing.toLocaleString("id-ID")}</td>
                          <td className="px-4 py-3 text-right font-semibold text-gray-900 tabular-nums whitespace-nowrap">{formatRupiah(r.nilai_closing)}</td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelected(r)}
                              className="px-3 py-1.5 rounded-full text-xs font-semibold bg-violet-50 text-violet-700 hover:bg-violet-100 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
                            >
                              Detail
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-100">
                  <p className="text-xs text-gray-500">{start + 1}-{start + rows.length} dari {filtered.length} laporan</p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Halaman sebelumnya"
                      disabled={currentPage === 1}
                      onClick={() => setPage(currentPage - 1)}
                      className="w-9 h-9 rounded-full border border-gray-200 text-gray-600 flex items-center justify-center hover:bg-gray-50 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-gray-600 px-1 tabular-nums">{currentPage}/{totalPages}</span>
                    <button
                      type="button"
                      aria-label="Halaman berikutnya"
                      disabled={currentPage === totalPages}
                      onClick={() => setPage(currentPage + 1)}
                      className="w-9 h-9 rounded-full border border-gray-200 text-gray-600 flex items-center justify-center hover:bg-gray-50 disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {selected && <ReportDetailModal report={selected} onClose={() => setSelected(null)} />}
    </DashboardLayout>
  );
}
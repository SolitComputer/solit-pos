// src/app/dashboard/laporan-sales-online/rekap/page.tsx
"use client";

import { Banknote, CheckCircle2, Loader2, PhoneCall, TrendingUp, UserPlus, Users } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import DateRangeFilter from "@/components/laporan-sales-online/DateRangeFilter";
import { EmptyState, ErrorBox, PageHeader, StatTile } from "@/components/laporan-sales-online/LaporanUI";
import { useRangeData } from "@/components/laporan-sales-online/useRangeData";
import { formatRupiah, type RekapData } from "@/lib/laporan-sales-online";

const COLUMNS = ["Sales", "Laporan", "Prospek baru", "Follow up", "Closing", "Omzet"];

function LaporanBadge({ count }: { count: number }) {
  return count > 0 ? (
    <span className="text-gray-700 tabular-nums whitespace-nowrap">{count} hari</span>
  ) : (
    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 whitespace-nowrap">
      Belum lapor
    </span>
  );
}

export default function RekapSalesPage() {
  const { range, data, loading, error, load } = useRangeData<RekapData>(
    "/api/laporan-sales-online/rekap",
    "today"
  );
  const format = (value: number) => value.toLocaleString("id-ID");

  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-5 p-3 sm:p-6 pb-24">
        <PageHeader
          icon={TrendingUp}
          title="Rekap Sales"
          description="Jumlah dari laporan harian yang diisi tim Sales Online."
          loading={loading}
          onRefresh={() => range && load(range)}
        />

        {range && <DateRangeFilter range={range} onChange={load} />}
        {error && <ErrorBox message={error} />}

        {!data && loading && (
          <div className="flex items-center justify-center py-20 text-gray-500">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        )}

        {data && (
          <div className={`space-y-4 sm:space-y-5 transition-opacity ${loading ? "opacity-60" : ""}`}>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              <StatTile label="Total omzet" value={formatRupiah(data.totals.nilai_closing)} icon={Banknote} iconClass="bg-emerald-50 text-emerald-600" className="col-span-2 lg:col-span-1" />
              <StatTile label="Total closing" value={format(data.totals.jumlah_closing)} icon={CheckCircle2} className="col-span-2 lg:col-span-1" />
              <StatTile label="Total prospek baru" value={format(data.totals.prospek_baru)} icon={UserPlus} />
              <StatTile label="Total follow up" value={format(data.totals.prospek_follow_up)} caption="Dari laporan terakhir tiap sales" icon={PhoneCall} />
            </div>

            <section className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <h2 className="text-base font-semibold text-gray-900 px-4 py-3.5 border-b border-gray-100">Performa masing-masing sales</h2>
              {data.rows.length === 0 ? (
                <EmptyState icon={Users}>Belum ada akun Sales Online.</EmptyState>
              ) : (
                <>
                  <ul className="md:hidden divide-y divide-gray-100">
                    {data.rows.map((r) => (
                      <li key={r.user_id} className="px-4 py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-gray-900 truncate">{r.user_name}</p>
                            <p className="text-xs text-gray-500 mt-0.5"><LaporanBadge count={r.jumlah_laporan} /></p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-bold text-gray-900 tabular-nums">{formatRupiah(r.nilai_closing)}</p>
                            <p className="text-xs text-gray-500 mt-0.5">{format(r.jumlah_closing)} closing</p>
                          </div>
                        </div>
                        <p className="text-xs text-gray-600 mt-2">
                          {format(r.prospek_baru)} prospek baru, {format(r.prospek_follow_up)} follow up
                        </p>
                      </li>
                    ))}
                  </ul>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 border-b border-gray-100">
                        <tr>
                          {COLUMNS.map((label, i) => (
                            <th key={label} scope="col" className={`px-4 py-3 text-xs font-semibold text-gray-500 whitespace-nowrap ${i === 0 ? "text-left" : "text-right"}`}>{label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {data.rows.map((r) => (
                          <tr key={r.user_id} className="hover:bg-gray-50">
                            <td className="px-4 py-3 font-semibold text-gray-900">{r.user_name}</td>
                            <td className="px-4 py-3 text-right"><LaporanBadge count={r.jumlah_laporan} /></td>
                            <td className="px-4 py-3 text-right text-gray-700 tabular-nums">{format(r.prospek_baru)}</td>
                            <td className="px-4 py-3 text-right text-gray-700 tabular-nums">{format(r.prospek_follow_up)}</td>
                            <td className="px-4 py-3 text-right text-gray-700 tabular-nums">{format(r.jumlah_closing)}</td>
                            <td className="px-4 py-3 text-right font-semibold text-gray-900 tabular-nums whitespace-nowrap">{formatRupiah(r.nilai_closing)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
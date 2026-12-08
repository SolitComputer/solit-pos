"use client";

import OfficeCanvas from "@/components/animasi-tracking/OfficeCanvas";
import { useAnimasiTracking } from "@/components/animasi-tracking/useAnimasiTracking";

// ─────────────────────────────────────────────────────────────────────────────
// Animasi Tracking — halaman tipis.
// Semua logic ada di components/animasi-tracking:
//   useAnimasiTracking (polling) · OfficeCanvas (render) · npc · sprites · officeLayout
// ─────────────────────────────────────────────────────────────────────────────

export default function AnimasiTrackingPage() {
  const { status, diproses, lastUpdate, error, pollSeconds } = useAnimasiTracking();
  const working = status === "working";

  return (
    <div className="p-4">
      <div className="mb-3 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold text-gray-800 dark:text-gray-100">
            Animasi Tracking
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Visualisasi kerja divisi secara real-ish dari data Penyiapan Barang.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ${
            working
              ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300"
              : "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              working ? "bg-yellow-500 animate-pulse" : "bg-green-500"
            }`}
          />
          Penyedia Barang: {working ? `Bekerja (${diproses} diproses)` : "Santai"}
        </span>
      </div>

      <div className="rounded-2xl border border-gray-200/60 dark:border-gray-700/60 overflow-hidden shadow-xl shadow-black/[0.06] dark:shadow-black/30 bg-[#D6D2CA] dark:bg-[#2A2825]">
        <OfficeCanvas mode={status} count={diproses} />
      </div>

      <p className="mt-2 text-xs text-gray-400">
        {error
          ? "Gagal memuat data — coba cek koneksi."
          : `Update terakhir: ${lastUpdate} · refresh tiap ${pollSeconds} detik`}
      </p>
    </div>
  );
}
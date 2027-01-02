// src/components/laporan-sales-online/useRangeData.ts
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchApi,
  getErrorMessage,
  getPresetRange,
  type DateRange,
  type RangePreset,
} from "@/lib/laporan-sales-online";

/** Ambil data API berdasarkan rentang tanggal. Dipakai Riwayat & Rekap. */
export function useRangeData<T>(endpoint: string, initialPreset: RangePreset) {
  // null sampai halaman terpasang di browser, supaya tanggal tidak ikut
  // tercetak saat build (penyebab hydration mismatch).
  const [range, setRange] = useState<DateRange | null>(null);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const load = useCallback(
    async (next: DateRange) => {
      const id = ++requestId.current;
      setRange(next);
      setLoading(true);
      setError("");
      try {
        const result = await fetchApi<T>(`${endpoint}?${new URLSearchParams({ from: next.from, to: next.to })}`);
        // Abaikan respons lama kalau filter sudah diganti lagi.
        if (id === requestId.current) setData(result);
      } catch (err) {
        if (id !== requestId.current) return;
        setData(null);
        setError(getErrorMessage(err));
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [endpoint]
  );

  useEffect(() => {
    const init = async () => {
      await load(getPresetRange(initialPreset));
    };
    void init();
  }, [load, initialPreset]);

  return { range, data, loading, error, load };
}
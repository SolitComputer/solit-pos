"use client";

import { useEffect, useState } from "react";
import type { BankAccount, BankAccountHistoryRow } from "@/lib/bankAccounts";

const formatAccount = (a: BankAccount) => `${a.bank_name} · ${a.account_number} · a.n. ${a.account_holder}`;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });

export function BankAccountHistory({ userId }: { userId: string }) {
  const [rows, setRows] = useState<BankAccountHistoryRow[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/attendance/bank-accounts/history?user_id=${userId}`);
        const d = await res.json();
        if (cancelled) return;
        if (d.success) setRows(d.data);
        else setError(d.message || "Gagal memuat riwayat");
      } catch {
        if (!cancelled) setError("Gagal memuat riwayat");
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [userId]);

  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Riwayat Perubahan</p>
      {error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : !rows ? (
        <p className="text-xs text-gray-400">Memuat...</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-gray-400">Belum ada perubahan</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.id} className="text-[11px] break-words">
              <p className="font-bold text-gray-700">
                {r.changed_by_name || "Tidak diketahui"}
                <span className="font-normal text-gray-400"> · {formatTime(r.changed_at)} WIB</span>
              </p>
              <p className="text-gray-500">Lama: {r.old ? formatAccount(r.old) : "belum diisi"}</p>
              <p className="text-gray-700">Baru: {formatAccount(r.new)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

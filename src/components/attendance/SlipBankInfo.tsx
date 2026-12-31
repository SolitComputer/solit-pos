"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { canRefreshBankSnapshot, isSameBankAccount, type SlipBank } from "@/lib/bankAccounts";
import { BankAccountForm } from "./BankAccountForm";
import { BankAccountHistory } from "./BankAccountHistory";

type SlipBankMap = Record<string, SlipBank>;

// Rekening semua slip di bulan terpilih. `slips` ikut jadi dependency supaya
// rekening dimuat ulang setiap daftar slip di-refresh (finalisasi, kirim, dst).
export function useSlipBanks(slips: readonly unknown[], year: number, month: number, enabled: boolean) {
  const [state, setState] = useState<{ banks: SlipBankMap; error: boolean }>({ banks: {}, error: false });
  const [version, setVersion] = useState(0);
  const hasSlips = slips.length > 0;

  useEffect(() => {
    if (!enabled || !hasSlips) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/attendance/salary-slip/bank?year=${year}&month=${month}`);
        const d = await res.json();
        if (cancelled) return;
        if (d.success) setState({ banks: d.data, error: false });
        else setState({ banks: {}, error: true });
      } catch {
        if (!cancelled) setState({ banks: {}, error: true });
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [slips, hasSlips, year, month, enabled, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { banks: state.banks, error: state.error, reload };
}

/** Teks tambahan untuk konfirmasi Finalisasi/Kirim. Tidak memblokir. */
export function emptyBankWarning(bank?: SlipBank): string {
  return bank && !bank.snapshot && !bank.current
    ? "PERINGATAN: rekening karyawan ini belum diisi.\n\n"
    : "";
}

export function SlipBankInfo({ slipId, userId, userName, isFinal, bank, error, viewerRole, onChanged }: {
  slipId: string;
  userId: string;
  userName: string;
  isFinal: boolean;
  bank?: SlipBank;
  error: boolean;
  viewerRole?: string;
  onChanged: () => void;
}) {
  const [panel, setPanel] = useState<"edit" | "history" | null>(null);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!bank) {
    return (
      <div className="col-span-2 md:col-span-1 px-4 sm:px-5 py-3 text-[11px] text-gray-600">
        {error ? "Data rekening gagal dimuat" : "Memuat rekening..."}
      </div>
    );
  }

  const shown = bank.snapshot ?? bank.current;
  const upToDate = isSameBankAccount(bank.snapshot, bank.current);

  const copyNumber = async () => {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.account_number);
      setCopied(true);
    } catch {
      alert("Gagal menyalin. Salin nomor rekening secara manual.");
    }
  };

  const refreshSnapshot = async () => {
    if (!confirm(`Ganti rekening di slip final ${userName} dengan rekening terbaru? Data gaji tidak berubah.`)) return;
    setRefreshing(true);
    try {
      const res = await fetch("/api/attendance/salary-slip/bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slip_id: slipId }),
      });
      const d = await res.json();
      if (d.success) onChanged();
      else alert(d.message || "Gagal memperbarui rekening slip");
    } catch {
      alert("Gagal memperbarui rekening slip");
    } finally {
      setRefreshing(false);
    }
  };

  const togglePanel = (next: "edit" | "history") => setPanel((p) => (p === next ? null : next));
  const badge = "text-[10px] font-bold px-2 py-0.5 rounded-full border";
  const canRefresh = isFinal && canRefreshBankSnapshot(viewerRole);
  const linkButton =
    "inline-flex items-center min-h-10 md:min-h-0 text-[11px] font-bold text-blue-700 hover:underline disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed";

  return (
    <>
      <div className="col-span-2 md:col-span-1 min-w-0 px-4 sm:px-5 py-3">
        <p className="text-[10px] font-bold text-gray-600 uppercase tracking-wide">Rekening</p>
        {shown ? (
          <>
            <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
              <p className="text-sm font-bold text-gray-800 min-w-0 break-all">
                {shown.bank_name} · <span className="font-mono">{shown.account_number}</span>
              </p>
              <button
                onClick={copyNumber}
                title="Salin nomor rekening"
                className="h-10 md:h-6 px-3 md:px-2 bg-blue-50 text-blue-700 border border-blue-200 text-[11px] md:text-[10px] font-bold rounded-lg hover:bg-blue-100 transition inline-flex items-center gap-1"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied ? "Tersalin" : "Salin"}
              </button>
            </div>
            <p className="mt-0.5 text-[11px] text-gray-600 break-words">a.n. {shown.account_holder}</p>
          </>
        ) : (
          <button
            onClick={() => togglePanel("edit")}
            aria-expanded={panel === "edit"}
            className="mt-1 min-h-10 md:min-h-0 inline-flex items-center text-[11px] font-bold px-3 md:px-2.5 py-1 rounded-full border bg-amber-100 text-amber-700 border-amber-200"
          >
            Rekening belum diisi
          </button>
        )}
        {(shown || canRefresh) && (
          <div className="mt-0.5 flex items-center gap-x-3 gap-y-1 flex-wrap">
            {shown && isFinal && !bank.snapshot && (
              <span className={`${badge} bg-gray-100 text-gray-600 border-gray-200`}>rekening saat ini</span>
            )}
            {bank.snapshot && !upToDate && (
              <span className={`${badge} bg-amber-100 text-amber-700 border-amber-200`}>rekening terbaru berbeda</span>
            )}
            {shown && (
              <>
                <button onClick={() => togglePanel("edit")} aria-expanded={panel === "edit"} className={linkButton}>
                  Edit
                </button>
                <button onClick={() => togglePanel("history")} aria-expanded={panel === "history"} className={linkButton}>
                  Riwayat
                </button>
              </>
            )}
            {canRefresh && (
              <button
                onClick={refreshSnapshot}
                disabled={refreshing || !bank.current || upToDate}
                title={!bank.current
                  ? "Rekening karyawan belum diisi"
                  : upToDate ? "Slip sudah memakai rekening terbaru" : "Ganti salinan di slip dengan rekening terbaru"}
                className={linkButton}
              >
                {refreshing ? "Memperbarui..." : "Perbarui rekening"}
              </button>
            )}
          </div>
        )}
      </div>
      {panel && (
        <div className="col-span-full md:order-last min-w-0 px-4 sm:px-5 py-3 border-t border-gray-200">
          {panel === "edit" ? (
            <BankAccountForm
              userId={userId}
              slipId={slipId}
              initial={bank.current}
              note={bank.snapshot
                ? "Yang diubah adalah rekening karyawan. Salinan di slip final ini tetap, sampai ADMIN menekan Perbarui rekening."
                : undefined}
              onSaved={() => { setPanel(null); onChanged(); }}
              onCancel={() => setPanel(null)}
            />
          ) : (
            <BankAccountHistory userId={userId} />
          )}
        </div>
      )}
    </>
  );
}

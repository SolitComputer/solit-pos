"use client";

import { useId, useState, type FormEvent } from "react";
import { parseBankAccount, type BankAccount } from "@/lib/bankAccounts";

const BANK_SUGGESTIONS = [
  "BCA", "BRI", "BNI", "MANDIRI", "BSI", "CIMB NIAGA", "PERMATA", "DANAMON",
  "BTN", "BPD DIY", "BJB", "JAGO", "SEABANK", "BLU BCA", "NEO COMMERCE",
  "DANA", "GOPAY",
];

const INPUT_CLASS =
  "w-full h-10 border border-gray-200 rounded-xl px-3 text-xs bg-white text-gray-800 focus:outline-none focus:border-blue-400";
const LABEL_CLASS = "text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5 block";

// Form isi/edit rekening. slipId dikirim kalau dibuka dari kartu slip, supaya
// rekening karyawan nonaktif tetap bisa diisi untuk pembayaran gaji terakhir.
export function BankAccountForm({ userId, slipId, initial, note, onSaved, onCancel }: {
  userId: string;
  slipId?: string;
  initial: BankAccount | null;
  note?: string;
  onSaved: (account: BankAccount) => void;
  onCancel: () => void;
}) {
  const formId = useId();
  const [bankName, setBankName] = useState(initial?.bank_name ?? "");
  const [accountNumber, setAccountNumber] = useState(initial?.account_number ?? "");
  const [accountHolder, setAccountHolder] = useState(initial?.account_holder ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseBankAccount({
      bank_name: bankName,
      account_number: accountNumber,
      account_holder: accountHolder,
    });
    if (!parsed.ok) { setError(parsed.message); return; }

    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/attendance/bank-accounts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, slip_id: slipId, ...parsed.account }),
      });
      const d = await res.json();
      if (!d.success) { setError(d.message || "Gagal menyimpan rekening"); return; }
      onSaved(parsed.account);
    } catch {
      setError("Terjadi kesalahan jaringan — coba lagi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <label htmlFor={`${formId}-bank`} className={LABEL_CLASS}>Bank *</label>
          <input
            id={`${formId}-bank`}
            list={`${formId}-banks`}
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            maxLength={50}
            autoComplete="off"
            autoFocus
            placeholder="BCA"
            className={`${INPUT_CLASS} uppercase`}
          />
          <datalist id={`${formId}-banks`}>
            {BANK_SUGGESTIONS.map((b) => <option key={b} value={b} />)}
          </datalist>
        </div>
        <div>
          <label htmlFor={`${formId}-number`} className={LABEL_CLASS}>No. Rekening *</label>
          <input
            id={`${formId}-number`}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/[^0-9]/g, "").slice(0, 30))}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0123456789"
            className={`${INPUT_CLASS} font-mono`}
          />
        </div>
        <div>
          <label htmlFor={`${formId}-holder`} className={LABEL_CLASS}>Atas Nama *</label>
          <input
            id={`${formId}-holder`}
            value={accountHolder}
            onChange={(e) => setAccountHolder(e.target.value)}
            maxLength={100}
            autoComplete="off"
            placeholder="Nama di buku rekening"
            className={INPUT_CLASS}
          />
        </div>
      </div>
      {note && <p className="text-[11px] text-gray-500">{note}</p>}
      {error && (
        <p role="alert" className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-xl">{error}</p>
      )}
      <div className="flex gap-2 justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="h-9 px-4 bg-gray-100 border border-gray-200 rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-200 transition disabled:opacity-50"
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={saving}
          className="h-9 px-4 bg-blue-600 rounded-xl text-xs font-bold text-white hover:bg-blue-700 transition disabled:opacity-50"
        >
          {saving ? "Menyimpan..." : "Simpan"}
        </button>
      </div>
    </form>
  );
}

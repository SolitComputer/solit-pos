"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { isPKLRole } from "@/lib/permissions";
import type { BankAccount, EmployeeBankRow } from "@/lib/bankAccounts";
import { BankAccountForm } from "./BankAccountForm";
import { BankAccountHistory } from "./BankAccountHistory";

type GroupFilter = "karyawan" | "pkl" | "all";
type OpenPanel = { userId: string; type: "edit" | "history" } | null;

const GROUPS: { id: GroupFilter; label: string }[] = [
  { id: "karyawan", label: "Karyawan" },
  { id: "pkl", label: "PKL" },
  { id: "all", label: "Semua" },
];

const ROW_GRID =
  "sm:grid sm:grid-cols-[minmax(0,1.5fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_90px_130px] sm:gap-3 sm:items-center";

// Role kosong ("") = PKL, sama seperti tab Gaji PKL.
const isPklGroup = (role: string) => !role || isPKLRole(role);

export function BankAccountsModal({ onClose, onChanged }: {
  onClose: () => void;
  onChanged: () => void;
}) {
  const [rows, setRows] = useState<EmployeeBankRow[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<GroupFilter>("all");
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [panel, setPanel] = useState<OpenPanel>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/attendance/bank-accounts");
        const d = await res.json();
        if (cancelled) return;
        if (d.success) setRows(d.data);
        else setError(d.message || "Gagal memuat data rekening");
      } catch {
        if (!cancelled) setError("Gagal memuat data rekening");
      }
    };
    void load();
    return () => { cancelled = true; };
  }, []);

  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return (rows ?? []).filter((r) => {
      if (keyword && !r.name.toLowerCase().includes(keyword)) return false;
      if (group !== "all" && isPklGroup(r.role) !== (group === "pkl")) return false;
      // Baris yang sedang dibuka tetap tampil walau baru saja terisi.
      return !onlyEmpty || !r.account || panel?.userId === r.user_id;
    });
  }, [rows, search, group, onlyEmpty, panel]);

  const emptyCount = (rows ?? []).filter((r) => !r.account).length;

  const handleSaved = (userId: string, account: BankAccount) => {
    setRows((prev) => prev?.map((r) => (r.user_id === userId ? { ...r, account } : r)) ?? prev);
    setPanel(null);
    onChanged();
  };

  const togglePanel = (userId: string, type: "edit" | "history") =>
    setPanel((p) => (p?.userId === userId && p.type === type ? null : { userId, type }));

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/50">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Data Rekening"
        className="bg-white rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-4 border-b border-gray-100">
          <div>
            <p className="font-bold text-sm text-gray-800">Data Rekening</p>
            <p className="text-[11px] text-gray-400 mt-0.5">
              Diisi sekali per karyawan, otomatis tampil di slip setiap bulan
              {rows && ` · ${emptyCount} belum diisi`}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-gray-100 text-gray-600 hover:bg-gray-200 transition flex-shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap px-4 sm:px-5 py-3 border-b border-gray-100">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama..."
            aria-label="Cari nama"
            className="w-full sm:w-56 h-9 border border-gray-200 rounded-xl px-3 text-xs bg-white text-gray-800"
          />
          <div className="flex items-center gap-0.5 bg-gray-100 p-1 rounded-xl">
            {GROUPS.map((g) => (
              <button
                key={g.id}
                onClick={() => setGroup(g.id)}
                aria-pressed={group === g.id}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${group === g.id
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
                  }`}
              >
                {g.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 cursor-pointer">
            <input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} />
            Belum diisi
          </label>
          {rows && <span className="ml-auto text-[10px] font-bold text-gray-400">{visible.length} orang</span>}
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-4">
          {error ? (
            <p className="bg-red-50 border border-red-200 text-red-700 text-xs px-3.5 py-3 rounded-xl mt-4">{error}</p>
          ) : !rows ? (
            <p className="text-xs text-gray-400 text-center py-10">Memuat data rekening...</p>
          ) : visible.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-10">Tidak ada karyawan yang cocok</p>
          ) : (
            <>
              <div className={`hidden ${ROW_GRID} sticky top-0 bg-white border-b border-gray-100 py-2.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider`}>
                <span>Nama</span>
                <span>Bank</span>
                <span>No. Rekening</span>
                <span>Atas Nama</span>
                <span>Status</span>
                <span className="text-right">Aksi</span>
              </div>
              {visible.map((r) => {
                const open = panel?.userId === r.user_id ? panel.type : null;
                return (
                  <Fragment key={r.user_id}>
                    <div className={`${ROW_GRID} py-3 border-b border-gray-100 text-xs text-gray-700 space-y-1 sm:space-y-0`}>
                      <div className="min-w-0">
                        <p className="font-bold text-gray-800 break-words">{r.name}</p>
                        <p className="text-[10px] text-gray-400">{r.role ? r.role.replace(/_/g, " ") : "Belum ada role"}</p>
                      </div>
                      <Cell label="Bank" value={r.account?.bank_name} />
                      <Cell label="No. Rekening" value={r.account?.account_number} mono />
                      <Cell label="Atas Nama" value={r.account?.account_holder} />
                      <div>
                        <span className={`inline-flex text-[10px] font-bold px-2.5 py-1 rounded-full border ${r.account
                          ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                          : "bg-amber-100 text-amber-700 border-amber-200"
                          }`}>
                          {r.account ? "Terisi" : "Belum diisi"}
                        </span>
                      </div>
                      <div className="flex gap-1.5 sm:justify-end">
                        <button
                          onClick={() => togglePanel(r.user_id, "edit")}
                          aria-expanded={open === "edit"}
                          className="px-3 py-1.5 bg-blue-600 text-white text-[10px] font-bold rounded-lg hover:bg-blue-700 transition"
                        >
                          {r.account ? "Edit" : "Isi"}
                        </button>
                        <button
                          onClick={() => togglePanel(r.user_id, "history")}
                          aria-expanded={open === "history"}
                          className="px-3 py-1.5 bg-gray-100 text-gray-600 border border-gray-200 text-[10px] font-bold rounded-lg hover:bg-gray-200 transition"
                        >
                          Riwayat
                        </button>
                      </div>
                    </div>
                    {open && (
                      <div className="py-3 border-b border-gray-100">
                        {open === "edit" ? (
                          <BankAccountForm
                            userId={r.user_id}
                            initial={r.account}
                            onSaved={(account) => handleSaved(r.user_id, account)}
                            onCancel={() => setPanel(null)}
                          />
                        ) : (
                          <BankAccountHistory userId={r.user_id} />
                        )}
                      </div>
                    )}
                  </Fragment>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Cell({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  return (
    <p className={`min-w-0 break-words ${value ? "" : "hidden sm:block text-gray-400"}`}>
      <span className="sm:hidden text-gray-400">{label}: </span>
      <span className={mono ? "font-mono" : ""}>{value ?? "-"}</span>
    </p>
  );
}

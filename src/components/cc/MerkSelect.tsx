// src/components/cc/MerkSelect.tsx
"use client";

import { useEffect, useRef, useState } from "react";

// Dropdown merk single-select + search. Dipakai di form "Tambah konten" & modal CC.
export default function MerkSelect({
  value,
  options,
  onChange,
  loading = false,
  disabled = false,
  className = "",
  placeholder = "— Pilih Merk —",
}: {
  value: string;
  options: string[];
  onChange: (merk: string) => void;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  // klik di luar → tutup
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const needle = q.trim().toLowerCase();
  const filtered = needle ? options.filter((o) => o.toLowerCase().includes(needle)) : options;

  const pick = (m: string) => {
    onChange(m);
    setOpen(false);
    setQ("");
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={disabled || loading}
        onClick={() => setOpen((v) => !v)}
        className={
          className ||
          "flex w-full items-center justify-between rounded-xl border border-gray-200 bg-white py-2.5 pl-3 pr-3 text-sm font-bold text-gray-800 outline-none transition focus:ring-4 focus:ring-gray-900/5 disabled:opacity-50"
        }
      >
        <span className="truncate">{loading ? "Memuat merk…" : value || placeholder}</span>
        <svg
          className="ml-1 flex-shrink-0 text-gray-400"
          width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="absolute z-30 mt-1 max-h-72 w-full min-w-[12rem] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
          <div className="sticky top-0 border-b border-gray-100 bg-white p-2">
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari merk…"
              className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm outline-none focus:ring-4 focus:ring-gray-900/5"
            />
          </div>
          <div className="max-h-56 overflow-y-auto py-1">
            {value && (
              <button
                type="button"
                onClick={() => pick("")}
                className="flex w-full items-center px-3 py-1.5 text-left text-sm text-gray-400 transition hover:bg-gray-50"
              >
                — Kosongkan —
              </button>
            )}
            {filtered.length === 0 ? (
              <p className="px-3 py-3 text-center text-xs text-gray-400">Tidak ada merk cocok.</p>
            ) : (
              filtered.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => pick(m)}
                  className={`flex w-full items-center px-3 py-1.5 text-left text-sm transition hover:bg-gray-50 ${
                    m === value ? "bg-gray-900 font-bold text-white hover:bg-gray-900" : "text-gray-700"
                  }`}
                >
                  {m}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
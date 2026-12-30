"use client";
// src/components/cashflow/PosPengeluaranSelect.tsx
// Dropdown Kelompok (Operasional/Perbelanjaan) + Pos. Dipakai di Cashflow
// (Tambah/Edit Uang Keluar) dan Pengajuan Dana (form Ajukan & edit Admin).

import {
  KELOMPOK_PENGELUARAN,
  KELOMPOK_NON_BIAYA,
  KELOMPOK_NON_BIAYA_LABEL,
  POS_BY_KELOMPOK,
  isKelompok,
  isKelompokPengajuan,
  isPosOf,
  type KelompokPengajuan,
  type PosPengeluaran,
} from "@/lib/posPengeluaran";

export type PosValue = { kelompok: KelompokPengajuan | null; pos: PosPengeluaran | null };
export const EMPTY_POS: PosValue = { kelompok: null, pos: null };

export default function PosPengeluaranSelect({
  value,
  onChange,
  required = false,
  allowNonBiaya = false,
  disabled = false,
  idPrefix,
  selectClassName = "w-full px-3 py-2.5 text-sm font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-400/20 transition disabled:opacity-60",
  labelClassName = "block text-xs font-bold text-slate-700 mb-2",
}: {
  value: PosValue;
  onChange: (next: PosValue) => void;
  required?: boolean;
  allowNonBiaya?: boolean; // khusus Pengajuan Dana
  disabled?: boolean;
  idPrefix: string;
  selectClassName?: string;
  labelClassName?: string;
}) {
  const kelompok = value.kelompok;
  const posOptions = isKelompok(kelompok) ? POS_BY_KELOMPOK[kelompok] : null;
  // ⬅️ UPDATE: label dropdown kedua ikut kelompok (Divisi / Jenis Belanja / Jenis).
  const labelPos = kelompok === "OPERASIONAL" ? "Divisi" : kelompok === "NON_BISNIS" ? "Jenis" : "Jenis Belanja";

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={`${idPrefix}-kelompok`} className={labelClassName}>
          Kelompok Pengeluaran {required && <span className="text-red-500">*</span>}
        </label>
        <select
          id={`${idPrefix}-kelompok`}
          value={kelompok ?? ""}
          required={required}
          disabled={disabled}
          onChange={(e) => {
            const k = e.target.value;
            // Ganti kelompok → pos lama dikosongkan (daftar pos-nya beda).
            onChange({ kelompok: isKelompokPengajuan(k) ? k : null, pos: null });
          }}
          className={selectClassName}
        >
          <option value="" disabled>Pilih kelompok…</option>
          {(Object.keys(KELOMPOK_PENGELUARAN) as (keyof typeof KELOMPOK_PENGELUARAN)[]).map((k) => (
            <option key={k} value={k}>{KELOMPOK_PENGELUARAN[k]}</option>
          ))}
          {allowNonBiaya && <option value={KELOMPOK_NON_BIAYA}>{KELOMPOK_NON_BIAYA_LABEL}</option>}
        </select>
      </div>
      {posOptions && isKelompok(kelompok) && (
        <div>
          <label htmlFor={`${idPrefix}-pos`} className={labelClassName}>
                      {labelPos} {required && <span className="text-red-500">*</span>}
          </label>
          <select
            id={`${idPrefix}-pos`}
            value={value.pos ?? ""}
            required={required}
            disabled={disabled}
            onChange={(e) => {
              const p = e.target.value;
              onChange({ kelompok, pos: isPosOf(kelompok, p) ? p : null });
            }}
            className={selectClassName}
          >
                       <option value="" disabled>Pilih {labelPos.toLowerCase()}…</option>
            {Object.entries(posOptions).map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
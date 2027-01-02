// src/components/laporan-sales-online/DateRangeFilter.tsx
"use client";

import { getPresetRange, type DateRange, type RangePreset } from "@/lib/laporan-sales-online";

const PRESETS: { key: RangePreset; label: string }[] = [
  { key: "today", label: "Hari ini" },
  { key: "week", label: "Minggu ini" },
  { key: "month", label: "Bulan ini" },
];

const DATE_INPUT_CLASS =
  "h-10 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-400 dark:[color-scheme:dark]";

export default function DateRangeFilter({
  range,
  onChange,
}: {
  range: DateRange;
  onChange: (range: DateRange) => void;
}) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <div className="flex bg-gray-50 rounded-full border border-gray-100 p-0.5 self-start">
        {PRESETS.map(({ key, label }) => {
          const preset = getPresetRange(key);
          const active = preset.from === range.from && preset.to === range.to;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(preset)}
              className={`px-3.5 py-2 text-xs font-medium rounded-full whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 ${
                active ? "bg-violet-600 text-white" : "text-gray-600 hover:text-gray-900"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 lg:w-80">
        <input
          type="date"
          aria-label="Dari tanggal"
          value={range.from}
          max={range.to}
          onChange={(e) => e.target.value && onChange({ ...range, from: e.target.value })}
          className={DATE_INPUT_CLASS}
        />
        <span className="text-xs text-gray-500">s/d</span>
        <input
          type="date"
          aria-label="Sampai tanggal"
          value={range.to}
          min={range.from}
          onChange={(e) => e.target.value && onChange({ ...range, to: e.target.value })}
          className={DATE_INPUT_CLASS}
        />
      </div>
    </div>
  );
}
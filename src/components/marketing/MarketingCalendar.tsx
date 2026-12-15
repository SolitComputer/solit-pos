"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

function toYMD(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

interface MarketingCalendarProps {
  value: string;
  onChange: (date: string) => void;
}

export default function MarketingCalendar({ value, onChange }: MarketingCalendarProps) {
  const selected = new Date(value + "T00:00:00");
  const selY = selected.getFullYear();
  const selM = selected.getMonth();
  const selD = selected.getDate();

  const now = new Date();
  const todayY = now.getFullYear();
  const todayM = now.getMonth();
  const todayD = now.getDate();

  const [viewY, setViewY] = useState(selY);
  const [viewM, setViewM] = useState(selM);

  const daysInMonth = getDaysInMonth(viewY, viewM);
  const firstDow = new Date(viewY, viewM, 1).getDay();

  const prevMonth = viewM === 0 ? 11 : viewM - 1;
  const prevYear = viewM === 0 ? viewY - 1 : viewY;
  const daysInPrev = getDaysInMonth(prevYear, prevMonth);

  const cells: { day: number; month: number; year: number; dim: boolean }[] = [];

  for (let i = firstDow - 1; i >= 0; i--) {
    cells.push({ day: daysInPrev - i, month: prevMonth, year: prevYear, dim: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, month: viewM, year: viewY, dim: false });
  }
  const remaining = 7 - (cells.length % 7);
  if (remaining < 7) {
    const nextMonth = viewM === 11 ? 0 : viewM + 1;
    const nextYear = viewM === 11 ? viewY + 1 : viewY;
    for (let d = 1; d <= remaining; d++) {
      cells.push({ day: d, month: nextMonth, year: nextYear, dim: true });
    }
  }

  const goMonth = (delta: number) => {
    let m = viewM + delta;
    let y = viewY;
    if (m < 0) { m = 11; y--; }
    if (m > 11) { m = 0; y++; }
    setViewM(m);
    setViewY(y);
  };

  return (
    <div className="bg-surface border border-line rounded-xl p-3 sm:p-4 w-full max-w-[280px] select-none">
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          onClick={() => goMonth(-1)}
          className="p-1 rounded-lg hover:bg-surface-2 text-fg-muted hover:text-fg transition"
          aria-label="Bulan sebelumnya"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-sm font-bold text-fg">
          {MONTH_NAMES[viewM]} {viewY}
        </span>
        <button
          type="button"
          onClick={() => goMonth(1)}
          className="p-1 rounded-lg hover:bg-surface-2 text-fg-muted hover:text-fg transition"
          aria-label="Bulan berikutnya"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 text-center mb-1">
        {DAY_NAMES.map((d) => (
          <span key={d} className="text-[10px] font-semibold text-fg-subtle uppercase py-1">
            {d}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 text-center gap-y-0.5">
        {cells.map((c, i) => {
          const isSelected = !c.dim && c.day === selD && c.month === selM && c.year === selY;
          const isToday = c.day === todayD && c.month === todayM && c.year === todayY;

          return (
            <button
              key={i}
              type="button"
              onClick={() => onChange(toYMD(c.year, c.month, c.day))}
              className={[
                "relative w-8 h-8 mx-auto rounded-full text-xs font-medium transition-all",
                isSelected
                  ? "bg-primary text-primary-fg font-bold"
                  : c.dim
                    ? "text-fg-subtle/40 hover:bg-surface-2 hover:text-fg-subtle"
                    : "text-fg hover:bg-primary/10",
                isToday && !isSelected ? "ring-1 ring-primary/40" : "",
              ].join(" ")}
            >
              {c.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

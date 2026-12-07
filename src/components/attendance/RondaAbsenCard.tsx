"use client";

import { useEffect, useState } from "react";
import { Moon } from "lucide-react";

type RondaToday = {
  date: string;
  scheduled: boolean;
  scheduledTime: string | null;
  rondaInAt: string | null;
  rondaOutAt: string | null;
  nextAction: "IN" | "OUT" | "DONE" | "NOT_SCHEDULED";
};

const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) : "–";

export default function RondaAbsenCard() {
  const [today, setToday] = useState<RondaToday | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const now = new Date();
        const r = await fetch(`/api/attendance/ronda?year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
        const d = await r.json();
        if (d.success) setToday(d.data?.today ?? null);
      } catch { /* ignore */ } finally { setLoading(false); }
    })();
  }, []);

  // Hanya tampil kalau user memang dijadwalkan ronda hari ini.
  if (loading || !today || !today.scheduled) return null;

  const goRonda = () => { window.location.href = "/face-verify?mode=ronda&from=/dashboard/attendance"; };
  const action = today.nextAction;

  return (
    <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-blue-50 p-4 flex items-center justify-between gap-3 shadow-sm">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-11 h-11 rounded-xl bg-indigo-100 flex items-center justify-center flex-shrink-0">
          <Moon size={20} className="text-indigo-600" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full border bg-indigo-100 border-indigo-200 text-indigo-700">
              <Moon size={11} /> Absen Ronda
            </span>
            {today.scheduledTime && <span className="text-[10px] text-gray-400 font-semibold">jadwal mulai {today.scheduledTime} WIB</span>}
          </div>
          <p className="text-sm font-bold text-gray-800 mt-1">
            {action === "IN" && "Belum absen masuk ronda"}
            {action === "OUT" && `Masuk ronda ${fmtTime(today.rondaInAt)} — belum absen pulang`}
            {action === "DONE" && "Ronda hari ini selesai"}
          </p>
          {action === "DONE" && (
            <p className="text-[11px] text-gray-400 font-semibold mt-0.5">
              Masuk {fmtTime(today.rondaInAt)} · Pulang {fmtTime(today.rondaOutAt)}
            </p>
          )}
        </div>
      </div>

      {action !== "DONE" ? (
        <button onClick={goRonda}
          className="flex-shrink-0 text-xs font-bold text-white bg-gradient-to-r from-indigo-600 to-blue-700 px-4 py-2.5 rounded-xl shadow-md hover:shadow-lg transition-all whitespace-nowrap">
          {action === "IN" ? "Absen Masuk Ronda →" : "Absen Pulang Ronda →"}
        </button>
      ) : (
        <span className="flex-shrink-0 text-xs font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl">✓ Selesai</span>
      )}
    </div>
  );
}
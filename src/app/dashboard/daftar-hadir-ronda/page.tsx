"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Moon, ChevronLeft, ChevronRight, Search } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";

type RondaRecord = {
  user_id: string;
  user_name: string;
  user_role: string;
  ronda_date: string;
  scheduled: string;        // "20:00"
  in_at: string | null;
  out_at: string | null;
  late: boolean;
  credit: 0 | 0.5 | 1;
};

const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const initials = (n: string) => n.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase();
const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) : "–";

export default function DaftarHadirRondaPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1); // 1-indexed
  const [records, setRecords] = useState<RondaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  // ✅ NEW — absen manual ronda (admin/kepala divisi)
  const [canManage, setCanManage] = useState(false);
  const [manualTarget, setManualTarget] = useState<RondaRecord | null>(null);
  const [manualStatus, setManualStatus] = useState<"TEPAT" | "TELAT">("TEPAT");
  const [manualSaving, setManualSaving] = useState(false);
  const [manualError, setManualError] = useState("");

  const fetchRecords = useCallback(() => {
    setLoading(true);
    fetch(`/api/attendance/ronda?year=${year}&month=${month}`)
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          setRecords(d.data?.records ?? []);
          setCanManage(!!d.data?.canManage); // ✅ dari server (hanya admin/kepala divisi)
        }
      })
      .catch(() => { })
      .finally(() => setLoading(false));
  }, [year, month]);

  useEffect(() => { fetchRecords(); }, [fetchRecords]);

  const submitManual = async () => {
    if (!manualTarget) return;
    setManualSaving(true); setManualError("");
    try {
      const r = await fetch("/api/attendance/ronda-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: manualTarget.user_id, ronda_date: manualTarget.ronda_date, status: manualStatus }),
      });
      const d = await r.json();
      if (!d.success) { setManualError(d.message || "Gagal menyimpan"); return; }
      setManualTarget(null); setManualStatus("TEPAT");
      fetchRecords();
    } catch {
      setManualError("Gagal menyimpan absen manual");
    } finally {
      setManualSaving(false);
    }
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? records.filter(r => r.user_name.toLowerCase().includes(q)) : records;
    return [...list].sort((a, b) => b.ronda_date.localeCompare(a.ronda_date) || a.user_name.localeCompare(b.user_name));
  }, [records, search]);

  const stats = useMemo(() => ({
    scheduled: records.length,
    onTime: records.filter(r => r.credit === 1).length,
    late: records.filter(r => r.credit === 0.5).length,
    absent: records.filter(r => r.credit === 0).length,
    totalCredit: records.reduce((s, r) => s + r.credit, 0),
  }), [records]);

  const badge = (r: RondaRecord) =>
    r.credit === 1
      ? { t: "Tepat +1", c: "bg-emerald-50 text-emerald-700 border-emerald-200" }
      : r.credit === 0.5
        ? { t: "Telat +½", c: "bg-amber-50 text-amber-700 border-amber-200" }
        : { t: "Tidak Absen 0", c: "bg-red-50 text-red-600 border-red-200" };

  return (
    <DashboardLayout>
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-100 flex items-center justify-center">
            <Moon size={22} className="text-indigo-600" />
          </div>
          <div>
            <h1 className="text-lg font-black text-gray-800">Daftar Hadir Ronda</h1>
            <p className="text-xs text-gray-400 font-semibold">Khusus ronda — terpisah dari daftar hadir kerja biasa</p>
          </div>
        </div>
        <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-2 py-1 shadow-sm">
          <button onClick={() => shiftMonth(-1)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500"><ChevronLeft size={16} /></button>
          <span className="text-xs font-black text-gray-700 w-28 text-center">{MONTH_NAMES[month - 1]} {year}</span>
          <button onClick={() => shiftMonth(1)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500"><ChevronRight size={16} /></button>
        </div>
      </div>

      {/* Stat */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total Ronda", value: stats.scheduled, sub: "dijadwalkan", cls: "from-indigo-50 to-blue-100 text-indigo-700" },
          { label: "Tepat Waktu", value: stats.onTime, sub: "+1 / ronda", cls: "from-emerald-50 to-green-100 text-emerald-700" },
          { label: "Telat", value: stats.late, sub: "+½ / ronda", cls: "from-amber-50 to-yellow-100 text-amber-700" },
          { label: "Tidak Absen", value: stats.absent, sub: "0 / ronda", cls: "from-red-50 to-rose-100 text-red-600" },
        ].map(c => (
          <div key={c.label} className={`rounded-2xl bg-gradient-to-br ${c.cls} ring-1 ring-black/5 p-4`}>
            <p className="text-[10px] font-black uppercase tracking-wide opacity-70">{c.label}</p>
            <p className="text-2xl font-black mt-1">{c.value}</p>
            <p className="text-[10px] font-semibold opacity-60">{c.sub}</p>
          </div>
        ))}
      </div>
      <div className="text-xs text-gray-500 font-semibold">
        Total kredit hari kerja dari ronda bulan ini: <span className="text-indigo-700 font-black">+{stats.totalCredit}</span> hari
      </div>

      {/* Search */}
      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300 pointer-events-none" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari nama karyawan..."
          className="w-full h-11 border border-gray-200 rounded-xl pl-9 pr-9 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400/20" />
        {search && <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-300 hover:text-red-500 font-black">×</button>}
      </div>

      {/* List */}
      {loading ? (
        <div className="py-16 text-center text-sm text-gray-400">Memuat...</div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center bg-gray-50 rounded-2xl border border-gray-100">
          <Moon size={26} className="opacity-30 mx-auto" />
          <p className="text-sm text-gray-400 font-semibold mt-2">
            {search ? `Tidak ada ronda untuk "${search}"` : "Belum ada jadwal ronda bulan ini"}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((r, i) => {
            const b = badge(r);
            return (
              <div key={`${r.user_id}_${r.ronda_date}_${i}`} className="bg-white border border-gray-100 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-400 to-indigo-600 flex items-center justify-center text-white text-[10px] font-black flex-shrink-0">{initials(r.user_name)}</span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-black text-gray-800 truncate">{r.user_name}</p>
                    <p className="text-[10px] text-gray-400 font-semibold truncate">
                      {fmtDate(r.ronda_date)} · jadwal {r.scheduled} · masuk {fmtTime(r.in_at)} · pulang {fmtTime(r.out_at)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {/* ✅ NEW — absen manual utk yg belum absen masuk */}
                  {canManage && !r.in_at && (
                    <button onClick={() => { setManualTarget(r); setManualStatus("TEPAT"); setManualError(""); }}
                      className="text-[10px] font-black px-2.5 py-1 rounded-full border border-indigo-200 text-indigo-600 bg-indigo-50 hover:bg-indigo-100 transition">
                      Absen Manual
                    </button>
                  )}
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border ${b.c}`}>{b.t}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ✅ NEW — Modal Absen Ronda Manual */}
      {manualTarget && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={() => !manualSaving && setManualTarget(null)}>
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-indigo-600 to-blue-700 px-5 py-4">
              <p className="text-white font-black text-base">Absen Ronda Manual</p>
              <p className="text-white/70 text-[11px] font-semibold">{manualTarget.user_name} · {fmtDate(manualTarget.ronda_date)}</p>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-gray-500 font-semibold">
                Tandai ronda ini sebagai hadir. Dipakai kalau karyawan nggak bisa absen sendiri (HP error, wajah gagal, dll).
              </p>
              <div>
                <p className="text-[10px] font-black text-gray-500 uppercase tracking-wide mb-1.5">Status kehadiran</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setManualStatus("TEPAT")}
                    className={`py-2.5 rounded-xl text-xs font-black border transition ${manualStatus === "TEPAT" ? "bg-emerald-600 text-white border-emerald-600 shadow" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}>
                    Tepat (+1 hari)
                  </button>
                  <button type="button" onClick={() => setManualStatus("TELAT")}
                    className={`py-2.5 rounded-xl text-xs font-black border transition ${manualStatus === "TELAT" ? "bg-amber-500 text-white border-amber-500 shadow" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}>
                    Telat (+½ hari)
                  </button>
                </div>
              </div>
              {manualError && <div className="bg-red-50 border border-red-200 text-red-600 text-xs px-3 py-2 rounded-xl">{manualError}</div>}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setManualTarget(null)} disabled={manualSaving}
                  className="flex-1 h-10 bg-gray-100 text-gray-600 rounded-xl text-sm font-bold hover:bg-gray-200 transition disabled:opacity-50">Batal</button>
                <button onClick={submitManual} disabled={manualSaving}
                  className="flex-1 h-10 bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-xl text-sm font-black hover:shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2">
                  {manualSaving ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Menyimpan...</> : "Simpan Absen"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    </DashboardLayout>
  );
}
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Moon, ChevronLeft, ChevronRight, ChevronDown, Search } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";

type RondaRecord = {
  user_id: string;
  user_name: string;
  user_role: string;
  ronda_date: string;
  scheduled: string;        // "20:00"
  in_at: string | null;
  out_at: string | null;
  method_in: string | null;   // ✅ FACE / BIOMETRIC / MANUAL_ADMIN (asli dari DB)
  method_out: string | null;
  late: boolean;
  credit: 0 | 0.5 | 1;
};

const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const initials = (n: string) => n.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase();
const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
const fmtDateLong = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" });
const fmtTime = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) : "–";
// ✅ metode absen ASLI — JANGAN ngarang: null = "–"
const methodLabel = (m: string | null): string => m === "FACE" ? "Wajah" : m === "BIOMETRIC" ? "Sidik Jari" : m === "MANUAL_ADMIN" ? "Manual" : "–";
const methodStyle = (m: string | null): string =>
  m === "FACE" ? "bg-blue-50 text-blue-600 border-blue-200"
  : m === "BIOMETRIC" ? "bg-purple-50 text-purple-600 border-purple-200"
  : m === "MANUAL_ADMIN" ? "bg-gray-100 text-gray-500 border-gray-200" : "";
// ✅ Status default absen manual MASUK — samain logikanya sama jalur otomatis (rondaVerification baris 92):
// lewat "batas tepat" (startMs) = TELAT, pas/sebelum batas = TEPAT.
// startMs di-anchor ke ronda_date, sama persis kaya rondaWindowFor() di lib/rondaSchedule.ts baris 68.
const defaultRondaStatus = (ronda_date: string, scheduled: string): "TEPAT" | "TELAT" =>
  Date.now() > Date.parse(`${ronda_date}T${scheduled}:00+07:00`) ? "TELAT" : "TEPAT";

// Tab filter hari ronda (getDay: 0=Min … 6=Sab); -1 = Semua
const DAY_TABS: { v: number; label: string }[] = [
  { v: -1, label: "Semua" }, { v: 1, label: "Sen" }, { v: 2, label: "Sel" }, { v: 3, label: "Rab" },
  { v: 4, label: "Kam" }, { v: 5, label: "Jum" }, { v: 6, label: "Sab" }, { v: 0, label: "Min" },
];
// ─── Gerbang Kalender Bulan (ala halaman Absensi) ───────────────────────────
function RondaMonthSelector({ onSelect }: { onSelect: (year: number, month: number) => void }) {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const years = Array.from({ length: 4 }, (_, i) => today.getFullYear() - 1 + i);
  const MONTH_SHORT = ["JAN", "FEB", "MAR", "APR", "MEI", "JUN", "JUL", "AGU", "SEP", "OKT", "NOV", "DES"];
  return (
    <div className="max-w-2xl mx-auto px-4 py-12 animate-fadeIn">
      <div className="text-center mb-10">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 shadow-lg mb-4"><Moon className="w-8 h-8 text-white" /></div>
        <h1 className="text-3xl font-bold bg-gradient-to-r from-indigo-700 to-violet-800 bg-clip-text text-transparent tracking-tight">Daftar Hadir Ronda</h1>
        <p className="text-sm text-gray-400 mt-2">Pilih bulan untuk melihat absen ronda</p>
      </div>
      <div className="flex items-center justify-center gap-2.5 mb-8">
        <button onClick={() => setYear(y => y - 1)} className="w-10 h-10 flex items-center justify-center rounded-xl bg-white border border-gray-200 text-gray-400 hover:bg-gray-50 transition-all shadow-sm active:scale-95"><ChevronLeft size={16} /></button>
        <div className="flex gap-2 flex-wrap justify-center">{years.map(y => (
          <button key={y} onClick={() => setYear(y)} className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 border ${year === y ? "bg-gradient-to-r from-indigo-600 to-violet-700 text-white border-indigo-600 shadow-md scale-105" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50 hover:scale-105"}`}>{y}</button>
        ))}</div>
        <button onClick={() => setYear(y => y + 1)} className="w-10 h-10 flex items-center justify-center rounded-xl bg-white border border-gray-200 text-gray-400 hover:bg-gray-50 transition-all shadow-sm active:scale-95"><ChevronRight size={16} /></button>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
        {MONTH_NAMES.map((_, idx) => {
          const isCurrent = year === today.getFullYear() && idx === today.getMonth();
          const isFuture = year > today.getFullYear() || (year === today.getFullYear() && idx > today.getMonth());
          return (
            <button key={idx} onClick={() => !isFuture && onSelect(year, idx)} disabled={isFuture}
              className={`relative group flex flex-col items-center justify-center gap-2 py-7 rounded-2xl border transition-all duration-300 ${isCurrent ? "bg-gradient-to-br from-indigo-600 to-violet-700 border-indigo-600 text-white shadow-xl scale-[1.02]" : isFuture ? "bg-gray-50/80 border-gray-100 text-gray-300 cursor-not-allowed" : "bg-white border-gray-200 text-gray-700 hover:border-indigo-600 hover:bg-indigo-50/40 hover:text-indigo-700 hover:scale-105 hover:shadow-lg cursor-pointer shadow-sm"}`}>
              {isCurrent && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 animate-pulse" />}
              <span className="text-4xl font-black tracking-tighter">{String(idx + 1).padStart(2, "0")}</span>
              <span className={`text-[11px] font-semibold uppercase tracking-wide ${isCurrent ? "text-white/70" : isFuture ? "text-gray-300" : "text-gray-400 group-hover:text-indigo-700/60"}`}>{MONTH_SHORT[idx]}</span>
              {isCurrent && <span className="text-[9px] text-emerald-300 font-bold tracking-wider uppercase mt-1">Bulan ini</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function DaftarHadirRondaPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1); // 1-indexed
  const [records, setRecords] = useState<RondaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState(false); // ✅ gerbang kalender: false = pilih bulan dulu
  const [dayFilter, setDayFilter] = useState<number>(new Date().getDay()); // ✅ filter hari ronda (default: hari ini)
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set()); // ✅ dropdown per tanggal
  // ✅ NEW — absen manual ronda (admin/kepala divisi)
  const [canManage, setCanManage] = useState(false);
  const [manualTarget, setManualTarget] = useState<RondaRecord | null>(null);
  const [manualStatus, setManualStatus] = useState<"TEPAT" | "TELAT">("TEPAT");
  const [manualType, setManualType] = useState<"MASUK" | "PULANG">("MASUK"); // ✅ masuk / pulang manual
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

  useEffect(() => { if (picked) fetchRecords(); }, [picked, fetchRecords]);

  const submitManual = async () => {
    if (!manualTarget) return;
    setManualSaving(true); setManualError("");
    try {
      const r = await fetch("/api/attendance/ronda-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: manualTarget.user_id, ronda_date: manualTarget.ronda_date, type: manualType, status: manualStatus }),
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
    let list = records;
    if (dayFilter !== -1) list = list.filter(r => new Date(`${r.ronda_date}T12:00:00`).getDay() === dayFilter);
    if (q) list = list.filter(r => r.user_name.toLowerCase().includes(q));
    return [...list].sort((a, b) => b.ronda_date.localeCompare(a.ronda_date) || a.user_name.localeCompare(b.user_name));
  }, [records, search, dayFilter]);

  // ✅ group per tanggal: 1 kartu = 1 tanggal (dropdown)
  const grouped = useMemo(() => {
    const groups: Record<string, RondaRecord[]> = {};
    for (const r of filtered) (groups[r.ronda_date] ??= []).push(r);
    return Object.entries(groups);
  }, [filtered]); 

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

  // ✅ Belum pilih bulan → tampilkan gerbang kalender dulu
  if (!picked) {
    return (
      <DashboardLayout>
        <RondaMonthSelector onSelect={(y, m) => { setYear(y); setMonth(m + 1); setPicked(true); }} />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <button onClick={() => setPicked(false)} title="Ganti bulan" className="w-9 h-9 flex items-center justify-center rounded-xl bg-white border border-gray-200 text-gray-500 hover:bg-gray-50 shadow-sm flex-shrink-0">
            <ChevronLeft size={18} />
          </button>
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

      {/* Tab filter hari ronda */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {DAY_TABS.map(d => (
          <button key={d.v} onClick={() => setDayFilter(d.v)}
            className={`flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-black border transition ${dayFilter === d.v ? "bg-indigo-600 text-white border-indigo-600 shadow" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}>
            {d.label}
          </button>
        ))}
      </div>

      {/* List per tanggal — dropdown (gaya kartu, sama kaya Jadwal Ronda) */}
      {loading ? (
        <div className="py-16 text-center text-sm text-gray-400">Memuat...</div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center bg-gray-50 rounded-2xl border border-gray-100">
          <Moon size={26} className="opacity-30 mx-auto" />
          <p className="text-sm text-gray-400 font-semibold mt-2">
            {search
              ? `Tidak ada ronda untuk "${search}"`
              : dayFilter !== -1
                ? `Tidak ada jadwal ronda hari ${DAY_TABS.find(d => d.v === dayFilter)?.label} bulan ini`
                : "Belum ada jadwal ronda bulan ini"}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {grouped.map(([dk, items]) => {
            const open = expandedDates.has(dk);
            return (
              <div key={dk} className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
                {/* header tanggal — pencet buat buka/tutup dropdown */}
                <button type="button"
                  onClick={() => setExpandedDates(p => { const n = new Set(p); n.has(dk) ? n.delete(dk) : n.add(dk); return n; })}
                  className="w-full flex items-center justify-between gap-2 px-4 py-3 hover:bg-gray-50/60 transition">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex-shrink-0"><Moon size={16} /></span>
                    <div className="min-w-0 text-left">
                      <p className="text-[12px] font-black text-gray-800">{fmtDateLong(dk)}</p>
                      <p className="text-[10px] text-gray-400 font-semibold truncate">jadwal {items[0].scheduled}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-[9px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-lg whitespace-nowrap">{items.length} orang</span>
                    <ChevronDown size={16} className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
                  </div>
                </button>
                {/* isi dropdown — daftar karyawan di tanggal ini */}
                {open && (
                  <div className="px-3 pb-3 pt-2 space-y-2 border-t border-gray-50">
                    {items.map((r, i) => {
                      const b = badge(r);
                      return (
                        <div key={`${r.user_id}_${r.ronda_date}_${i}`} className="bg-gray-50 rounded-xl px-3 py-2.5">
                          {/* baris 1: nama + status */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-400 to-indigo-600 flex items-center justify-center text-white text-[9px] font-black flex-shrink-0">{initials(r.user_name)}</span>
                              <div className="min-w-0">
                                <p className="text-[12px] font-black text-gray-800 truncate">{r.user_name}</p>
                                <p className="text-[9px] text-gray-400 font-semibold truncate uppercase tracking-wide">{r.user_role}</p>
                              </div>
                            </div>
                            <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border flex-shrink-0 ${b.c}`}>{b.t}</span>
                          </div>
                          {/* baris 2: jam masuk/pulang + metode (asli, "–" kalau kosong) */}
                          <div className="flex items-center gap-x-4 gap-y-1 mt-2 flex-wrap text-[10px] pl-10">
                            <div className="flex items-center gap-1.5">
                              <span className="text-gray-400 font-bold uppercase tracking-wide">Masuk</span>
                              <span className={`font-bold ${r.in_at ? "text-gray-700" : "text-gray-300"}`}>{fmtTime(r.in_at)}</span>
                              {r.method_in && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${methodStyle(r.method_in)}`}>{methodLabel(r.method_in)}</span>}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-gray-400 font-bold uppercase tracking-wide">Pulang</span>
                              <span className={`font-bold ${r.out_at ? "text-gray-700" : "text-gray-300"}`}>{r.out_at ? fmtTime(r.out_at) : "Belum pulang"}</span>
                              {r.method_out && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${methodStyle(r.method_out)}`}>{methodLabel(r.method_out)}</span>}
                            </div>
                          </div>
                          {/* baris 3: aksi absen manual (admin) */}
                          {canManage && (!r.in_at || !r.out_at) && (
                            <div className="flex items-center gap-1.5 mt-2 pl-10">
                              {!r.in_at && (
                                <button onClick={() => { setManualTarget(r); setManualType("MASUK"); setManualStatus(defaultRondaStatus(r.ronda_date, r.scheduled)); setManualError(""); }}
                                  className="text-[10px] font-black px-2.5 py-1 rounded-full border border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition">
                                  + Masuk
                                </button>
                              )}
                              {r.in_at && !r.out_at && (
                                <button onClick={() => { setManualTarget(r); setManualType("PULANG"); setManualError(""); }}
                                  className="text-[10px] font-black px-2.5 py-1 rounded-full border border-indigo-200 text-indigo-600 bg-indigo-50 hover:bg-indigo-100 transition">
                                  + Pulang
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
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
              <p className="text-white font-black text-base">{manualType === "MASUK" ? "Absen Masuk Ronda" : "Absen Pulang Ronda"} Manual</p>
              <p className="text-white/70 text-[11px] font-semibold">{manualTarget.user_name} · {fmtDate(manualTarget.ronda_date)}</p>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-gray-500 font-semibold">
                {manualType === "MASUK"
                  ? "Tandai absen MASUK ronda. Dipakai kalau karyawan nggak bisa absen masuk sendiri (HP error, wajah gagal, dll)."
                  : "Tandai absen PULANG ronda. Dipakai kalau karyawan udah masuk tapi lupa/nggak bisa absen pulang. Skor diambil dari jam masuk, jadi tepat/telat nggak perlu dipilih di sini."}
              </p>
              {manualType === "MASUK" && (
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
              )}
              {manualError && <div className="bg-red-50 border border-red-200 text-red-600 text-xs px-3 py-2 rounded-xl">{manualError}</div>}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setManualTarget(null)} disabled={manualSaving}
                  className="flex-1 h-10 bg-gray-100 text-gray-600 rounded-xl text-sm font-bold hover:bg-gray-200 transition disabled:opacity-50">Batal</button>
                <button onClick={submitManual} disabled={manualSaving}
                  className="flex-1 h-10 bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-xl text-sm font-black hover:shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2">
                  {manualSaving ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Menyimpan...</> : (manualType === "MASUK" ? "Simpan Masuk" : "Simpan Pulang")}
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
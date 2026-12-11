"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, Clock, Moon, Search } from "lucide-react";
import type { RondaScheduleRow } from "@/lib/rondaSchedule";

type UserInfo = { id: string; name: string; role: string };

const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const DAY_FULL = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

const pad2 = (n: number) => String(n).padStart(2, "0");
const initials = (n: string) => n.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase();
const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
const fmtDateLong = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" });

// ✅ NEW — tampilkan window LENGKAP dgn tanggalnya biar admin nggak ketuker
// "malam tanggal berapa". Logika sama persis dgn rondaWindowFor server.
const addDaysStr = (dateStr: string, days: number): string => {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
};
const rondaWindowLabel = (s: {
    ronda_date: string;
    open_hour: number; open_minute: number;
    scheduled_start_hour: number; scheduled_start_minute: number;
    scheduled_end_hour: number; scheduled_end_minute: number;
}): string => {
    const startMin = s.scheduled_start_hour * 60 + s.scheduled_start_minute;
    const openMin = s.open_hour * 60 + s.open_minute;
    const endMin = s.scheduled_end_hour * 60 + s.scheduled_end_minute;
    const openDay = openMin > startMin ? addDaysStr(s.ronda_date, -1) : s.ronda_date;
    const endDay = endMin < startMin ? addDaysStr(s.ronda_date, 1) : s.ronda_date;
    return `${fmtDate(openDay)} ${pad2(s.open_hour)}:${pad2(s.open_minute)} → ${fmtDate(endDay)} ${pad2(s.scheduled_end_hour)}:${pad2(s.scheduled_end_minute)}`;
};

// ─────────────────────────────────────────────────────────────────────────────
// Form set jadwal ronda — pilih karyawan + tanggal spesifik + jam mulai ronda.
// ─────────────────────────────────────────────────────────────────────────────
export function RondaScheduleTab({
    users, schedules, calYear, calMonth, onSaved,
}: {
    users: UserInfo[];
    schedules: RondaScheduleRow[];
    calYear: number;
    calMonth: number; // 0-indexed
    onSaved: () => void | Promise<void>;
}) {
    const dim = new Date(calYear, calMonth + 1, 0).getDate();
    const firstDow = new Date(calYear, calMonth, 1).getDay();
    const dateKey = (d: number) => `${calYear}-${pad2(calMonth + 1)}-${pad2(d)}`;

    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
    const [selectedDates, setSelectedDates] = useState<string[]>([]);
    const [openTime, setOpenTime] = useState("23:00");   // ✅ jam absen dibuka
    const [startTime, setStartTime] = useState("00:00"); // batas tepat waktu (lewat ini telat)
    const [endTime, setEndTime] = useState("06:00");     // jam selesai ronda (window ditutup)
    const [notes, setNotes] = useState("");
    const [scheduleSearch, setScheduleSearch] = useState("");
    const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set()); // ✅ dropdown per tanggal

    const filteredUsers = useMemo(
        () => (search ? users.filter(u => u.name.toLowerCase().includes(search.toLowerCase())) : users),
        [users, search]
    );
    const userById = useMemo(() => {
        const m: Record<string, UserInfo> = {};
        users.forEach(u => { m[u.id] = u; });
        return m;
    }, [users]);
    const selectedNames = useMemo(
        () => selectedUsers.map(id => ({ id, name: userById[id]?.name })).filter((u): u is { id: string; name: string } => !!u.name),
        [selectedUsers, userById]
    );

    // tanggal yg SUDAH punya jadwal ronda utk user terpilih → dot di kalender
    const schedulesByUser = useMemo(() => {
        const m: Record<string, Set<string>> = {};
        schedules.forEach(s => { (m[s.user_id] ??= new Set()).add(s.ronda_date); });
        return m;
    }, [schedules]);
    const bookedDates = useMemo(() => {
        const set = new Set<string>();
        if (selectedUsers.length === 0) return set;
        for (let d = 1; d <= dim; d++) {
            const dk = dateKey(d);
            if (selectedUsers.some(uid => schedulesByUser[uid]?.has(dk))) set.add(dk);
        }
        return set;
    }, [selectedUsers, schedulesByUser, calYear, calMonth, dim]);

    const filteredSchedules = useMemo(() => {
        const sorted = [...schedules].sort((a, b) => a.ronda_date.localeCompare(b.ronda_date));
        const q = scheduleSearch.trim().toLowerCase();
        if (!q) return sorted;
        return sorted.filter(s => {
            const nm = ((s as any).users?.name ?? userById[s.user_id]?.name ?? "").toLowerCase();
            return nm.includes(q);
        });
    }, [schedules, scheduleSearch, userById]);

    // ✅ group per tanggal: 1 header = 1 tanggal (dropdown), isinya daftar karyawan
    const groupedSchedules = useMemo(() => {
        const groups: Record<string, RondaScheduleRow[]> = {};
        for (const s of filteredSchedules) (groups[s.ronda_date] ??= []).push(s);
        return Object.entries(groups); // urut tanggal (filteredSchedules udah di-sort)
    }, [filteredSchedules]);

    const toggleUser = (id: string) => setSelectedUsers(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
    const toggleDate = (d: number) => {
        const dk = dateKey(d);
        setError("");
        setSelectedDates(p => (p.includes(dk) ? p.filter(x => x !== dk) : [...p, dk].sort()));
    };

    const save = async () => {
        if (selectedUsers.length === 0) return setError("Pilih minimal 1 karyawan");
        if (selectedDates.length === 0) return setError("Pilih minimal 1 tanggal ronda di kalender");
        const [h, m] = startTime.split(":").map(Number);
        const [oh, om] = openTime.split(":").map(Number);
        const [eh, em] = endTime.split(":").map(Number);
        // urutan window (boleh nyebrang tengah malam): buka ≤ tepat ≤ selesai
        const startOff = (h || 0) * 60 + (m || 0);
        const openOff = ((oh || 0) * 60 + (om || 0)) > startOff ? ((oh || 0) * 60 + (om || 0)) - 1440 : ((oh || 0) * 60 + (om || 0));
        const endOff = ((eh || 0) * 60 + (em || 0)) < startOff ? ((eh || 0) * 60 + (em || 0)) + 1440 : ((eh || 0) * 60 + (em || 0));
        if (!(openOff <= startOff && startOff <= endOff && openOff < endOff)) {
            return setError("Urutan jam harus: buka ≤ tepat waktu ≤ selesai");
        }
        setSaving(true); setError("");
        try {
            const r = await fetch("/api/attendance/ronda-schedule", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    user_ids: selectedUsers,
                    dates: selectedDates,
                    open_hour: oh || 0,
                    open_minute: om || 0,
                    scheduled_start_hour: h || 0,
                    scheduled_start_minute: m || 0,
                    scheduled_end_hour: eh || 0,
                    scheduled_end_minute: em || 0,
                    notes: notes || null,
                }),
            });
            const d = await r.json();
            if (!d.success) { setError(d.message || "Gagal menyimpan"); return; }
            setSelectedUsers([]); setSelectedDates([]); setNotes("");
            await onSaved();
        } catch {
            setError("Gagal menyimpan jadwal ronda");
        } finally {
            setSaving(false);
        }
    };

    const remove = async (id: string) => {
        setDeleting(id);
        try {
            await fetch(`/api/attendance/ronda-schedule?id=${id}`, { method: "DELETE" });
            await onSaved();
        } finally {
            setDeleting(null);
        }
    };

    const canSave = selectedUsers.length > 0 && selectedDates.length > 0;

    // ✅ NEW — deteksi window lintas tengah malam (buka jam-nya > batas tepat).
    const [chkH, chkM] = startTime.split(":").map(Number);
    const [chkOh, chkOm] = openTime.split(":").map(Number);
    const crossesMidnight = ((chkOh || 0) * 60 + (chkOm || 0)) > ((chkH || 0) * 60 + (chkM || 0));
    const windowForDate = (dk: string): string => {
        const [h, m] = startTime.split(":").map(Number);
        const [oh, om] = openTime.split(":").map(Number);
        const [eh, em] = endTime.split(":").map(Number);
        const startMin = (h || 0) * 60 + (m || 0);
        const openDay = ((oh || 0) * 60 + (om || 0)) > startMin ? addDaysStr(dk, -1) : dk;
        const endDay = ((eh || 0) * 60 + (em || 0)) < startMin ? addDaysStr(dk, 1) : dk;
        return `${fmtDate(openDay)} ${openTime} → ${fmtDate(endDay)} ${endTime}`;
    };

    return (
        <div className="space-y-5">
            {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 text-xs px-4 py-3 rounded-xl flex items-center gap-2">
                    <AlertTriangle size={14} className="flex-shrink-0" />{error}
                </div>
            )}

            <div className="bg-indigo-50 border border-indigo-200 rounded-2xl px-4 py-3">
                <p className="text-[11px] font-black text-indigo-700 uppercase tracking-wide mb-1">Cara kerja</p>
                <p className="text-[11px] text-indigo-600 leading-relaxed">
                    Pilih karyawan + tanggal ronda. Tiap tanggal ronda nambah <strong>1 hari kerja</strong> (telat ronda = ½ hari,
                    tidak absen = 0). Jumlah ronda sebulan = jumlah tanggal yang kamu set di sini.
                </p>
            </div>

            {/* STEP 1 — Karyawan */}
            <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                    <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-indigo-600 text-white text-[9px] font-black mr-2">1</span>
                        Pilih Karyawan
                        {selectedUsers.length > 0 && <span className="ml-2 text-indigo-600 normal-case">· {selectedUsers.length} dipilih</span>}
                    </p>
                    <div className="flex items-center gap-2">
                        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari nama..."
                            className="h-8 w-36 border border-gray-200 rounded-xl px-3 text-xs bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/20" />
                        <button type="button"
                            onClick={() => setSelectedUsers(selectedUsers.length === filteredUsers.length ? [] : filteredUsers.map(u => u.id))}
                            className="text-[10px] font-black text-indigo-600 hover:text-indigo-800 whitespace-nowrap">
                            {selectedUsers.length === filteredUsers.length ? "Kosongkan" : "Pilih semua"}
                        </button>
                    </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-1">
                    {filteredUsers.map(u => {
                        const sel = selectedUsers.includes(u.id);
                        return (
                            <button key={u.id} type="button" onClick={() => toggleUser(u.id)}
                                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-all ${sel ? "bg-indigo-600 border-indigo-600 text-white shadow-md" : "bg-white border-gray-200 text-gray-600 hover:border-indigo-200 hover:bg-indigo-50/40"}`}>
                                <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-[9px] font-black flex-shrink-0 ${sel ? "bg-white/20 text-white" : "bg-gradient-to-br from-indigo-400 to-indigo-600 text-white"}`}>
                                    {initials(u.name)}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-[11px] font-black truncate">{u.name}</span>
                                    <span className={`block text-[9px] truncate ${sel ? "text-white/60" : "text-gray-400"}`}>{u.role.replace(/_/g, " ")}</span>
                                </span>
                            </button>
                        );
                    })}
                    {filteredUsers.length === 0 && <p className="col-span-full text-center text-[11px] text-gray-300 py-6">Tidak ada karyawan cocok</p>}
                </div>
            </section>

            {/* STEP 2 — Kalender tanggal ronda (multi-pilih) */}
            <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                    <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-indigo-600 text-white text-[9px] font-black mr-2">2</span>
                        Tanggal Ronda
                        {selectedDates.length > 0 && <span className="ml-2 text-indigo-600 normal-case">· {selectedDates.length} tanggal</span>}
                    </p>
                    {selectedDates.length > 0 && (
                        <button onClick={() => setSelectedDates([])} className="text-[10px] font-black text-gray-400 hover:text-red-500">Reset</button>
                    )}
                </div>
                <div className="grid grid-cols-7 mb-1.5">
                    {DAY_NAMES.map(d => <div key={d} className="text-center text-[9px] font-black uppercase py-1 text-gray-400 tracking-wider">{d}</div>)}
                </div>
                <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: firstDow }).map((_, i) => <div key={`e-${i}`} />)}
                    {Array.from({ length: dim }, (_, i) => i + 1).map(d => {
                        const dk = dateKey(d);
                        const active = selectedDates.includes(dk);
                        const booked = bookedDates.has(dk);
                        return (
                            <button key={d} type="button" onClick={() => toggleDate(d)} title={fmtDateLong(dk)}
                                className={`relative h-11 rounded-xl text-[12px] font-black border transition-all ${active ? "bg-gradient-to-br from-indigo-600 to-indigo-700 text-white border-indigo-600 shadow-md scale-[1.04]" : "bg-white text-gray-600 border-gray-200 hover:bg-indigo-50 hover:border-indigo-200"}`}>
                                {d}
                                {booked && <span className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${active ? "bg-white/70" : "bg-amber-400"}`} title="Sudah ada jadwal ronda" />}
                            </button>
                        );
                    })}
                </div>
                <div className="flex items-center gap-3 flex-wrap mt-3 text-[9px] text-gray-400 font-semibold">
                    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-indigo-600" />Dipilih</span>
                    <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-amber-400" />Sudah ada jadwal ronda</span>
                </div>
            </section>

            {/* STEP 3 — Jam mulai ronda + catatan */}
            <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm space-y-4">
                <div>
                    <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide mb-2">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-indigo-600 text-white text-[9px] font-black mr-2">3</span>
                        Jam Ronda <span className="text-gray-300 font-semibold normal-case">(buka → tepat → selesai)</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="flex flex-col gap-1 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2">
                            <span className="text-[9px] font-black text-emerald-700 uppercase tracking-wide">Absen dibuka</span>
                            <input type="time" value={openTime} onChange={e => setOpenTime(e.target.value)}
                                className="h-8 border border-gray-200 rounded-lg px-2 text-xs font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400/20" />
                        </label>
                        <label className="flex flex-col gap-1 bg-indigo-50 border border-indigo-100 rounded-xl px-3 py-2">
                            <span className="text-[9px] font-black text-indigo-700 uppercase tracking-wide">Batas tepat</span>
                            <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)}
                                className="h-8 border border-gray-200 rounded-lg px-2 text-xs font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400/20" />
                        </label>
                        <label className="flex flex-col gap-1 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                            <span className="text-[9px] font-black text-amber-700 uppercase tracking-wide">Selesai</span>
                            <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)}
                                className="h-8 border border-gray-200 rounded-lg px-2 text-xs font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-amber-400/20" />
                        </label>
                    </div>
                    <p className="text-[10px] text-gray-400 font-semibold mt-1.5 flex items-center gap-1 flex-wrap">
                        <Moon size={12} className="text-indigo-500" />
                        Absen dibuka <b className="text-gray-600">{openTime}</b>, tepat waktu s/d <b className="text-gray-600">{startTime}</b> (lewat = telat ½), selesai <b className="text-gray-600">{endTime}</b>.
                    </p>
                    {crossesMidnight && (
                        <p className="text-[10px] text-amber-700 font-bold mt-1.5 flex items-start gap-1.5 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                            <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" />
                            <span>Ronda ini <b>lintas tengah malam</b> — pilih <b>tanggal subuh-nya</b>, bukan tanggal malam mulai. Contoh: mau ronda malam tgl 7 (→ subuh tgl 8), pilih tanggal <b>8</b>.</span>
                        </p>
                    )}
                </div>
                <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-wide mb-1.5">
                        Catatan <span className="text-gray-300 font-semibold normal-case">(opsional)</span>
                    </label>
                    <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Ronda malam gudang"
                        className="w-full h-10 border border-gray-200 rounded-xl px-3 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/20" />
                </div>
            </section>

            {/* Preview + Simpan */}
            {canSave && (
                <div className="bg-gradient-to-br from-indigo-50 to-blue-50 border border-indigo-200 rounded-2xl p-4">
                    <p className="text-[10px] font-black text-indigo-700 uppercase tracking-wide mb-2.5">Preview</p>
                    <div className="grid grid-cols-3 gap-2 mb-3">
                        {[
                            { label: "Karyawan", value: `${selectedUsers.length}`, sub: "orang" },
                            { label: "Tanggal", value: `${selectedDates.length}`, sub: "hari ronda" },
                            { label: "Window", value: `${openTime}–${endTime}`, sub: `tepat ${startTime}` },
                        ].map(c => (
                            <div key={c.label} className="bg-white border border-indigo-100 rounded-xl px-3 py-2.5 text-center">
                                <p className="text-[9px] font-black text-gray-400 uppercase tracking-wide">{c.label}</p>
                                <p className="text-sm font-black text-indigo-700 mt-0.5">{c.value}</p>
                                <p className="text-[9px] text-gray-400 font-semibold">{c.sub}</p>
                            </div>
                        ))}
                    </div>
                    {crossesMidnight && selectedDates.length > 0 && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
                            <p className="text-[9px] font-black text-amber-700 uppercase tracking-wide mb-1">Window sebenarnya (lintas malam)</p>
                            <div className="flex flex-wrap gap-1">
                                {selectedDates.map(dk => (
                                    <span key={dk} className="text-[9px] font-mono font-bold bg-white text-amber-700 border border-amber-200 px-2 py-0.5 rounded-lg">{windowForDate(dk)}</span>
                                ))}
                            </div>
                        </div>
                    )}
                    <p className="text-[9px] font-black text-indigo-700/60 uppercase tracking-wide mb-1.5">Karyawan terpilih</p>
                    <div className="flex flex-wrap gap-1 mb-3 max-h-20 overflow-y-auto">
                        {selectedNames.map(u => (
                            <span key={u.id} className="text-[9px] font-black bg-white text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-lg">{u.name}</span>
                        ))}
                    </div>
                    <button onClick={save} disabled={saving}
                        className="w-full h-11 bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-xl text-sm font-black disabled:opacity-50 flex items-center justify-center gap-2 hover:shadow-lg transition-all">
                        {saving ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Menyimpan...</> : "Simpan Jadwal Ronda"}
                    </button>
                </div>
            )}

            {/* Jadwal ronda aktif — 1 tanggal = 1 dropdown */}
            <section>
                <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide mb-3">
                    Jadwal Ronda Bulan Ini
                    <span className="ml-2 text-indigo-600 normal-case">· {schedules.length}</span>
                    {scheduleSearch.trim() && <span className="ml-1 text-gray-400 normal-case">({filteredSchedules.length} cocok)</span>}
                </p>

                {schedules.length > 0 && (
                    <div className="relative mb-3">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300 pointer-events-none" />
                        <input type="text" value={scheduleSearch} onChange={e => setScheduleSearch(e.target.value)}
                            placeholder="Cari nama karyawan yang sudah di-set..."
                            className="w-full h-10 border border-gray-200 rounded-xl pl-9 pr-9 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/20" />
                        {scheduleSearch && (
                            <button type="button" onClick={() => setScheduleSearch("")}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-300 hover:text-red-500 font-black text-sm" title="Reset pencarian">×</button>
                        )}
                    </div>
                )}

                {schedules.length === 0 ? (
                    <div className="py-10 text-center bg-gray-50 rounded-2xl border border-gray-100">
                        <Clock size={24} className="opacity-30 mx-auto" />
                        <p className="text-[11px] text-gray-400 font-semibold mt-2">Belum ada jadwal ronda bulan ini</p>
                    </div>
                ) : filteredSchedules.length === 0 ? (
                    <div className="py-8 text-center bg-gray-50 rounded-2xl border border-gray-100">
                        <Search size={22} className="opacity-30 mx-auto" />
                        <p className="text-[11px] text-gray-400 font-semibold mt-2">Tidak ada jadwal cocok untuk "{scheduleSearch}"</p>
                    </div>
                ) : (
                    <div className="space-y-2">
                        {groupedSchedules.map(([dk, items]) => {
                            const first = items[0];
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
                                                <p className="text-[10px] text-indigo-600 font-bold truncate">{rondaWindowLabel(first)} · tepat {pad2(first.scheduled_start_hour)}:{pad2(first.scheduled_start_minute)}</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 flex-shrink-0">
                                            <span className="text-[9px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-lg whitespace-nowrap">{items.length} orang</span>
                                            <ChevronDown size={16} className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
                                        </div>
                                    </button>
                                    {/* isi dropdown — daftar karyawan di tanggal ini */}
                                    {open && (
                                        <div className="px-4 pb-3 pt-2 space-y-1.5 border-t border-gray-50">
                                            {items.map(s => {
                                                const name = (s as any).users?.name ?? userById[s.user_id]?.name ?? "—";
                                                return (
                                                    <div key={s.id} className="flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-2.5 py-1.5">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-400 to-indigo-600 flex items-center justify-center text-white text-[9px] font-black flex-shrink-0">{initials(name)}</span>
                                                            <div className="min-w-0">
                                                                <p className="text-[11px] font-black text-gray-700 truncate">{name}</p>
                                                                {s.notes && <p className="text-[9px] text-indigo-400 font-semibold truncate">{s.notes}</p>}
                                                            </div>
                                                        </div>
                                                        <button onClick={() => remove(s.id)} disabled={deleting === s.id}
                                                            className="w-7 h-7 flex items-center justify-center rounded-lg text-red-400 hover:bg-red-100 hover:text-red-600 transition font-black flex-shrink-0" title="Hapus jadwal">
                                                            {deleting === s.id ? <span className="w-3.5 h-3.5 border-2 border-red-300 border-t-red-500 rounded-full animate-spin block" /> : "×"}
                                                        </button>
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
            </section>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal self-contained — fetch user + jadwal ronda sendiri. page.tsx cukup
// render <RondaScheduleModal calYear calMonth onClose /> tanpa passing data.
// ─────────────────────────────────────────────────────────────────────────────
export function RondaScheduleModal({
    calYear, calMonth, onClose, onSaved,
}: {
    calYear: number;
    calMonth: number;
    onClose: () => void;
    onSaved?: () => void | Promise<void>;
}) {
    const [users, setUsers] = useState<UserInfo[]>([]);
    const [schedules, setSchedules] = useState<RondaScheduleRow[]>([]);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);

    const loadSchedules = async () => {
        try {
            const r = await fetch(`/api/attendance/ronda-schedule?year=${calYear}&month=${calMonth + 1}`);
            const d = await r.json();
            if (d.success) setSchedules(d.data ?? []);
        } catch { /* ignore */ }
    };

    useEffect(() => {
        (async () => {
            setLoading(true);
            try {
                const ru = await fetch("/api/attendance/users").then(r => r.json()).catch(() => null);
                // toleran ke beberapa bentuk response
                const raw: any[] = Array.isArray(ru) ? ru : (ru?.data ?? ru?.users ?? []);
                setUsers(raw.map((u: any) => ({ id: u.id, name: u.name, role: u.role })));
            } catch { /* ignore */ }
            await loadSchedules();
            setLoading(false);
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [calYear, calMonth]);

    const filteredUsers = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return users;
        return users.filter(u => u.name.toLowerCase().includes(q) || u.role.replace(/_/g, " ").toLowerCase().includes(q));
    }, [users, search]);

    const handleSaved = async () => { await loadSchedules(); if (onSaved) await onSaved(); };

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 bg-black/40 backdrop-blur-sm" onClick={onClose}>
            <div className="w-full max-w-2xl max-h-[90vh] bg-white rounded-3xl shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="bg-gradient-to-r from-indigo-600 to-blue-700 px-6 py-4 flex items-center justify-between flex-shrink-0">
                    <div>
                        <p className="text-white font-black text-base">Jadwal Ronda per Tanggal</p>
                        <p className="text-white/70 text-[11px] font-semibold">
                            {MONTH_NAMES[calMonth]} {calYear} · {filteredUsers.length}/{users.length} karyawan · {schedules.length} jadwal aktif
                        </p>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition">×</button>
                </div>

                <div className="px-6 pt-4 pb-3 flex-shrink-0 border-b border-gray-100 bg-white">
                    <div className="relative">
                        <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari nama karyawan atau role..."
                            className="w-full h-11 border border-gray-200 rounded-xl pl-10 pr-10 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/20" />
                        {search && <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-200">×</button>}
                    </div>
                </div>

                <div className="overflow-y-auto flex-1 px-6 py-5 bg-[#F7F7F8]">
                    {loading ? (
                        <p className="text-sm text-gray-400 text-center py-16">Memuat...</p>
                    ) : (
                        <RondaScheduleTab users={filteredUsers} schedules={schedules} calYear={calYear} calMonth={calMonth} onSaved={handleSaved} />
                    )}
                </div>

                <div className="px-6 py-3 border-t border-gray-100 flex-shrink-0">
                    <button onClick={onClose} className="w-full h-11 bg-gray-100 text-gray-600 rounded-xl text-sm font-semibold hover:bg-gray-200 transition-all">Tutup</button>
                </div>
            </div>
        </div>
    );
}
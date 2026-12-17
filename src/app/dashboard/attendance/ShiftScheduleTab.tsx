"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";  
import { pickSchedule, SHIFT_DEFAULTS, type ShiftScheduleRow } from "@/lib/shiftSchedule";
import { AlertTriangle, Calendar, Check, Clock, Sunrise, Sunset } from "lucide-react";

type UserInfo = { id: string; name: string; role: string; shift?: "PAGI" | "SORE" | null };

const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const DAY_FULL = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

// Patokan jam default — HARUS sama dengan SHIFT_DEFAULTS di lib/shiftSchedule.ts
const SHIFT_PREVIEW = {
  PAGI: { open: "07:00", late: "08:00", close: "12:00", checkout: "17:00", emoji: Sunrise, label: "Pagi" },
  SORE: { open: "16:00", late: "17:00", close: "19:00", checkout: "23:59", emoji: Sunset, label: "Sore" },
} as const;

// Batas penentuan Pagi vs Sore (jam buka). < 12:00 = Pagi, >= 12:00 = Sore.
const SORE_CUTOFF_HOUR = 12;

type HM = { open: string; late: string; close: string; checkout: string };
type DayCfg = ({ shift: "PAGI" | "SORE" } & HM) | null;

type ShiftConfigRow = {
  user_id: string;
  user_name: string;
  user_role: string;
  shift: "PAGI" | "SORE";
  has_custom: boolean;
  open_hour: number; open_minute: number;
  late_hour: number; late_minute: number;
  close_hour: number; close_minute: number;
  checkout_hour: number; checkout_minute: number;
};

type WeeklyRow = {
  user_id: string;
  day_of_week: number;
  shift: "PAGI" | "SORE";
  open_hour: number; open_minute: number;
  late_hour: number; late_minute: number;
  close_hour: number; close_minute: number;
  checkout_hour: number; checkout_minute: number;
};

const pad2 = (n: number) => String(n).padStart(2, "0");
const hm = (h: number, m: number) => `${pad2(h)}:${pad2(m)}`;
const initials = (n: string) => n.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase();
const parseHM = (v: string) => { const [h, m] = v.split(":").map(Number); return { h: h || 0, m: m || 0 }; };
const toMin = (v: string) => { const { h, m } = parseHM(v); return h * 60 + m; };
const previewHM = (s: "PAGI" | "SORE"): HM => ({ open: SHIFT_PREVIEW[s].open, late: SHIFT_PREVIEW[s].late, close: SHIFT_PREVIEW[s].close, checkout: SHIFT_PREVIEW[s].checkout });
const fmtDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
const fmtDateLong = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" });

function validateOrder(h: HM): string | null {
  const o = toMin(h.open), l = toMin(h.late), c = toMin(h.close), co = toMin(h.checkout);
  if (o >= l) return "Jam buka harus sebelum batas telat";
  if (l >= c) return "Batas telat harus sebelum jam tutup";
  if (c >= co) return "Jam pulang harus setelah jam tutup absen masuk";
  return null;
}

function shiftMismatch(shift: "PAGI" | "SORE", open: string): string | null {
  const h = parseHM(open).h;
  if (shift === "PAGI" && h >= SORE_CUTOFF_HOUR)
    return "Label Pagi tapi jam buka ≥ 12:00 (itu jam Sore). Ganti label ke Sore atau ubah jam bukanya.";
  if (shift === "SORE" && h < SORE_CUTOFF_HOUR)
    return "Label Sore tapi jam buka < 12:00 (itu jam Pagi). Ganti label ke Pagi atau ubah jam bukanya.";
  return null;
}

// Input jam 24-jam (jam:menit, angka) — nggak ikut AM/PM browser.
function TimeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { h, m } = parseHM(value);
  const set = (nh: number, nm: number) => onChange(`${pad2(nh)}:${pad2(nm)}`);
  const cls = "w-11 h-8 border border-gray-200 rounded-lg text-center text-xs font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-violet-400/20";
  return (
    <div className="flex items-center gap-1">
      <input type="number" min={0} max={23} value={h} onWheel={e => e.currentTarget.blur()}
        onChange={e => set(Math.min(23, Math.max(0, Number(e.target.value) || 0)), m)} className={cls} />
      <span className="text-gray-400 font-bold">:</span>
      <input type="number" min={0} max={59} value={m} onWheel={e => e.currentTarget.blur()}
        onChange={e => set(h, Math.min(59, Math.max(0, Number(e.target.value) || 0)))} className={cls} />
    </div>
  );
}

export function ShiftScheduleTab({
  users, schedules, calYear, calMonth, onSaved,
}: {
  users: UserInfo[];
  schedules: ShiftScheduleRow[];
  calYear: number;
  calMonth: number;
  onSaved: () => void | Promise<void>;
}) {
  const dim = new Date(calYear, calMonth + 1, 0).getDate();
  const firstDow = new Date(calYear, calMonth, 1).getDay();
  const dateKey = (d: number) => `${calYear}-${pad2(calMonth + 1)}-${pad2(d)}`;

  // ── Data default & per-hari ─────────────────────────────────────────────────
  const [configs, setConfigs] = useState<ShiftConfigRow[]>([]);
  const [weekly, setWeekly] = useState<WeeklyRow[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const reloadDefaults = useCallback(async () => {
    try {
      const [cRes, wRes] = await Promise.all([
        fetch("/api/attendance/shift-config").then(r => r.json()),
        fetch("/api/attendance/weekly-schedule").then(r => r.json()),
      ]);
      if (cRes.success && Array.isArray(cRes.data)) setConfigs(cRes.data);
      if (wRes.success && Array.isArray(wRes.data)) setWeekly(wRes.data);
    } catch {
      /* diamkan */
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => { reloadDefaults(); }, [reloadDefaults]);

  const configByUser = useMemo(() => {
    const m: Record<string, ShiftConfigRow> = {};
    configs.forEach(c => { m[c.user_id] = c; });
    return m;
  }, [configs]);

  const weeklyByUser = useMemo(() => {
    const m: Record<string, Record<number, WeeklyRow>> = {};
    weekly.forEach(w => { (m[w.user_id] ??= {})[w.day_of_week] = w; });
    return m;
  }, [weekly]);

  // ── State ───────────────────────────────────────────────────────────────────
  const [error, setError] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);

  const [savingDefault, setSavingDefault] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  // Default editor
  const [baseShift, setBaseShift] = useState<"PAGI" | "SORE">("PAGI");
  const [baseHours, setBaseHours] = useState<HM>(previewHM("PAGI"));
  const [perDay, setPerDay] = useState(false);
  const [dayCfg, setDayCfg] = useState<Record<number, DayCfg>>(() => {
    const m: Record<number, DayCfg> = {}; ALL_DAYS.forEach(d => { m[d] = null; }); return m;
  });
  const [selDays, setSelDays] = useState<Set<number>>(new Set());
  const [editShift, setEditShift] = useState<"PAGI" | "SORE">("PAGI");
  const [editHours, setEditHours] = useState<HM>(previewHM("PAGI"));

  // Jadwal sementara
  const [savingRange, setSavingRange] = useState(false);
  const [range, setRange] = useState<{ start: string | null; end: string | null }>({ start: null, end: null });
  const [excluded, setExcluded] = useState<Set<string>>(new Set()); // tanggal di dalam rentang yang dibatalin
  // Drag-select ala Excel: tekan tanggal awal → geser → lepas = rentang kebentuk.
  // `drag` buat preview highlight (re-render); `dragRef` buat listener window (nilai live).
  const [drag, setDrag] = useState<{ anchor: string | null; hover: string | null }>({ anchor: null, hover: null });
  const dragRef = useRef<{ anchor: string | null; hover: string | null; moved: boolean; type: string }>({
    anchor: null, hover: null, moved: false, type: "mouse",
  });
  const [rangeShift, setRangeShift] = useState<"PAGI" | "SORE">("PAGI");
  const [rangeCustom, setRangeCustom] = useState(false);
  const [rangeHours, setRangeHours] = useState<HM>(previewHM("PAGI"));
  const [notes, setNotes] = useState("");

  const [deleting, setDeleting] = useState<string | null>(null);

  // ── Derived ─────────────────────────────────────────────────────────────────
  const userById = useMemo(() => {
    const m: Record<string, UserInfo> = {}; users.forEach(u => { m[u.id] = u; }); return m;
  }, [users]);

  const schedulesByUser = useMemo(() => {
    const m: Record<string, ShiftScheduleRow[]> = {};
    schedules.forEach(s => { (m[s.user_id] ??= []).push(s); });
    return m;
  }, [schedules]);

  // Tanggal yang udah ada jadwal buat user yang dipilih → terkunci
  const bookedDates = useMemo(() => {
    const set = new Set<string>();
    if (selectedUsers.length === 0) return set;
    for (let d = 1; d <= dim; d++) {
      const dk = dateKey(d);
      if (selectedUsers.some(uid => pickSchedule(schedulesByUser[uid] ?? [], dk) !== null)) set.add(dk);
    }
    return set;
  }, [selectedUsers, schedulesByUser, calYear, calMonth, dim]);

  const inRange = (dk: string) => {
    if (!range.start) return false;
    const end = range.end ?? range.start;
    return dk >= range.start && dk <= end;
  };

  // Rentang preview saat lagi di-drag (dinormalisasi min/max).
  const dragActive = drag.anchor !== null;
  const dragEnd = drag.hover ?? drag.anchor;
  const dragFrom = dragActive ? (drag.anchor! < dragEnd! ? drag.anchor! : dragEnd!) : null;
  const dragTo = dragActive ? (drag.anchor! < dragEnd! ? dragEnd! : drag.anchor!) : null;

  // Tanggal efektif = dalam rentang − yang dibatalin − yang udah ada jadwal
  const effectiveDates = useMemo(() => {
    if (!range.start) return [];
    const end = range.end ?? range.start;
    const out: string[] = [];
    for (let d = 1; d <= dim; d++) {
      const dk = dateKey(d);
      if (dk < range.start || dk > end) continue;
      if (excluded.has(dk)) continue;
      if (bookedDates.has(dk)) continue;
      out.push(dk);
    }
    return out;
  }, [range, excluded, bookedDates, calYear, calMonth, dim]);

  // Pre-fill default editor saat TEPAT 1 karyawan dipilih
  useEffect(() => {
    if (selectedUsers.length !== 1) return;
    const uid = selectedUsers[0];
    const cfg = configByUser[uid];
    const wk = weeklyByUser[uid];

    const baseFromCfg: HM = cfg
      ? { open: hm(cfg.open_hour, cfg.open_minute), late: hm(cfg.late_hour, cfg.late_minute), close: hm(cfg.close_hour, cfg.close_minute), checkout: hm(cfg.checkout_hour, cfg.checkout_minute) }
      : previewHM((userById[uid]?.shift ?? "PAGI") as "PAGI" | "SORE");
    const bShift = (cfg?.shift ?? userById[uid]?.shift ?? "PAGI") as "PAGI" | "SORE";

    setBaseShift(bShift);
    setBaseHours(baseFromCfg);

    const dc: Record<number, DayCfg> = {};
    let anyW = false;
    ALL_DAYS.forEach(d => {
      const w = wk?.[d];
      if (w) {
        anyW = true;
        dc[d] = { shift: w.shift, open: hm(w.open_hour, w.open_minute), late: hm(w.late_hour, w.late_minute), close: hm(w.close_hour, w.close_minute), checkout: hm(w.checkout_hour, w.checkout_minute) };
      } else dc[d] = null;
    });
    setDayCfg(dc);
    setPerDay(anyW);
    setSelDays(new Set());
  }, [selectedUsers, configByUser, weeklyByUser, userById]);

  // ── Aksi ─────────────────────────────────────────────────────────────────────
  const toggleUser = (id: string) =>
    setSelectedUsers(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  const pickBaseShift = (s: "PAGI" | "SORE") => { setBaseShift(s); setBaseHours(previewHM(s)); };

  const toggleSelDay = (d: number) =>
    setSelDays(prev => { const n = new Set(prev); n.has(d) ? n.delete(d) : n.add(d); return n; });

  const pickEditShift = (s: "PAGI" | "SORE") => { setEditShift(s); setEditHours(previewHM(s)); };

  const applyToSelDays = () => {
    if (selDays.size === 0) return;
    setDayCfg(prev => {
      const n = { ...prev };
      selDays.forEach(d => { n[d] = { shift: editShift, ...editHours }; });
      return n;
    });
    setSelDays(new Set());
  };

  const clearDay = (d: number) => setDayCfg(prev => ({ ...prev, [d]: null }));

  const isBaseCustom = useMemo(() => {
    const p = SHIFT_PREVIEW[baseShift];
    return baseHours.open !== p.open || baseHours.late !== p.late || baseHours.close !== p.close || baseHours.checkout !== p.checkout;
  }, [baseShift, baseHours]);

  const saveDefault = async () => {
    setError("");
    if (selectedUsers.length === 0) return setError("Pilih minimal 1 karyawan");

    const baseErr = validateOrder(baseHours) || shiftMismatch(baseShift, baseHours.open);
    if (baseErr) return setError(`Default: ${baseErr}`);

    const anyOverride = perDay && ALL_DAYS.some(d => dayCfg[d]);
    if (anyOverride) {
      for (const d of ALL_DAYS) {
        const c = dayCfg[d];
        if (!c) continue;
        const e = validateOrder(c) || shiftMismatch(c.shift, c.open);
        if (e) return setError(`${DAY_FULL[d]}: ${e}`);
      }
    }

    setSavingDefault(true);
    try {
      for (const uid of selectedUsers) {
        const bo = parseHM(baseHours.open), bl = parseHM(baseHours.late), bc = parseHM(baseHours.close), bco = parseHM(baseHours.checkout);
        const cfgRes = await fetch("/api/attendance/shift-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: uid, shift: baseShift,
            open_hour: bo.h, open_minute: bo.m,
            late_hour: bl.h, late_minute: bl.m,
            close_hour: bc.h, close_minute: bc.m,
            checkout_hour: bco.h, checkout_minute: bco.m,
          }),
        }).then(r => r.json());
        if (!cfgRes.success) { setError(cfgRes.message || "Gagal menyimpan default"); return; }

        if (!anyOverride) {
          await fetch(`/api/attendance/weekly-schedule?user_id=${uid}`, { method: "DELETE" });
        } else {
          const sched = ALL_DAYS.map(d => {
            const c = dayCfg[d] ?? { shift: baseShift, ...baseHours };
            const o = parseHM(c.open), l = parseHM(c.late), cl = parseHM(c.close), co = parseHM(c.checkout);
            return {
              day_of_week: d, shift: c.shift,
              open_hour: o.h, open_minute: o.m,
              late_hour: l.h, late_minute: l.m,
              close_hour: cl.h, close_minute: cl.m,
              checkout_hour: co.h, checkout_minute: co.m,
            };
          });
          const wRes = await fetch("/api/attendance/weekly-schedule", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ user_id: uid, schedules: sched }),
          }).then(r => r.json());
          if (!wRes.success) { setError(wRes.message || "Gagal menyimpan jadwal per-hari"); return; }
        }
      }
      await reloadDefaults();
      await onSaved();
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
    } catch {
      setError("Gagal menyimpan jadwal default");
    } finally {
      setSavingDefault(false);
    }
  };

  // Klik tanggal: pilih rentang, batalin 1 hari di dalam rentang, atau notif kalau terkunci
  const clickDay = (d: number) => {
    const dk = dateKey(d);
    setError("");

    // Udah ada jadwal → terkunci
    if (bookedDates.has(dk)) {
      setError(`Tanggal ${fmtDate(dk)} udah ada jadwal — hapus dulu di daftar "Jadwal Aktif" baru bisa dipilih.`);
      return;
    }

    // Rentang belum mulai, atau udah lengkap
    if (!range.start || range.end) {
      // Kalau rentang udah lengkap & klik di DALAM rentang → batalin/pulihkan hari itu
      if (range.start && range.end && dk >= range.start && dk <= range.end) {
        setExcluded(prev => { const n = new Set(prev); n.has(dk) ? n.delete(dk) : n.add(dk); return n; });
        return;
      }
      // Selain itu → mulai rentang baru
      setRange({ start: dk, end: null });
      setExcluded(new Set());
      return;
    }

    // start ada, end belum → set end
    if (dk < range.start) setRange({ start: dk, end: range.start });
    else setRange({ start: range.start, end: dk });
  };

  const resetRange = () => { setRange({ start: null, end: null }); setExcluded(new Set()); };

  // ── Drag-select (Excel-style) ────────────────────────────────────────────────
  // Tekan 1 tanggal = anchor. Geser = extend preview (pakai elementFromPoint biar
  // jalan di HP, karena pointer ter-capture ke sel awal). Lepas:
  //   - kalau digeser (moved) → bikin rentang baru anchor..titik lepas.
  //   - kalau cuma tap (nggak geser) → jatuh ke clickDay lama (dua-tap / batalin 1 hari).
  // Listener window per-gesture ({ once: true }) → closure selalu fresh.
  const handleDayPointerDown = (d: number, pointerType: string) => {
    const dk = dateKey(d);
    if (bookedDates.has(dk)) {
      setError(`Tanggal ${fmtDate(dk)} udah ada jadwal — hapus dulu di daftar "Jadwal Aktif" baru bisa dipilih.`);
      return;
    }
    dragRef.current = { anchor: dk, hover: dk, moved: false, type: pointerType };
    setDrag({ anchor: dk, hover: dk });

    const onUp = () => {
      const { anchor, hover, moved } = dragRef.current;
      dragRef.current = { anchor: null, hover: null, moved: false, type: "mouse" };
      setDrag({ anchor: null, hover: null });
      if (!anchor) return;
      if (moved) {
        const end = hover ?? anchor;
        const start = anchor < end ? anchor : end;
        const finish = anchor < end ? end : anchor;
        setError("");
        setRange({ start, end: finish });
        setExcluded(new Set()); // drag selalu bikin seleksi baru
      } else {
        clickDay(d); // tap murni → perilaku lama
      }
    };
    window.addEventListener("pointerup", onUp, { once: true });
  };

  const handleGridPointerMove = (clientX: number, clientY: number) => {
    if (dragRef.current.anchor === null) return;
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const d = el?.closest<HTMLElement>("[data-date]")?.dataset.date;
    if (!d || d === dragRef.current.hover) return;
    dragRef.current.hover = d;
    dragRef.current.moved = true;
    setDrag(prev => ({ anchor: prev.anchor, hover: d }));
  };

  const pickRangeShift = (s: "PAGI" | "SORE") => { setRangeShift(s); setRangeHours(previewHM(s)); setRangeCustom(false); };
  const setRangeHour = (k: keyof HM, v: string) => { setRangeHours(h => ({ ...h, [k]: v })); setRangeCustom(true); };
  const toggleRangeCustom = (on: boolean) => { setRangeCustom(on); if (!on) setRangeHours(previewHM(rangeShift)); };

  const saveRange = async () => {
    setError("");
    if (selectedUsers.length === 0) return setError("Pilih minimal 1 karyawan");
    if (!range.start) return setError("Pilih rentang tanggal di kalender");
    if (effectiveDates.length === 0) return setError("Nggak ada tanggal yang bisa dipakai (semua dibatalin atau udah ada jadwal).");

    const checkErr = rangeCustom
      ? (validateOrder(rangeHours) || shiftMismatch(rangeShift, rangeHours.open))
      : shiftMismatch(rangeShift, SHIFT_PREVIEW[rangeShift].open);
    if (checkErr) return setError(checkErr);

    // Kelompokkan tanggal efektif jadi beberapa rentang berurutan (mis. 1 + 3-7)
    const nums = effectiveDates.map(dk => Number(dk.slice(-2))).sort((a, b) => a - b);
    const groups: { start: number; end: number }[] = [];
    for (const n of nums) {
      const last = groups[groups.length - 1];
      if (last && n === last.end + 1) last.end = n;
      else groups.push({ start: n, end: n });
    }

    const customHours = rangeCustom ? (() => {
      const o = parseHM(rangeHours.open), l = parseHM(rangeHours.late), c = parseHM(rangeHours.close), co = parseHM(rangeHours.checkout);
      return { open_hour: o.h, open_minute: o.m, late_hour: l.h, late_minute: l.m, close_hour: c.h, close_minute: c.m, checkout_hour: co.h, checkout_minute: co.m };
    })() : null;

    setSavingRange(true);
    try {
      for (const g of groups) {
        const payload: Record<string, unknown> = {
          user_ids: selectedUsers,
          start_date: dateKey(g.start),
          end_date: dateKey(g.end),
          shift: rangeShift,
          notes: notes || null,
        };
        if (customHours) Object.assign(payload, customHours);
        const d = await fetch("/api/attendance/shift-schedule", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }).then(r => r.json());
        if (!d.success) { setError(d.message || "Gagal menyimpan"); return; }
      }
      resetRange();
      setNotes("");
      await onSaved();
    } catch {
      setError("Gagal menyimpan jadwal sementara");
    } finally {
      setSavingRange(false);
    }
  };

  const removeRange = async (id: string) => {
    setDeleting(id);
    try {
      await fetch(`/api/attendance/shift-schedule?id=${id}`, { method: "DELETE" });
      await onSaved();
    } finally {
      setDeleting(null);
    }
  };

  const defaultSummary = (uid: string) => {
    const wk = weeklyByUser[uid];
    if (wk && Object.keys(wk).length > 0) {
      const days = Object.values(wk);
      const nPagi = days.filter(w => w.shift === "PAGI").length;
      const nSore = days.filter(w => w.shift === "SORE").length;
      return { perHari: true, label: nPagi && nSore ? `Campur · Pagi ${nPagi}/Sore ${nSore}` : (nSore ? "Sore (per-hari)" : "Pagi (per-hari)"), wk };
    }
    const cfg = configByUser[uid];
    if (cfg) return { perHari: false, label: `${cfg.shift === "PAGI" ? "Pagi" : "Sore"} ${hm(cfg.open_hour, cfg.open_minute)}–${hm(cfg.checkout_hour, cfg.checkout_minute)}`, wk: null };
    const base = userById[uid]?.shift ?? "PAGI";
    const d = SHIFT_DEFAULTS[base as "PAGI" | "SORE"];
    return { perHari: false, label: `${base === "PAGI" ? "Pagi" : "Sore"} ${hm(d.open_hour, d.open_minute)}–${hm(d.checkout_hour, d.checkout_minute)} (default)`, wk: null };
  };

  const listUsers = useMemo(() => [...users].sort((a, b) => a.name.localeCompare(b.name)), [users]);

  const canSaveDefault = selectedUsers.length > 0;
  const canSaveRange = selectedUsers.length > 0 && effectiveDates.length > 0;

  const timeCard = (label: string, color: string, value: string, onChange: (v: string) => void) => (
    <div className={`bg-${color}-50 border border-${color}-100 rounded-xl p-2.5`}>
      <label className={`block text-[9px] font-black text-${color}-700 uppercase mb-1.5`}>{label}</label>
      <TimeField value={value} onChange={onChange} />
    </div>
  );

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600 text-xs px-4 py-3 rounded-xl flex items-center gap-2">
          <AlertTriangle size={14} className="flex-shrink-0" />{error}
        </div>
      )}

      <div className="bg-violet-50 border border-violet-200 rounded-2xl px-4 py-3">
        <p className="text-[11px] font-black text-violet-700 uppercase tracking-wide mb-1">Cara kerja</p>
        <p className="text-[11px] text-violet-600 leading-relaxed">
          <strong>Jadwal Default</strong> = jadwal tetap karyawan (bisa seragam atau beda per hari).{" "}
          <strong>Jadwal Sementara</strong> = menimpa default cuma di rentang tanggal tertentu, di luar itu balik ke default.
        </p>
      </div>

      {/* ══ STEP 1 — Karyawan ══ */}
      <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-violet-600 text-white text-[9px] font-black mr-2">1</span>
            Pilih Karyawan
            {selectedUsers.length > 0 && <span className="ml-2 text-violet-600 normal-case">· {selectedUsers.length} dipilih</span>}
          </p>
          <button
            type="button"
            onClick={() => setSelectedUsers(selectedUsers.length === users.length ? [] : users.map(u => u.id))}
            className="text-[10px] font-black text-violet-600 hover:text-violet-800 whitespace-nowrap"
          >
            {selectedUsers.length === users.length ? "Kosongkan" : "Pilih semua"}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto pr-1">
          {users.map(u => {
            const sel = selectedUsers.includes(u.id);
            const def = (configByUser[u.id]?.shift ?? u.shift ?? "PAGI") as "PAGI" | "SORE";
            const DefIcon = SHIFT_PREVIEW[def].emoji;
            return (
              <button
                key={u.id} type="button" onClick={() => toggleUser(u.id)}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-all ${
                  sel ? "bg-violet-600 border-violet-600 text-white shadow-md" : "bg-white border-gray-200 text-gray-600 hover:border-violet-200 hover:bg-violet-50/40"
                }`}
              >
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-[9px] font-black flex-shrink-0 ${sel ? "bg-white/20 text-white" : "bg-gradient-to-br from-violet-400 to-purple-500 text-white"}`}>
                  {initials(u.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-black truncate">{u.name}</span>
                  <span className={`inline-flex items-center gap-1 text-[9px] truncate ${sel ? "text-white/60" : "text-gray-400"}`}>
                    <DefIcon size={10} className="flex-shrink-0" /> default {def}
                  </span>
                </span>
              </button>
            );
          })}
          {users.length === 0 && <p className="col-span-full text-center text-[11px] text-gray-300 py-6">Tidak ada karyawan cocok</p>}
        </div>
      </section>

      {/* ══ STEP 2 — Jadwal Default ══ */}
      <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-violet-600 text-white text-[9px] font-black mr-2">2</span>
            Jadwal Default
          </p>
          <span className="text-[10px] text-gray-400 font-semibold">
            {selectedUsers.length === 1 ? "Terisi dari jadwal karyawan ini" : selectedUsers.length > 1 ? `Diterapkan ke ${selectedUsers.length} karyawan` : "Pilih karyawan dulu"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(["PAGI", "SORE"] as const).map(s => {
            const p = SHIFT_PREVIEW[s]; const on = baseShift === s; const PIcon = p.emoji;
            return (
              <button key={s} type="button" onClick={() => pickBaseShift(s)}
                className={`py-3 rounded-xl border transition-all ${on ? "bg-gradient-to-r from-violet-600 to-purple-700 text-white border-violet-600 shadow-md" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}>
                <span className="flex items-center justify-center gap-1 text-xs font-black"><PIcon size={14} className="flex-shrink-0" /> {p.label}</span>
                <span className={`block text-[9px] font-mono font-bold mt-0.5 ${on ? "text-white/70" : "text-gray-400"}`}>{p.open} – {p.close}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {timeCard("Buka", "emerald", baseHours.open, v => setBaseHours(h => ({ ...h, open: v })))}
          {timeCard("Batas Telat", "amber", baseHours.late, v => setBaseHours(h => ({ ...h, late: v })))}
          {timeCard("Tutup", "red", baseHours.close, v => setBaseHours(h => ({ ...h, close: v })))}
          {timeCard("Pulang", "violet", baseHours.checkout, v => setBaseHours(h => ({ ...h, checkout: v })))}
        </div>
        {isBaseCustom && <p className="text-[9px] font-black text-rose-600">Jam custom (beda dari patokan {baseShift})</p>}

        <div>
          <label className="flex items-center gap-2 text-[11px] font-black text-gray-600 cursor-pointer">
            <input type="checkbox" checked={perDay} onChange={e => { setPerDay(e.target.checked); if (!e.target.checked) { const m: Record<number, DayCfg> = {}; ALL_DAYS.forEach(d => { m[d] = null; }); setDayCfg(m); setSelDays(new Set()); } }}
              className="w-4 h-4 rounded accent-violet-600" />
            Beda-bedain per hari
            <span className="text-gray-300 font-semibold normal-case">(mis. weekday Pagi, weekend Sore)</span>
          </label>

          {perDay && (
            <div className="mt-3 space-y-3">
              <div className="text-[11px] text-gray-500 bg-violet-50 border border-violet-100 rounded-xl px-3 py-2 leading-relaxed">
                <Calendar className="w-3.5 h-3.5 inline mr-1.5 text-violet-500" />
                Tap hari yang mau beda, atur shift & jam di bawah, lalu <strong>Terapkan</strong>. Hari yang nggak diubah ngikut jadwal dasar di atas.
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {DAY_NAMES.map((d, dow) => {
                  const c = dayCfg[dow]; const isSel = selDays.has(dow);
                  return (
                    <button key={dow} type="button" onClick={() => toggleSelDay(dow)} title={DAY_FULL[dow]}
                      className={`p-2 rounded-xl border-2 text-center transition-all ${isSel ? "border-violet-500 bg-violet-50 ring-2 ring-violet-200" : c ? "border-gray-200 bg-white hover:border-violet-300" : "border-dashed border-gray-200 bg-gray-50/50 hover:border-violet-300"}`}>
                      <div className="text-[10px] font-black text-gray-400 mb-1">{d}</div>
                      <div className={`text-[9px] font-black px-1 py-0.5 rounded-md mb-0.5 ${c ? (c.shift === "PAGI" ? "bg-amber-100 text-amber-700" : "bg-indigo-100 text-indigo-700") : "bg-gray-100 text-gray-400"}`}>
                        {c ? (c.shift === "PAGI" ? "Pagi" : "Sore") : "ikut"}
                      </div>
                      <div className="text-[9px] font-mono text-gray-500">{c ? c.late : "—"}</div>
                      {c && <span onClick={e => { e.stopPropagation(); clearDay(dow); }} className="mt-1 inline-block text-[8px] text-red-400 hover:text-red-600">hapus</span>}
                    </button>
                  );
                })}
              </div>

              <div className={`border-2 rounded-xl p-3 transition-all ${selDays.size > 0 ? "border-violet-400 bg-violet-50/50" : "border-gray-100 bg-gray-50/50"}`}>
                <p className="text-[11px] font-black text-violet-700 mb-2">
                  {selDays.size > 0 ? `Atur untuk: ${[...selDays].sort().map(d => DAY_NAMES[d]).join(", ")}` : "Tap hari di atas dulu"}
                </p>
                {selDays.size > 0 && (
                  <>
                    <div className="grid grid-cols-2 gap-2 mb-2">
                      {(["PAGI", "SORE"] as const).map(s => {
                        const on = editShift === s; const PIcon = SHIFT_PREVIEW[s].emoji;
                        return (
                          <button key={s} type="button" onClick={() => pickEditShift(s)}
                            className={`py-2 rounded-lg border text-xs font-black flex items-center justify-center gap-1 transition-all ${on ? "bg-violet-600 text-white border-violet-600" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}>
                            <PIcon size={13} /> {SHIFT_PREVIEW[s].label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-2">
                      {timeCard("Buka", "emerald", editHours.open, v => setEditHours(h => ({ ...h, open: v })))}
                      {timeCard("Telat", "amber", editHours.late, v => setEditHours(h => ({ ...h, late: v })))}
                      {timeCard("Tutup", "red", editHours.close, v => setEditHours(h => ({ ...h, close: v })))}
                      {timeCard("Pulang", "violet", editHours.checkout, v => setEditHours(h => ({ ...h, checkout: v })))}
                    </div>
                    <button type="button" onClick={applyToSelDays}
                      className="w-full py-2 bg-violet-600 hover:bg-violet-700 text-white text-xs font-black rounded-xl flex items-center justify-center gap-1.5 transition-all">
                      <Check className="w-3.5 h-3.5" /> Terapkan ke {selDays.size} hari
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <button onClick={saveDefault} disabled={!canSaveDefault || savingDefault}
          className="w-full h-11 bg-gradient-to-r from-violet-600 to-purple-700 text-white rounded-xl text-sm font-black disabled:opacity-50 flex items-center justify-center gap-2 hover:shadow-lg transition-all">
          {savingDefault ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Menyimpan...</>
            : savedFlash ? <><Check className="w-4 h-4" /> Tersimpan</>
              : "Simpan Jadwal Default"}
        </button>
      </section>

      {/* ══ STEP 3 — Jadwal Sementara ══ */}
      <section className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
          <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-violet-600 text-white text-[9px] font-black mr-2">3</span>
            Jadwal Sementara <span className="text-gray-300 normal-case">(opsional)</span>
          </p>
          {range.start ? (
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-black text-violet-700 bg-violet-50 border border-violet-200 px-3 py-1 rounded-full">
                {fmtDate(range.start)}{range.end && range.end !== range.start ? ` → ${fmtDate(range.end)}` : ""}{!range.end && " → pilih akhir"}
                {range.end && ` · ${effectiveDates.length} hari`}
              </span>
              <button onClick={resetRange} className="text-[10px] font-black text-gray-400 hover:text-red-500">Reset</button>
            </div>
          ) : <span className="text-[10px] text-gray-400 font-semibold">Tekan & geser tanggal, atau klik awal lalu akhir</span>}
        </div>

        <div className="grid grid-cols-7 mb-1.5">
          {DAY_NAMES.map(d => <div key={d} className="text-center text-[9px] font-black uppercase py-1 text-gray-400 tracking-wider">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1" onPointerMove={(e) => handleGridPointerMove(e.clientX, e.clientY)}>
          {Array.from({ length: firstDow }).map((_, i) => <div key={`e-${i}`} />)}
          {Array.from({ length: dim }, (_, i) => i + 1).map(d => {
            const dk = dateKey(d);
            const isBooked = bookedDates.has(dk);
            const isEdge = dk === range.start || dk === range.end;
            const active = inRange(dk);
            const isExcluded = excluded.has(dk);
            const inDrag = dragActive && !!dragFrom && !!dragTo && dk >= dragFrom && dk <= dragTo;
            const isDragEdge = dragActive && (dk === dragFrom || dk === dragTo);
            let cls: string;
            if (isBooked) cls = "bg-amber-50 text-amber-500 border-amber-200 cursor-not-allowed";
            else if (isDragEdge) cls = "bg-gradient-to-br from-violet-600 to-purple-700 text-white border-violet-600 shadow-md scale-[1.04]";
            else if (inDrag) cls = "bg-violet-100 text-violet-700 border-violet-200";
            else if (active && isExcluded) cls = "bg-gray-50 text-gray-300 border-gray-200 line-through";
            else if (isEdge) cls = "bg-gradient-to-br from-violet-600 to-purple-700 text-white border-violet-600 shadow-md scale-[1.04]";
            else if (active) cls = "bg-violet-100 text-violet-700 border-violet-200";
            else cls = "bg-white text-gray-600 border-gray-200 hover:bg-violet-50 hover:border-violet-200";
            return (
              <button key={d} type="button" data-date={dk} title={fmtDateLong(dk)}
                onPointerDown={(e) => { e.preventDefault(); handleDayPointerDown(d, e.pointerType); }}
                style={{ touchAction: "none" }}
                className={`relative h-11 rounded-xl text-[12px] font-black border transition-all select-none ${cls}`}>
                {d}
                {isBooked && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" />}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-3 flex-wrap text-[9px] text-gray-400 font-semibold">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-violet-600" />Awal / akhir</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-violet-100 border border-violet-200" />Kena jadwal</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-gray-100 border border-gray-200" />Dibatalin</span>
          <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-amber-400" />Udah ada jadwal (terkunci)</span>
        </div>
        {range.end && <p className="text-[10px] text-violet-500 font-semibold">Klik tanggal di dalam rentang buat batalin 1 hari (mis. 1–7 lalu klik tgl 2 → jadi 1, 3–7).</p>}

        <div className="grid grid-cols-2 gap-2">
          {(["PAGI", "SORE"] as const).map(s => {
            const p = SHIFT_PREVIEW[s]; const on = rangeShift === s; const PIcon = p.emoji;
            return (
              <button key={s} type="button" onClick={() => pickRangeShift(s)}
                className={`py-3 rounded-xl border transition-all ${on ? "bg-gradient-to-r from-violet-600 to-purple-700 text-white border-violet-600 shadow-md" : "bg-white text-gray-500 border-gray-200 hover:bg-gray-50"}`}>
                <span className="flex items-center justify-center gap-1 text-xs font-black"><PIcon size={14} /> {p.label}</span>
                <span className={`block text-[9px] font-mono font-bold mt-0.5 ${on ? "text-white/70" : "text-gray-400"}`}>{p.open} – {p.close}</span>
              </button>
            );
          })}
        </div>

        <div className="space-y-3">
          <label className="flex items-center gap-2 text-[11px] font-black text-gray-600 cursor-pointer">
            <input type="checkbox" checked={rangeCustom} onChange={e => toggleRangeCustom(e.target.checked)} className="w-4 h-4 rounded accent-violet-600" />
            Pakai jam custom
            <span className="text-gray-300 font-semibold normal-case">(ubah jam di bawah → otomatis nyentang)</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {timeCard("Buka", "emerald", rangeHours.open, v => setRangeHour("open", v))}
            {timeCard("Batas Telat", "amber", rangeHours.late, v => setRangeHour("late", v))}
            {timeCard("Tutup", "red", rangeHours.close, v => setRangeHour("close", v))}
            {timeCard("Pulang", "violet", rangeHours.checkout, v => setRangeHour("checkout", v))}
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-black text-gray-500 uppercase tracking-wide mb-1.5">Catatan <span className="text-gray-300 font-semibold normal-case">(opsional)</span></label>
          <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Rotasi shift minggu ke-3"
            className="w-full h-10 border border-gray-200 rounded-xl px-3 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-violet-400/20" />
        </div>

        <button onClick={saveRange} disabled={!canSaveRange || savingRange}
          className="w-full h-11 bg-gradient-to-r from-violet-600 to-purple-700 text-white rounded-xl text-sm font-black disabled:opacity-50 flex items-center justify-center gap-2 hover:shadow-lg transition-all">
          {savingRange ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Menyimpan...</> : "Simpan Jadwal Sementara"}
        </button>
      </section>

      {/* ══ Daftar Jadwal Aktif ══ */}
      <section>
        <p className="text-[11px] font-black text-gray-500 uppercase tracking-wide mb-3">Jadwal Aktif Bulan Ini</p>

        {loadingData ? (
          <div className="py-10 text-center bg-gray-50 rounded-2xl border border-gray-100">
            <Clock size={24} className="opacity-30 mx-auto animate-pulse" />
            <p className="text-[11px] text-gray-400 font-semibold mt-2">Memuat jadwal...</p>
          </div>
        ) : (
          <div className="space-y-2">
            {listUsers.map(u => {
              const sum = defaultSummary(u.id);
              const ranges = (schedulesByUser[u.id] ?? []).slice().sort((a, b) => a.start_date.localeCompare(b.start_date));
              return (
                <div key={u.id} className="bg-white border border-gray-100 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-400 to-purple-500 flex items-center justify-center text-white text-[10px] font-black flex-shrink-0">{initials(u.name)}</span>
                    <div className="min-w-0">
                      <p className="text-[12px] font-black text-gray-800 truncate">{u.name}</p>
                      <p className="text-[10px] text-gray-400 font-semibold truncate">Default: {sum.label}</p>
                      {sum.perHari && sum.wk && (
                        <div className="flex gap-0.5 mt-0.5">
                          {ALL_DAYS.map(dow => {
                            const w = sum.wk![dow];
                            const bg = w?.shift === "PAGI" ? "bg-amber-400" : w?.shift === "SORE" ? "bg-indigo-500" : "bg-gray-200";
                            return <span key={dow} className={`w-2 h-2 rounded-sm ${bg}`} title={`${DAY_FULL[dow]}: ${w ? w.shift : "ikut default"}`} />;
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap justify-end max-w-[55%]">
                    {ranges.length === 0 && <span className="text-[9px] text-gray-300 font-semibold">—</span>}
                    {ranges.map(s => (
                      <span key={s.id} className={`inline-flex items-center gap-1 text-[9px] font-black px-2 py-1 rounded-lg border ${s.shift === "PAGI" ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-indigo-50 text-indigo-700 border-indigo-200"}`}>
                        {fmtDate(s.start_date)}–{fmtDate(s.end_date)} {s.shift}
                        <button onClick={() => removeRange(s.id)} disabled={deleting === s.id} className="ml-0.5 text-red-400 hover:text-red-600 font-black" title="Batalkan jadwal sementara">
                          {deleting === s.id ? "…" : "×"}
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
            {listUsers.length === 0 && <p className="text-center text-[11px] text-gray-300 py-6">Tidak ada karyawan cocok</p>}
          </div>
        )}
      </section>
    </div>
  );
}
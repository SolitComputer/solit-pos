"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { humanizeRoleKey } from "@/lib/permissions";
import {
  Sun, Moon, Umbrella, Users, Briefcase, GraduationCap, Clock, FileSpreadsheet,
  Search, X, ArrowUpDown, ChevronLeft, ChevronRight, RefreshCw,
} from "lucide-react";

// ─── Konstanta & helper ─────────────────────────────────────────────────────
const MONTH_NAMES = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const DAY_NAMES = ["Min","Sen","Sel","Rab","Kam","Jum","Sab"];
const CHECKOUT_REQUIRED_FROM = "2026-08-13";
const SHIFT_LATE: Record<"PAGI" | "SORE", number> = { PAGI: 8 * 60, SORE: 16 * 60 };

// Default jam shift (disamakan dgn lib/shiftSchedule.ts)
const SHIFT_DEFAULTS: Record<"PAGI" | "SORE", { late_hour: number; late_minute: number; checkout_hour: number; checkout_minute: number }> = {
  PAGI: { late_hour: 8, late_minute: 0, checkout_hour: 17, checkout_minute: 0 },
  SORE: { late_hour: 16, late_minute: 0, checkout_hour: 21, checkout_minute: 0 },
};

function pad2(n: number): string { return String(n).padStart(2, "0"); }
function initials(name: string): string {
  return name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}
function toWIBDateKey(iso: string): string {
  return new Date(new Date(iso).getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
function getWIBToday(): string {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
function isLate(t: string, shift: "PAGI" | "SORE" = "PAGI"): boolean {
  const wib = new Date(new Date(t).getTime() + 7 * 60 * 60 * 1000);
  return wib.getUTCHours() * 60 + wib.getUTCMinutes() > SHIFT_LATE[shift];
}
function getDisplayStatus(a: any): "PRESENT" | "LATE" | "SKIP" {
  if (a.method === "FORCE") return "PRESENT";
  if (a.method === "SKIP" || a.status === "SKIPPED_MANUAL") return "SKIP";
  if (a.late_weight != null) {
    const w = Number(a.late_weight);
    if (w >= 1) return "PRESENT";
    if (w > 0) return "LATE";
    return "SKIP";
  }
  const shift = (a.shift_snapshot ?? a.user_shift ?? "PAGI") as "PAGI" | "SORE";
  return isLate(a.check_in_time || a.created_at, shift) ? "LATE" : "PRESENT";
}
function fmtHM(h: number | null | undefined, m: number | null | undefined): string {
  if (h == null) return "--:--";
  return `${pad2(h)}:${pad2(m ?? 0)}`;
}

// ── Resolver Jadwal Tanggal (disamakan dgn pickSchedule di lib/shiftSchedule.ts) ──
function dowOf(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDay();
}
function spanDays(r: any): number {
  const a = new Date(`${r.start_date}T12:00:00`).getTime();
  const b = new Date(`${r.end_date}T12:00:00`).getTime();
  return Math.round((b - a) / 86_400_000);
}
function pickSchedule(rows: any[], dateStr: string): any | null {
  const dow = dowOf(dateStr);
  const matches = rows.filter((r) =>
    r.start_date <= dateStr && dateStr <= r.end_date &&
    (!r.days_of_week || r.days_of_week.length === 0 || r.days_of_week.includes(dow))
  );
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const sa = spanDays(a), sb = spanDays(b);
    if (sa !== sb) return sa - sb;             // rentang paling sempit menang
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime(); // seri → terbaru
  });
  return matches[0];
}

type RoleType = "KARYAWAN" | "PKL";
function roleTypeOf(role: string | null | undefined): RoleType {
  const r = (role ?? "").trim().toUpperCase();
  if (r === "" || r.startsWith("PKL")) return "PKL";
  return "KARYAWAN";
}
type ShiftKey = "PAGI" | "SORE" | "SIANG" | "LAINNYA";
function normalizeShift(shift: string | null | undefined): ShiftKey {
  const s = (shift ?? "").trim().toUpperCase();
  if (s === "PAGI") return "PAGI";
  if (s === "SORE") return "SORE";
  if (s === "SIANG") return "SIANG";
  return "LAINNYA";
}

type ShiftCfg = {
  open_hour: number; open_minute: number;
  late_hour: number; late_minute: number;
  close_hour: number; close_minute: number;
  checkout_hour: number; checkout_minute: number;
};
type DetailStatus = "HADIR" | "TIDAK_HADIR" | "IZIN" | "SAKIT" | "CUTI" | "LIBUR";
type DetailGroup = "PAGI" | "SORE" | "LIBUR";
type DetailRow = {
  user_id: string; name: string; role: string;
  group: DetailGroup; status: DetailStatus; jam: string;
};
function statusMeta(s: DetailStatus): { label: string; badge: string } {
  switch (s) {
    case "HADIR": return { label: "Hadir", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "IZIN": return { label: "Izin", badge: "bg-violet-50 text-violet-700 border-violet-200" };
    case "SAKIT": return { label: "Sakit", badge: "bg-blue-50 text-blue-700 border-blue-200" };
    case "CUTI": return { label: "Cuti", badge: "bg-cyan-50 text-cyan-700 border-cyan-200" };
    case "LIBUR": return { label: "Libur", badge: "bg-rose-50 text-rose-600 border-rose-200" };
    default: return { label: "Tidak Hadir", badge: "bg-red-50 text-red-600 border-red-200" };
  }
}

function useIsDark() {
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const update = () => setIsDark(el.classList.contains("dark"));
    update();
    const obs = new MutationObserver(update);
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return isDark;
}

export default function DaftarHadirCalendar() {
  const isDark = useIsDark();
  const todayKey = getWIBToday();
  const [calYear, setCalYear] = useState(() => Number(todayKey.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(() => Number(todayKey.slice(5, 7)) - 1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [attendances, setAttendances] = useState<any[]>([]);
  const [checkoutTimes, setCheckoutTimes] = useState<Record<string, string>>({});
  const [manualRecords, setManualRecords] = useState<any[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [dayOffs, setDayOffs] = useState<any[]>([]);
  const [dateOffs, setDateOffs] = useState<any[]>([]);
  const [dateWorks, setDateWorks] = useState<any[]>([]);
  const [monthlyOffs, setMonthlyOffs] = useState<any[]>([]);
  const [shiftCfgByUser, setShiftCfgByUser] = useState<Record<string, ShiftCfg>>({});
  const [shiftSchedules, setShiftSchedules] = useState<any[]>([]); // Jadwal Tanggal
  const [weeklySchedules, setWeeklySchedules] = useState<any[]>([]); // Jadwal Mingguan

  const [filterType, setFilterType] = useState<"ALL" | RoleType>("ALL");
  const [search, setSearch] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      // ✅ viewAll=1 → minta scope "semua karyawan" (khusus halaman Daftar Hadir).
      // PKL tetap kekunci ke dirinya di server. Halaman Absensi TIDAK kirim flag ini.
      const [attR, manR, usrR, doR, dofR, dwR, moR, cfgR, schedR, weekR] = await Promise.all([
        fetch("/api/attendance?viewAll=1", { cache: "no-store" }),
        fetch(`/api/attendance/manual?year=${calYear}&month=${calMonth + 1}&viewAll=1`, { cache: "no-store" }),
        fetch("/api/attendance/users?viewAll=1", { cache: "no-store" }),
        fetch("/api/attendance/day-off?viewAll=1", { cache: "no-store" }),
        fetch("/api/attendance/date-off?viewAll=1", { cache: "no-store" }),
        fetch("/api/attendance/date-work?viewAll=1", { cache: "no-store" }),
        fetch(`/api/attendance/monthly-off?year=${calYear}&month=${calMonth + 1}&viewAll=1`, { cache: "no-store" }),
        fetch("/api/attendance/shift-config?viewAll=1", { cache: "no-store" }),
        fetch(`/api/attendance/shift-schedule?year=${calYear}&month=${calMonth + 1}&viewAll=1`, { cache: "no-store" }),
        fetch("/api/attendance/weekly-schedule?viewAll=1", { cache: "no-store" }),
      ]);

      const attJson = await attR.json();
      if (attJson.success) {
        const rows: any[] = attJson.data || [];
        const inRows = rows.filter((a) => a.direction !== "OUT");
        const outRows = rows.filter((a) => a.direction === "OUT");
        setAttendances(inRows.map((a) => ({ ...a, displayStatus: getDisplayStatus(a), source: "AUTO" })));
        const co: Record<string, string> = {};
        outRows.forEach((a) => {
          co[`${a.user_id}_${toWIBDateKey(a.check_in_time || a.created_at)}`] = a.check_in_time || a.created_at;
        });
        setCheckoutTimes(co);
      }
      const manJson = await manR.json(); if (manJson.success) setManualRecords(manJson.data || []);
      const usrJson = await usrR.json(); if (usrJson.success) setAllUsers(usrJson.data || []);
      const doJson = await doR.json(); if (doJson.success) setDayOffs(doJson.data || []);
      const dofJson = await dofR.json(); if (dofJson.success) setDateOffs(dofJson.data || []);
      const dwJson = await dwR.json(); if (dwJson.success) setDateWorks(dwJson.data || []);
      const moJson = await moR.json(); if (moJson.success) setMonthlyOffs(moJson.data || []);
      const schedJson = await schedR.json(); if (schedJson.success) setShiftSchedules(schedJson.data || []);
      const weekJson = await weekR.json(); if (weekJson.success) setWeeklySchedules(weekJson.data || []);

      const cfgJson = await cfgR.json();
      if (cfgJson.success) {
        const arr: any[] = Array.isArray(cfgJson.data) ? cfgJson.data : cfgJson.data ? [cfgJson.data] : [];
        const map: Record<string, ShiftCfg> = {};
        arr.forEach((c) => {
          if (!c?.user_id) return;
          map[c.user_id] = {
            open_hour: Number(c.open_hour), open_minute: Number(c.open_minute),
            late_hour: Number(c.late_hour), late_minute: Number(c.late_minute),
            close_hour: Number(c.close_hour), close_minute: Number(c.close_minute),
            checkout_hour: Number(c.checkout_hour), checkout_minute: Number(c.checkout_minute),
          };
        });
        setShiftCfgByUser(map);
      }
    } catch (e) {
      console.error("[DaftarHadirCalendar] load error:", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [calYear, calMonth]);

  useEffect(() => { load(); }, [load]);

  // ── Maps libur (nama → set) ──────────────────────────────────────────────
  const dayOffByName = useMemo(() => {
    const m: Record<string, Set<number>> = {};
    dayOffs.forEach((d) => { const n = d.users?.name; if (!n) return; (m[n] ??= new Set()).add(d.day_of_week); });
    return m;
  }, [dayOffs]);
  const dateOffByName = useMemo(() => {
    const m: Record<string, Set<string>> = {};
    dateOffs.forEach((d) => {
      const n = allUsers.find((u) => u.id === d.user_id)?.name ?? d.users?.name;
      if (!n) return; (m[n] ??= new Set()).add(d.off_date);
    });
    return m;
  }, [dateOffs, allUsers]);
  const dateWorkByName = useMemo(() => {
    const m: Record<string, Set<string>> = {};
    dateWorks.forEach((d) => { const n = d.users?.name; if (!n) return; (m[n] ??= new Set()).add(d.work_date); });
    return m;
  }, [dateWorks]);
  const monthlyOffByName = useMemo(() => {
    const m: Record<string, Set<string>> = {};
    monthlyOffs.forEach((o) => {
      const n = allUsers.find((u) => u.id === o.user_id)?.name;
      if (!n) return; (m[n] ??= new Set()).add(o.off_date);
    });
    return m;
  }, [monthlyOffs, allUsers]);

  const isDayOffForUser = useCallback((name: string, dk: string) => {
    if (monthlyOffByName[name]?.has(dk)) return true;
    if (dateWorkByName[name]?.has(dk)) return false;
    const dow = new Date(dk + "T12:00:00").getDay();
    return (dayOffByName[name]?.has(dow) ?? false) || (dateOffByName[name]?.has(dk) ?? false);
  }, [monthlyOffByName, dateWorkByName, dayOffByName, dateOffByName]);

  // ── Index jadwal per user ─────────────────────────────────────────────────
  const schedulesByUser = useMemo(() => {
    const m: Record<string, any[]> = {};
    shiftSchedules.forEach((s) => { (m[s.user_id] ??= []).push(s); });
    return m;
  }, [shiftSchedules]);
  const weeklyByUser = useMemo(() => {
    const m: Record<string, Record<number, any>> = {};
    weeklySchedules.forEach((w) => { (m[w.user_id] ??= {})[w.day_of_week] = w; });
    return m;
  }, [weeklySchedules]);

  // ✅ Shift EFEKTIF per (user, tanggal): Jadwal Tanggal > Mingguan > Config > Default
  const effectiveShiftFor = useCallback((userId: string, dk: string, baseShift: "PAGI" | "SORE") => {
    // Layer 1 — Jadwal Tanggal
    const sched = pickSchedule(schedulesByUser[userId] ?? [], dk);
    if (sched) {
      const shift = (sched.shift === "SORE" ? "SORE" : "PAGI") as "PAGI" | "SORE";
      const base = SHIFT_DEFAULTS[shift];
      const hasCustom = sched.open_hour != null && sched.late_hour != null && sched.close_hour != null;
      return {
        shift,
        lateH: hasCustom ? sched.late_hour : base.late_hour,
        lateM: hasCustom ? (sched.late_minute ?? 0) : base.late_minute,
        checkoutH: sched.checkout_hour != null ? sched.checkout_hour : base.checkout_hour,
        checkoutM: sched.checkout_hour != null ? (sched.checkout_minute ?? 0) : base.checkout_minute,
      };
    }
    // Layer 2 — Jadwal Mingguan
    const weekly = weeklyByUser[userId]?.[dowOf(dk)];
    if (weekly) {
      const shift = (weekly.shift === "SORE" ? "SORE" : "PAGI") as "PAGI" | "SORE";
      return {
        shift,
        lateH: weekly.late_hour, lateM: weekly.late_minute ?? 0,
        checkoutH: weekly.checkout_hour, checkoutM: weekly.checkout_minute ?? 0,
      };
    }
    // Layer 3 — ShiftConfig (shift ikut base/users.shift)
    const cfg = shiftCfgByUser[userId];
    if (cfg) {
      return { shift: baseShift, lateH: cfg.late_hour, lateM: cfg.late_minute, checkoutH: cfg.checkout_hour, checkoutM: cfg.checkout_minute };
    }
    // Layer 4 — Default
    const base = SHIFT_DEFAULTS[baseShift];
    return { shift: baseShift, lateH: base.late_hour, lateM: base.late_minute, checkoutH: base.checkout_hour, checkoutM: base.checkout_minute };
  }, [schedulesByUser, weeklyByUser, shiftCfgByUser]);

  const baseShiftOf = (u: any): "PAGI" | "SORE" => (normalizeShift(u.shift) === "SORE" ? "SORE" : "PAGI");

  // ── Angka kalender: Pagi / Sore / Libur (pakai shift efektif) ─────────────
  const rosterForDate = useCallback((dk: string) => {
    const r = { PAGI: 0, SORE: 0, LIBUR: 0 };
    allUsers.forEach((u) => {
      if (u.created_at) {
        const createdWIB = new Date(new Date(u.created_at).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
        if (createdWIB > dk) return;
      }
      if (filterType !== "ALL" && roleTypeOf(u.role) !== filterType) return;
      if (isDayOffForUser(u.name, dk)) { r.LIBUR += 1; return; }
      const eff = effectiveShiftFor(u.id, dk, baseShiftOf(u));
      if (eff.shift === "SORE") r.SORE += 1; else r.PAGI += 1;
    });
    return r;
  }, [allUsers, filterType, isDayOffForUser, effectiveShiftFor]);

  // ── Merge auto + manual ───────────────────────────────────────────────────
  const mergedAttendances = useMemo(() => {
    const todayWIB = getWIBToday();
    const manualKeys = new Set(manualRecords.map((mr) => `${mr.user_id}_${mr.attendance_date}`));
    const auto = attendances.filter(
      (a) => !manualKeys.has(`${a.user_id ?? ""}_${toWIBDateKey(a.check_in_time || a.created_at)}`)
    );
    const manualExtra = manualRecords.map((mr) => {
      const isPresentOrLate = mr.status === "PRESENT" || mr.status === "LATE";
      const hasCheckout = !!checkoutTimes[`${mr.user_id}_${mr.attendance_date}`];
      const noCheckoutPenalty =
        isPresentOrLate && mr.attendance_date >= CHECKOUT_REQUIRED_FROM && mr.attendance_date < todayWIB && !hasCheckout;
      return {
        id: mr.id, user_id: mr.user_id,
        user_name: mr.users?.name || "Unknown",
        user_role: mr.users?.role || "",
        user_shift: mr.users?.shift || "PAGI",
        check_in_time: mr.check_in_time, created_at: mr.check_in_time,
        status: mr.status, method: "MANUAL",
        displayStatus: (noCheckoutPenalty ? "SKIP" : mr.status === "PRESENT" ? "PRESENT" : mr.status === "LATE" ? "LATE" : "SKIP") as "PRESENT" | "LATE" | "SKIP",
        source: "MANUAL" as const,
      };
    });
    return [...auto, ...manualExtra];
  }, [attendances, manualRecords, checkoutTimes]);

  const byDate = useMemo(() => {
    const m: Record<string, any[]> = {};
    mergedAttendances
      .filter((a) => filterType === "ALL" || roleTypeOf(a.user_role) === filterType)
      .forEach((a) => {
        const k = toWIBDateKey(a.check_in_time || a.created_at);
        (m[k] ??= []).push(a);
      });
    return m;
  }, [mergedAttendances, filterType]);

  const calDays = useMemo(() => {
    const fd = new Date(calYear, calMonth, 1).getDay();
    const dim = new Date(calYear, calMonth + 1, 0).getDate();
    const c: (number | null)[] = [];
    for (let i = 0; i < fd; i++) c.push(null);
    for (let d = 1; d <= dim; d++) c.push(d);
    return c;
  }, [calYear, calMonth]);

   // ── Roster 1 tanggal (role filter saja, tanpa search/sort) — dipakai detail & export ──
  const rosterRowsFor = useCallback((dk: string): DetailRow[] => {
    const recByUser: Record<string, any> = {};
    (byDate[dk] || []).forEach((a) => { recByUser[a.user_id] = a; });
    return allUsers
      .filter((u) => {
        if (u.created_at) {
          const createdWIB = new Date(new Date(u.created_at).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
          if (createdWIB > dk) return false;
        }
        if (filterType !== "ALL" && roleTypeOf(u.role) !== filterType) return false;
        return true;
      })
      .map((u): DetailRow => {
        const off = isDayOffForUser(u.name, dk);
        const rec = recByUser[u.id];
        let recStatus: DetailStatus | null = null;
        if (rec) {
          if (rec.status === "PERMIT") recStatus = "IZIN";
          else if (rec.status === "SICK") recStatus = "SAKIT";
          else if (rec.status === "LEAVE") recStatus = "CUTI";
          else if (rec.status === "ABSENT") recStatus = "TIDAK_HADIR";
          else recStatus = "HADIR";
        }
        const eff = effectiveShiftFor(u.id, dk, baseShiftOf(u));
        const group: DetailGroup = off ? "LIBUR" : eff.shift;
        const status: DetailStatus = off ? (recStatus === "HADIR" ? "HADIR" : "LIBUR") : (recStatus ?? "TIDAK_HADIR");
        const jam = off ? "-" : `${fmtHM(eff.lateH, eff.lateM)}–${fmtHM(eff.checkoutH, eff.checkoutM)}`;
        return { user_id: u.id, name: u.name, role: u.role, group, status, jam };
      });
  }, [byDate, allUsers, isDayOffForUser, filterType, effectiveShiftFor]);

  // ── Roster tanggal terpilih (+ search & sort untuk tampilan detail) ────────
  const detailRows = useMemo<DetailRow[]>(() => {
    if (!selectedDate) return [];
    const q = search.trim().toLowerCase();
    const rows = rosterRowsFor(selectedDate).filter((r) =>
      !q || r.name.toLowerCase().includes(q) || humanizeRoleKey(r.role).toLowerCase().includes(q)
    );
    rows.sort((a, b) => sortDir === "asc" ? a.name.localeCompare(b.name, "id") : b.name.localeCompare(a.name, "id"));
    return rows;
  }, [selectedDate, rosterRowsFor, search, sortDir]);

  const groups = useMemo(() => ({
    PAGI: detailRows.filter((r) => r.group === "PAGI"),
    SORE: detailRows.filter((r) => r.group === "SORE"),
    LIBUR: detailRows.filter((r) => r.group === "LIBUR"),
  }), [detailRows]);

  // ── Export Excel: 1 file = 1 BULAN, 1 sheet = 1 TANGGAL ────────────────────
  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      const colLabel: Record<DetailGroup, string> = { PAGI: "Shift Pagi", SORE: "Shift Sore", LIBUR: "Libur" };
      const groupOrder: DetailGroup[] = ["PAGI", "SORE", "LIBUR"];
      const dim = new Date(calYear, calMonth + 1, 0).getDate(); // jumlah hari di bulan ini
      let sheetCount = 0;

      for (let day = 1; day <= dim; day++) {
        const dk = `${calYear}-${pad2(calMonth + 1)}-${pad2(day)}`;

        const rows = rosterRowsFor(dk).sort((a, b) => a.name.localeCompare(b.name, "id"));
        const dow = new Date(dk + "T12:00:00").getDay();
        const ws = wb.addWorksheet(`${pad2(day)} ${DAY_NAMES[dow]}`); // nama sheet: "14 Min"
        sheetCount++;

        const dateLabel = new Date(dk + "T12:00:00+07:00").toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        ws.mergeCells("A1:F1");
        ws.getCell("A1").value = `DAFTAR HADIR — ${dateLabel}`;
        ws.getCell("A1").font = { bold: true, size: 13 };
        ws.getCell("A1").alignment = { horizontal: "center" };

        const hadir = rows.filter((r) => r.status === "HADIR").length;
        const tidak = rows.filter((r) => r.status === "TIDAK_HADIR").length;
        ws.mergeCells("A2:F2");
        ws.getCell("A2").value = `Total ${rows.length} • Hadir ${hadir} • Tidak hadir ${tidak}`;
        ws.getCell("A2").font = { size: 10, color: { argb: "FF666666" } };
        ws.getCell("A2").alignment = { horizontal: "center" };

        const headerRow = ws.getRow(4);
        headerRow.values = ["No", "Nama", "Divisi / Role", "Kolom", "Jam Shift", "Status"];
        headerRow.eachCell((cell) => {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A1A2E" } };
          cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
          cell.alignment = { horizontal: "center" };
        });

        let rowIdx = 5, no = 1;
        groupOrder.forEach((g) => {
          rows.filter((r) => r.group === g).forEach((e) => {
            ws.getRow(rowIdx).values = [no, e.name, humanizeRoleKey(e.role), colLabel[g], e.jam, statusMeta(e.status).label];
            rowIdx++; no++;
          });
        });

        ws.getColumn(1).width = 6;
        ws.getColumn(2).width = 28;
        ws.getColumn(3).width = 22;
        ws.getColumn(4).width = 14;
        ws.getColumn(5).width = 16;
        ws.getColumn(6).width = 14;
      }

      if (sheetCount === 0) {
        alert("Belum ada tanggal yang bisa diexport di bulan ini.");
        return; // finally tetap jalan → setExporting(false)
      }

      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Daftar_Hadir_${calYear}-${pad2(calMonth + 1)}.xlsx`; // mis. Daftar_Hadir_2026-12.xlsx
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error("[DaftarHadirCalendar] export error:", e);
      alert("Gagal export Excel. Pastikan paket 'exceljs' sudah terinstall.");
    } finally {
      setExporting(false);
    }
  }, [calYear, calMonth, rosterRowsFor]);

  // ── Navigasi bulan ────────────────────────────────────────────────────────
  const changeMonth = (delta: number) => {
    setSelectedDate(null);
    setCalMonth((m) => {
      const nm = m + delta;
      if (nm < 0) { setCalYear((y) => y - 1); return 11; }
      if (nm > 11) { setCalYear((y) => y + 1); return 0; }
      return nm;
    });
  };
  const goThisMonth = () => {
    setSelectedDate(null);
    setCalYear(Number(todayKey.slice(0, 4)));
    setCalMonth(Number(todayKey.slice(5, 7)) - 1);
  };
  const isThisMonth = calYear === Number(todayKey.slice(0, 4)) && calMonth === Number(todayKey.slice(5, 7)) - 1;

  const SECTIONS = [
    { key: "PAGI", label: "Shift Pagi", gradient: "from-amber-50 via-orange-50/60 to-yellow-50", iconBg: "bg-gradient-to-br from-amber-100 to-orange-100", barColor: "bg-gradient-to-r from-amber-400 to-orange-400", border: "border-l-[3px] border-l-amber-300", icon: <Sun className="w-5 h-5 text-amber-500" />, empty: "Belum ada data shift pagi." },
    { key: "SORE", label: "Shift Sore", gradient: "from-indigo-50 via-violet-50/60 to-purple-50", iconBg: "bg-gradient-to-br from-indigo-100 to-violet-100", barColor: "bg-gradient-to-r from-indigo-400 to-violet-400", border: "border-l-[3px] border-l-indigo-300", icon: <Moon className="w-5 h-5 text-indigo-500" />, empty: "Belum ada data shift sore." },
    { key: "LIBUR", label: "Libur", gradient: "from-rose-50 via-red-50/60 to-orange-50", iconBg: "bg-gradient-to-br from-rose-100 to-red-100", barColor: "bg-gradient-to-r from-rose-400 to-red-400", border: "border-l-[3px] border-l-rose-300", icon: <Umbrella className="w-5 h-5 text-rose-500" />, empty: "Tidak ada yang libur." },
  ] as const;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* ══ KALENDER ══ */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 sm:py-5 border-b border-gray-100 bg-gradient-to-r from-gray-50 to-white gap-3 flex-wrap">
          <div className="flex items-center gap-2 sm:gap-3">
            <button onClick={() => changeMonth(-1)} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-all"><ChevronLeft className="w-4 h-4" /></button>
            <span className="text-base sm:text-lg font-bold text-gray-800 tracking-tight tabular-nums">{MONTH_NAMES[calMonth]} {calYear}</span>
            <button onClick={() => changeMonth(1)} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-all"><ChevronRight className="w-4 h-4" /></button>
            {!isThisMonth && <button onClick={goThisMonth} className="text-[10px] font-bold text-emerald-600 bg-emerald-100 border border-emerald-200 px-3 py-1 rounded-full hover:bg-emerald-200 transition-all">Bulan ini</button>}
            {isThisMonth && <span className="text-[10px] font-bold text-emerald-600 bg-emerald-100 border border-emerald-200 px-3 py-1 rounded-full">Bulan ini</span>}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => load(true)} disabled={refreshing} className="flex items-center gap-1.5 text-[11px] font-bold text-gray-500 hover:text-gray-700 border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-all disabled:opacity-50">
              <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} /> Refresh
            </button>
            <div className="flex items-center gap-1 bg-gray-50 border border-gray-100 rounded-xl p-1">
              {([
                { key: "KARYAWAN", label: "Karyawan", icon: <Briefcase className="w-3.5 h-3.5" /> },
                { key: "PKL", label: "PKL", icon: <GraduationCap className="w-3.5 h-3.5" /> },
                { key: "ALL", label: "Semua", icon: <Users className="w-3.5 h-3.5" /> },
              ] as const).map((t) => {
                const active = filterType === t.key;
                return (
                  <button key={t.key} onClick={() => setFilterType(t.key)}
                    className={`flex items-center justify-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all active:scale-95 ${active ? "bg-gradient-to-br from-[#1a1a2e] to-[#16213e] text-white shadow-sm" : "text-gray-500 hover:text-gray-700 hover:bg-white"}`}>
                    {t.icon}{t.label}
                  </button>
                );
              })}
            </div>
            <button onClick={handleExport} disabled={exporting || loading}
              className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg hover:bg-emerald-100 transition-all disabled:opacity-50"
              title={`Export semua tanggal ${MONTH_NAMES[calMonth]} ${calYear} (1 sheet / tanggal)`}>
              <FileSpreadsheet className="w-3.5 h-3.5" /> {exporting ? "Menyiapkan..." : "Export Excel"}
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-6">
          <div className="flex items-center gap-3 mb-3 flex-wrap">
            <span className="flex items-center gap-1.5 text-[10px] text-gray-500 font-semibold"><span className="w-2 h-2 rounded-full bg-amber-400" />Pagi</span>
            <span className="flex items-center gap-1.5 text-[10px] text-gray-500 font-semibold"><span className="w-2 h-2 rounded-full bg-indigo-400" />Sore</span>
            <span className="flex items-center gap-1.5 text-[10px] text-gray-500 font-semibold"><span className="w-2 h-2 rounded-full bg-rose-400" />Libur</span>
          </div>

          <div className="grid grid-cols-7 mb-2 sm:mb-4">
            {DAY_NAMES.map((d) => <div key={d} className="text-center text-[9px] sm:text-[10px] font-black uppercase py-1.5 sm:py-2 text-gray-400 tracking-wider sm:tracking-widest">{d}</div>)}
          </div>
          {loading ? (
            <div className="grid grid-cols-7 gap-1 sm:gap-2">{Array(35).fill(0).map((_, i) => <div key={i} className="h-[58px] sm:h-20 rounded-lg sm:rounded-xl bg-gray-50 animate-pulse" />)}</div>
          ) : (
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {calDays.map((day, idx) => {
                if (day === null) return <div key={`e-${idx}`} />;
                const dk = `${calYear}-${pad2(calMonth + 1)}-${pad2(day)}`;
                const r = rosterForDate(dk);
                const total = r.PAGI + r.SORE + r.LIBUR;
                const isTod = dk === todayKey, isSel = dk === selectedDate;
                return (
                  <button key={day} onClick={() => setSelectedDate((p) => (p === dk ? null : dk))}
                    className={`relative flex flex-col items-start justify-start p-1.5 sm:p-3 rounded-lg sm:rounded-xl min-h-[58px] sm:min-h-[80px] transition-all duration-300 ${isSel ? "bg-gradient-to-br from-[#1a1a2e] to-[#16213e] shadow-xl sm:scale-[1.02] ring-2 ring-[#1a1a2e]/30" : isTod ? "bg-gradient-to-br from-blue-50 to-indigo-50 ring-1 ring-blue-200" : total ? "bg-gray-50/80 hover:bg-gray-100 hover:shadow-md border border-gray-100" : "bg-gray-50/50 border border-gray-200/60 hover:bg-gray-100/80"}`}>
                    <span className={`text-[11px] sm:text-xs font-semibold ${isSel ? "text-white/90" : isTod ? "text-blue-700" : "text-gray-700"}`}>{day}</span>
                    {total > 0 ? (
                      <div className="mt-auto pt-1 w-full">
                        <div className="hidden sm:flex flex-col gap-0.5">
                          <span className="flex items-center gap-1 text-[9px] font-bold leading-tight"><span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" /><span className={isSel ? "text-white/80" : "text-gray-500"}>Pagi {r.PAGI}</span></span>
                          <span className="flex items-center gap-1 text-[9px] font-bold leading-tight"><span className="w-1.5 h-1.5 rounded-full bg-indigo-400 flex-shrink-0" /><span className={isSel ? "text-white/80" : "text-gray-500"}>Sore {r.SORE}</span></span>
                          {r.LIBUR > 0 && <span className="flex items-center gap-1 text-[9px] font-bold leading-tight"><span className="w-1.5 h-1.5 rounded-full bg-rose-400 flex-shrink-0" /><span className={isSel ? "text-white/80" : "text-rose-500"}>Libur {r.LIBUR}</span></span>}
                        </div>
                        <div className={`sm:hidden text-[9px] font-bold ${isSel ? "text-white/70" : "text-gray-400"}`}>{r.PAGI}·{r.SORE}{r.LIBUR > 0 ? `·${r.LIBUR}L` : ""}</div>
                      </div>
                    ) : (
                      <div className="mt-auto pt-1 w-full"><div className={`w-full h-1 sm:h-1.5 rounded-full ${isSel ? "bg-white/20" : "bg-gray-200/50"}`} /></div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ══ DETAIL TANGGAL ══ */}
      {!selectedDate ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-200 shadow-sm p-10 text-center">
          <p className="text-sm text-gray-400 font-medium">Klik salah satu tanggal di kalender untuk melihat daftar hadir hari itu.</p>
        </div>
      ) : (
        <div className="space-y-5 sm:space-y-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-base sm:text-lg font-bold text-gray-800">
              {new Date(selectedDate + "T12:00:00+07:00").toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </p>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button onClick={() => setSelectedDate(null)} className="flex items-center gap-1.5 text-[11px] font-bold text-gray-500 hover:text-gray-700 border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-all">
                <X className="w-3.5 h-3.5" /> Tutup
              </button>
            </div>
          </div>

          {/* Search + sort nama */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-2.5 sm:p-3 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-300 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama atau role..."
                className="w-full h-11 border border-gray-200 rounded-xl pl-10 pr-10 text-sm bg-gray-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1a1a2e]/10 focus:border-gray-300 transition-all" />
              {search && <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full text-gray-300 hover:text-gray-500 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>}
            </div>
            <button onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              className="flex items-center justify-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-700 border border-gray-200 px-4 h-11 rounded-xl bg-gray-50/60 hover:bg-white hover:shadow-sm transition-all active:scale-95 whitespace-nowrap">
              <ArrowUpDown className="w-3.5 h-3.5" /> {sortDir === "asc" ? "Nama A→Z" : "Nama Z→A"}
            </button>
          </div>

          {/* 3 Kolom bersebelahan: Pagi / Sore / Libur */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            {SECTIONS.map((sec) => {
              const rows = groups[sec.key];
              const hadirCount = rows.filter((r) => r.status === "HADIR").length;
              const tidakHadirCount = rows.filter((r) => r.status === "TIDAK_HADIR").length;
              return (
                <div key={sec.key} className={`relative rounded-2xl border border-gray-100 shadow-sm overflow-hidden ${isDark ? "bg-[#141d30]" : `bg-gradient-to-br ${sec.gradient}`}`}>
                  <div className={`h-1 w-full ${sec.barColor}`} />
                  <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100/70">
                    <div className={`w-10 h-10 rounded-xl ${sec.iconBg} flex items-center justify-center shadow-sm flex-shrink-0`}>{sec.icon}</div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-800">{sec.label}</p>
                      <div className="flex items-center gap-1 flex-wrap mt-1">
                        <span className="text-[9px] font-bold text-gray-500 bg-white/70 border border-gray-200 px-1.5 py-0.5 rounded">{rows.length} orang</span>
                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">{hadirCount} hadir</span>
                        <span className="text-[9px] font-bold text-red-600 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">{tidakHadirCount} tidak hadir</span>
                      </div>
                    </div>
                  </div>
                  <div className="p-3 space-y-2 min-h-[140px] max-h-[460px] overflow-y-auto">
                    {rows.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
                        <span className="w-10 h-10 rounded-full bg-white/70 flex items-center justify-center opacity-50">{sec.icon}</span>
                        <p className="text-xs text-gray-400 font-medium">{sec.empty}</p>
                      </div>
                    ) : (
                      rows.map((e) => {
                        const st = statusMeta(e.status);
                        const hadir = e.status === "HADIR";
                        return (
                          <div key={e.user_id} className={`flex items-center gap-3 bg-white rounded-xl px-3 py-2.5 shadow-sm border ${sec.border} hover:shadow-md hover:-translate-y-0.5 transition-all duration-200`}>
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-white text-[10px] font-black flex-shrink-0 ${hadir ? "bg-gradient-to-br from-[#1a1a2e] to-[#16213e]" : "bg-gray-300"}`}>{initials(e.name)}</div>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-bold text-gray-800 leading-snug break-words">{e.name}</p>
                              <p className="text-[10px] text-gray-400 leading-snug">{humanizeRoleKey(e.role)}</p>
                            </div>
                            <div className="flex flex-col items-end gap-1 flex-shrink-0">
                              <span className={`inline-flex items-center text-[10px] font-bold px-2 py-1 rounded-lg border ${st.badge}`}>{st.label}</span>
                              {sec.key !== "LIBUR" && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-gray-500" title="Jam shift efektif (ikut Jadwal Tanggal/Mingguan)">
                                  <Clock className="w-2.5 h-2.5 text-gray-400" />{e.jam}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
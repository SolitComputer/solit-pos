// src/lib/rondaSchedule.ts
// Util jadwal & kredit "Absen Ronda" Solit POS.
// Absen ronda disimpan di face_verifications (direction RONDA_IN/RONDA_OUT).
// Window ronda bisa nyebrang tengah malam (mis. buka 23:30 → selesai 06:00),
// jadi pencocokan absen ke jadwal pakai WINDOW WAKTU ABSOLUT, bukan tanggal.

export type RondaScheduleRow = {
  id: string;
  user_id: string;
  ronda_date: string;            // YYYY-MM-DD (WIB) — anchor "batas tepat" & "selesai"
  open_hour: number;             // jam absen dibuka
  open_minute: number;
  scheduled_start_hour: number;  // batas tepat waktu (lewat ini = telat)
  scheduled_start_minute: number;
  scheduled_end_hour: number;    // jam selesai ronda (penutup window / target pulang)
  scheduled_end_minute: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

/** Kredit hari kerja dari 1x ronda: 1 = tepat waktu, 0.5 = telat, 0 = tidak absen. */
export type RondaCredit = 0 | 0.5 | 1;

const pad2 = (n: number) => String(n).padStart(2, "0");

function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Tanggal kalender WIB (UTC+7) dari sebuah ISO — buat nentuin kandidat tanggal jadwal. */
export function toRondaDateKey(iso: string): string {
  return new Date(new Date(iso).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Toleransi absen PULANG ronda setelah jam selesai. 180 mnt = 3 jam.
 *  Contoh: selesai 06:00 → absen pulang boleh sampai 09:00. */
export const RONDA_CHECKOUT_GRACE_MS = 180 * 60 * 1000;

export type RondaWindow = {
  openMs: number;    // absen MASUK mulai dibuka
  startMs: number;   // batas tepat waktu (lewat ini telat)
  endMs: number;     // jam selesai = tutup MASUK & paling awal boleh PULANG
  outEndMs: number;  // batas akhir absen PULANG (= endMs + grace)
};

/**
 * Window absolut (ms) utk 1 jadwal. "tepat" & "selesai" di-anchor ke ronda_date;
 * "buka" yg jam-nya lebih besar dari tepat dianggap malam sebelumnya (D-1),
 * "selesai" yg jam-nya lebih kecil dari tepat dianggap besoknya (D+1).
 * Contoh: tgl 7, buka 23:30, tepat 00:00, selesai 06:00
 *   → openMs = tgl6 23:30, startMs = tgl7 00:00, endMs = tgl7 06:00.
 */
export function rondaWindowFor(s: RondaScheduleRow): RondaWindow {
  const startMinOfDay = s.scheduled_start_hour * 60 + s.scheduled_start_minute;
  const openMinOfDay = s.open_hour * 60 + s.open_minute;
  const endMinOfDay = s.scheduled_end_hour * 60 + s.scheduled_end_minute;

  const openDay = openMinOfDay > startMinOfDay ? addDaysToDateStr(s.ronda_date, -1) : s.ronda_date;
  const endDay = endMinOfDay < startMinOfDay ? addDaysToDateStr(s.ronda_date, 1) : s.ronda_date;

  const endMs = Date.parse(`${endDay}T${pad2(s.scheduled_end_hour)}:${pad2(s.scheduled_end_minute)}:00+07:00`);
  return {
    openMs: Date.parse(`${openDay}T${pad2(s.open_hour)}:${pad2(s.open_minute)}:00+07:00`),
    startMs: Date.parse(`${s.ronda_date}T${pad2(s.scheduled_start_hour)}:${pad2(s.scheduled_start_minute)}:00+07:00`),
    endMs,
    outEndMs: endMs + RONDA_CHECKOUT_GRACE_MS,
  };
}

/** Cari jadwal yg window-nya sedang buka pada `nowISO` (buat absen & kartu). */
export function findActiveRondaSchedule(
  schedules: RondaScheduleRow[],
  nowISO: string
): RondaScheduleRow | null {
  const now = Date.parse(nowISO);
  for (const s of schedules) {
    const w = rondaWindowFor(s);
    // aktif sampai batas grace pulang, biar kartu absen pulang tetap muncul
    if (now >= w.openMs && now <= w.outEndMs) return s;
  }
  return null;
}

/** Kredit 1 ronda dari jam RONDA_IN (null = tidak absen → 0). */
export function rondaCreditFromTimes(startMs: number, rondaInISO: string | null | undefined): RondaCredit {
  if (!rondaInISO) return 0;
  return Date.parse(rondaInISO) > startMs ? 0.5 : 1; // lewat batas tepat → telat ½
}

export type RondaDateSummary = {
  ronda_date: string;
  openTime: string;      // "23:30"
  scheduled: string;     // batas tepat, "00:00"
  scheduledEnd: string;  // "06:00"
  checkedInAt: string | null;
  checkedOutAt: string | null;
  late: boolean;
  credit: RondaCredit;
};

export type RondaSummary = {
  totalCredit: number;   // ⬅️ angka ini yang ditambahkan ke "Total Hari Kerja"
  scheduledCount: number;
  onTimeCount: number;
  lateCount: number;
  absentCount: number;
  perDate: RondaDateSummary[];
};

/**
 * Ringkasan kredit ronda sebulan — pakai WINDOW matching.
 * @param schedules  jadwal ronda user (sudah difilter ke bulan diminta)
 * @param inEvents   SEMUA ISO RONDA_IN user (dalam rentang query, sudah di-pad)
 * @param outEvents  SEMUA ISO RONDA_OUT user
 */
export function computeRondaSummary(
  schedules: RondaScheduleRow[],
  inEvents: string[],
  outEvents: string[]
): RondaSummary {
  const ins = inEvents.map((x) => Date.parse(x)).sort((a, b) => a - b);
  const outs = outEvents.map((x) => Date.parse(x)).sort((a, b) => a - b);

  const perDate: RondaDateSummary[] = schedules
    .slice()
    .sort((a, b) => a.ronda_date.localeCompare(b.ronda_date))
    .map((s) => {
      const w = rondaWindowFor(s);
      const inMs = ins.find((t) => t >= w.openMs && t <= w.endMs) ?? null;              // IN paling awal dlm window
      const outMs = [...outs].reverse().find((t) => t >= w.openMs && t <= w.outEndMs) ?? null; // OUT paling akhir (termasuk grace pulang)
      const checkedInAt = inMs != null ? new Date(inMs).toISOString() : null;
      // ✅ Hadir ronda WAJIB lengkap: masuk + pulang. Lupa absen pulang → kredit 0 (tidak hadir).
      const credit: RondaCredit = outMs != null ? rondaCreditFromTimes(w.startMs, checkedInAt) : 0;
      return {
        ronda_date: s.ronda_date,
        openTime: `${pad2(s.open_hour)}:${pad2(s.open_minute)}`,
        scheduled: `${pad2(s.scheduled_start_hour)}:${pad2(s.scheduled_start_minute)}`,
        scheduledEnd: `${pad2(s.scheduled_end_hour)}:${pad2(s.scheduled_end_minute)}`,
        checkedInAt,
        checkedOutAt: outMs != null ? new Date(outMs).toISOString() : null,
        late: credit === 0.5,
        credit,
      };
    });

  return {
    totalCredit: perDate.reduce((sum, d) => sum + d.credit, 0),
    scheduledCount: perDate.length,
    onTimeCount: perDate.filter((d) => d.credit === 1).length,
    lateCount: perDate.filter((d) => d.credit === 0.5).length,
    absentCount: perDate.filter((d) => d.credit === 0).length,
    perDate,
  };
}
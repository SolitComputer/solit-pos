// src/lib/rondaSchedule.ts
// Util jadwal & kredit "Absen Ronda" Solit POS.
// Absen ronda disimpan di face_verifications (direction RONDA_IN/RONDA_OUT).

export type RondaScheduleRow = {
  id: string;
  user_id: string;
  ronda_date: string;            // YYYY-MM-DD (WIB)
  scheduled_start_hour: number;  // jam mulai ronda (dasar deteksi telat)
  scheduled_start_minute: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

/** Kredit hari kerja dari 1x ronda: 1 = tepat waktu, 0.5 = telat, 0 = tidak absen. */
export type RondaCredit = 0 | 0.5 | 1;

// Pergantian hari absensi jam 04:00 WIB — SAMA PERSIS dgn attendanceVerification.ts
// & api/attendance/route.ts, biar absen pulang ronda dini hari tetap ke-grup ke
// tanggal ronda-nya, bukan tanggal berikutnya.
export function toRondaDateKey(iso: string): string {
  return new Date(new Date(iso).getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Tentukan kredit 1 tanggal ronda dari jam RONDA_IN (null = tidak absen → 0). */
export function rondaCreditFor(
  scheduledStartHour: number,
  scheduledStartMinute: number,
  rondaInISO: string | null | undefined
): RondaCredit {
  if (!rondaInISO) return 0; // ga absen ronda
  const wib = new Date(new Date(rondaInISO).getTime() + 7 * 60 * 60 * 1000);
  const inTotal = wib.getUTCHours() * 60 + wib.getUTCMinutes();
  const schedTotal = scheduledStartHour * 60 + scheduledStartMinute;
  return inTotal > schedTotal ? 0.5 : 1; // lewat jadwal → telat ½, sisanya penuh
}

export type RondaDateSummary = {
  ronda_date: string;
  scheduled: string;          // "20:00"
  checkedInAt: string | null; // ISO RONDA_IN, null kalau belum absen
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
 * Hitung ringkasan kredit ronda sebulan.
 * @param schedules      jadwal ronda user (sudah difilter ke bulan diminta)
 * @param rondaInByDate  map ronda_date (key WIB) → ISO waktu RONDA_IN pertama
 */
export function computeRondaSummary(
  schedules: RondaScheduleRow[],
  rondaInByDate: Record<string, string>
): RondaSummary {
  const pad = (n: number) => String(n).padStart(2, "0");
  const perDate: RondaDateSummary[] = schedules
    .slice()
    .sort((a, b) => a.ronda_date.localeCompare(b.ronda_date))
    .map((s) => {
      const checkedInAt = rondaInByDate[s.ronda_date] ?? null;
      const credit = rondaCreditFor(s.scheduled_start_hour, s.scheduled_start_minute, checkedInAt);
      return {
        ronda_date: s.ronda_date,
        scheduled: `${pad(s.scheduled_start_hour)}:${pad(s.scheduled_start_minute)}`,
        checkedInAt,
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
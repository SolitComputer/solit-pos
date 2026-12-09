// src/lib/rondaVerification.ts
// Proses absen ronda (masuk/pulang). Dipanggil dari face-verify (mode "RONDA")
// SETELAH verifikasi wajah lolos. Disimpan di face_verifications pakai
// direction RONDA_IN / RONDA_OUT. Jadwal ronda tanggal itu WAJIB ada.
import { resolveBranchByLocation, type Branch } from "@/lib/attendanceLocations";
import { toRondaDateKey, rondaWindowFor, findActiveRondaSchedule, type RondaScheduleRow } from "@/lib/rondaSchedule";

function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export type RondaDirection = "RONDA_IN" | "RONDA_OUT";

interface ProcessRondaParams {
  supabaseAdmin: any;
  userId: string;
  method: "FACE" | "BIOMETRIC" | "MANUAL_ADMIN";
  device: string;
  ip: string;
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
  overrideNowISO?: string;
}

export type RondaOutcome =
  | { ok: false; status: number; message: string; code: string }
  | { ok: true; direction: RondaDirection; branch: Branch; late: boolean; message: string };

export async function processRondaVerification(p: ProcessRondaParams): Promise<RondaOutcome> {
  const { supabaseAdmin, userId } = p;
  const nowISO = p.overrideNowISO ?? new Date().toISOString();
  const todayKey = toRondaDateKey(nowISO);

  // 1) Wajib ada jadwal yg WINDOW-nya lagi buka sekarang (buka → selesai).
  //    Kandidat tanggal kemarin/hari ini/besok, karena window bisa nyebrang tengah malam.
  const { data: scheds } = await supabaseAdmin
    .from("user_ronda_schedule")
    .select("*")
    .eq("user_id", userId)
    .in("ronda_date", [addDaysToDateStr(todayKey, -1), todayKey, addDaysToDateStr(todayKey, 1)]);
  const sched = findActiveRondaSchedule((scheds ?? []) as RondaScheduleRow[], nowISO);
  if (!sched) {
    return { ok: false, status: 403, code: "NO_RONDA_SCHEDULE", message: "Absen ronda belum dibuka / kamu tidak dijadwalkan ronda sekarang." };
  }
  const win = rondaWindowFor(sched);

  // 2) Geofence + cabang (sama seperti absen biasa)
  let branch: Branch = "UTAMA";
  if (p.method !== "MANUAL_ADMIN" && p.latitude != null && p.longitude != null) {
    const geo = resolveBranchByLocation(p.latitude, p.longitude);
    if (!geo.branch) {
      return { ok: false, status: 403, code: "OUT_OF_RANGE", message: `Lokasi di luar radius kantor (terdekat ${geo.nearest.label}, ${geo.nearestDistance}m).` };
    }
    branch = geo.branch;
  }

  // 3) Tentukan arah (dalam window aktif)
  const winStartISO = new Date(win.openMs).toISOString();
    const winEndISO = new Date(win.outEndMs).toISOString(); // termasuk grace pulang → cek duplikat RONDA_OUT akurat
  const [{ data: rondaIn }, { data: rondaOut }] = await Promise.all([
    supabaseAdmin.from("face_verifications").select("id, created_at")
      .eq("user_id", userId).eq("status", "SUCCESS").eq("direction", "RONDA_IN")
      .gte("created_at", winStartISO).lte("created_at", winEndISO)
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabaseAdmin.from("face_verifications").select("id, created_at")
      .eq("user_id", userId).eq("status", "SUCCESS").eq("direction", "RONDA_OUT")
      .gte("created_at", winStartISO).lte("created_at", winEndISO)
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const direction: RondaDirection | null = !rondaIn ? "RONDA_IN" : (!rondaOut ? "RONDA_OUT" : null);
  if (direction === null) {
    return { ok: false, status: 400, code: "RONDA_DONE", message: "Kamu sudah absen masuk & pulang ronda ini." };
  }

    // 3b) Validasi window per-arah:
  //   MASUK  → cuma boleh [buka → selesai]. Lewat jam selesai = tutup.
  //   PULANG → baru boleh DARI jam selesai s/d batas grace (selesai + 3 jam).
  const nowMs = Date.parse(nowISO);
  const endClock = `${String(sched.scheduled_end_hour).padStart(2, "0")}.${String(sched.scheduled_end_minute).padStart(2, "0")}`;
  if (direction === "RONDA_IN" && nowMs > win.endMs) {
    return { ok: false, status: 403, code: "RONDA_IN_CLOSED", message: `Absen masuk ronda sudah ditutup (batas pukul ${endClock} WIB).` };
  }
  if (direction === "RONDA_OUT" && nowMs < win.endMs) {
    return { ok: false, status: 403, code: "RONDA_OUT_TOO_EARLY", message: `Absen pulang ronda baru bisa mulai pukul ${endClock} WIB.` };
  }

  // 4) Telat? (hanya saat masuk) — lewat batas tepat waktu
  const late = direction === "RONDA_IN" && nowMs > win.startMs;

  // 5) Simpan
  const payload: Record<string, any> = {
    user_id: userId, status: "SUCCESS", device: p.device, ip_address: p.ip,
    direction, method: p.method, created_at: nowISO, branch,
    // informatif saja; kredit final tetap dihitung ulang di /api/attendance/ronda
    late_weight: direction === "RONDA_IN" ? (late ? 0.5 : 1) : null,
  };
  if (p.latitude != null) payload.latitude = p.latitude;
  if (p.longitude != null) payload.longitude = p.longitude;
  if (p.accuracy != null) payload.accuracy = p.accuracy;

  const { error } = await supabaseAdmin.from("face_verifications").insert(payload);
  if (error) return { ok: false, status: 500, code: "INSERT_FAILED", message: `Absen ronda gagal disimpan: ${error.message}` };

  return {
    ok: true, direction, branch, late,
    message: direction === "RONDA_IN"
      ? (late ? "Absen masuk ronda berhasil (telat — kredit ½ hari)" : "Absen masuk ronda berhasil")
      : "Absen pulang ronda berhasil",
  };
}
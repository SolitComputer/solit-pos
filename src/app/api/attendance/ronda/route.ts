// src/app/api/attendance/ronda/route.ts
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@supabase/supabase-js";
import { getAttendanceScope } from "@/lib/attendanceScope";
import { RONDA_SCHEDULE_MANAGE_ROLES } from "@/lib/permissions";
import { computeRondaSummary, toRondaDateKey, rondaWindowFor, findActiveRondaSchedule, type RondaScheduleRow, type RondaSummary } from "@/lib/rondaSchedule";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get("year") ?? new Date().getFullYear());
    const month = Number(searchParams.get("month") ?? new Date().getMonth() + 1);
    if (month < 1 || month > 12) return NextResponse.json({ success: false, message: "Bulan tidak valid" }, { status: 400 });

    const pad = String(month).padStart(2, "0");
    const lastDay = new Date(year, month, 0).getDate();
    const fromDate = `${year}-${pad}-01`;
    const toDate = `${year}-${pad}-${String(lastDay).padStart(2, "0")}`;
    // pad ±1 hari: ronda bisa buka malam sebelumnya & selesai pagi berikutnya.
    const winStart = `${addDaysToDateStr(fromDate, -1)}T00:00:00+07:00`;
    const winEnd = `${addDaysToDateStr(toDate, 1)}T23:59:59+07:00`;

    const scope = await getAttendanceScope(supabase, user);

    let schedQ = supabase
      .from("user_ronda_schedule")
      .select("*, users!user_ronda_schedule_user_id_fkey (id, name, role)")
      .gte("ronda_date", fromDate).lte("ronda_date", toDate)
      .order("ronda_date", { ascending: true });
    if (!scope.all) schedQ = schedQ.in("user_id", scope.visibleIds);

    let fvQ = supabase
      .from("face_verifications")
      .select("id, user_id, direction, created_at, method, users!inner (id, name, role)")
      .in("direction", ["RONDA_IN", "RONDA_OUT"]).eq("status", "SUCCESS")
      .filter("users.deleted_at", "is", null)
      .gte("created_at", winStart).lte("created_at", winEnd)
      .order("created_at", { ascending: true });
    if (!scope.all) fvQ = fvQ.in("user_id", scope.visibleIds);

    const [{ data: schedules, error: e1 }, { data: fvs, error: e2 }] = await Promise.all([schedQ, fvQ]);
    if (e1) return NextResponse.json({ success: false, message: e1.message }, { status: 500 });
    if (e2) return NextResponse.json({ success: false, message: e2.message }, { status: 500 });

    // kumpulkan SEMUA event RONDA_IN / RONDA_OUT per user (dicocokkan via window).
    const inEventsByUser: Record<string, string[]> = {};
    const outEventsByUser: Record<string, string[]> = {};
    // lookup metode absen per event: user_id → direction → ms → method (buat kolom Metode)
    const methodByEvent: Record<string, Record<string, Record<number, string | null>>> = {};
    for (const r of (fvs ?? []) as any[]) {
      if (r.direction === "RONDA_IN") (inEventsByUser[r.user_id] ??= []).push(r.created_at);
      else (outEventsByUser[r.user_id] ??= []).push(r.created_at);
      const byDir = (methodByEvent[r.user_id] ??= {});
      const byMs = (byDir[r.direction] ??= {});
      byMs[Date.parse(r.created_at)] = r.method ?? null;
    }

    const schedByUser: Record<string, RondaScheduleRow[]> = {};
    const nameByUser: Record<string, { name: string; role: string }> = {};
    for (const s of (schedules ?? []) as any[]) {
      (schedByUser[s.user_id] ??= []).push(s);
      if (s.users) nameByUser[s.user_id] = { name: s.users.name, role: s.users.role };
    }

    const summaryByUser: Record<string, RondaSummary> = {};
    const records: any[] = [];
    for (const uid of Object.keys(schedByUser)) {
      const summary = computeRondaSummary(
        schedByUser[uid],
        inEventsByUser[uid] ?? [],
        outEventsByUser[uid] ?? []
      );
      summaryByUser[uid] = summary;
      for (const d of summary.perDate) {
        records.push({
          user_id: uid,
          user_name: nameByUser[uid]?.name ?? "—",
          user_role: nameByUser[uid]?.role ?? "STAFF",
          ronda_date: d.ronda_date,
          open_time: d.openTime,          // ✅ NEW
          scheduled: d.scheduled,         // batas tepat
          scheduled_end: d.scheduledEnd,  // ✅ jam selesai
          in_at: d.checkedInAt,
          out_at: d.checkedOutAt,         // ✅ dari window-matching
          // ✅ metode absen ASLI dari DB (null = belum ada data → tampil "–")
          method_in: d.checkedInAt ? (methodByEvent[uid]?.["RONDA_IN"]?.[Date.parse(d.checkedInAt)] ?? null) : null,
          method_out: d.checkedOutAt ? (methodByEvent[uid]?.["RONDA_OUT"]?.[Date.parse(d.checkedOutAt)] ?? null) : null,
          late: d.late,
          credit: d.credit,
        });
      }
    }

    // status ronda utk user yg request (kartu Absen Ronda) — pakai window aktif.
    const nowISO = new Date().toISOString();
    const todayKey = toRondaDateKey(nowISO);
    const p2 = (n: number) => String(n).padStart(2, "0");

    // kandidat jadwal: kemarin / hari ini / besok (window bisa nyebrang tengah malam)
    const { data: myScheds } = await supabase.from("user_ronda_schedule")
      .select("*").eq("user_id", user.id)
      .in("ronda_date", [addDaysToDateStr(todayKey, -1), todayKey, addDaysToDateStr(todayKey, 1)]);
    const active = findActiveRondaSchedule((myScheds ?? []) as RondaScheduleRow[], nowISO);

    let today: any = { date: todayKey, scheduled: false, nextAction: "NOT_SCHEDULED" };
    if (active) {
      const w = rondaWindowFor(active);
      const { data: myFv } = await supabase.from("face_verifications")
        .select("direction, created_at").eq("user_id", user.id).eq("status", "SUCCESS")
        .in("direction", ["RONDA_IN", "RONDA_OUT"])
        .gte("created_at", new Date(w.openMs).toISOString()).lte("created_at", new Date(w.outEndMs).toISOString());
      const myIn = (myFv ?? []).find((r: any) => r.direction === "RONDA_IN") ?? null;
      const myOut = (myFv ?? []).find((r: any) => r.direction === "RONDA_OUT") ?? null;
      today = {
        date: active.ronda_date,
        scheduled: true,
        openTime: `${p2(active.open_hour)}:${p2(active.open_minute)}`,
        scheduledTime: `${p2(active.scheduled_start_hour)}:${p2(active.scheduled_start_minute)}`,
        scheduledEndTime: `${p2(active.scheduled_end_hour)}:${p2(active.scheduled_end_minute)}`,
        rondaInAt: myIn?.created_at ?? null,
        rondaOutAt: myOut?.created_at ?? null,
        nextAction: !myIn ? "IN" : (!myOut ? "OUT" : "DONE"),
      };
    }

    const canManage = RONDA_SCHEDULE_MANAGE_ROLES.includes(user.role as any);
    return NextResponse.json({ success: true, data: { records, summaryByUser, today, canManage } });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message ?? "Server error" }, { status: 500 });
  }
}
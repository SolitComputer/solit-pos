// src/app/api/attendance/ronda/route.ts
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@supabase/supabase-js";
import { getAttendanceScope } from "@/lib/attendanceScope";
import { computeRondaSummary, toRondaDateKey, type RondaScheduleRow, type RondaSummary } from "@/lib/rondaSchedule";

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
    const winStart = `${fromDate}T04:00:00+07:00`;
    const winEnd = `${addDaysToDateStr(toDate, 1)}T03:59:59+07:00`;

    const scope = await getAttendanceScope(supabase, user);

    let schedQ = supabase
      .from("user_ronda_schedule")
      .select("*, users!user_ronda_schedule_user_id_fkey (id, name, role)")
      .gte("ronda_date", fromDate).lte("ronda_date", toDate)
      .order("ronda_date", { ascending: true });
    if (!scope.all) schedQ = schedQ.in("user_id", scope.visibleIds);

    let fvQ = supabase
      .from("face_verifications")
      .select("id, user_id, direction, created_at, users!inner (id, name, role)")
      .in("direction", ["RONDA_IN", "RONDA_OUT"]).eq("status", "SUCCESS")
      .filter("users.deleted_at", "is", null)
      .gte("created_at", winStart).lte("created_at", winEnd)
      .order("created_at", { ascending: true });
    if (!scope.all) fvQ = fvQ.in("user_id", scope.visibleIds);

    const [{ data: schedules, error: e1 }, { data: fvs, error: e2 }] = await Promise.all([schedQ, fvQ]);
    if (e1) return NextResponse.json({ success: false, message: e1.message }, { status: 500 });
    if (e2) return NextResponse.json({ success: false, message: e2.message }, { status: 500 });

    const inByUserDate: Record<string, string> = {};
    const outByUserDate: Record<string, string> = {};
    for (const r of (fvs ?? []) as any[]) {
      const key = `${r.user_id}_${toRondaDateKey(r.created_at)}`;
      if (r.direction === "RONDA_IN") { if (!inByUserDate[key]) inByUserDate[key] = r.created_at; }
      else outByUserDate[key] = r.created_at;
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
      const rondaInByDate: Record<string, string> = {};
      for (const s of schedByUser[uid]) {
        const hit = inByUserDate[`${uid}_${s.ronda_date}`];
        if (hit) rondaInByDate[s.ronda_date] = hit;
      }
      const summary = computeRondaSummary(schedByUser[uid], rondaInByDate);
      summaryByUser[uid] = summary;
      for (const d of summary.perDate) {
        records.push({
          user_id: uid,
          user_name: nameByUser[uid]?.name ?? "—",
          user_role: nameByUser[uid]?.role ?? "STAFF",
          ronda_date: d.ronda_date,
          scheduled: d.scheduled,
          in_at: d.checkedInAt,
          out_at: outByUserDate[`${uid}_${d.ronda_date}`] ?? null,
          late: d.late,
          credit: d.credit,
        });
      }
    }

    // status ronda HARI INI utk user yg request (kartu Absen Ronda)
    const todayDate = toRondaDateKey(new Date().toISOString());
    const dayStart = `${todayDate}T04:00:00+07:00`;
    const dayEnd = `${addDaysToDateStr(todayDate, 1)}T03:59:59+07:00`;
    const [{ data: myToday }, { data: myFv }] = await Promise.all([
      supabase.from("user_ronda_schedule")
        .select("scheduled_start_hour, scheduled_start_minute")
        .eq("user_id", user.id).eq("ronda_date", todayDate).maybeSingle(),
      supabase.from("face_verifications")
        .select("direction, created_at").eq("user_id", user.id).eq("status", "SUCCESS")
        .in("direction", ["RONDA_IN", "RONDA_OUT"]).gte("created_at", dayStart).lte("created_at", dayEnd),
    ]);
    const myIn = (myFv ?? []).find((r: any) => r.direction === "RONDA_IN") ?? null;
    const myOut = (myFv ?? []).find((r: any) => r.direction === "RONDA_OUT") ?? null;
    const p2 = (n: number) => String(n).padStart(2, "0");
    const today = {
      date: todayDate,
      scheduled: !!myToday,
      scheduledTime: myToday ? `${p2(myToday.scheduled_start_hour)}:${p2(myToday.scheduled_start_minute)}` : null,
      rondaInAt: myIn?.created_at ?? null,
      rondaOutAt: myOut?.created_at ?? null,
      nextAction: !myToday ? "NOT_SCHEDULED" : (!myIn ? "IN" : (!myOut ? "OUT" : "DONE")),
    };

    return NextResponse.json({ success: true, data: { records, summaryByUser, today } });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message ?? "Server error" }, { status: 500 });
  }
}
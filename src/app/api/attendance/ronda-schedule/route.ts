// src/app/api/attendance/ronda-schedule/route.ts
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@supabase/supabase-js";
import { getAttendanceScope } from "@/lib/attendanceScope";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET ?year=2026&month=12 (atau ?from=&to=) → semua jadwal ronda dalam rentang
export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const targetUserId = searchParams.get("user_id");
    let from = searchParams.get("from");
    let to = searchParams.get("to");

    if (!from || !to) {
      const year = Number(searchParams.get("year") ?? new Date().getFullYear());
      const month = Number(searchParams.get("month") ?? new Date().getMonth() + 1);
      if (month < 1 || month > 12) {
        return NextResponse.json({ success: false, message: "Bulan tidak valid" }, { status: 400 });
      }
      const pad = String(month).padStart(2, "0");
      const lastDay = new Date(year, month, 0).getDate();
      from = `${year}-${pad}-01`;
      to = `${year}-${pad}-${String(lastDay).padStart(2, "0")}`;
    }

    const scope = await getAttendanceScope(supabase, user);

    let q = supabase
      .from("user_ronda_schedule")
      .select("*, users!user_ronda_schedule_user_id_fkey (id, name, role)")
      .gte("ronda_date", from).lte("ronda_date", to)
      .order("ronda_date", { ascending: true });

    if (!scope.all) q = q.in("user_id", scope.visibleIds);
    if (targetUserId) {
      if (!scope.all && !scope.visibleIds.includes(targetUserId)) {
        return NextResponse.json({ success: false, message: "Akses ditolak" }, { status: 403 });
      }
      q = q.eq("user_id", targetUserId);
    }

    const { data, error } = await q;
    if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    return NextResponse.json({ success: true, data: data ?? [] });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message }, { status: 500 });
  }
}

// POST — bulk: { user_ids: string[], dates: string[], scheduled_start_hour?, scheduled_start_minute?, notes? }
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false }, { status: 401 });

    const body = await request.json();
    const userIds: string[] = Array.isArray(body.user_ids)
      ? body.user_ids
      : body.user_id ? [body.user_id] : [];
    const dates: string[] = Array.isArray(body.dates) ? body.dates : [];
    const openHour = Number.isInteger(body.open_hour) ? body.open_hour : 23;
    const openMinute = Number.isInteger(body.open_minute) ? body.open_minute : 30;
    const startHour = Number.isInteger(body.scheduled_start_hour) ? body.scheduled_start_hour : 0;
    const startMinute = Number.isInteger(body.scheduled_start_minute) ? body.scheduled_start_minute : 0;
    const endHour = Number.isInteger(body.scheduled_end_hour) ? body.scheduled_end_hour : 6;
    const endMinute = Number.isInteger(body.scheduled_end_minute) ? body.scheduled_end_minute : 0;
    const notes = body.notes ?? null;

    if (userIds.length === 0) return NextResponse.json({ success: false, message: "Pilih minimal 1 karyawan" }, { status: 400 });
    if (dates.length === 0) return NextResponse.json({ success: false, message: "Pilih minimal 1 tanggal ronda" }, { status: 400 });
    if (dates.some(d => !DATE_RE.test(d))) return NextResponse.json({ success: false, message: "Format tanggal harus YYYY-MM-DD" }, { status: 400 });
    const hm = (h: number, m: number) => h >= 0 && h <= 23 && m >= 0 && m <= 59;
    if (!hm(openHour, openMinute) || !hm(startHour, startMinute) || !hm(endHour, endMinute)) {
      return NextResponse.json({ success: false, message: "Jam ronda tidak valid" }, { status: 400 });
    }
    // urutan window (boleh nyebrang tengah malam): buka ≤ tepat ≤ selesai.
    const startOff = startHour * 60 + startMinute;
    const openOff = (openHour * 60 + openMinute) > startOff ? (openHour * 60 + openMinute) - 1440 : (openHour * 60 + openMinute);
    const endOff = (endHour * 60 + endMinute) < startOff ? (endHour * 60 + endMinute) + 1440 : (endHour * 60 + endMinute);
    if (!(openOff <= startOff && startOff <= endOff && openOff < endOff)) {
      return NextResponse.json({ success: false, message: "Urutan jam harus: buka ≤ tepat waktu ≤ selesai" }, { status: 400 });
    }

    // Otorisasi: cuma boleh set jadwal buat karyawan dalam scope
    const scope = await getAttendanceScope(supabase, user);
    if (!scope.all) {
      const forbidden = userIds.filter(id => !scope.manageableIds.includes(id));
      if (forbidden.length > 0) {
        return NextResponse.json({ success: false, message: "Ada karyawan di luar divisi kamu" }, { status: 403 });
      }
    }

    const rows = userIds.flatMap(uid =>
      dates.map(d => ({
        user_id: uid,
        ronda_date: d,
        open_hour: openHour,
        open_minute: openMinute,
        scheduled_start_hour: startHour,
        scheduled_start_minute: startMinute,
        scheduled_end_hour: endHour,
        scheduled_end_minute: endMinute,
        notes: notes || null,
        created_by: user.id,
      }))
    );

    // upsert: kalau tanggal+karyawan yg sama di-set ulang → update (mis. ganti jam)
    const { data, error } = await supabase
      .from("user_ronda_schedule")
      .upsert(rows, { onConflict: "user_id,ronda_date" })
      .select("*, users!user_ronda_schedule_user_id_fkey (id, name, role)");

    if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    return NextResponse.json({ success: true, data: data ?? [] });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message }, { status: 500 });
  }
}

// DELETE ?id=xxx
export async function DELETE(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ success: false, message: "id wajib diisi" }, { status: 400 });

    const { data: record } = await supabase
      .from("user_ronda_schedule").select("id, user_id").eq("id", id).maybeSingle();
    if (!record) return NextResponse.json({ success: false, message: "Jadwal ronda tidak ditemukan" }, { status: 404 });

    const scope = await getAttendanceScope(supabase, user);
    if (!scope.all && !scope.manageableIds.includes(record.user_id)) {
      return NextResponse.json({ success: false, message: "Akses ditolak" }, { status: 403 });
    }

    const { error } = await supabase.from("user_ronda_schedule").delete().eq("id", id);
    if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message }, { status: 500 });
  }
}
// src/app/api/attendance/ronda-manual/route.ts
// Absen ronda MANUAL oleh admin/kepala divisi — buat karyawan yg nggak bisa
// absen sendiri. Nyimpen RONDA_IN/RONDA_OUT ke face_verifications (MANUAL_ADMIN)
// di dalam window jadwalnya, jadi kredit dihitung ulang normal di /api/attendance/ronda.
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@supabase/supabase-js";
import { getAttendanceScope } from "@/lib/attendanceScope";
import { RONDA_SCHEDULE_MANAGE_ROLES } from "@/lib/permissions";
import { rondaWindowFor, type RondaScheduleRow } from "@/lib/rondaSchedule";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// POST — body: { user_id, ronda_date, status: "TEPAT" | "TELAT" }
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });

    // hanya admin + kepala divisi
    if (!RONDA_SCHEDULE_MANAGE_ROLES.includes(user.role as any)) {
      return NextResponse.json({ success: false, message: "Akses ditolak" }, { status: 403 });
    }

    const body = await request.json();
    const userId: string = body.user_id;
    const rondaDate: string = body.ronda_date;
    const status: "TEPAT" | "TELAT" = body.status === "TELAT" ? "TELAT" : "TEPAT";

    if (!userId || !rondaDate || !DATE_RE.test(rondaDate)) {
      return NextResponse.json({ success: false, message: "user_id / ronda_date tidak valid" }, { status: 400 });
    }

    // scope: cuma boleh absenin karyawan dalam divisinya
    const scope = await getAttendanceScope(supabase, user);
    if (!scope.all && !scope.manageableIds.includes(userId)) {
      return NextResponse.json({ success: false, message: "Karyawan di luar divisi kamu" }, { status: 403 });
    }

    // jadwal ronda wajib ada
    const { data: sched } = await supabase
      .from("user_ronda_schedule").select("*")
      .eq("user_id", userId).eq("ronda_date", rondaDate).maybeSingle();
    if (!sched) {
      return NextResponse.json({ success: false, message: "Karyawan ini tidak dijadwalkan ronda di tanggal itu" }, { status: 404 });
    }

    const win = rondaWindowFor(sched as RondaScheduleRow);

    // belum boleh absen manual kalau window-nya belum mulai
    if (Date.now() < win.openMs) {
      return NextResponse.json({ success: false, message: "Window ronda belum mulai — belum bisa diabsenkan." }, { status: 400 });
    }

    const winStartISO = new Date(win.openMs).toISOString();
    const winEndISO = new Date(win.endMs).toISOString();

    // cegah dobel: kalau sudah ada RONDA_IN di window ini
    const { data: existingIn } = await supabase.from("face_verifications")
      .select("id").eq("user_id", userId).eq("status", "SUCCESS").eq("direction", "RONDA_IN")
      .gte("created_at", winStartISO).lte("created_at", winEndISO)
      .limit(1).maybeSingle();
    if (existingIn) {
      return NextResponse.json({ success: false, message: "Karyawan ini sudah absen masuk ronda (tidak bisa dobel)" }, { status: 409 });
    }

    // waktu masuk: TEPAT = pas batas tepat, TELAT = 1 menit setelahnya (keduanya di dalam window)
    const inMs = status === "TELAT" ? win.startMs + 60_000 : win.startMs;
    const late = status === "TELAT";

    const rows = [
      {
        user_id: userId, status: "SUCCESS", direction: "RONDA_IN",
        method: "MANUAL_ADMIN", device: "MANUAL_ADMIN", ip_address: "0.0.0.0", branch: "UTAMA",
        created_at: new Date(inMs).toISOString(), late_weight: late ? 0.5 : 1,
      },
      {
        user_id: userId, status: "SUCCESS", direction: "RONDA_OUT",
        method: "MANUAL_ADMIN", device: "MANUAL_ADMIN", ip_address: "0.0.0.0", branch: "UTAMA",
        created_at: new Date(win.endMs).toISOString(), late_weight: null,
      },
    ];

    const { error } = await supabase.from("face_verifications").insert(rows);
    if (error) return NextResponse.json({ success: false, message: error.message }, { status: 500 });

    return NextResponse.json({ success: true, message: `Absen ronda manual tersimpan (${late ? "telat +½" : "tepat +1"})` });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message ?? "Server error" }, { status: 500 });
  }
}
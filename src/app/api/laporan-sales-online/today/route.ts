// src/app/api/laporan-sales-online/today/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, type AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canInputLaporanSalesOnline } from "@/lib/permissions";
import { getErrorMessage, toWibDate, type TodayReportData } from "@/lib/laporan-sales-online";
import { REPORT_COLUMNS, REPORT_TABLE } from "@/lib/laporan-sales-online-server";

export const dynamic = "force-dynamic";

// GET /api/laporan-sales-online/today — tanggal, nama, dan laporan hari ini milik user login.
async function getHandler(_req: NextRequest, _ctx: unknown, user: AuthUser) {
  try {
   if (!canInputLaporanSalesOnline(user.id, user.roles)) {
      return NextResponse.json(
        { success: false, message: "Akun ini tidak punya akses Buat Laporan" },
        { status: 403 }
      );
    }

    const date = toWibDate(new Date());
    const { data: report, error } = await supabaseAdmin
      .from(REPORT_TABLE)
      .select(REPORT_COLUMNS)
      .eq("user_id", user.id)
      .eq("report_date", date)
      .maybeSingle();
    if (error) throw new Error(error.message);

    const data: TodayReportData = { date, user_name: user.name, report };
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("[laporan-sales-online] today:", error);
    return NextResponse.json({ success: false, message: getErrorMessage(error) }, { status: 500 });
  }
}

export const GET = withAuth(getHandler);
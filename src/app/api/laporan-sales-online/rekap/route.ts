// src/app/api/laporan-sales-online/rekap/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { LAPORAN_SALES_ONLINE_INPUT_USER_IDS, LAPORAN_SALES_ONLINE_REKAP_ROLES } from "@/lib/permissions";
import {
  getErrorMessage,
  validateRange,
  type RekapData,
  type RekapRow,
  type RekapTotals,
  type SalesDailyReport,
} from "@/lib/laporan-sales-online";
import { REPORT_COLUMNS, REPORT_TABLE } from "@/lib/laporan-sales-online-server";

export const dynamic = "force-dynamic";

interface TeamUser {
  id: string;
  name: string;
  is_active: boolean | null;
}

function emptyRow(user_id: string, user_name: string): RekapRow {
  return {
    user_id, user_name, jumlah_laporan: 0,
    prospek_baru: 0, prospek_follow_up: 0,
    jumlah_closing: 0, nilai_closing: 0,
  };
}

// GET /api/laporan-sales-online/rekap?from=YYYY-MM-DD&to=YYYY-MM-DD
async function getHandler(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const range = { from: searchParams.get("from") ?? "", to: searchParams.get("to") ?? "" };
    const rangeError = validateRange(range);
    if (rangeError) {
      return NextResponse.json({ success: false, message: rangeError }, { status: 400 });
    }

    const [usersResult, reportsResult] = await Promise.all([
      fetchAllRows<TeamUser>((from, to) =>
        supabaseAdmin
          .from("users")
          .select("id, name, is_active")
          .in("id", LAPORAN_SALES_ONLINE_INPUT_USER_IDS)
          .is("deleted_at", null)
          .order("id", { ascending: true })
          .range(from, to)
      ),
      fetchAllRows<SalesDailyReport>((from, to) =>
        supabaseAdmin
          .from(REPORT_TABLE)
          .select(REPORT_COLUMNS)
          .gte("report_date", range.from)
          .lte("report_date", range.to)
          .order("report_date", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to)
      ),
    ]);
    if (usersResult.error) throw new Error(usersResult.error.message);
    if (reportsResult.error) throw new Error(reportsResult.error.message);

    const team = usersResult.data;
    const activeIds = new Set(team.filter((u) => u.is_active !== false).map((u) => u.id));
    const rowMap = new Map(team.map((u) => [u.id, emptyRow(u.id, u.name)]));

    // Laporan sudah urut tanggal, jadi prospek follow up berakhir di laporan
    // TERAKHIR tiap sales. Tidak dijumlah per hari karena prospek yang sama
    // akan terhitung berulang.
    for (const r of reportsResult.data) {
      const row = rowMap.get(r.user_id) ?? emptyRow(r.user_id, r.user_name);
      row.jumlah_laporan += 1;
      row.jumlah_closing += r.jumlah_closing;
      row.nilai_closing += r.nilai_closing;
      row.prospek_baru += r.prospek_baru;
      row.prospek_follow_up = r.prospek_follow_up;
      rowMap.set(r.user_id, row);
    }

    // Akun nonaktif hanya ikut tampil kalau punya laporan di periode ini.
    const rows = Array.from(rowMap.values())
      .filter((r) => activeIds.has(r.user_id) || r.jumlah_laporan > 0)
      .sort(
        (a, b) =>
          b.nilai_closing - a.nilai_closing ||
          b.jumlah_closing - a.jumlah_closing ||
          b.prospek_baru - a.prospek_baru ||
          a.user_name.localeCompare(b.user_name)
      );

    const sum = (key: keyof RekapTotals) => rows.reduce((total, r) => total + r[key], 0);
    const data: RekapData = {
      rows,
      totals: {
        jumlah_laporan: sum("jumlah_laporan"),
        prospek_baru: sum("prospek_baru"),
        prospek_follow_up: sum("prospek_follow_up"),
        jumlah_closing: sum("jumlah_closing"),
        nilai_closing: sum("nilai_closing"),
      },
    };
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("[laporan-sales-online] rekap:", error);
    return NextResponse.json({ success: false, message: getErrorMessage(error) }, { status: 500 });
  }
}

export const GET = withAuth(getHandler, LAPORAN_SALES_ONLINE_REKAP_ROLES);
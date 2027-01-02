// src/app/api/laporan-sales-online/route.ts
import { NextRequest, NextResponse } from "next/server";
import { withAuth, type AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { canInputLaporanSalesOnline, LAPORAN_SALES_ONLINE_REKAP_ROLES } from "@/lib/permissions";
import {
  getErrorMessage,
  MAX_COUNT,
  MAX_NILAI_CLOSING,
  MAX_PRODUK_LENGTH,
  toWibDate,
  validateRange,
  type SalesDailyReport,
  type SalesReportInput,
} from "@/lib/laporan-sales-online";
import { REPORT_COLUMNS, REPORT_TABLE } from "@/lib/laporan-sales-online-server";

export const dynamic = "force-dynamic";

type ParseResult = { success: true; value: SalesReportInput } | { success: false; message: string };

function fail(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

function isCount(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

function parseInput(body: Record<string, unknown>): ParseResult {
  const { jumlah_closing, nilai_closing, prospek_baru, prospek_follow_up } = body;
  const invalid = (label: string): ParseResult => ({
    success: false,
    message: `${label} wajib diisi angka 0 atau lebih`,
  });

  if (!isCount(jumlah_closing, MAX_COUNT)) return invalid("Jumlah closing");
  if (!isCount(nilai_closing, MAX_NILAI_CLOSING)) return invalid("Nilai closing");
  if (!isCount(prospek_baru, MAX_COUNT)) return invalid("Prospek baru hari ini");
  if (!isCount(prospek_follow_up, MAX_COUNT)) return invalid("Yang masih follow up");

  // Tidak ada closing: nilai & produk selalu dikosongkan.
  if (jumlah_closing === 0) {
    return {
      success: true,
      value: { jumlah_closing: 0, nilai_closing: 0, produk_terjual: null, prospek_baru, prospek_follow_up },
    };
  }

  const produk = typeof body.produk_terjual === "string" ? body.produk_terjual.trim() : "";
  if (nilai_closing === 0) return { success: false, message: "Nilai closing wajib diisi kalau ada closing" };
  if (!produk) return { success: false, message: "Produk yang terjual wajib diisi kalau ada closing" };
  if (produk.length > MAX_PRODUK_LENGTH) {
    return { success: false, message: `Produk yang terjual maksimal ${MAX_PRODUK_LENGTH} karakter` };
  }
  return {
    success: true,
    value: { jumlah_closing, nilai_closing, produk_terjual: produk, prospek_baru, prospek_follow_up },
  };
}

// GET /api/laporan-sales-online?from=YYYY-MM-DD&to=YYYY-MM-DD
// Semua laporan, khusus Admin & Kepala Sales.
async function getHandler(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const range = { from: searchParams.get("from") ?? "", to: searchParams.get("to") ?? "" };
    const rangeError = validateRange(range);
    if (rangeError) return fail(rangeError, 400);

    const { data, error } = await fetchAllRows<SalesDailyReport>((from, to) =>
      supabaseAdmin
        .from(REPORT_TABLE)
        .select(REPORT_COLUMNS)
        .gte("report_date", range.from)
        .lte("report_date", range.to)
        .order("report_date", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    );
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("[laporan-sales-online] list:", error);
    return fail(getErrorMessage(error), 500);
  }
}

// POST /api/laporan-sales-online — simpan laporan HARI INI (buat baru / perbarui).
// Nama & tanggal diambil dari server, bukan dari form.
async function postHandler(req: NextRequest, _ctx: unknown, user: AuthUser) {
  try {
   if (!canInputLaporanSalesOnline(user.id, user.roles)) return fail("Akun ini tidak punya akses Buat Laporan", 403);

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return fail("Data laporan tidak valid", 400);

    const today = toWibDate(new Date());
    if (body.report_date !== today) {
      return fail("Tanggal sudah berganti. Refresh halaman untuk membuat laporan hari ini.", 409);
    }

    const input = parseInput(body);
    if (!input.success) return fail(input.message, 400);

    const { data, error } = await supabaseAdmin
      .from(REPORT_TABLE)
      .upsert(
        {
          user_id: user.id,
          user_name: user.name,
          report_date: today,
          ...input.value,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,report_date" }
      )
      .select(REPORT_COLUMNS)
      .single();
    if (error) throw new Error(error.message);

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("[laporan-sales-online] simpan:", error);
    return fail(getErrorMessage(error), 500);
  }
}

export const GET = withAuth(getHandler, LAPORAN_SALES_ONLINE_REKAP_ROLES);
export const POST = withAuth(postHandler);
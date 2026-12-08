import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/services/supabase";
import { withAuth, AuthUser } from "@/lib/auth";

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/animasi-tracking
// Data layer untuk fitur "Animasi Tracking".
// Tahap 1: hanya divisi Penyedia Barang.
//
// "Sedang disiapkan" = preparation_orders.status === "DIPROSES"
//   (begitu penyedia nge-klik terima/receive: MENUNGGU -> DIPROSES).
// Kalau mau NPC juga dianggap sibuk saat masih ada ANTRIAN (belum diambil),
// tambahkan "MENUNGGU" ke WORKING_STATUSES di bawah.
// ─────────────────────────────────────────────────────────────────────────────

const WORKING_STATUSES = ["DIPROSES"]; // <- tambah "MENUNGGU" di sini kalau mau antrian dihitung sibuk

async function getHandler(_req: NextRequest, _ctx: unknown, _user: AuthUser) {
  try {
    // Anchor "hari ini" (WIB): awal hari ini dikonversi ke UTC.
    // Order DIPROSES yang nyangkut dari hari-hari sebelumnya TIDAK dihitung,
    // biar NPC cuma "kerja" kalau memang ada penyiapan yang masuk hari ini —
    // konsisten dengan Dashboard Penyiapan yang juga difilter per created_at.
    const now = new Date();
    const wibNow = new Date(now.getTime() + 7 * 3600 * 1000);
    const startTodayWIB = new Date(
      Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate()) - 7 * 3600 * 1000
    ).toISOString();

    const { count, error } = await supabase
      .from("preparation_orders")
      .select("id", { count: "exact", head: true })
      .in("status", WORKING_STATUSES)
      .gte("created_at", startTodayWIB);

    if (error) throw error;

    const diproses = count ?? 0;

    return NextResponse.json({
      success: true,
      data: {
        penyediaBarang: {
          status: diproses > 0 ? "working" : "idle",
          diproses,
        },
      },
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[GET animasi-tracking]", err);
    return NextResponse.json(
      { success: false, message: "Gagal mengambil data tracking" },
      { status: 500 }
    );
  }
}

// Tanpa allowedRoles = semua user yang sudah login boleh lihat animasinya.
export const GET = withAuth(getHandler);
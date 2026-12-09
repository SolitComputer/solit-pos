import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { computeStatus, isCCBrand, type CCReport } from "@/lib/ccReports";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole, CC_REPORT_MANAGE_ROLES, CC_REPORT_DELETE_ROLES } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const TAKE_FIELDS = [
  "videographer", "videographer_user_id",
  "talent", "talent_user_id",
  "location", "equipment",
  "take_start", "take_end", "take_received_editor", "take_done",
] as const;
const EDIT_FIELDS = [
  "editor_name", "editor_user_id", "editor_work", "device", "edit_start", "edit_end",
  "ready_folder_link", "edit_done",
] as const;
const POSTING_FIELDS = ["posting_done"] as const;

const ALLOWED = new Set<string>([
  ...TAKE_FIELDS,
  ...EDIT_FIELDS,
  ...POSTING_FIELDS,
  "title",
  "brand",
  "posting_merk",   // ⬅️ BARU: merk laptop yang diposting (editable dari modal)
  "needs_revision",
  "is_cancelled",
]);

// GET satu konten
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const { data, error } = await supabaseAdmin
    .from("cc_reports")
    .select("*, postings:cc_postings(*)")
    .eq("id", id)
    .single();

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    report: { ...(data as CCReport), status: computeStatus(data as CCReport) },
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Body tidak valid" }, { status: 400 });
  }

  const patch: Record<string, any> = {};
  for (const [k, v] of Object.entries(body ?? {})) {
    if (ALLOWED.has(k)) patch[k] = v === "" ? null : v;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { success: false, error: "Tidak ada field yang diupdate" },
      { status: 400 }
    );
  }

  // Ambil user sekali di sini — dipakai untuk cek akses is_cancelled DAN untuk
  // mencatat siapa yang menyelesaikan tahap Take/Editing (buat leaderboard
  // Konten: 4 poin Take, 4 poin Edit). take_done_by/edit_done_by TIDAK ada
  // di ALLOWED, jadi client tidak bisa kirim/spoof sendiri — selalu diisi
  // dari sesi login di sini.
  const currentUser = await getCurrentUser();

  // ✅ SECURITY FIX: tombol "Batalkan Konten" cuma disembunyikan di UI untuk
  // role yang bukan CC_REPORT_MANAGE_ROLES — server tidak pernah mengecek ini,
  // jadi role lain tetap bisa kirim PATCH { is_cancelled: true } langsung dan
  // mengunci konten secara permanen. Sekarang dicek di sini juga.
  if ("is_cancelled" in patch) {
    if (!currentUser || !hasAnyRole(currentUser.roles ?? [currentUser.role], CC_REPORT_MANAGE_ROLES)) {
      return NextResponse.json(
        { success: false, error: "Kamu tidak punya akses untuk membatalkan konten ini" },
        { status: 403 }
      );
    }
  }

  // Leaderboard Konten: dicatat SAAT take_done/edit_done di-set true dari
  // request ini. Kalau ditandai ulang (mis. edit_done di-set true lagi
  // setelah siklus revisi), yang tercatat cuma orang PALING TERAKHIR yang
  // menandainya — bukan riwayat semua orang yang pernah mengerjakannya.
  if (patch.take_done === true && currentUser) {
    patch.take_done_by = currentUser.id;
    patch.take_done_by_name = currentUser.name;
    patch.take_done_at = new Date().toISOString();
  }
  if (patch.edit_done === true && currentUser) {
    patch.edit_done_by = currentUser.id;
    patch.edit_done_by_name = currentUser.name;
    patch.edit_done_at = new Date().toISOString();
  }

  // 🚫 Konten yang sudah di-Cancel (is_cancelled) terkunci total di level API —
  //    bukan cuma di UI. Satu-satunya pengecualian: request yang memang membawa
  //    field is_cancelled itu sendiri (mis. idempotent re-cancel).
  const { data: existing, error: existingErr } = await supabaseAdmin
    .from("cc_reports")
    .select("is_cancelled")
    .eq("id", id)
    .single();

  if (existingErr || !existing) {
    return NextResponse.json({ success: false, error: "Konten tidak ditemukan" }, { status: 404 });
  }
  if (existing.is_cancelled && !("is_cancelled" in patch)) {
    return NextResponse.json(
      { success: false, error: "Konten sudah dibatalkan (Cancel) dan tidak bisa diubah lagi" },
      { status: 400 }
    );
  }

  if ("posting_done" in patch) {
    patch.posting_done_at = patch.posting_done ? new Date().toISOString() : null;
  }

  if ("brand" in patch && !isCCBrand(patch.brand)) {
    return NextResponse.json(
      { success: false, error: "Brand tidak valid" },
      { status: 400 }
    );
  }

  if (patch.needs_revision === true) {
    const { data: cur, error: curErr } = await supabaseAdmin
      .from("cc_reports")
      .select("edit_done")
      .eq("id", id)
      .single();

    if (curErr || !cur) {
      return NextResponse.json({ success: false, error: "Konten tidak ditemukan" }, { status: 404 });
    }
    if (!cur.edit_done) {
      return NextResponse.json(
        { success: false, error: "Tahap Editing belum pernah selesai — revisi belum bisa ditandai" },
        { status: 400 }
      );
    }
  }

  if (patch.posting_done === true) {
    const { data: cur, error: curErr } = await supabaseAdmin
      .from("cc_reports")
      .select("edit_done, postings:cc_postings(id)")
      .eq("id", id)
      .single();

    if (curErr || !cur) {
      return NextResponse.json(
        { success: false, error: "Konten tidak ditemukan" },
        { status: 404 }
      );
    }
    if (!cur.edit_done) {
      return NextResponse.json(
        { success: false, error: "Tahap Editing belum selesai" },
        { status: 400 }
      );
    }
    if ((cur.postings?.length ?? 0) === 0) {
      return NextResponse.json(
        { success: false, error: "Belum ada posting — tambahkan minimal satu platform" },
        { status: 400 }
      );
    }
  }

  const { data, error } = await supabaseAdmin
    .from("cc_reports")
    .update(patch)
    .eq("id", id)
    .select("*, postings:cc_postings(*)")
    .single();

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    report: { ...(data as CCReport), status: computeStatus(data as CCReport) },
  });
}

// DELETE — hard delete laporan konten (di-request SOLIT03, override keputusan soft-cancel lama).
// Role dicek di server, bukan cuma di UI, agar tidak bisa di-bypass lewat fetch manual.
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // 1) Auth + cek role — HANYA Admin & Kepala CC yang boleh hapus (CC_REPORT_DELETE_ROLES).
  //    Sengaja TIDAK pakai CC_REPORT_MANAGE_ROLES (itu lebih luas & dipakai guard is_cancelled).
  const currentUser = await getCurrentUser();
  if (!currentUser || !hasAnyRole(currentUser.roles ?? [currentUser.role], CC_REPORT_DELETE_ROLES)) {
    return NextResponse.json(
      { success: false, error: "Kamu tidak punya akses untuk menghapus laporan ini" },
      { status: 403 }
    );
  }

  // 2) Pastikan laporannya ada → balas 404 yang jelas, bukan 200 kosong
  const { data: existing, error: existingErr } = await supabaseAdmin
    .from("cc_reports")
    .select("id")
    .eq("id", id)
    .single();

  if (existingErr || !existing) {
    return NextResponse.json({ success: false, error: "Laporan tidak ditemukan" }, { status: 404 });
  }

  // 3) Hapus anak dulu (cc_postings) biar tidak kena foreign key violation (23503).
  //    Lewati langkah ini HANYA kalau FK cc_postings sudah ON DELETE CASCADE.
  const { error: childErr } = await supabaseAdmin
    .from("cc_postings")
    .delete()
    .eq("report_id", id); // ← SESUAIKAN nama kolom FK kalau bukan report_id

  if (childErr) {
    return NextResponse.json({ success: false, error: childErr.message }, { status: 500 });
  }

  // 4) Hapus laporan induknya
  const { error } = await supabaseAdmin
    .from("cc_reports")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
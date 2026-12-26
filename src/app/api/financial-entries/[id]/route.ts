import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { FIXED_ASSET_ROLES } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

type AuthResult =
  | { ok: true; userName: string; hasAccess: boolean }
  | { ok: false; status: 401 | 403 };

// ✅ SECURITY: identitas user HARUS dari JWT terverifikasi (cookie `token`),
// bukan dari header `x-user-*` yang bisa dipalsukan dari luar middleware.
// Tanpa token valid → 401. Role gagal → 403.
async function getAuthContext(_request: NextRequest): Promise<AuthResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, status: 401 };

  const roles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
  const hasAccess = roles.some((r) => (FIXED_ASSET_ROLES as string[]).includes(r));
  if (!hasAccess) return { ok: false, status: 403 };

  return { ok: true, userName: user.name, hasAccess: true };
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await getAuthContext(request);

  if (!auth.ok) {
    return NextResponse.json(
      { success: false, message: auth.status === 401 ? "Unauthorized" : "Forbidden" },
      { status: auth.status }
    );
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body.nama !== "string" || !body.nama.trim()) {
    return NextResponse.json({ success: false, message: "Nama wajib diisi" }, { status: 400 });
  }

  const nominal = Number(body.nominal);
  if (!Number.isFinite(nominal) || nominal < 0) {
    return NextResponse.json({ success: false, message: "Nominal tidak valid" }, { status: 400 });
  }

  // Ambil data lama untuk bandingkan tiap field (bahan before/after)
  const { data: existing, error: fetchError } = await supabase
    .from("financial_entries")
    .select("nama, kategori, nominal, tanggal, keterangan")
    .eq("id", id)
    .single();
  if (fetchError || !existing) {
    return NextResponse.json({ success: false, message: "Data tidak ditemukan" }, { status: 404 });
  }

  const { data, error } = await supabase
    .from("financial_entries")
    .update({
      nama: body.nama.trim(),
      kategori: body.kategori ? String(body.kategori).trim() : null,
      nominal,
      tanggal: body.tanggal || null,
      keterangan: body.keterangan ? String(body.keterangan).trim() : null,
      updated_by_name: auth.userName || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }

  // Catat riwayat hanya kalau nominal berubah
  const nominalLama = Number(existing.nominal);
  if (nominalLama !== nominal) {
    const { error: historyError } = await supabase
      .from("financial_entry_nominal_history")
      .insert({
        entry_id: id,
        nominal_lama: nominalLama,
        nominal_baru: nominal,
        changed_by_name: auth.userName || null,
      });
    if (historyError) {
      // Jangan gagalkan update utama kalau cuma pencatatan riwayat yang error
      console.error("Gagal mencatat riwayat nominal:", historyError.message);
    }
  }

  // Catat semua perubahan field ke riwayat (action = update) — before/after
  const normField = (field: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return null;
    if (field === "nominal") {
      const n = Number(v);
      return Number.isFinite(n) ? String(n) : String(v);
    }
    return String(v);
  };
  const changes = [
    { field: "nama", field_label: "Nama", old: existing.nama, now: data.nama },
    { field: "kategori", field_label: "Kategori", old: existing.kategori, now: data.kategori },
    { field: "nominal", field_label: "Nominal", old: existing.nominal, now: data.nominal },
    { field: "tanggal", field_label: "Tanggal", old: existing.tanggal, now: data.tanggal },
    { field: "keterangan", field_label: "Keterangan", old: existing.keterangan, now: data.keterangan },
  ]
    .filter((c) => normField(c.field, c.old) !== normField(c.field, c.now))
    .map((c) => ({
      entry_id: id,
      action: "update",
      field: c.field,
      field_label: c.field_label,
      old_value: normField(c.field, c.old),
      new_value: normField(c.field, c.now),
      changed_by_name: auth.userName || null,
    }));

  if (changes.length > 0) {
    const { error: logErr } = await supabase.from("financial_entry_change_logs").insert(changes);
    if (logErr) console.error("Gagal mencatat riwayat perubahan:", logErr.message);
  }

  return NextResponse.json({ success: true, data });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await getAuthContext(request);

  if (!auth.ok) {
    return NextResponse.json(
      { success: false, message: auth.status === 401 ? "Unauthorized" : "Forbidden" },
      { status: auth.status }
    );
  }

  // Hapus riwayat nominal dulu (aman walau sudah ada ON DELETE CASCADE)
  await supabase.from("financial_entry_nominal_history").delete().eq("entry_id", id);

  const { error } = await supabase.from("financial_entries").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
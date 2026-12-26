import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { FIXED_ASSET_ROLES } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

// ✅ SECURITY: identitas user HARUS dari JWT terverifikasi (cookie `token`),
// bukan dari header `x-user-*` yang bisa dipalsukan dari luar middleware.
// Tanpa token valid → 401. Role gagal → 403.
async function checkAccess(): Promise<{ ok: true } | { ok: false; status: 401 | 403 }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, status: 401 };
  const roles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
  const allowed = roles.some((r) => (FIXED_ASSET_ROLES as string[]).includes(r));
  if (!allowed) return { ok: false, status: 403 };
  return { ok: true };
}

// GET: riwayat perubahan 1 entri (terbaru di atas)
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const auth = await checkAccess();
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, message: auth.status === 401 ? "Unauthorized" : "Forbidden" },
      { status: auth.status }
    );
  }

  const { data, error } = await supabase
    .from("financial_entry_change_logs")
    .select("id, action, field, field_label, old_value, new_value, changed_by_name, created_at")
    .eq("entry_id", id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, data });
}
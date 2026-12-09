import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function handler(_req: NextRequest, _ctx: any, _user: AuthUser) {
  try {
    const { data, error } = await supabaseAdmin
      .from("laptops")
      .select("merk")          // ⬅️ kalau kolom merk di tabel laptops namanya beda, ganti di sini
      .not("merk", "is", null);
    if (error) throw new Error(error.message);

    const set = new Set<string>();
    for (const r of (data ?? []) as any[]) {
      const m = String(r.merk ?? "").trim();
      if (m) set.add(m);
    }
    const brands = Array.from(set).sort((a, b) => a.localeCompare(b));
    return NextResponse.json({ success: true, data: brands });
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message ?? "Gagal memuat merk" }, { status: 500 });
  }
}

export const GET = withAuth(handler);
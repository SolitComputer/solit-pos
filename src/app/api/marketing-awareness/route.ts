import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { withAuth, AuthUser } from "@/lib/auth";
import { hasAnyRole, SALES_REPORT_AUDIT_ROLES } from "@/lib/permissions";
import { fetchAllRows } from "@/lib/supabase-paginate";

export const dynamic = "force-dynamic";

function getUserRoles(user: AuthUser): string[] {
  const anyUser = user as any;
  return Array.isArray(anyUser?.roles) && anyUser.roles.length > 0
    ? anyUser.roles
    : [anyUser?.role].filter(Boolean);
}

// GET /api/marketing-awareness?from=YYYY-MM-DD&to=YYYY-MM-DD&deleted=true
async function getHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  try {
    if (!hasAnyRole(getUserRoles(user), SALES_REPORT_AUDIT_ROLES)) {
      return NextResponse.json(
        { success: false, message: "Tidak punya akses" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const showDeleted = searchParams.get("deleted") === "true";

    // Ambil SEMUA baris lewat pagination. Tanpa ini, Supabase memotong di 1000
    // baris → total jangkauan & jumlah laporan jadi salah (lihat bug "Bulan Ini").
    const { data, error } = await fetchAllRows<any>((rangeFrom, rangeTo) => {
      let query = supabaseAdmin
        .from("marketing_awareness_reports")
        .select(`
          id,
          jangkauan,
          foto_bukti_url,
          tanggal,
          tanggal_selesai,
          merk,
          source,
          created_by,
          created_at,
          edited_by_name,
          edited_at,
          edit_reason,
          deleted_at,
          deleted_by_name,
          account:account_id (
            id, name,
            platform:brand_platform_id ( id, name,
              brand:brand_id ( id, name )
            )
          )
        `);

      if (showDeleted) {
        query = query.not("deleted_at", "is", null);
      } else {
        query = query.is("deleted_at", null);
      }

      if (from) query = query.gte("tanggal", from);
      if (to) query = query.lte("tanggal", to);

      // .order("id") = tiebreaker wajib supaya urutan antar-halaman deterministik
      // (baris hasil bulk merk_entries punya tanggal+created_at identik).
      return query
        .order("tanggal", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(rangeFrom, rangeTo);
    });

    if (error) throw new Error(error.message);

       // Req 6: resolve nama penginput (created_by → users.name). Kalau gagal, biarin kosong.
    let rows = (data ?? []) as any[];
    try {
      const ids = Array.from(new Set(rows.map((r) => r.created_by).filter(Boolean)));
      if (ids.length > 0) {
        const { data: users } = await supabaseAdmin
          .from("users")
          .select("id, name")
          .in("id", ids);
        const nameById = new Map((users ?? []).map((u: any) => [u.id, u.name]));
        rows = rows.map((r) => ({ ...r, created_by_name: nameById.get(r.created_by) ?? null }));
      }
    } catch (e) {
      console.error("resolve created_by_name gagal:", e);
    }

    const totalJangkauan = rows.reduce(
      (s: number, r: any) => s + Number(r.jangkauan ?? 0),
      0
    );

    return NextResponse.json({
      success: true,
      data: rows,
      summary: { totalJangkauan, totalReports: rows.length },
    });
  } catch (error: any) {
    console.error("GET /api/marketing-awareness error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Gagal memuat data awareness" },
      { status: 500 }
    );
  }
}

// POST /api/marketing-awareness
async function postHandler(req: NextRequest, _ctx: any, user: AuthUser) {
  try {
    if (!hasAnyRole(getUserRoles(user), SALES_REPORT_AUDIT_ROLES)) {
      return NextResponse.json(
        { success: false, message: "Tidak punya akses" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const account_id = String(body.account_id ?? "").trim();
       const tanggal = String(body.tanggal ?? "").trim();
    const tanggal_selesai = body.tanggal_selesai
      ? String(body.tanggal_selesai).trim()
      : null;

    // Support both single url (legacy) and array of urls
    let foto_bukti_url: string | null = null;
    if (Array.isArray(body.foto_bukti_urls) && body.foto_bukti_urls.length > 0) {
      foto_bukti_url = JSON.stringify(body.foto_bukti_urls);
    } else if (body.foto_bukti_url) {
      foto_bukti_url = String(body.foto_bukti_url);
    }

    if (!account_id) {
      return NextResponse.json(
        { success: false, message: "Akun wajib dipilih" },
        { status: 400 }
      );
    }
    if (!tanggal || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
      return NextResponse.json(
        { success: false, message: "Tanggal tidak valid (format YYYY-MM-DD)" },
        { status: 400 }
      );
    }
    if (tanggal_selesai) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal_selesai)) {
        return NextResponse.json(
          { success: false, message: "Tanggal akhir tidak valid (format YYYY-MM-DD)" },
          { status: 400 }
        );
      }
      if (tanggal_selesai < tanggal) {
        return NextResponse.json(
          { success: false, message: "Tanggal akhir tidak boleh sebelum tanggal mulai" },
          { status: 400 }
        );
      }
    }
      // Req 5: jangkauan per-merk → 1 baris per merk. Fallback: single (tanpa merk / legacy / auto-Drive).
    type Row = { merk: string | null; jangkauan: number };
    let insertRows: Row[];
    if (Array.isArray(body.merk_entries) && body.merk_entries.length > 0) {
      insertRows = (body.merk_entries as any[])
        .map((e) => ({
          merk: e?.merk ? String(e.merk).trim() : null,
          jangkauan: Math.trunc(Number(e?.jangkauan ?? 0)),
        }))
        .filter((e) => !!e.merk);
      if (insertRows.length === 0) {
        return NextResponse.json(
          { success: false, message: "Merk tidak valid" },
          { status: 400 }
        );
      }
    } else {
      insertRows = [{
        merk: body.merk ? String(body.merk).trim() : null,
        jangkauan: Math.trunc(Number(body.jangkauan ?? 0)),
      }];
    }

    for (const r of insertRows) {
      if (!Number.isFinite(r.jangkauan) || r.jangkauan < 0) {
        return NextResponse.json(
          { success: false, message: "Jangkauan harus angka >= 0" },
          { status: 400 }
        );
      }
    }

    const payload = insertRows.map((r) => ({
      account_id,
      jangkauan: r.jangkauan,
      foto_bukti_url,
      tanggal,
      tanggal_selesai,
      merk: r.merk,
      created_by: user.id,
    }));

    const { data, error } = await supabaseAdmin
      .from("marketing_awareness_reports")
      .insert(payload)
      .select("id");

    if (error) throw new Error(error.message);
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/marketing-awareness error:", error);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan laporan" },
      { status: 500 }
    );
  }
}

export const GET = withAuth(getHandler);
export const POST = withAuth(postHandler);

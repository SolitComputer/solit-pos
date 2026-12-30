import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
    FUND_REQUEST_VIEW_ROLES,
    FUND_REQUEST_CREATE_ROLES,
    type UserRole,
} from "@/lib/permissions";

// Import variabel dari file baru
import { FUND_APPROVER_IDS, getActiveFundExecutorIds } from "@/lib/fundConfig";
import { parsePosInput } from "@/lib/posPengeluaran"; // ⬅️ BARU: Kelompok + Pos (ganti Divisi)

// Cuma 3 role ini yang boleh lihat pengajuan dana SEMUA orang. Role lain yang
// tetap punya akses ke halaman ini (lolos gate FUND_REQUEST_VIEW_ROLES di
// bawah) cuma lihat pengajuan milik mereka sendiri.
const FUND_REQUEST_FULL_VIEW_ROLES = ["ADMIN", "ACCOUNTING", "PURCHASING"];

// Nama bucket Supabase Storage yang dipakai Solit Chat (Mira) buat upload
// foto bukti reimburse. Harus SAMA PERSIS dengan konstanta CHAT_BUCKET di
// repo chat (pos.solit.id dan chat berbagi satu Supabase).
const CHAT_BUCKET = "chat-uploads";

// Umur signed URL untuk thumbnail bukti foto (detik). Batasnya lumayan panjang
// biar user bisa scroll-bolak-balik tabel tanpa ke-expire di tengah jalan.
const BUKTI_URL_TTL_SECONDS = 3600;

function db() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { persistSession: false } }
    );
}

// ── GET: ambil semua fund requests ────────────────────────────────────────────
export async function GET(request: NextRequest) {
    const userId = request.headers.get("x-user-id");
    const roles = (request.headers.get("x-user-roles") || "").split(",").filter(Boolean);

    if (!userId) {
        return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const hasAccess = roles.some((r) => (FUND_REQUEST_VIEW_ROLES as string[]).includes(r));
    if (!hasAccess) {
        return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
    }

    const canViewAll = roles.some((r) => FUND_REQUEST_FULL_VIEW_ROLES.includes(r));

    const supabase = db();

    // PostgREST (Supabase) membatasi 1 request maks 1000 baris. Tanpa paging,
    // hasilnya terpotong diam-diam di 1000 dan total di UI nyangkut.
    const PAGE_SIZE = 1000;
    const data: Record<string, unknown>[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
        let query = supabase
            .from("fund_requests")
            .select("*")
            .order("created_at", { ascending: false })
            // tie-breaker supaya urutan stabil antar halaman (tidak ada baris ke-skip/dobel)
            .order("id", { ascending: false })
            .range(from, from + PAGE_SIZE - 1);

        // Role di luar Admin/Accounting/Purchasing cuma boleh lihat pengajuan
        // yang mereka buat sendiri.
        if (!canViewAll) {
            query = query.eq("requester_id", userId);
        }

        const { data: page, error } = await query;
        if (error) {
            return NextResponse.json({ success: false, message: error.message }, { status: 500 });
        }
        data.push(...(page ?? []));
        if (!page || page.length < PAGE_SIZE) break;
    }

    // Batch signed URL untuk foto bukti reimburse (diisi oleh Mira di chat app).
    // Path-nya cuma di-sign kalau memang ADA di baris fund_requests — tidak pernah
    // menerima path dari client. Baris yang path-nya null atau kosong tetap jalan,
    // cuma bukti_url-nya null.
    type FundRow = Record<string, unknown> & { id: string; bukti_foto_path?: string | null };
    const rows: FundRow[] = (data ?? []) as FundRow[];
    const pathsToSign: string[] = Array.from(
        new Set(
            rows
                .map((r) => (typeof r.bukti_foto_path === "string" ? r.bukti_foto_path.trim() : ""))
                .filter((p): p is string => !!p)
        )
    );

    const pathToUrl = new Map<string, string>();
    if (pathsToSign.length > 0) {
        const { data: signed, error: signErr } = await supabase
            .storage.from(CHAT_BUCKET)
            .createSignedUrls(pathsToSign, BUKTI_URL_TTL_SECONDS);
        if (!signErr && Array.isArray(signed)) {
            for (const s of signed) {
                if (s?.path && s?.signedUrl) pathToUrl.set(s.path, s.signedUrl);
            }
        }
        // Kalau sign gagal (bucket salah nama, policy, dsb) → biarin bukti_url null,
        // halaman tetap jalan, baris lain tidak terpengaruh.
    }

    const dataWithBukti = rows.map((r) => ({
        ...r,
        bukti_url: r.bukti_foto_path ? (pathToUrl.get(r.bukti_foto_path) ?? null) : null,
    }));

    // executorIds = akun yang dicentang di panel Akses Eksekusi (is_active=true)
    const executorIds = await getActiveFundExecutorIds(supabase);

    return NextResponse.json({
        success: true,
        data: dataWithBukti,
        meta: {
            approverIds: FUND_APPROVER_IDS,
            executorIds,
        },
    });
}

// ── POST: buat pengajuan dana baru (hanya Kepala Divisi) ──────────────────────
export async function POST(request: NextRequest) {
    const userId = request.headers.get("x-user-id");
    const userName = decodeURIComponent(request.headers.get("x-user-name") || "");
    const roles = (request.headers.get("x-user-roles") || "").split(",").filter(Boolean);

    if (!userId) {
        return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const canCreate = roles.some((r) => (FUND_REQUEST_CREATE_ROLES as string[]).includes(r));
    if (!canCreate) {
        return NextResponse.json(
            { success: false, message: "Anda tidak memiliki wewenang untuk mengajukan dana" },
            { status: 403 }
        );
    }

    let body: { purpose?: string; amount?: number; payment_method?: string; branch?: string; cash_location?: string; kelompok_pengeluaran?: unknown; pos_pengeluaran?: unknown };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ success: false, message: "Body tidak valid" }, { status: 400 });
    }

    const { purpose, amount, payment_method, branch, cash_location } = body;
    if (!purpose || typeof purpose !== "string" || !purpose.trim()) {
        return NextResponse.json({ success: false, message: "Kebutuhan wajib diisi" }, { status: 400 });
    }
    if (!amount || typeof amount !== "number" || amount <= 0) {
        return NextResponse.json({ success: false, message: "Nominal harus lebih dari 0" }, { status: 400 });
    }

    // Lokasi WAJIB dipilih saat pengajuan (Depok = UTAMA, Jogja = JOGJA).
    // Ditolak kalau bukan salah satu dari dua nilai ini — sengaja TIDAK di-default,
    // supaya lokasi memang keputusan sadar si pengaju (validasi backend / Fitur 4).
    if (branch !== "UTAMA" && branch !== "JOGJA") {
        return NextResponse.json({ success: false, message: "Lokasi wajib dipilih (Utama atau Jogja)" }, { status: 400 });
    }

    // ⬅️ BARU: Kelompok + Pos pengeluaran WAJIB (menggantikan Divisi). Pengajuan
    // kasbon/hutang/piutang memilih "Bukan Biaya" (NON_BIAYA, tanpa pos).
    const posInput = parsePosInput(body.kelompok_pengeluaran, body.pos_pengeluaran, { required: true, allowNonBiaya: true });
    if (!posInput.ok) {
        return NextResponse.json({ success: false, message: posInput.message }, { status: 400 });
    }

    // Default ke CASH kalau payment_method tidak dikirim atau nilainya tidak valid
    const validPaymentMethod = payment_method === "SALDO" ? "SALDO" : "CASH";
    // ⬅️ BARU: akun kas fisik — CASH -> UTAMA(120)/JOGJA(121); SALDO -> null (110)
    const validCashLocation = validPaymentMethod === "CASH" ? (cash_location === "JOGJA" ? "JOGJA" : "UTAMA") : null;

    const supabase = db();
    const { data, error } = await supabase
        .from("fund_requests")
        .insert({
            requester_id: userId,
            requester_name: userName,
            purpose: purpose.trim(),
            amount: Math.round(amount),
            payment_method: validPaymentMethod,
            cash_location: validCashLocation, // ← akun kas fisik (120/121); NULL = Saldo (110)
            branch, // cabang (dimensi laba-rugi)
            kelompok_pengeluaran: posInput.kelompok, // ⬅️ BARU
            pos_pengeluaran: posInput.pos, // ⬅️ BARU
        })
        .select()
        .single();

    if (error) {
        return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data }, { status: 201 });
}
// src/app/api/cashflow/[id]/route.ts
import { NextResponse } from "next/server";
import { withAuth } from "@/lib/auth";
import { CASHFLOW_ROLES, CASHFLOW_AUDIT_OUT_ROLES, isJogjaBranchLockedRole } from "@/lib/permissions";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
    isValidCategory,
    isKasbonCicilanCategory,
    type CustomCashflowCategory, // ⬅️ BARU
} from "@/lib/cashflow";
import { needsPos, parsePosInput } from "@/lib/posPengeluaran"; // ⬅️ BARU

function getAdmin(): SupabaseClient {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { persistSession: false } }
    );
}

// ⬅️ BARU — Load custom categories buat validasi PUT (saat user ganti kategori
// entry ke kategori custom). Sama seperti di /api/cashflow/route.ts.
async function loadCustomCategoriesForValidation(
    supabase: SupabaseClient
): Promise<CustomCashflowCategory[]> {
    const { data, error } = await supabase
        .from("cashflow_custom_categories")
        .select("id, key, label, account_code, direction, is_active");
    if (error) {
        console.error("[cashflow PUT] load custom categories:", error.message);
        return [];
    }
    return (data ?? []) as CustomCashflowCategory[];
}

async function isEntryVoided(
    supabase: SupabaseClient,
    entry: { source_type: string | null; source_id: string | null }
): Promise<boolean> {
    if (!entry.source_id) return false;

    if (entry.source_type === "TRANSACTION") {
        const { data: tx, error } = await supabase
            .from("transactions")
            .select("status")
            .eq("invoice_number", entry.source_id)
            .maybeSingle();

        if (error) {
            console.error("[cashflow] cek void gagal:", error.message);
            return false;
        }

        return !!tx && tx.status !== "PAID";
    }

    if (entry.source_type === "TRANSACTION_PAYMENT") {
        // source_id di sini adalah id baris transaction_payments — resolve dulu
        // ke invoice_number-nya sebelum cek status transaksi induk.
        const { data: payment, error: payErr } = await supabase
            .from("transaction_payments")
            .select("invoice_number")
            .eq("id", entry.source_id)
            .maybeSingle();

        if (payErr || !payment) {
            if (payErr) console.error("[cashflow] cek void (payment) gagal:", payErr.message);
            return false;
        }

        const { data: tx, error } = await supabase
            .from("transactions")
            .select("status")
            .eq("invoice_number", payment.invoice_number)
            .maybeSingle();

        if (error) {
            console.error("[cashflow] cek void gagal:", error.message);
            return false;
        }

        return !!tx && tx.status === "CANCELLED";
    }

    if (entry.source_type === "TRANSACTION_DP") {
        const { data: tx, error } = await supabase
            .from("transactions")
            .select("status")
            .eq("invoice_number", entry.source_id)
            .maybeSingle();

        if (error) {
            console.error("[cashflow] cek void gagal:", error.message);
            return false;
        }

        return !!tx && tx.status === "CANCELLED";
    }

    return false;
}

// ── PATCH /api/cashflow/[id] — toggle audit ───────────────────────────────────
export const PATCH = withAuth(async (req, ctx, user: any) => {
    const { id } = await ctx.params;
    if (!id) return NextResponse.json({ success: false, message: "ID tidak valid" }, { status: 400 });

    const body = await req.json();
    const { action } = body as { action: string };

    if (action !== "toggle_audit")
        return NextResponse.json({ success: false, message: "Action tidak valid" }, { status: 400 });

    const supabase = getAdmin();

    // ✅ FIX: hapus `is_voided` dari select — kolomnya tidak ada di DB.
    //    Ambil `source_id` supaya status void bisa dihitung derived.
    const { data: entry, error: fetchErr } = await supabase
        .from("cashflow_entries")
        .select("id, is_audited, direction, source_type, source_id, nominal")
        .eq("id", id)
        .single();

    if (fetchErr || !entry) {
        console.error("[cashflow PATCH] fetch entry gagal:", fetchErr?.message, "| id:", id);
        return NextResponse.json(
            { success: false, message: fetchErr?.message || "Entry tidak ditemukan" },
            { status: 404 }
        );
    }

    if (entry.direction === "OUT") {
        const userRoles: string[] = user.roles ?? [user.role];
        const roleDefault = userRoles.some((r) => (CASHFLOW_AUDIT_OUT_ROLES as string[]).includes(r));

        // Baris di cashflow_audit_out_access = override eksplisit dari Admin/Programmer
        // (bisa MENCABUT akses akun ber-role ADMIN/ACCOUNTING sekalipun). Kalau belum
        // pernah di-override, fallback ke default berdasarkan role.
        const { data: access } = await supabase
            .from("cashflow_audit_out_access")
            .select("is_active")
            .eq("user_id", user.id)
            .maybeSingle();

        const isAllowed = access ? !!access.is_active : roleDefault;

        if (!isAllowed)
            return NextResponse.json(
                { success: false, message: "Akun Anda tidak diizinkan mengaudit uang keluar" },
                { status: 403 }
            );
    }

    if (await isEntryVoided(supabase, entry))
        return NextResponse.json(
            { success: false, message: "Entry yang dibatalkan tidak bisa diaudit" },
            { status: 400 }
        );

    if (Number(entry.nominal ?? 0) <= 0)
        return NextResponse.json(
            { success: false, message: "Entry dengan nominal 0 tidak bisa diaudit. Edit nominal terlebih dahulu." },
            { status: 400 }
        );

    const nextIsAudited = !entry.is_audited;

    const { data: updated, error: updateErr } = await supabase
        .from("cashflow_entries")
        .update({
            is_audited: nextIsAudited,
            audited_at: nextIsAudited ? new Date().toISOString() : null,
            audited_by: nextIsAudited ? user.id : null,
        })
        .eq("id", id)
        .select(`*, audited_by_user:users!cashflow_entries_audited_by_fkey(id, name)`)
        .single();

    if (updateErr) {
        console.error("[cashflow PATCH audit]", updateErr);
        return NextResponse.json({ success: false, message: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data: updated });
}, CASHFLOW_ROLES);

// ── PUT /api/cashflow/[id] — edit uang keluar manual / pengajuan dana ────────
export const PUT = withAuth(async (req, ctx, user: any) => {
    const { id } = await ctx.params;
    if (!id) return NextResponse.json({ success: false, message: "ID tidak valid" }, { status: 400 });

    const body = await req.json();
    const { category, nominal, keterangan, tanggal, payment_method, photo_url } = body as {
        category: string;
        nominal: number | string;
        keterangan?: string;
        tanggal?: string;
        payment_method?: string;
        photo_url?: string | null;
    };
    // ⬅️ BARU: karyawan pemilik Kasbon/Cicilan (null kalau kategori lain)
    const targetUserId = (body.target_user_id as string | undefined) || null;

    const nom = Math.round(Number(nominal));

    if (!Number.isFinite(nom) || nom < 0)
        return NextResponse.json(
            { success: false, message: "Nominal tidak valid (tidak boleh negatif)" },
            { status: 400 }
        );

    const supabase = getAdmin();

    const { data: entry, error: fetchErr } = await supabase
        .from("cashflow_entries")
        .select("id, direction, source_type, source_id, is_audited, kelompok_pengeluaran, pos_pengeluaran")
        .eq("id", id)
        .single();

    if (fetchErr || !entry)
        return NextResponse.json({ success: false, message: "Entry tidak ditemukan" }, { status: 404 });

    if (entry.source_type !== "MANUAL" && entry.source_type !== "PENGAJUAN_DANA")
        return NextResponse.json({ success: false, message: "Hanya entry manual dan pengajuan dana yang bisa diedit" }, { status: 400 });

    if (entry.is_audited)
        return NextResponse.json({ success: false, message: "Entry yang sudah diaudit tidak bisa diedit. Batalkan status audit terlebih dahulu." }, { status: 400 });

      // ⬅️ UPDATE — load custom categories & pass ke validasi supaya ganti ke
    // kategori custom (IN/OUT/BOTH) yang masih aktif juga diterima.
    const customCategoriesForValidation = await loadCustomCategoriesForValidation(supabase);
    if (!isValidCategory(entry.direction, category, customCategoriesForValidation))
        return NextResponse.json({ success: false, message: "Kategori tidak valid" }, { status: 400 });

    // ⬅️ BARU: Kasbon/Cicilan wajib menunjuk karyawan
        if (isKasbonCicilanCategory(category) && !targetUserId)
        return NextResponse.json({ success: false, message: "Pilih karyawan dulu untuk Kasbon/Cicilan" }, { status: 400 });

    // ⬅️ BARU: Kelompok + Pos (uang keluar saja). Client lama yang tidak mengirim
    // field ini → nilai lama tidak diubah. Kategori bukan biaya → dikosongkan.
    const posWajib = needsPos(entry.direction, category);
    const kirimPos = "kelompok_pengeluaran" in body || "pos_pengeluaran" in body;
    const posInput = parsePosInput(body.kelompok_pengeluaran, body.pos_pengeluaran, { required: posWajib && kirimPos });
    if (!posInput.ok)
        return NextResponse.json({ success: false, message: posInput.message }, { status: 400 });

    if (payment_method) {
        if (!["CASH", "SALDO"].includes(payment_method))
            return NextResponse.json(
                { success: false, message: "Metode pembayaran harus CASH atau SALDO" },
                { status: 400 }
            );
    }

    const jakartaToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

    const updatePayload: any = {
        category,
        nominal: nom,
        keterangan: keterangan?.trim() || null,
        tanggal: tanggal || jakartaToday,
        // ⬅️ BARU: ganti kategori ke non-kasbon → karyawan otomatis dikosongkan
        target_user_id: isKasbonCicilanCategory(category) ? targetUserId : null,
    };
    if (payment_method) {
        updatePayload.payment_method = payment_method;
        // ⬅️ BARU: akun kas fisik ikut metode — SALDO -> null (akun 110), CASH -> 120/121
        updatePayload.cash_location =
            payment_method === "CASH"
                ? (body.cash_location === "JOGJA" ? "JOGJA" : "UTAMA")
                : null;
    }
    // ⬅️ Cabang (dimensi laba-rugi). Role Solit Jogja dikunci: apa pun yang
    // dikirim, branch selalu dipaksa JOGJA.
    const puRoles = user?.roles ?? [user?.role];
    if (isJogjaBranchLockedRole(puRoles)) {
        updatePayload.branch = "JOGJA";
    } else if (body.branch === "UTAMA" || body.branch === "JOGJA") {
        updatePayload.branch = body.branch;
    }
    if (photo_url !== undefined) {
        updatePayload.photo_url = photo_url;
    }
    // ⬅️ BARU: Kelompok + Pos. Metadata (diisi oleh/waktu) hanya diganti kalau nilainya berubah,
    // supaya edit nominal/keterangan tidak menghapus jejak "diisi Mira".
    if (entry.direction === "OUT") {
        if (!posWajib) {
            updatePayload.kelompok_pengeluaran = null;
            updatePayload.pos_pengeluaran = null;
            updatePayload.pos_diisi_oleh = null;
            updatePayload.pos_dikonfirmasi_oleh = null;
            updatePayload.pos_diisi_at = null;
            updatePayload.pos_alasan = null;
        } else if (
            kirimPos &&
            (posInput.kelompok !== entry.kelompok_pengeluaran || posInput.pos !== entry.pos_pengeluaran)
        ) {
            updatePayload.kelompok_pengeluaran = posInput.kelompok;
            updatePayload.pos_pengeluaran = posInput.pos;
            updatePayload.pos_diisi_oleh = "INPUT";
            updatePayload.pos_dikonfirmasi_oleh = null;
            updatePayload.pos_diisi_at = new Date().toISOString();
            updatePayload.pos_alasan = null;
        }
    }

    const { data: updated, error: updateErr } = await supabase
        .from("cashflow_entries")
        .update(updatePayload)
        .eq("id", id)
        .select(`*, created_by_user:users!cashflow_entries_created_by_fkey(id, name)`)
        .single();

    if (updateErr) {
        console.error("[cashflow PUT]", updateErr);
        return NextResponse.json({ success: false, message: updateErr.message }, { status: 500 });
    }

     // ── Sinkronisasi ke fund_requests jika berasal dari PENGAJUAN_DANA ─────────
    // realisasi_nominal = TOTAL seluruh baris realisasi pengajuan ini (bisa >1
    // kategori), BUKAN cuma nominal baris yang barusan diedit. Query jalan SETELAH
    // update entry di atas, jadi angka barunya sudah ikut kehitung.
    if (entry.source_type === "PENGAJUAN_DANA") {
        const fundId = entry.source_id;
        if (fundId) {
            const { data: siblings } = await supabase
                .from("cashflow_entries")
                .select("nominal")
                .eq("source_type", "PENGAJUAN_DANA")
                .eq("source_id", fundId);
            const totalRealisasi = (siblings ?? []).reduce((s, r) => s + Number(r.nominal || 0), 0);
            const { error: fundErr } = await supabase
                .from("fund_requests")
                .update({ realisasi_nominal: totalRealisasi })
                .eq("id", fundId);
            if (fundErr) {
                console.error("[cashflow PUT sync fund_requests by id]", fundErr);
            }
        } else {
            const { error: fundErr } = await supabase
                .from("fund_requests")
                .update({ realisasi_nominal: nom })
                .eq("realisasi_cashflow_id", id);
            if (fundErr) {
                console.error("[cashflow PUT sync fund_requests by realisasi_cashflow_id]", fundErr);
            }
        }
    }

    return NextResponse.json({ success: true, data: updated });
}, CASHFLOW_ROLES);

// ── DELETE /api/cashflow/[id] — hapus entry manual ───────────────────────────
export const DELETE = withAuth(async (_req, ctx) => {
    const { id } = await ctx.params;
    if (!id) return NextResponse.json({ success: false, message: "ID tidak valid" }, { status: 400 });

    const supabase = getAdmin();

    const { data: entry, error: fetchErr } = await supabase
        .from("cashflow_entries")
        .select("id, source_type, is_audited, direction")
        .eq("id", id)
        .single();

    if (fetchErr || !entry)
        return NextResponse.json({ success: false, message: "Entry tidak ditemukan" }, { status: 404 });

    if (entry.source_type !== "MANUAL")
        return NextResponse.json({ success: false, message: "Hanya entry manual yang bisa dihapus" }, { status: 400 });

    if (entry.is_audited)
        return NextResponse.json({ success: false, message: "Entry yang sudah diaudit tidak bisa dihapus" }, { status: 400 });

    const { error: deleteErr } = await supabase
        .from("cashflow_entries")
        .delete()
        .eq("id", id);

    if (deleteErr) {
        console.error("[cashflow DELETE]", deleteErr);
        return NextResponse.json({ success: false, message: deleteErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
}, CASHFLOW_ROLES);
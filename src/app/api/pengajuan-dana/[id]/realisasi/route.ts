import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { canExecuteFund } from "@/lib/fundConfig";
import { isValidCategory, isKasbonCicilanCategory, type CustomCashflowCategory } from "@/lib/cashflow";
import { isKelompok, isPosOf, needsPos } from "@/lib/posPengeluaran"; // ⬅️ BARU

// ⬅️ BARU: Kelompok + Pos untuk baris cashflow realisasi. Hanya untuk kategori biaya
// & kelompok Operasional/Perbelanjaan; selain itu dibiarkan kosong (pengajuan
// "Bukan Biaya" atau data lama → Mira yang mengisi belakangan kalau diminta Admin).
function posUntukRealisasi(
    category: string,
    kelompok: unknown,
    pos: unknown,
    sumber: "PENGAJUAN" | "INPUT" = "PENGAJUAN"
): Record<string, unknown> {
    if (!needsPos("OUT", category) || !isKelompok(kelompok) || !isPosOf(kelompok, pos)) return {};
    return {
        kelompok_pengeluaran: kelompok,
        pos_pengeluaran: pos,
        pos_diisi_oleh: sumber,
        pos_diisi_at: new Date().toISOString(),
    };
}

// ⬅️ BARU: role yang boleh membatalkan realisasi — Admin + Purchasing (biasanya
// juga yang mengeksekusi & mengisi realisasi pengajuan dana).
const CANCEL_REALISASI_ROLES = ["ADMIN", "PURCHASING"];

function db() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { persistSession: false } }
    );
}

// ⬅️ BARU: Helper — ambil daftar kategori custom aktif (array of key) langsung dari DB.
// Dipakai untuk validasi: isValidCategory() di cashflow.ts sekarang terima arg kedua
// berupa daftar custom keys, jadi kategori custom gak lagi ditolak sebagai "invalid".
async function loadActiveCustomCategoryKeys(
    supabase: ReturnType<typeof db>
): Promise<CustomCashflowCategory[]> {
    const { data } = await supabase
        .from("cashflow_custom_categories")
        .select("key, label, account_code, direction, is_active")
        .eq("is_active", true);
    return (data ?? []) as CustomCashflowCategory[];
}

// ── POST: isi realisasi pengeluaran untuk pengajuan yang sudah dieksekusi.
// Otomatis insert ke cashflow_entries (Uang Keluar) supaya tersinkron, dan
// men-link balik fund_requests-nya lewat realisasi_cashflow_id. ──────────────
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const userId = request.headers.get("x-user-id");
    const userName = decodeURIComponent(request.headers.get("x-user-name") || "") || "—";
    const roles = (request.headers.get("x-user-roles") || "").split(",").filter(Boolean);

    if (!userId) {
        return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    if (!(await canExecuteFund(db(), userId))) {
        return NextResponse.json(
            { success: false, message: "Anda tidak memiliki wewenang untuk mengisi realisasi" },
            { status: 403 }
        );
    }

    let body: {
        category?: string;
        nominal?: number | string;
        keterangan?: string;
        tanggal?: string;
        payment_method?: string;
        cash_location?: string; // ⬅️ BARU: akun kas fisik
        photo_url?: string | null;
        items?: { category: string; nominal: number | string; target_user_id?: string | null }[]; // ⬅️ BARU
        target_user_id?: string | null; // ⬅️ BARU: fallback target
        branch?: string; // ← cabang realisasi (UTAMA / JOGJA)
    };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ success: false, message: "Body tidak valid" }, { status: 400 });
    }

    const { keterangan, tanggal, payment_method, photo_url } = body;
    // Lokasi Cash realisasi diambil dari dropdown (body); fail-safe ke UTAMA kalau
    // nilainya tak valid. Kompatibel dengan data lama (UTAMA/JOGJA).
    const branch = body.branch === "JOGJA" ? "JOGJA" : "UTAMA";
    // ⬅️ BARU: dukung multi-kategori (items[]) — tombol "+" di modal Realisasi
    // bisa nambah berapa pun baris Kategori+Nominal. Tetap backward-compatible:
    // kalau client lama masih kirim body lama (category/nominal tunggal tanpa
    // items), otomatis dibungkus jadi array isi 1 item.
    type RealisasiItem = { category: string; nominal: number; target_user_id: string | null };

    const rawItems: { category?: string; nominal?: number | string; target_user_id?: string | null }[] =
        Array.isArray(body.items) && body.items.length > 0
            ? body.items
            : [{ category: body.category, nominal: body.nominal, target_user_id: body.target_user_id }];

    // ⬅️ BARU: load kategori custom dulu (sekali di awal), supaya validasi di loop
    // bisa pakai daftar gabungan hardcoded + custom. Taruh di sini supaya gak
    // di-load berulang kali dalam loop.
    const supabaseForValidation = db();
    const activeCustomCategories = await loadActiveCustomCategoryKeys(supabaseForValidation);

    // Gabungkan per kategori + karyawan. Kasbon/Cicilan milik karyawan berbeda
    // TIDAK digabung jadi satu baris.
    const merged = new Map<string, RealisasiItem>();
    for (const it of rawItems) {
        const nom = Math.round(Number(it.nominal));
        if (!Number.isFinite(nom) || nom <= 0) {
            return NextResponse.json({ success: false, message: "Nominal tidak valid" }, { status: 400 });
        }
        // ⬅️ UPDATE: pass activeCustomCategories ke isValidCategory supaya kategori
        // custom (misal "BIAYA_SEWA_RUKO") juga diterima sebagai kategori valid.
        if (!it.category || !isValidCategory("OUT", it.category, activeCustomCategories)) {
            return NextResponse.json({ success: false, message: "Kategori tidak valid" }, { status: 400 });
        }
        // Target hanya relevan utk Kasbon/Cicilan; kategori lain selalu null.
        const target = isKasbonCicilanCategory(it.category)
            ? ((it.target_user_id || body.target_user_id) ?? null)
            : null;
        if (isKasbonCicilanCategory(it.category) && !target) {
            return NextResponse.json({ success: false, message: "Pilih karyawan dulu untuk baris Kasbon/Cicilan" }, { status: 400 });
        }
        const key = `${it.category}|${target ?? ""}`;
        const prev = merged.get(key);
        if (prev) prev.nominal += nom;
        else merged.set(key, { category: it.category, nominal: nom, target_user_id: target });
    }

    const items: RealisasiItem[] = Array.from(merged.values());

    // ⬅️ Guard: unique index uniq_cashflow_source (source_type, source_id, category)
    // cuma izinkan 1 baris per kategori per pengajuan — jadi 1 kategori tidak boleh
    // dipakai utk 2 karyawan berbeda dalam SATU pengajuan dana.
    const catSeen = new Set<string>();
    for (const it of items) {
        if (catSeen.has(it.category)) {
            return NextResponse.json(
                { success: false, message: `Kategori "${it.category}" dipakai untuk lebih dari satu karyawan dalam satu pengajuan. Pisahkan jadi pengajuan terpisah.` },
                { status: 400 }
            );
        }
        catSeen.add(it.category);
    }

    const totalNominal = items.reduce((sum, it) => sum + it.nominal, 0);
    const pm = payment_method === "SALDO" ? "SALDO" : "CASH";
    // ⬅️ BARU: akun kas fisik — CASH -> UTAMA(120)/JOGJA(121); SALDO -> null (110)
    const cashLocation = pm === "CASH" ? (body.cash_location === "JOGJA" ? "JOGJA" : "UTAMA") : null;

    const supabase = db();

    // Cek dulu: harus sudah dieksekusi & belum pernah direalisasi sebelumnya
    const { data: fundRequest, error: fetchErr } = await supabase
        .from("fund_requests")
               .select("id, purpose, is_executed, realisasi_cashflow_id, executed_by_id, executed_by_name, branch, kelompok_pengeluaran, pos_pengeluaran")
        .eq("id", id)
        .single();

    if (fetchErr || !fundRequest) {
        return NextResponse.json({ success: false, message: "Pengajuan tidak ditemukan" }, { status: 404 });
    }

    if (!fundRequest.is_executed) {
        return NextResponse.json(
            { success: false, message: "Pengajuan harus dieksekusi dulu sebelum diisi realisasinya" },
            { status: 400 }
        );
    }
    if (fundRequest.realisasi_cashflow_id) {
        return NextResponse.json(
            { success: false, message: "Pengajuan ini sudah pernah diisi realisasinya" },
            { status: 400 }
        );
    }

    // ⬅️ BARU: cuma orang yang SAMA yang mengeksekusi pengajuan ini yang boleh
    // mengisi realisasinya (bukan sembarang executor) — Admin tetap boleh override.
    if (!roles.includes("ADMIN") && fundRequest.executed_by_id !== userId) {
        return NextResponse.json(
            { success: false, message: `Hanya ${fundRequest.executed_by_name ?? "eksekutor"} yang bisa mengisi realisasi pengajuan ini` },
            { status: 403 }
        );
    }

    const jakartaToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

    // 1. Insert entry Uang Keluar ke Cashflow — inilah yang bikin otomatis sinkron.
    // Insert SEKALIGUS semua items (1 baris cashflow_entries per kategori),
    // semua pakai source_id yang sama (id pengajuan ini) supaya tetap ke-grup.
    const { data: cashflowEntries, error: cfError } = await supabase
        .from("cashflow_entries")
        .insert(
            items.map((it) => ({
                direction: "OUT",
                category: it.category,
                nama: userName,
                nominal: it.nominal,
                modal: null,
                keterangan: keterangan?.trim() || fundRequest.purpose || null,
                tanggal: tanggal || jakartaToday,
                source_type: "PENGAJUAN_DANA",
                source_id: id,
                payment_method: pm,
                photo_url: photo_url ?? null,
                                target_user_id: it.target_user_id, // ⬅️ BARU
                ...posUntukRealisasi(it.category, fundRequest.kelompok_pengeluaran, fundRequest.pos_pengeluaran), // ⬅️ BARU
                branch, // ← cabang realisasi (UTAMA / JOGJA)
                cash_location: cashLocation, // ← akun kas fisik (120/121); NULL = Saldo (110)
                created_by: userId,
                is_audited: false,
            }))
        )
        .select();

    if (cfError || !cashflowEntries || cashflowEntries.length === 0) {
        console.error("[pengajuan-dana realisasi] insert cashflow error:", cfError);
        return NextResponse.json(
            { success: false, message: cfError?.message ?? "Gagal menyimpan realisasi" },
            { status: 500 }
        );
    }

    // realisasi_cashflow_id tetap nunjuk ke SATU entry (yang pertama) — sesuai
    // keputusan: gak nambah kolom baru, total tetap kebaca dari realisasi_nominal,
    // detail per-kategori tetap bisa dicek lewat cashflow_entries where source_id = id ini.
    const primaryEntry = cashflowEntries[0];

    // 2. Tandai pengajuan sudah direalisasi + simpan link ke entry Cashflow PERTAMA.
    //    .is("realisasi_cashflow_id", null) = kunci anti-dobel: kalau request lain
    //    sudah lebih dulu menautkan realisasi, update ini tidak mengenai baris apa pun.
    const { data: updated, error: updateErr } = await supabase
        .from("fund_requests")
        .update({
            realisasi_cashflow_id: primaryEntry.id,
            realisasi_nominal: totalNominal,
            realisasi_by_id: userId,
            realisasi_by_name: userName,
            realisasi_at: new Date().toISOString(),
        })
        .eq("id", id)
        .is("realisasi_cashflow_id", null)
        .select()
        .maybeSingle();

    if (updateErr) {
        // Entry Cashflow-nya sudah kebuat & benar (bagian terpenting), tapi gagal
        // link balik ke fund_requests — log biar ketahuan, tetap balikin sukses.
        console.error("[pengajuan-dana realisasi] gagal update fund_requests:", updateErr);
        return NextResponse.json({
            success: true,
            data: { ...fundRequest, realisasi_cashflow_id: primaryEntry.id },
            warning: "Tersimpan di Cashflow, tapi status Pengajuan Dana gagal ter-update. Refresh halaman.",
        });
    }

    if (!updated) {
        // Kalah balapan (double submit): request lain sudah lebih dulu menautkan
        // realisasi → buang SEMUA entry cashflow yang barusan kita buat sendiri.
        await supabase
            .from("cashflow_entries")
            .delete()
            .in("id", cashflowEntries.map((e: { id: string }) => e.id));
        return NextResponse.json(
            { success: false, message: "Pengajuan ini sudah pernah diisi realisasinya" },
            { status: 400 }
        );
    }

    return NextResponse.json({ success: true, data: updated }, { status: 201 });
}

// ── PATCH: tambah kategori ke realisasi yang SUDAH ada ────────────────────────
// Dipanggil saat user klik "Tambah Kategori" di modal Edit entry Pengajuan Dana
// (halaman Cashflow). Entry baru dibuat sbg PENGAJUAN_DANA dgn source_id yang SAMA
// (bukan MANUAL) supaya ikut terhitung di realisasi_nominal & menyatu di Jurnal Umum.
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const userId = request.headers.get("x-user-id");
    const userName = decodeURIComponent(request.headers.get("x-user-name") || "") || "—";
    const roles = (request.headers.get("x-user-roles") || "").split(",").filter(Boolean);

    if (!userId) {
        return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    if (!(await canExecuteFund(db(), userId))) {
        return NextResponse.json(
            { success: false, message: "Anda tidak memiliki wewenang untuk mengisi realisasi" },
            { status: 403 }
        );
    }

    let body: {
        category?: string; nominal?: number | string; keterangan?: string;
        tanggal?: string; payment_method?: string; photo_url?: string | null;
        target_user_id?: string | null;
        branch?: string; // ← cabang realisasi (UTAMA / JOGJA)
        cash_location?: string; // ⬅️ BARU: akun kas fisik
        kelompok_pengeluaran?: string | null; // ⬅️ BARU: dari modal Edit di halaman Cashflow
        pos_pengeluaran?: string | null; // ⬅️ BARU
    };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ success: false, message: "Body tidak valid" }, { status: 400 });
    }

    const nom = Math.round(Number(body.nominal));
    if (!Number.isFinite(nom) || nom <= 0) {
        return NextResponse.json({ success: false, message: "Nominal tidak valid" }, { status: 400 });
    }
    // ⬅️ BARU: load kategori custom aktif dulu untuk validasi yang sama seperti POST.
    const supabaseForPatchValidation = db();
    const activeCustomCategoriesForPatch = await loadActiveCustomCategoryKeys(supabaseForPatchValidation);
    if (!body.category || !isValidCategory("OUT", body.category, activeCustomCategoriesForPatch)) {
        return NextResponse.json({ success: false, message: "Kategori tidak valid" }, { status: 400 });
    }
    const target = isKasbonCicilanCategory(body.category) ? (body.target_user_id ?? null) : null;
    if (isKasbonCicilanCategory(body.category) && !target) {
        return NextResponse.json({ success: false, message: "Pilih karyawan dulu untuk baris Kasbon/Cicilan" }, { status: 400 });
    }

    const supabase = db();

    const { data: fundRequest, error: fetchErr } = await supabase
        .from("fund_requests")
                .select("id, purpose, realisasi_cashflow_id, executed_by_id, executed_by_name, branch, kelompok_pengeluaran, pos_pengeluaran")
        .eq("id", id)
        .single();

    if (fetchErr || !fundRequest) {
        return NextResponse.json({ success: false, message: "Pengajuan tidak ditemukan" }, { status: 404 });
    }
    if (!fundRequest.realisasi_cashflow_id) {
        return NextResponse.json({ success: false, message: "Pengajuan ini belum direalisasi" }, { status: 400 });
    }
    if (!roles.includes("ADMIN") && fundRequest.executed_by_id !== userId) {
        return NextResponse.json(
            { success: false, message: `Hanya ${fundRequest.executed_by_name ?? "eksekutor"} yang bisa mengubah realisasi pengajuan ini` },
            { status: 403 }
        );
    }

    // Guard unique index uniq_cashflow_source (source_type, source_id, category):
    // 1 kategori cuma boleh sekali per pengajuan.
    const { data: siblings } = await supabase
        .from("cashflow_entries")
        .select("category, nominal, branch, cash_location")
        .eq("source_type", "PENGAJUAN_DANA")
        .eq("source_id", id);

    // Lokasi Cash kategori tambahan IKUT lokasi realisasi yang sudah ada (sibling),
    // supaya tidak masuk ke lokasi yang salah. Fallback: lokasi pengajuan, lalu UTAMA.
    const siblingBranch = (siblings ?? []).find((e: any) => e.branch === "JOGJA" || e.branch === "UTAMA")?.branch as "JOGJA" | "UTAMA" | undefined;
    const branch = siblingBranch ?? (fundRequest.branch === "JOGJA" ? "JOGJA" : "UTAMA");

    if ((siblings ?? []).some((e) => e.category === body.category)) {
        return NextResponse.json(
            { success: false, message: `Kategori "${body.category}" sudah ada di realisasi ini. Edit baris yang ada, jangan tambah baru.` },
            { status: 400 }
        );
    }

    const pm = body.payment_method === "SALDO" ? "SALDO" : "CASH";
    // ⬅️ BARU: akun kas fisik — ikut sibling dulu, lalu body, lalu default. SALDO -> null.
    const siblingCashLocation = (siblings ?? []).find((e: any) => e.cash_location === "JOGJA" || e.cash_location === "UTAMA")?.cash_location as "JOGJA" | "UTAMA" | undefined;
    const cashLocation = pm === "CASH" ? (siblingCashLocation ?? (body.cash_location === "JOGJA" ? "JOGJA" : "UTAMA")) : null;
    const jakartaToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

    const { error: cfErr } = await supabase
        .from("cashflow_entries")
        .insert({
            direction: "OUT",
            category: body.category,
            nama: userName,
            nominal: nom,
            modal: null,
            keterangan: body.keterangan?.trim() || fundRequest.purpose || null,
            tanggal: body.tanggal || jakartaToday,
            source_type: "PENGAJUAN_DANA",
            source_id: id,
            payment_method: pm,
            photo_url: body.photo_url ?? null,
                       target_user_id: target,
            // ⬅️ BARU: kelompok/pos — dari modal Edit (kalau dikirim), fallback ke pengajuan.
            ...(body.kelompok_pengeluaran
                ? posUntukRealisasi(body.category, body.kelompok_pengeluaran, body.pos_pengeluaran, "INPUT")
                : posUntukRealisasi(body.category, fundRequest.kelompok_pengeluaran, fundRequest.pos_pengeluaran)),
            branch, // ← cabang realisasi (UTAMA / JOGJA)
            cash_location: cashLocation, // ← akun kas fisik (120/121); NULL = Saldo (110)
            created_by: userId,
            is_audited: false,
        });

    if (cfErr) {
        return NextResponse.json({ success: false, message: cfErr.message }, { status: 500 });
    }

    // realisasi_nominal = TOTAL semua baris realisasi (termasuk yg baru)
    const totalRealisasi = (siblings ?? []).reduce((s, e) => s + Number(e.nominal || 0), 0) + nom;

    const { data: updated, error: updErr } = await supabase
        .from("fund_requests")
        .update({ realisasi_nominal: totalRealisasi })
        .eq("id", id)
        .select()
        .single();

    if (updErr) {
        return NextResponse.json({ success: false, message: updErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data: updated }, { status: 201 });
}

// ── PUT: edit realisasi — SENGAJA DINONAKTIFKAN ───────────────────────────────
// // Realisasi tidak bisa DIEDIT isinya (nominal/kategori/tanggal) lewat method ini,
// berapa pun rolenya (termasuk ADMIN). Kalau realisasinya salah, gunakan DELETE
// di bawah untuk MEMBATALKAN realisasi sepenuhnya (entry cashflow-nya dihapus,
// status di fund_requests direset), lalu isi ulang dari awal lewat POST.
export async function PUT() {
    return NextResponse.json(
        { success: false, message: "Realisasi tidak bisa diedit langsung. Batalkan realisasi lalu isi ulang." },
        { status: 400 }
    );
}

// ── DELETE: batalkan realisasi ────────────────────────────────────────────────
// Menghapus SEMUA entry cashflow_entries yang terkait realisasi ini (source_type
// PENGAJUAN_DANA, source_id = id pengajuan ini — bisa lebih dari satu baris kalau
// realisasinya multi-kategori) supaya nominalnya TIDAK LAGI terhitung di Cashflow,
// lalu reset kolom realisasi_* di fund_requests jadi null supaya pengajuan ini
// bisa direalisasi ulang dari awal. Hanya ADMIN yang boleh, dan ditolak kalau ada
// entry yang sudah diaudit (harus batalkan status audit dulu di halaman Cashflow).
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const userId = request.headers.get("x-user-id");
    const roles = (request.headers.get("x-user-roles") || "").split(",").filter(Boolean);

    if (!userId) {
        return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    if (!CANCEL_REALISASI_ROLES.some((r) => roles.includes(r))) {
        return NextResponse.json(
            { success: false, message: "Hanya Admin atau Purchasing yang bisa membatalkan realisasi" },
            { status: 403 }
        );
    }

    const supabase = db();

    const { data: fundRequest, error: fetchErr } = await supabase
        .from("fund_requests")
        .select("id, realisasi_cashflow_id")
        .eq("id", id)
        .single();

    if (fetchErr || !fundRequest) {
        return NextResponse.json({ success: false, message: "Pengajuan tidak ditemukan" }, { status: 404 });
    }
    if (!fundRequest.realisasi_cashflow_id) {
        return NextResponse.json(
            { success: false, message: "Pengajuan ini belum direalisasi" },
            { status: 400 }
        );
    }

    // Ambil SEMUA entry cashflow yang terkait realisasi ini — bisa lebih dari 1
    // baris kalau realisasinya pakai multi-kategori (semua share source_id yang sama).
    const { data: relatedEntries, error: entriesErr } = await supabase
        .from("cashflow_entries")
        .select("id, is_audited")
        .eq("source_type", "PENGAJUAN_DANA")
        .eq("source_id", id);

    if (entriesErr) {
        return NextResponse.json({ success: false, message: entriesErr.message }, { status: 500 });
    }

    const hasAudited = (relatedEntries ?? []).some((e: any) => e.is_audited);
    if (hasAudited) {
        return NextResponse.json(
            {
                success: false,
                message: "Salah satu entry cashflow realisasi ini sudah diaudit. Batalkan status audit terlebih dahulu di halaman Cashflow sebelum membatalkan realisasi.",
            },
            { status: 400 }
        );
    }

    const entryIds = (relatedEntries ?? []).map((e: any) => e.id as string);
    if (entryIds.length > 0) {
        const { error: deleteErr } = await supabase
            .from("cashflow_entries")
            .delete()
            .in("id", entryIds);
        if (deleteErr) {
            return NextResponse.json({ success: false, message: deleteErr.message }, { status: 500 });
        }
    }

    const { data: updated, error: updateErr } = await supabase
        .from("fund_requests")
        .update({
            realisasi_cashflow_id: null,
            realisasi_nominal: null,
            realisasi_by_id: null,
            realisasi_by_name: null,
            realisasi_at: null,
        })
        .eq("id", id)
        .select()
        .single();

    if (updateErr) {
        return NextResponse.json({ success: false, message: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data: updated });
}
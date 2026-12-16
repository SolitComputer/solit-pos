// src/app/api/akutansi/jurnal/route.ts
import { NextResponse } from "next/server";
import { withAuth } from "@/lib/auth";
import { AKUNTANSI_ROLES, AKUNTANSI_MANAGE_ROLES } from "@/lib/permissions";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
  AKUN,
  DraftLine,
  isBalanced,
  isValidPeriod,
  cleanManualLines,
  linesEqual,
  periodFromDate,
  totalOf,
  formatJournalNo,
} from "@/lib/accounting";
import {
  draftToLineRows,
  getTransactionMetaByInvoices,
  getTransactionSyncDraftsByInvoices,
  getCashflowSyncDraftsByIds,
  getCashflowMetaByIds,
  getServiceSyncDraftsByIds,
  getMaxJournalSeqByDate,
  getAccrualSyncDraftByInvoice,     // ⬅️ BARU — handle entry accrual (Piutang Debit)
  getHppPendingSyncDraftByInvoice,  // ⬅️ BARU — handle entry __HPP_PENDING
} from "@/lib/accountingSource";

function getAdmin(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

const ENTRY_SELECT = `
  *,
  created_by_user:users!journal_entries_created_by_fkey(id, name),
  updated_by_user:users!journal_entries_updated_by_fkey(id, name),
  lines:journal_lines(*),
  warning_logs:journal_warning_logs(
    id, action, reason, created_at,
    created_by_user:users!journal_warning_logs_created_by_fkey(id, name)
  )
`;

// (perf) Versi RINGAN buat fase cepat (?sync=0): tanpa warning_logs & join user.
// "Penanda" + nama pembuat/pengedit nyusul di fetch ke-2 (sync=1).
const LIGHT_SELECT = `
  *,
  lines:journal_lines(*)
`;

async function isValidAccountAnywhere(supabase: SupabaseClient, code: string) {
  const { data } = await supabase.from("chart_of_accounts").select("code").eq("code", code).maybeSingle();
  return !!data;
}

export const GET = withAuth(async (req) => {
  const url = new URL(req.url);
  const period = url.searchParams.get("period") ?? "";
  // default "desc" = terbaru dulu. Kirim ?sort=asc untuk terlama ke terbaru.
  const sort = url.searchParams.get("sort") === "asc" ? "asc" : "desc";
  // Filter cabang: "JOGJA" → eksklusif Jogja; selain itu → gabungan semua cabang.
  const branchFilter = url.searchParams.get("branch") === "JOGJA" ? "JOGJA" : null;
  // (baru) ?sync=0 → FASE CEPAT: skip hitung-ulang "Nominal Berubah" (bagian terberat).
  // Frontend pakai ini buat nampilin tabel dulu; badge sync nyusul lewat fetch ke-2 (sync default ON).
  const withSync = url.searchParams.get("sync") !== "0";

  if (!isValidPeriod(period))
    return NextResponse.json({ success: false, message: "Periode tidak valid" }, { status: 400 });

  const supabase = getAdmin();
  const t0 = Date.now();

  let query = supabase
    .from("journal_entries")
    .select(withSync ? ENTRY_SELECT : LIGHT_SELECT)
    .eq("period", period);
  if (branchFilter) query = query.eq("branch", branchFilter);
  query = query
    .order("tanggal", { ascending: sort === "asc" })
    .order("created_at", { ascending: sort === "asc" }); // urutan dalam tanggal sama tetap konsisten (drag-reorder)
  if (withSync) {
    // warning_logs cuma di-embed di fase lengkap → order-nya pun cuma di sini
    query = query.order("created_at", { ascending: true, foreignTable: "journal_warning_logs" });
  }
  const { data, error } = await query;
  console.log(`[jurnal timing] query utama: ${Date.now() - t0}ms (sync=${withSync})`);
  if (error) {
    console.error("[akuntansi GET jurnal]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }

  const entries = (data ?? []).map((e: any) => ({
    // (perf) default biar field yang cuma ada di fase lengkap (warning_logs, nama
    // pembuat/pengedit) nggak undefined di fase cepat → UI nggak error. Fase lengkap
    // yang punya nilainya bakal nimpa default ini (karena ...e di bawahnya).
    warning_logs: [],
    created_by_user: null,
    updated_by_user: null,
    ...e,
    lines: [...(e.lines ?? [])].sort((a: any, b: any) => {
      if (a.side !== b.side) return a.side === "DEBIT" ? -1 : 1;
      return (a.line_order ?? 0) - (b.line_order ?? 0);
    }),
  }));

  const trxInvoiceNumbers = [
    ...new Set(
      entries
        .filter((e: any) => e.source_type === "TRANSACTION" && e.source_id)
        .map((e: any) => (e.source_id as string).split("__")[0])
    ),
  ];

  // (perf) trxMeta (toko/spek) dipindah ke blok withSync — fase cepat skip.
  let trxMetaMap = new Map<string, any>();

  const isKasShapedEntry = (e: any) =>
    (e.lines ?? []).some(
      (l: any) => l.side === "DEBIT" && (l.account_code === AKUN.KAS_SALDO || l.account_code === AKUN.KAS_CASH)
    );

  const primaryTrxInvoiceNumbers = [
    ...new Set(
      entries
        .filter(
          (e: any) =>
            e.source_type === "TRANSACTION" &&
            e.source_id &&
            !(e.source_id as string).includes("__") &&
            isKasShapedEntry(e)
        )
        .map((e: any) => e.source_id as string)
    ),
  ];

  // ⬅️ BARU — entry accrual POLOS (Piutang Debit, bukan Kas) di transaksi
  // RESERVED/HELD/PACKING. Dipakai untuk compute sync_available supaya Rayhan
  // dapat badge "Nominal Berubah" kalau transaksi pending diedit (edit SN /
  // edit modal / partial cancel di pending).
  const isPiutangShapedEntry = (e: any) =>
    (e.lines ?? []).some((l: any) => l.side === "DEBIT" && l.account_code === AKUN.PIUTANG);

  const accrualTrxInvoiceNumbers = [
    ...new Set(
      entries
        .filter(
          (e: any) =>
            e.source_type === "TRANSACTION" &&
            e.source_id &&
            !(e.source_id as string).includes("__") &&
            isPiutangShapedEntry(e)
        )
        .map((e: any) => e.source_id as string)
    ),
  ];

  // ⬅️ BARU — entry HPP Pending (source_id = invoice__HPP_PENDING). Dipakai
  // untuk compute sync_available saat modal unit di-edit di Data Barang.
  const hppPendingBaseInvoices = [
    ...new Set(
      entries
        .filter(
          (e: any) =>
            e.source_type === "TRANSACTION" &&
            typeof e.source_id === "string" &&
            (e.source_id as string).endsWith("__HPP_PENDING")
        )
        .map((e: any) => (e.source_id as string).replace(/__HPP_PENDING$/, ""))
    ),
  ];

  // Sinkronisasi Nominal juga berlaku untuk CASHFLOW (entry manual) dan SERVICE
  // (entry tunggal, belum pernah dipecah DP/Cicilan/Pelunasan) — lihat JSDoc
  // masing-masing fungsi di accountingSource.ts untuk batasannya.
  const primaryCashflowIds = [
    ...new Set(
      entries
        .filter((e: any) => e.source_type === "CASHFLOW" && e.source_id)
        .map((e: any) => e.source_id as string)
    ),
  ];

  const primaryServiceIds = [
    ...new Set(
      entries
        .filter(
          (e: any) =>
            e.source_type === "SERVICE" && e.source_id && !(e.source_id as string).includes("__")
        )
        .map((e: any) => e.source_id as string)
    ),
  ];

  // (perf) SEMUA meta (toko/spek/nama) + hitung-ulang sync dibungkus di sini —
  // cuma jalan di fase lengkap (?sync=1). Fase cepat (?sync=0) lewat semua ini.
  let cashflowMetaMap = new Map<string, any>();
  let syncDraftMap = new Map<string, any>();
  const accrualSyncDraftMap = new Map<string, any>();     // ⬅️ BARU
  const hppPendingSyncDraftMap = new Map<string, any>();  // ⬅️ BARU
  let cashflowSyncDraftMap = new Map<string, any>();
  let serviceSyncDraftMap = new Map<string, any>();
  const cashflowTargetNameMap = new Map<string, string>();
  const manualTargetNameMap = new Map<string, string>(); // ⬅️ BARU — nama karyawan Kasbon/Cicilan jurnal manual

  if (withSync) {
    const tMeta = Date.now();
    const metaResults = await Promise.all([
      getTransactionMetaByInvoices(supabase, trxInvoiceNumbers),
      getCashflowMetaByIds(supabase, primaryCashflowIds),
      getTransactionSyncDraftsByInvoices(supabase, primaryTrxInvoiceNumbers),
      getCashflowSyncDraftsByIds(supabase, primaryCashflowIds),
      getServiceSyncDraftsByIds(supabase, primaryServiceIds),
      // ⬅️ BARU — Accrual sync drafts (loop Promise.all per invoice karena helper single-invoice)
      Promise.all(
        accrualTrxInvoiceNumbers.map(async (inv) => {
          const draft = await getAccrualSyncDraftByInvoice(supabase, inv);
          return [inv, draft] as const;
        })
      ),
      // ⬅️ BARU — HPP Pending sync drafts
      Promise.all(
        hppPendingBaseInvoices.map(async (inv) => {
          const draft = await getHppPendingSyncDraftByInvoice(supabase, inv);
          return [inv, draft] as const;
        })
      ),
    ]);
    trxMetaMap = metaResults[0];
    cashflowMetaMap = metaResults[1];
    syncDraftMap = metaResults[2];
    cashflowSyncDraftMap = metaResults[3];
    serviceSyncDraftMap = metaResults[4];
    // ⬅️ BARU — populate accrual & HPP pending maps
    for (const [inv, draft] of metaResults[5]) {
      if (draft) accrualSyncDraftMap.set(inv, draft);
    }
    for (const [inv, draft] of metaResults[6]) {
      if (draft) hppPendingSyncDraftMap.set(inv, draft);
    }

    // nama karyawan (target_user) utk entry Kasbon/Cicilan dari Cashflow.
    if (primaryCashflowIds.length > 0) {
      const { data: cfRows } = await supabase
        .from("cashflow_entries")
        .select("id, target_user_id")
        .in("id", primaryCashflowIds)
        .not("target_user_id", "is", null);
      const targetIds = [...new Set((cfRows ?? []).map((r: any) => r.target_user_id as string).filter(Boolean))];
      if (targetIds.length > 0) {
        const { data: targetUsers } = await supabase.from("users").select("id, name").in("id", targetIds);
        const nameById = new Map<string, string>((targetUsers ?? []).map((u: any) => [u.id as string, u.name as string]));
        for (const r of (cfRows ?? []) as any[]) {
          const nm = r.target_user_id ? nameById.get(r.target_user_id as string) : null;
          if (nm) cashflowTargetNameMap.set(r.id as string, nm);
        }
      }
    }
    // ⬅️ BARU — nama karyawan (target_user) untuk entry MANUAL Kasbon/Cicilan
    const manualWithTarget = entries.filter(
      (e: any) => e.source_type === "MANUAL" && e.target_user_id
    );
    const manualTargetIds = [...new Set(manualWithTarget.map((e: any) => e.target_user_id as string))];
    if (manualTargetIds.length > 0) {
      const { data: manualTargetUsers } = await supabase.from("users").select("id, name").in("id", manualTargetIds);
      for (const u of (manualTargetUsers ?? []) as any[]) {
        manualTargetNameMap.set(u.id as string, u.name as string);
      }
    }
    console.log(`[jurnal timing] meta+sync: ${Date.now() - tMeta}ms`);
  }

  const entriesWithMeta = entries.map((e: any) => {
    if (e.source_type === "CASHFLOW" && e.source_id) {
      const syncDraft = cashflowSyncDraftMap.get(e.source_id as string);
      const syncAvailable =
        !!syncDraft && (!linesEqual(e.lines ?? [], syncDraft.lines) || e.keterangan !== syncDraft.keterangan);
      const cashflowMeta = cashflowMetaMap.get(e.source_id as string);
      // ⬅️ BARU: kirim draft (keterangan + lines) hasil sync buat preview before/after di frontend
      const sync_preview = syncAvailable && syncDraft ? { keterangan: syncDraft.keterangan, lines: syncDraft.lines } : null;
      return {
        ...e,
        trx_meta: {
          // ⬅️ BARU: Kasbon/Cicilan → nama karyawan (target_user); selain itu tetap nama lama
          nama: cashflowTargetNameMap.get(e.source_id as string) ?? cashflowMeta?.nama ?? null,
          source_type: cashflowMeta?.source_type ?? null,
        },
        sync_available: syncAvailable,
        sync_preview,
      };
    }

    if (e.source_type === "SERVICE" && e.source_id) {
      const baseId = (e.source_id as string).split("__")[0];
      const syncDraft = serviceSyncDraftMap.get(baseId);
      const syncAvailable =
        !!syncDraft && (!linesEqual(e.lines ?? [], syncDraft.lines) || e.keterangan !== syncDraft.keterangan);
      // ⬅️ BARU
      const sync_preview = syncAvailable && syncDraft ? { keterangan: syncDraft.keterangan, lines: syncDraft.lines } : null;
      return { ...e, trx_meta: null, sync_available: syncAvailable, sync_preview };
    }

    if (e.source_type !== "TRANSACTION" || !e.source_id) {
      // ⬅️ BARU — Manual entry dgn akun Kasbon/Cicilan → tampilkan nama karyawan
      const manualNama = e.source_type === "MANUAL" && e.target_user_id
        ? manualTargetNameMap.get(e.target_user_id as string) ?? null
        : null;
      return {
        ...e,
        trx_meta: manualNama ? { nama: manualNama } : null,
        sync_available: false,
      };
    }
    const baseInvoice = (e.source_id as string).split("__")[0];
    const baseMeta = trxMetaMap.get(baseInvoice) ?? null;
    const isRevenueEntry = (e.lines ?? []).some(
      (l: any) => l.account_code === AKUN.PENJUALAN_LAPTOP || l.account_code === AKUN.PENJUALAN_AKSESORIS
    );
    const hasModalLine = (e.lines ?? []).some(
      (l: any) =>
        l.account_code === AKUN.HPP ||
        l.account_code === AKUN.MODAL_KELUAR ||
        l.account_code === AKUN.AKSESORIS ||
        l.account_code === AKUN.BIAYA_PRINTILAN
    );
    const modalAddressed = hasModalLine || e.is_edited === true;

    // ⬅️ BARU — Pilih sync draft berdasarkan tipe entry:
    // 1. __HPP_PENDING → hppPendingSyncDraftMap (pakai baseInvoice)
    // 2. Polos + Piutang Debit (accrual RESERVED/HELD/PACKING) → accrualSyncDraftMap
    // 3. Polos + Kas Debit (PAID) → syncDraftMap (existing)
    const isHppPendingEntry = (e.source_id as string).endsWith("__HPP_PENDING");
    const isAccrualEntry =
      !(e.source_id as string).includes("__") &&
      (e.lines ?? []).some((l: any) => l.side === "DEBIT" && l.account_code === AKUN.PIUTANG);

    let syncDraft: any;
    if (isHppPendingEntry) {
      syncDraft = hppPendingSyncDraftMap.get(baseInvoice);
    } else if (isAccrualEntry) {
      syncDraft = accrualSyncDraftMap.get(e.source_id as string);
    } else {
      syncDraft = syncDraftMap.get(e.source_id as string);
    }

    const syncAvailable =
      !!syncDraft && (!linesEqual(e.lines ?? [], syncDraft.lines) || e.keterangan !== syncDraft.keterangan);
    const sync_preview = syncAvailable && syncDraft ? { keterangan: syncDraft.keterangan, lines: syncDraft.lines } : null;

    return {
      ...e,
      trx_meta: {
        ...(baseMeta ?? {}),
        modal_missing: isRevenueEntry && !modalAddressed,
      },
      sync_available: syncAvailable,
      sync_preview,
    };
  });

  const totalDebit = entriesWithMeta.reduce(
    (s: number, e: any) =>
      s + e.lines.filter((l: any) => l.side === "DEBIT").reduce((x: number, l: any) => x + Number(l.nominal), 0),
    0
  );
  const totalKredit = entriesWithMeta.reduce(
    (s: number, e: any) =>
      s + e.lines.filter((l: any) => l.side === "KREDIT").reduce((x: number, l: any) => x + Number(l.nominal), 0),
    0
  );

  const allLineIds = entriesWithMeta.flatMap((e: any) => (e.lines ?? []).map((l: any) => l.id));
  const checkedMap = new Map<string, { checked_at: string; checked_by_user: { id: string; name: string } | null }>();

  const tChecks = Date.now();
  if (allLineIds.length > 0) {
    const chunkSize = 200;
    const chunks: string[][] = [];
    for (let i = 0; i < allLineIds.length; i += chunkSize) {
      chunks.push(allLineIds.slice(i, i + chunkSize));
    }
    // (fix) PARALEL — sebelumnya await di dalam loop = ~11 query nunggu satu-satu.
    const results = await Promise.all(
      chunks.map((chunk) =>
        supabase
          .from("journal_umum_line_checks")
          .select("line_id, checked_at, checked_by_user:users(id, name)")
          .in("line_id", chunk)
      )
    );
    for (const { data: checksData } of results) {
      for (const c of (checksData ?? []) as any[]) {
        checkedMap.set(c.line_id, {
          checked_at: c.checked_at,
          checked_by_user: c.checked_by_user ?? null,
        });
      }
    }
  }

  console.log(`[jurnal timing] ceklis: ${Date.now() - tChecks}ms · TOTAL: ${Date.now() - t0}ms · entries=${entries.length}`);

  const entriesWithChecks = entriesWithMeta.map((e: any) => ({
    ...e,
    lines: (e.lines ?? []).map((l: any) => {
      const checkInfo = checkedMap.get(l.id);
      return {
        ...l,
        checked: Boolean(checkInfo),
        checked_at: checkInfo?.checked_at ?? null,
        checked_by_user: checkInfo?.checked_by_user ?? null,
      };
    }),
  }));

  return NextResponse.json({
    success: true,
    data: entriesWithChecks,
    summary: {
      total_entry: entriesWithChecks.length,
      total_debit: totalDebit,
      total_kredit: totalKredit,
      balanced: totalDebit === totalKredit,
    },
  });
}, AKUNTANSI_ROLES);

// ── POST /api/akuntansi/jurnal — jurnal MANUAL ───────────────────────────────
export const POST = withAuth(async (req, _ctx, user: any) => {
  const body = await req.json();
  const { tanggal, keterangan, ref, source_category, is_closing, is_adjusting, target_user_id, lines } = body as {
    tanggal: string;
    keterangan: string;
    ref?: string | null;
    source_category?: string | null;
    is_closing?: boolean;
    is_adjusting?: boolean;
    target_user_id?: string | null; // ⬅️ BARU — karyawan terkait untuk akun Kasbon/Cicilan
    lines: DraftLine[];
  };

  if (!tanggal || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal))
    return NextResponse.json({ success: false, message: "Tanggal tidak valid" }, { status: 400 });

  if (!keterangan?.trim())
    return NextResponse.json({ success: false, message: "Keterangan wajib diisi" }, { status: 400 });

  if (!Array.isArray(lines) || lines.length < 2)
    return NextResponse.json({ success: false, message: "Minimal 2 baris (debit & kredit)" }, { status: 400 });

  const supabase = getAdmin();

  for (const l of lines) {
    if (!(await isValidAccountAnywhere(supabase, l.account_code)))
      return NextResponse.json({ success: false, message: `Akun ${l.account_code} tidak dikenal` }, { status: 400 });
    if (l.side !== "DEBIT" && l.side !== "KREDIT")
      return NextResponse.json({ success: false, message: "Side harus DEBIT/KREDIT" }, { status: 400 });
    if (!Number.isFinite(Number(l.nominal)) || Number(l.nominal) < 0)
      return NextResponse.json({ success: false, message: "Nominal tidak boleh negatif" }, { status: 400 });
  }

  // ⬅️ BARU — Kasbon/Cicilan wajib menunjuk karyawan
  const hasKasbonCicilan = lines.some(
    (l) => l.account_code === AKUN.KASBON || l.account_code === AKUN.CICILAN
  );
  if (hasKasbonCicilan && !target_user_id)
    return NextResponse.json(
      { success: false, message: "Pilih karyawan dulu untuk akun Kasbon/Cicilan" },
      { status: 400 }
    );

  const merged = cleanManualLines(lines);
  if (!isBalanced(merged))
    return NextResponse.json(
      { success: false, message: "Jurnal tidak balance — total debit harus sama dengan total kredit" },
      { status: 400 }
    );

  // Kode jurnal GJ-YYYYMMDD-NNN untuk entry manual baru (urut per tanggal).
  const maxSeqByDate = await getMaxJournalSeqByDate(supabase, [tanggal]);
  const journalNo = formatJournalNo(tanggal, (maxSeqByDate.get(tanggal) ?? 0) + 1);

  const { data: entry, error: entryErr } = await supabase
    .from("journal_entries")
    .insert({
      period: periodFromDate(tanggal),
      tanggal,
      keterangan: keterangan.trim(),
      ref: ref?.trim() || null,
      journal_no: journalNo,
      source_type: "MANUAL",
      source_id: null,
      source_category: source_category ?? null,
      total: totalOf(merged),
      is_closing: is_closing === true, // ⬅️ BARU — jurnal penutup; di-exclude dari Laba Rugi periode berjalan
      is_adjusting: is_adjusting === true,
      target_user_id: hasKasbonCicilan ? target_user_id : null, // ⬅️ BARU
      created_by: user.id,
    })
    .select("id")
    .single();

  if (entryErr || !entry) {
    console.error("[akuntansi POST manual]", entryErr);
    return NextResponse.json({ success: false, message: entryErr?.message ?? "Gagal simpan" }, { status: 500 });
  }

  const { error: lineErr } = await supabase
    .from("journal_lines")
    .insert(draftToLineRows(entry.id, merged));

  if (lineErr) {
    await supabase.from("journal_entries").delete().eq("id", entry.id);
    console.error("[akuntansi POST manual lines]", lineErr);
    return NextResponse.json({ success: false, message: lineErr.message }, { status: 500 });
  }

  await supabase.from("journal_audit_logs").insert({
    entry_id: entry.id,
    period: periodFromDate(tanggal),
    action: "CREATE",
    before_data: null,
    after_data: { tanggal, keterangan, ref: ref ?? null, lines: merged },
    changed_by: user.id,
  });

  const { data: full } = await supabase.from("journal_entries").select(ENTRY_SELECT).eq("id", entry.id).single();

  return NextResponse.json({ success: true, data: full }, { status: 201 });
}, AKUNTANSI_MANAGE_ROLES);
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { chunkArray } from "@/lib/chunkArray";
import {
  canManageBankAccounts,
  canRefreshBankSnapshot,
  isUuid,
  type BankAccount,
  type SlipBank,
} from "@/lib/bankAccounts";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) =>
  NextResponse.json({ success: false, message }, { status });

const REFRESH_ERRORS: Record<string, { message: string; status: number }> = {
  SLIP_NOT_FOUND: { message: "Slip tidak ditemukan", status: 404 },
  SLIP_NOT_FINAL: { message: "Slip belum final — slip draft sudah memakai rekening terbaru", status: 400 },
  ACCOUNT_EMPTY: { message: "Rekening karyawan ini belum diisi", status: 400 },
};

type AccountRow = BankAccount & { user_id: string };
type SnapshotRow = BankAccount & { slip_id: string };

const toAccount = (row: BankAccount | undefined): BankAccount | null =>
  row
    ? {
        bank_name: row.bank_name,
        account_number: row.account_number,
        account_holder: row.account_holder,
      }
    : null;

// Rekening untuk semua slip di satu bulan: { [slip_id]: { snapshot, current } }.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Unauthorized", 401);
  if (!canManageBankAccounts(user.role)) return fail("Akses ditolak", 403);

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get("year"));
  const month = Number(searchParams.get("month"));
  if (!Number.isInteger(year) || year < 2000 || !Number.isInteger(month) || month < 1 || month > 12)
    return fail("year dan month wajib", 400);

  try {
    const { data: slips, error: slipsError } = await supabaseAdmin
      .from("salary_slips")
      .select("id, user_id, status")
      .eq("year", year)
      .eq("month", month);

    if (slipsError) {
      console.error("[salary-slip/bank GET] slips error code:", slipsError.code);
      return fail("Gagal memuat rekening slip", 500);
    }

    const accounts = new Map<string, AccountRow>();
    const snapshots = new Map<string, SnapshotRow>();

    // Dipecah supaya URL query .in() tidak terlalu panjang.
    const results = await Promise.all(
      chunkArray(slips ?? [], 100).map((part) =>
        Promise.all([
          supabaseAdmin
            .from("employee_bank_accounts")
            .select("user_id, bank_name, account_number, account_holder")
            .in("user_id", part.map((s) => s.user_id)),
          supabaseAdmin
            .from("salary_slip_bank_snapshots")
            .select("slip_id, bank_name, account_number, account_holder")
            .in("slip_id", part.map((s) => s.id)),
        ])
      )
    );

    for (const [accountsRes, snapshotsRes] of results) {
      const error = accountsRes.error ?? snapshotsRes.error;
      if (error) {
        console.error("[salary-slip/bank GET] db error code:", error.code);
        return fail("Gagal memuat rekening slip", 500);
      }
      for (const a of (accountsRes.data ?? []) as AccountRow[]) accounts.set(a.user_id, a);
      for (const s of (snapshotsRes.data ?? []) as SnapshotRow[]) snapshots.set(s.slip_id, s);
    }

    const data: Record<string, SlipBank> = {};
    for (const slip of slips ?? []) {
      data[slip.id] = {
        snapshot: slip.status === "FINALIZED" ? toAccount(snapshots.get(slip.id)) : null,
        current: toAccount(accounts.get(slip.user_id)),
      };
    }

    return NextResponse.json({ success: true, data });
  } catch {
    console.error("[salary-slip/bank GET] exception");
    return fail("Gagal memuat rekening slip", 500);
  }
}

// "Perbarui rekening": ganti salinan di slip final dengan rekening terbaru.
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Unauthorized", 401);
  if (!canRefreshBankSnapshot(user.role)) return fail("Akses ditolak — khusus ADMIN", 403);

  try {
    const body = (await request.json().catch(() => null)) as { slip_id?: unknown } | null;
    if (!isUuid(body?.slip_id)) return fail("slip_id tidak valid", 400);

    const { data: result, error } = await supabaseAdmin.rpc("refresh_salary_slip_bank_snapshot", {
      p_slip_id: body.slip_id,
      p_actor_id: user.id,
    });

    if (error) {
      console.error("[salary-slip/bank POST] refresh error code:", error.code);
      return fail("Gagal memperbarui rekening slip", 500);
    }
    if (result !== "OK") {
      const known = REFRESH_ERRORS[String(result)];
      return fail(known?.message ?? "Gagal memperbarui rekening slip", known?.status ?? 500);
    }

    return NextResponse.json({ success: true });
  } catch {
    console.error("[salary-slip/bank POST] exception");
    return fail("Gagal memperbarui rekening slip", 500);
  }
}

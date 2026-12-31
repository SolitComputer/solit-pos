import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import {
  canManageBankAccounts,
  isUuid,
  parseBankAccount,
  type BankAccount,
  type EmployeeBankRow,
} from "@/lib/bankAccounts";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) =>
  NextResponse.json({ success: false, message }, { status });

// Daftar rekening semua karyawan + PKL yang masih aktif.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Unauthorized", 401);
  if (!canManageBankAccounts(user.role)) return fail("Akses ditolak", 403);

  try {
    const [usersRes, accountsRes] = await Promise.all([
      supabaseAdmin
        .from("users")
        .select("id, name, role")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("name", { ascending: true }),
      supabaseAdmin
        .from("employee_bank_accounts")
        .select("user_id, bank_name, account_number, account_holder"),
    ]);

    const error = usersRes.error ?? accountsRes.error;
    if (error) {
      console.error("[bank-accounts GET] db error code:", error.code);
      return fail("Gagal memuat data rekening", 500);
    }

    const accounts = new Map<string, BankAccount>(
      (accountsRes.data ?? []).map((a) => [
        a.user_id as string,
        {
          bank_name: a.bank_name,
          account_number: a.account_number,
          account_holder: a.account_holder,
        },
      ])
    );

    const data: EmployeeBankRow[] = (usersRes.data ?? []).map((u) => ({
      user_id: u.id,
      name: u.name,
      role: u.role ?? "",
      account: accounts.get(u.id) ?? null,
    }));

    return NextResponse.json({ success: true, data });
  } catch {
    console.error("[bank-accounts GET] exception");
    return fail("Gagal memuat data rekening", 500);
  }
}

// Isi / ubah rekening. Karyawan nonaktif hanya bisa diubah lewat slip miliknya
// (slip_id wajib) — untuk pembayaran gaji terakhir.
export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Unauthorized", 401);
  if (!canManageBankAccounts(user.role)) return fail("Akses ditolak", 403);

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || !isUuid(body.user_id)) return fail("user_id tidak valid", 400);

    const parsed = parseBankAccount(body);
    if (!parsed.ok) return fail(parsed.message, 400);

    const { data: target, error: targetError } = await supabaseAdmin
      .from("users")
      .select("id, is_active, deleted_at")
      .eq("id", body.user_id)
      .maybeSingle();

    if (targetError) {
      console.error("[bank-accounts PUT] user error code:", targetError.code);
      return fail("Gagal menyimpan rekening", 500);
    }
    if (!target) return fail("Karyawan tidak ditemukan", 404);

    if (target.is_active !== true || target.deleted_at) {
      if (!isUuid(body.slip_id))
        return fail("Karyawan nonaktif hanya bisa diubah dari kartu slip gajinya", 400);

      const { data: slip, error: slipError } = await supabaseAdmin
        .from("salary_slips")
        .select("id")
        .eq("id", body.slip_id)
        .eq("user_id", target.id)
        .maybeSingle();

      if (slipError) {
        console.error("[bank-accounts PUT] slip error code:", slipError.code);
        return fail("Gagal menyimpan rekening", 500);
      }
      if (!slip) return fail("Slip gaji karyawan ini tidak ditemukan", 400);
    }

    const { data: changed, error } = await supabaseAdmin.rpc("save_employee_bank_account", {
      p_user_id: target.id,
      p_bank_name: parsed.account.bank_name,
      p_account_number: parsed.account.account_number,
      p_account_holder: parsed.account.account_holder,
      p_actor_id: user.id,
      p_actor_name: user.name,
    });

    if (error) {
      // Hanya kode error: detail Postgres bisa memuat nomor rekening.
      console.error("[bank-accounts PUT] save error code:", error.code);
      return fail("Gagal menyimpan rekening", 500);
    }

    return NextResponse.json({ success: true, changed: changed === true, data: parsed.account });
  } catch {
    console.error("[bank-accounts PUT] exception");
    return fail("Gagal menyimpan rekening", 500);
  }
}

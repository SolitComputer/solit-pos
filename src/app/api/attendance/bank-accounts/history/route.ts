import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { canManageBankAccounts, isUuid, type BankAccountHistoryRow } from "@/lib/bankAccounts";

export const dynamic = "force-dynamic";

const fail = (message: string, status: number) =>
  NextResponse.json({ success: false, message }, { status });

// Riwayat perubahan rekening satu karyawan, terbaru di atas.
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Unauthorized", 401);
  if (!canManageBankAccounts(user.role)) return fail("Akses ditolak", 403);

  const userId = new URL(request.url).searchParams.get("user_id");
  if (!isUuid(userId)) return fail("user_id tidak valid", 400);

  try {
    const { data: rows, error } = await supabaseAdmin
      .from("employee_bank_account_history")
      .select(
        "id, old_bank_name, old_account_number, old_account_holder, new_bank_name, new_account_number, new_account_holder, changed_by_name, changed_at"
      )
      .eq("user_id", userId)
      .order("changed_at", { ascending: false });

    if (error) {
      console.error("[bank-accounts/history GET] db error code:", error.code);
      return fail("Gagal memuat riwayat", 500);
    }

    const data: BankAccountHistoryRow[] = (rows ?? []).map((r) => ({
      id: r.id,
      changed_at: r.changed_at,
      changed_by_name: r.changed_by_name,
      old: r.old_account_number
        ? {
            bank_name: r.old_bank_name ?? "",
            account_number: r.old_account_number,
            account_holder: r.old_account_holder ?? "",
          }
        : null,
      new: {
        bank_name: r.new_bank_name,
        account_number: r.new_account_number,
        account_holder: r.new_account_holder,
      },
    }));

    return NextResponse.json({ success: true, data });
  } catch {
    console.error("[bank-accounts/history GET] exception");
    return fail("Gagal memuat riwayat", 500);
  }
}

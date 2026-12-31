// Data Rekening karyawan — tipe, hak akses, dan validasi (dipakai API & UI).
// PENTING: jangan pernah menulis nomor rekening ke console/log.

/** Sama dengan role yang bisa membuka tab Slip Gaji admin (dicek dari role utama). */
export const BANK_ACCOUNT_ROLES: readonly string[] = ["ADMIN", "ASISTEN_CEO", "PROGRAMMER"];
/** Tombol "Perbarui rekening" di slip final. */
export const BANK_SNAPSHOT_REFRESH_ROLES: readonly string[] = ["ADMIN"];

export type BankAccount = {
  bank_name: string;
  account_number: string;
  account_holder: string;
};

export type EmployeeBankRow = {
  user_id: string;
  name: string;
  role: string;
  account: BankAccount | null;
};

/** snapshot = salinan saat final (null untuk DRAFT), current = rekening terbaru. */
export type SlipBank = {
  snapshot: BankAccount | null;
  current: BankAccount | null;
};

export type BankAccountHistoryRow = {
  id: string;
  changed_at: string;
  changed_by_name: string | null;
  old: BankAccount | null;
  new: BankAccount;
};

export function canManageBankAccounts(role?: string | null): boolean {
  return !!role && BANK_ACCOUNT_ROLES.includes(role);
}

export function canRefreshBankSnapshot(role?: string | null): boolean {
  return !!role && BANK_SNAPSHOT_REFRESH_ROLES.includes(role);
}

export function isSameBankAccount(a: BankAccount | null, b: BankAccount | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.bank_name === b.bank_name &&
    a.account_number === b.account_number &&
    a.account_holder === b.account_holder
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

type BankAccountInput = { [K in keyof BankAccount]?: unknown };

const cleanText = (value: unknown): string =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

export function parseBankAccount(
  input: BankAccountInput
): { ok: true; account: BankAccount } | { ok: false; message: string } {
  const bank_name = cleanText(input.bank_name).toUpperCase();
  const account_holder = cleanText(input.account_holder);
  // Wajib string: tipe number akan menghilangkan angka 0 di depan.
  const account_number =
    typeof input.account_number === "string" ? input.account_number.trim() : "";

  if (!bank_name) return { ok: false, message: "Nama bank wajib diisi" };
  if (!account_number) return { ok: false, message: "Nomor rekening wajib diisi" };
  if (!/^[0-9]+$/.test(account_number))
    return { ok: false, message: "Nomor rekening hanya boleh berisi angka" };
  if (!account_holder) return { ok: false, message: "Atas nama wajib diisi" };
  if (bank_name.length > 50) return { ok: false, message: "Nama bank maksimal 50 karakter" };
  if (account_number.length > 30)
    return { ok: false, message: "Nomor rekening maksimal 30 angka" };
  if (account_holder.length > 100)
    return { ok: false, message: "Atas nama maksimal 100 karakter" };

  return { ok: true, account: { bank_name, account_number, account_holder } };
}

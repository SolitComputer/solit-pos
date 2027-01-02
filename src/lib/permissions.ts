export type UserRole =
  | "ADMIN"
  | "KEPALA_SALES"
  | "CREW_SALES"
  | "ACCOUNTING"
  | "PURCHASING"
  | "PENGELOLA_BARANG"
  | "KEPALA_ADMIN_BARANG"
  | "ADMIN_BARANG"
  | "PKL_ADMIN_BARANG"
  | "TEKNISI"
  | "KEPALA_TEKNISI"
  | "PENGANTARAN"
  | "MARKETING"
  | "KEBERSIHAN"
  | "KEPALA_MARKETING"
  | "PROGRAMMER"
  | "SOTECH"
  | "ASISTEN_CEO"
  | "PENYEDIA_BARANG"
  | "KEPALA_PENYEDIA_BARANG"
  | "KONTEN"
  | "KEPALA_ONPOINT"
  | "ONPOINT"
  | "KEPALA_SOTECH"
  | "PKL"
  | "PKL_MARKETING"
  | "PKL_SALES"
  | "PKL_ZENITH"
  | "KEPALA_ZENITH"
  | "PKL_PENYEDIA_BARANG"
  | "PKL_SOTECH"
  | "PKL_ONPOINT"
  | "PKL_TEKNISI"
  | "PKL_KONTEN"
  | "PKL_PENGANTARAN"
  | "PKL_CUSTOMER_SERVICE"
  | "PKL_PENGELOLA_BARANG"
  | "PKL_ACCOUNTING"
  | "KEPALA_PENGELOLA_BARANG"
  | "KEPALA_CC"
  | "CUSTOMER_SERVICE"
  | "SOLIT_JOGJA";


export const ROLE_DEFAULT_REDIRECT: Record<UserRole, string> = {
  ADMIN: "/dashboard",
  PROGRAMMER: "/dashboard",
  ASISTEN_CEO: "/dashboard",
  KEPALA_SALES: "/dashboard",
  CREW_SALES: "/dashboard",
  ACCOUNTING: "/dashboard",
  PURCHASING: "/dashboard/cashflow",
  PENGELOLA_BARANG: "/dashboard/data-barang",
  KEPALA_PENGELOLA_BARANG: "/dashboard/data-barang",
  KEPALA_ADMIN_BARANG: "/dashboard/data-barang",
  ADMIN_BARANG: "/dashboard/data-barang",
  PKL_ADMIN_BARANG: "/dashboard/data-barang",
  TEKNISI: "/dashboard/service/antrian",
  KEPALA_TEKNISI: "/dashboard/service/antrian",
  PENGANTARAN: "/dashboard/preparation/pengantaran",
  PKL_CUSTOMER_SERVICE: "/dashboard/service/antrian",
  PKL_PENGELOLA_BARANG: "/dashboard/data-barang",
  MARKETING: "/dashboard/marketing",
  KEBERSIHAN: "/dashboard",
  KEPALA_MARKETING: "/dashboard/marketing",
  SOTECH: "/dashboard",
  PENYEDIA_BARANG: "/dashboard/preparation/antrian",
  KEPALA_PENYEDIA_BARANG: "/dashboard/preparation/antrian",
  KONTEN: "/dashboard",
  KEPALA_ONPOINT: "/dashboard",
  ONPOINT: "/dashboard",
  KEPALA_SOTECH: "/dashboard",
  PKL: "/dashboard/laptops/ready",
  PKL_MARKETING: "/dashboard/marketing",
  PKL_SALES: "/dashboard/laptops/ready",
  PKL_PENYEDIA_BARANG: "/dashboard/laptops/ready",
  PKL_SOTECH: "/dashboard/laptops/ready",
  PKL_ONPOINT: "/dashboard/laptops/ready",
  PKL_TEKNISI: "/dashboard/service/antrian",
  PKL_KONTEN: "/dashboard/laptops/ready",
  PKL_PENGANTARAN: "/dashboard/preparation/pengantaran",
  CUSTOMER_SERVICE: "/dashboard/service/antrian",
  KEPALA_ZENITH: "/dashboard",
  PKL_ZENITH: "/dashboard/laptops/ready", // sama kayak PKL_SALES
  PKL_ACCOUNTING: "/dashboard/akutansi",  // landing langsung ke halaman kerja mereka
  KEPALA_CC: "/dashboard",
  SOLIT_JOGJA: "/dashboard",
};
// ─── Base Role Groups ─────────────────────────────────────────────────────────
const FULL_ACCESS: UserRole[] = ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"];

const ALL_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_TEKNISI", "KEPALA_CC",
  "CREW_SALES", "SOTECH", "ACCOUNTING", "PURCHASING",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG",
  "TEKNISI", "PENGANTARAN", "MARKETING", "KEBERSIHAN",
  "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KEPALA_PENGELOLA_BARANG", "KONTEN",
  "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH",
  "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
  "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
  "PKL_PENGANTARAN", "PKL_CUSTOMER_SERVICE",
  "PKL_PENGELOLA_BARANG", "PKL_ACCOUNTING",
  "CUSTOMER_SERVICE",
  "SOLIT_JOGJA",
];
export const ALL_STATIC_ROLES: string[] = [...ALL_ROLES];

// ─── Drive (penyimpanan file per-karyawan) ──────────────────────────────────
// Karyawan saja = semua role NON-PKL. PKL sengaja TIDAK dapat Drive.
export const DRIVE_ACCESS_ROLES: UserRole[] = ALL_ROLES.filter((r) => !isPKLRole(r));
// Admin Drive (lihat & kelola SEMUA drive + bypass PIN) = FULL_ACCESS.
export const DRIVE_ADMIN_ROLES: UserRole[] = [...FULL_ACCESS];
// Yang boleh set kuota (maks GB) milik user lain.
export const DRIVE_QUOTA_MANAGE_ROLES: UserRole[] = [...FULL_ACCESS];

const SALES_ACCESS: UserRole[] = [
  "KEPALA_SALES", "CREW_SALES", "SOTECH", "PENGANTARAN", "ONPOINT",
  "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH", "KEPALA_ZENITH",
];

const TRANSACTION_VIEW: UserRole[] = [
  "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN",
  "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI",
  "KEPALA_PENGELOLA_BARANG",
];

// ─── Management Seller / PIC Follow-up ────────────────────────────────────────

/** Boleh membuka halaman Management Seller */
export const SELLER_FOLLOWUP_VIEW_ROLES: UserRole[] = [
  ...FULL_ACCESS, "KEPALA_MARKETING", "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "MARKETING",
];

/** Melihat SEMUA data lintas PIC (tidak difilter ownership) */
export const SELLER_FOLLOWUP_SUPERVISOR_ROLES: UserRole[] = [
  ...FULL_ACCESS, "KEPALA_MARKETING", "KEPALA_SALES", "KEPALA_ZENITH", "MARKETING",
];
/** Role yang boleh follow-up, DIPISAH PER KATEGORI (keputusan 2026-10-30 rev).
 *  - USER     → Crew Sales
 *  - PEDAGANG → Kepala Marketing
 *  Masih dicek whitelist (per kategori) + ownership di layer berikutnya.
 *  Ini SATU-SATUNYA sumber "role mana boleh kategori apa" — ubah di sini saja. */
export const SELLER_ACTOR_ROLES_BY_TYPE: Record<"USER" | "PEDAGANG", UserRole[]> = {
  USER: ["CREW_SALES"],
  PEDAGANG: ["KEPALA_MARKETING"],
};

/** Gabungan semua role yang boleh FU (kategori mana pun). Dipakai untuk gate
 *  KASAR di level route/permission (PERMS.FOLLOWUP_SELLER) — "boleh sentuh fitur
 *  FU sama sekali atau tidak". Cek HALUS per kategori pakai helper di bawah. */
export const SELLER_FOLLOWUP_ACTOR_ROLES: UserRole[] = Array.from(
  new Set<UserRole>([
    ...SELLER_ACTOR_ROLES_BY_TYPE.USER,
    ...SELLER_ACTOR_ROLES_BY_TYPE.PEDAGANG,
  ])
);

/** Helper: apakah salah satu role user boleh FU kategori tertentu? */
export function canActorFollowupType(
  userRoles: string[],
  sellerType: "USER" | "PEDAGANG"
): boolean {
  const allowed = SELLER_ACTOR_ROLES_BY_TYPE[sellerType] as string[];
  return userRoles.some((r) => allowed.includes(r));
}

/** Archive / reactivate / assign ulang PIC */
export const SELLER_FOLLOWUP_MANAGE_ROLES: UserRole[] = [...FULL_ACCESS];

/** Hapus permanen data follow-up — HANYA Admin & Kepala Marketing (lebih ketat dari MANAGE) */
export const SELLER_FOLLOWUP_DELETE_ROLES: UserRole[] = ["ADMIN", "KEPALA_MARKETING"];

// ─── Marketing Navbar ─────────────────────────────────────────────────────────
// Role yang pakai navbar persisten (bukan sidebar) di semua halaman dashboard.
export const MARKETING_NAVBAR_ROLES: UserRole[] = [
  "MARKETING",
  "KEPALA_MARKETING",
  "PKL_MARKETING",
];

// ─── Mitra & Reseller ────────────────────────────────────────────────────────
/** Boleh membuka halaman Mitra & Reseller */
export const PARTNER_VIEW_ROLES: UserRole[] = [
  ...FULL_ACCESS, "KEPALA_MARKETING", "KEPALA_SALES",
];

/** Approve/Reject pendaftaran mitra & reseller */
export const PARTNER_MANAGE_ROLES: UserRole[] = [...FULL_ACCESS, "KEPALA_MARKETING"];

/** Hanya Admin & Programmer yang boleh ubah checklist akses PIC */
export const SELLER_PIC_MANAGE_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER"];

/** Role yang muncul sebagai kandidat di dropdown checklist PIC.
 *  Keputusan 2026-10-30 rev: gabungan semua actor — Crew Sales (untuk USER) +
 *  Kepala Marketing (untuk PEDAGANG). Kategori chip mana yang muncul per orang
 *  ditentukan di UI sesuai role-nya (lihat SELLER_ACTOR_ROLES_BY_TYPE). */
export const SELLER_PIC_CANDIDATE_ROLES: UserRole[] = Array.from(
  new Set<UserRole>([...SELLER_FOLLOWUP_ACTOR_ROLES])
);

// ── Follow-up: Delegasi ambil-alih PIC (per-AKUN) ───────────────────────────
// Dipakai saat seorang PIC sudah tidak follow-up lagi (resign/pindah tugas/dll)
// tapi row lama-nya mau dilanjutkan akun lain, TANPA mengganti pic_user_id di
// database dan TANPA ngasih akses "lihat semua". Akun penerima jadi "pemilik
// tambahan" HANYA untuk row yang PIC-nya ada di key berikut.
// Key = user id PIC LAMA, Value = array user id penerima pelimpahan.
// Keputusan 2026-11-18: Nur Alim (KEPALA_MARKETING, sudah tidak follow-up)
// dilimpahkan ke Nova, Fauzia, Novita. Tambah/hapus pelimpahan lain di sini.
export const SELLER_FOLLOWUP_DELEGATE_FROM: Record<string, string[]> = {
  "c35db5bc-8f7e-4e96-9015-dc84092bac19": [ // Nur Alim
    "d1364203-90b2-49d4-8fd2-54feee4f7b46", // Fauzia Nurul Rahma
    "2c570a8b-9c98-46f5-ad86-b0b0953a2afc", // Novita Glory Sendouw
    "680c7e1c-512b-4223-85f2-df38dcdd7a97", // Nova Rovatul Walidah
  ],
  "26f13a77-9179-4ac7-97ec-e1dfa1af4096": [ // Amaliah (PENYEDIA_BARANG, sudah tidak follow-up)
    "d1364203-90b2-49d4-8fd2-54feee4f7b46", // Fauzia Nurul Rahma
  ],
};

/** True kalau row dengan pic_user_id = oldPicUserId sudah dilimpahkan ke userId. */
export function isSellerFollowupDelegate(
  oldPicUserId: string | null | undefined,
  userId: string | null | undefined
): boolean {
  if (!oldPicUserId || !userId) return false;
  return (SELLER_FOLLOWUP_DELEGATE_FROM[oldPicUserId] ?? []).includes(userId);
}

/** Daftar user id PIC LAMA yang row-nya dilimpahkan ke userId ini. */
export function getSellerFollowupDelegatedFromIds(
  userId: string | null | undefined
): string[] {
  if (!userId) return [];
  return Object.entries(SELLER_FOLLOWUP_DELEGATE_FROM)
    .filter(([, recipients]) => recipients.includes(userId))
    .map(([oldPicId]) => oldPicId);
}

/** Role yang bisa akses halaman "Semua Unit" (global inventory view lintas laptop) */
export const ALL_UNITS_ROLES: UserRole[] = [
  ...FULL_ACCESS, "ACCOUNTING", "KEPALA_PENGELOLA_BARANG", "KEPALA_TEKNISI", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
];
// ─── Akuntansi ────────────────────────────────────────────────────────────────
// PKL_ACCOUNTING sengaja HANYA ditambah di sini (view Akutansi), TIDAK di
// CASHFLOW_ROLES dan TIDAK di-mapping ke ACCOUNTING lewat PKL_PARENT_ROLE —
// supaya dia gak ikut ke-expand dapat akses Cashflow.
export const AKUNTANSI_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ACCOUNTING", "PKL_ACCOUNTING"];
/** Yang boleh konfirmasi / edit / hapus jurnal — PKL_ACCOUNTING sengaja TIDAK
 *  dimasukkan, dia cuma boleh lihat, bukan konfirmasi/edit/hapus jurnal. */
export const AKUNTANSI_MANAGE_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ACCOUNTING"];

// ─── Pengajuan Dana ───────────────────────────────────────────────────────────
// View: Admin/Programmer/Asisten CEO + Accounting + Purchasing + semua Kepala Divisi.
// Create: Kepala Divisi + Purchasing.
// Approve/Execute: dikontrol per USER ID di API, bukan per role.
const KEPALA_DIVISI_ROLES: UserRole[] = [
  "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_TEKNISI",
  "KEPALA_ONPOINT", "KEPALA_PENYEDIA_BARANG", "KEPALA_SOTECH", "KEPALA_PENGELOLA_BARANG", "KEPALA_CC",
];
export const FUND_REQUEST_VIEW_ROLES: UserRole[] = [
  ...FULL_ACCESS, "ACCOUNTING", "PURCHASING", ...KEPALA_DIVISI_ROLES,
  "KEPALA_ADMIN_BARANG", // hanya lihat pengajuan miliknya sendiri (bukan FULL_VIEW → auto difilter requester_id di API)
];
export const FUND_REQUEST_CREATE_ROLES: UserRole[] = [...FULL_ACCESS, "PURCHASING", ...KEPALA_DIVISI_ROLES, "KEPALA_ADMIN_BARANG"];

// Akses Eksekusi Pengajuan Dana — kontrol per-AKUN (checkbox), bukan per-role.
// CANDIDATE = akun yang MUNCUL di panel; MANAGE = yang boleh ATUR panel.
export const FUND_EXECUTE_CANDIDATE_ROLES: UserRole[] = ["ADMIN", "PURCHASING"];
export const FUND_EXECUTE_ACCESS_MANAGE_ROLES: UserRole[] = ["ADMIN", "PURCHASING"];

// ─── Data Aset Tetap (Fixed Assets) ───────────────────────────────────────────
// // Input manual murni (nama aset + nominal), tidak terhubung ke modul akutansi/inventaris lain.
// Hapus "PROGRAMMER" di bawah kalau mau strict cuma Admin + Accounting.
export const FIXED_ASSET_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ASISTEN_CEO", "ACCOUNTING"];

// ─── Aset Matot (Dead Assets) — sub-bagian dari Aset Tetap ────────────────────
export const MINUS_REVIEW_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO", "KEPALA_TEKNISI", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
];

// ── Team QC (Isi Kriteria Unit Baru) ─────────────────────────────────────────
// Role yang masuk tim QC → isi semua field unit yang baru di-SN sampai lengkap.
// Ketika semua field terisi (NULL = kosong, 0 = terisi), unit otomatis naik
// ke qc_status = QC_DONE + status = SIAP_JUAL. Dipakai di:
//   - /api/laptops/qc        (list + submit kriteria)
//   - /api/laptops/qc/mark-minus (tandai minus → lempar ke Pengelola Barang)
//   - /dashboard/data-barang → tab "Team QC"
//   - /api/units/[id]        (auto cek kelengkapan setiap edit unit)
export const TEAM_QC_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG",
];

// ── Pengelola Barang — keputusan untuk unit MINUS dari Team QC ───────────────
// Role yang berhak memutuskan: PERBAIKI (ke antrian sparepart) / MSJ / ASET_MATOT.
// Dipakai di:
//   - /api/laptops/qc/from-qc          (list unit FROM_QC)
//   - /api/laptops/pengelola/decision  (post keputusan 3 opsi)
//   - /api/laptops/sparepart-queue/*   (CRUD antrian sparepart)
//   - /dashboard/laptops/minus         (tab "Dari QC" + "Antrian Sparepart")
export const PENGELOLA_DECISION_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "PENGELOLA_BARANG", "KEPALA_PENGELOLA_BARANG",
  "KEPALA_ADMIN_BARANG", // kepala admin barang juga boleh (overlap tim)
];

// ── Loan Approver Management (Kepala Admin Barang atur siapa boleh ACC pinjam) ─
// Role yang boleh mengatur WHITELIST approver di /dashboard/item-loans/approvers.
// Approver sendiri (siapa yang boleh klik Approve/Reject pinjaman) diatur per-USER
// di tabel loan_approvers, BUKAN per-role. Ini constant hanya gating halaman admin.
export const LOAN_APPROVER_MANAGE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "KEPALA_ADMIN_BARANG",
];

// ── Laptop Card Merge (Deduplikasi Manual) ────────────────────────────
// Role yang boleh merge 2 laptop cards yang datanya SAMA PERSIS jadi 1.
// Aksi ini mempengaruhi SEMUA units dari laptop source (ikut pindah ke target),
// jadi dibatasi role yang paham struktur inventaris.
export const LAPTOP_MERGE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "KEPALA_ADMIN_BARANG", "PENGELOLA_BARANG", "KEPALA_PENGELOLA_BARANG",
];
export const DEAD_ASSET_ROLES: UserRole[] = [
  ...FIXED_ASSET_ROLES, "KEPALA_TEKNISI", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
];
export const OFFICIAL_PRICE_EDIT_ROLES: UserRole[] = ["ADMIN"];

// Role yang boleh menyetujui/menolak (ACC) pengajuan peminjaman kendaraan.
// KHUSUS Kepala Sales — Admin TIDAK lagi punya hak ACC (keputusan bisnis
// 2026-10-27). Tambah/Edit/Hapus data kendaraan tetap ADMIN-only (diatur
// terpisah di VEHICLE_ADMIN_ROLES pada src/lib/vehicles.ts).
export const VEHICLE_APPROVAL_ROLES: UserRole[] = ["KEPALA_SALES"];

export function humanizeRoleKey(role: string): string {
  return role
    .split("_")
    .map((w) => (w.length ? w[0] + w.slice(1).toLowerCase() : w))
    .join(" ");
}
export function getLegacyPageAccess(role: string, pageRoute: string): boolean {
  const matchedRoute = Object.keys(ROUTE_PERMISSIONS)
    .filter((r) => pageRoute === r || pageRoute.startsWith(r + "/"))
    .sort((a, b) => b.length - a.length)[0];

  if (!matchedRoute) return true;
  return (ROUTE_PERMISSIONS[matchedRoute] as string[]).includes(role);
}

// ─── Pengambilan Barang (Item Outflow) ────────────────────────────────────
export const ITEM_OUTFLOW_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO", "ACCOUNTING",
  "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
  "KEPALA_ZENITH",
];

// ─── Preparation Roles ────────────────────────────────────────────────────────
const PKL_PREP_ROLES: UserRole[] = [
  "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
  "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
  "PKL_PENGANTARAN",
];

const PREPARATION_SALES_ROLES: UserRole[] = [
  "KEPALA_SALES", "CREW_SALES", "SOTECH", "KEPALA_SOTECH",
  "KEPALA_ONPOINT", "ONPOINT", "KEPALA_ZENITH",
  "KEPALA_MARKETING",
  "PKL_SALES", "PKL_ZENITH",
];

const PREPARATION_PENYEDIA_ROLES: UserRole[] = [
  "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG",
  "PKL_PENYEDIA_BARANG",
  "SOLIT_JOGJA", // akses Penyiapan Barang (Penyedia) — propagate ke DONE/VIEW/ANTRIAN
];

const PREPARATION_PENYEDIA_EXTRA_ROLES: UserRole[] = [
  // KEPALA_ZENITH, KEPALA_SOTECH, KEPALA_ONPOINT sengaja TIDAK dimasukkan
  // lagi di sini, supaya mereka tidak dapat akses "Selesai Disiapkan" (terima & cek unit).
  // Terima/cek unit hanya untuk PREPARATION_PENYEDIA_ROLES (Penyedia Barang, Kepala
  // Penyedia Barang, PKL Penyedia Barang) + KEPALA_SALES sebagai supervisor
  // (keputusan 2026-11-27 — Kepala Sales butuh akses penuh edit/hapus/add/toggle
  // unit di Penyiapan untuk supervisi tim sales).
  "KEPALA_SALES", "CREW_SALES", "KEPALA_MARKETING", "KONTEN", "PKL_SALES", "PKL_ZENITH",
];
export const PREPARATION_CREATE_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...FULL_ACCESS, ...PREPARATION_SALES_ROLES, ...PKL_PREP_ROLES,
]));


export const PREPARATION_DONE_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...FULL_ACCESS,
  ...PREPARATION_PENYEDIA_ROLES,
  ...PREPARATION_PENYEDIA_EXTRA_ROLES, // tambahan: role yg memang muncul di menu "Selesai Disiapkan"
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", // + akses Antrian Masuk & Selesai Disiapkan (otomatis propagate ke ANTRIAN_VIEW)
]));

export const PREPARATION_DISPATCH_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...FULL_ACCESS, ...PREPARATION_SALES_ROLES, ...PKL_PREP_ROLES,
]));

// ─── Pengantaran Langsung (skip Penyedia Barang) ──────────────────────────────
// Sengaja dipisah dari PREPARATION_DISPATCH_ROLES walau isinya sama persis
// sekarang — kalau nanti mau dibedakan (mis. PKL gak boleh bikin langsung),
// tinggal ubah konstanta ini tanpa nyentuh alur dispatch normal.
export const PREPARATION_DIRECT_DELIVERY_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...FULL_ACCESS, ...PREPARATION_SALES_ROLES, ...PKL_PREP_ROLES,
]));

export const PREPARATION_CANCEL_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "KEPALA_SALES", "KEPALA_ZENITH",];
export const PREPARATION_FORCE_COMPLETE_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_SOTECH", "KEPALA_ONPOINT",];

export const PREPARATION_DELIVERY_ROLES: UserRole[] = [
  ...FULL_ACCESS, "PENGANTARAN", "PKL_PENGANTARAN", ...PREPARATION_PENYEDIA_ROLES,
  "KEPALA_SALES", "KEPALA_SOTECH", "KEPALA_ZENITH", "KEPALA_ONPOINT",
];

export const PREPARATION_ANTRIAN_VIEW_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...PREPARATION_DONE_ROLES,
  "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "KEPALA_MARKETING", "KEPALA_SOTECH", "SOTECH",
  "ONPOINT", "KEPALA_ONPOINT", "KONTEN", "PKL_SALES", "PKL_ZENITH",
  "PENGANTARAN", "PKL_PENGANTARAN",
]));

export const PROVIDER_PERFORMANCE_ROLES: UserRole[] = [
  "KEPALA_PENYEDIA_BARANG", "PENYEDIA_BARANG", "PKL_PENYEDIA_BARANG",
];

export const PROVIDER_PERFORMANCE_VIEW_ROLES: UserRole[] = [...PREPARATION_ANTRIAN_VIEW_ROLES];
export const PREPARATION_VIEW_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...FULL_ACCESS,
  "ACCOUNTING",
  ...PREPARATION_SALES_ROLES,
  ...PREPARATION_PENYEDIA_ROLES,
  ...PREPARATION_PENYEDIA_EXTRA_ROLES,
  ...PKL_PREP_ROLES,
  "KEPALA_ONPOINT", "PENGANTARAN",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", // + bisa buka "Semua Penyiapan" (Dashboard Penyiapan) & /api/preparation
]));

export const PREPARATION_DELIVERY_PERSON_ROLES: UserRole[] = ["PENGANTARAN", "PKL_PENGANTARAN"];

export const DELIVERY_LEADERBOARD_VIEW_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...FULL_ACCESS,
  ...PREPARATION_SALES_ROLES,
  "PENGANTARAN", "PKL_PENGANTARAN"
]));

// ─── Voice / HT Roles ────────────────────────────────────────────────────────
export const DELIVERY_VOICE_ROLES: UserRole[] = [
  ...FULL_ACCESS, ...SALES_ACCESS,
  "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG",
  "PKL_PENYEDIA_BARANG",
];

export const DELIVERY_VOICE_TARGET_ROLES: UserRole[] = [
  ...FULL_ACCESS, "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES",
  "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG",
  "PKL_PENYEDIA_BARANG",
];

// ─── Service Roles ────────────────────────────────────────────────────────────
export const SERVICE_VIEW_ROLES: UserRole[] = [
  ...FULL_ACCESS, "ACCOUNTING", "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI", "CUSTOMER_SERVICE",
];
export const SERVICE_CREATE_ROLES: UserRole[] = [
  ...FULL_ACCESS, "KEPALA_TEKNISI", "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE", "TEKNISI", "PKL_TEKNISI",
];
//  CHANGED (2026-11-15) — KEPALA_TEKNISI DIKEMBALIKAN ke sini. Dia tetap boleh
//  Mulai/Done/Gagal/update_catatan/kembali_antrian seperti teknisi biasa di
//  halaman Antrian Servis. Pembatasan "read-only di Data Services" sekarang
//  di-enforce di UI level lewat `isReadOnlyViewer` di done/page.tsx (bukan
//  di backend). Ini sejalan dengan maksud awal: cuma /service/done yang
//  read-only, bukan semua lifecycle teknisi.
export const SERVICE_TEKNISI_ROLES: UserRole[] = [
  ...FULL_ACCESS, "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI",
];
// ── Data Services (halaman /dashboard/service/done) ──────────────────────────
// SENGAJA dipisah dari SERVICE_VIEW_ROLES: halaman "done" (Data Services) lebih
// ketat — hanya CS, PKL CS, Admin (full access) & Kepala Teknisi. Halaman
// service lain (antrian/history/statistik) tetap pakai SERVICE_VIEW_ROLES.
// Hanya dipakai di ROUTE_PERMISSIONS["/dashboard/service/done"] — /api/service
// TIDAK dibatasi ini karena dipakai bareng halaman Antrian.
export const SERVICE_DONE_VIEW_ROLES: UserRole[] = [
  ...FULL_ACCESS, "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE", "KEPALA_TEKNISI",
];
// ── Penanda "Bermasalah" di Data Services ────────────────────────────────────
// Siapa yang boleh MEMBERI / MENGHAPUS penanda. Badge penanda tetap TERLIHAT
// oleh semua yang bisa buka halaman — ini cuma gate untuk tombol tandai/hapus.
// Keputusan: Admin (full access), Customer Service & PKL Customer Service.
export const SERVICE_WARNING_ROLES: UserRole[] = [
  ...FULL_ACCESS, "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE",
];
export const CASHFLOW_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ACCOUNTING", "PURCHASING", "SOLIT_JOGJA"];

// CS & PKL_CS SAMA-SAMA accessory-only sales:
// - Di Payment/Transaksi: search SN pakai endpoint accessory-units (bukan laptop),
//   soalnya mereka cuma jual aksesoris.
// - Transaction create: ditolak kalau ada laptop_unit di keranjang (aksesoris only).
// PKL_CS sebelumnya KETINGGALAN di sini → di Payment, dia fallback ke
// /api/units/search-sn yang di-gate ke role sales/preparation → 403 → search SN
// kosong. Sekarang PKL_CS ikut masuk, perilakunya persis sama kayak CS.
export const ACCESSORY_ONLY_SALES_ROLES: UserRole[] = ["CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE"];
export const CASHFLOW_AUDIT_OUT_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ACCOUNTING"];

export const CASHFLOW_AUDIT_ACCESS_MANAGE_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ACCOUNTING"];

// ⬅️ BARU — Role yang boleh buka halaman "Kelola Kategori Cashflow" & CRUD
// kategori custom. Keputusan: Admin + Accounting (accounting paling paham
// mapping ke akun akuntansi). Programmer SENGAJA tidak dimasukkan — kalau
// perlu untuk maintenance, tinggal tambah "PROGRAMMER" di array ini.
export const CASHFLOW_CATEGORY_MANAGE_ROLES: UserRole[] = ["ADMIN", "ACCOUNTING"];

export const CC_REPORT_ROLES: UserRole[] = [
  ...FULL_ACCESS, "ACCOUNTING", "KEPALA_MARKETING", "MARKETING", "KONTEN", "KEPALA_CC",
];
export const CC_REPORT_MANAGE_ROLES: UserRole[] = [
  ...FULL_ACCESS, "ACCOUNTING", "KEPALA_MARKETING",
  // ⬅️ 2026-12-24: KEPALA_CC & KONTEN boleh "Batalkan Konten" di CCReportModal
  "KEPALA_CC", "KONTEN",
];

// ── Hapus Laporan CC (tombol ikon tong sampah) ───────────────────────────────
// Lebih ketat dari MANAGE: HANYA Admin & Kepala CC yang boleh lihat tombol hapus
// DAN menjalankan DELETE. Dipakai di frontend (page.tsx) + backend route.
// Kalau nanti Programmer mau tetap bisa hapus untuk maintenance, tinggal
// tambahkan "PROGRAMMER" ke array ini — satu-satunya sumber.
export const CC_REPORT_DELETE_ROLES: UserRole[] = ["ADMIN", "KEPALA_CC"];

export const LEADS_CHAT_ROLES: UserRole[] = [
  ...FULL_ACCESS, "ACCOUNTING", "KEPALA_MARKETING", "MARKETING", "KONTEN", "KEPALA_CC",
];
export const LEADS_CHAT_MANAGE_ROLES: UserRole[] = [
  ...FULL_ACCESS, "ACCOUNTING", "KEPALA_MARKETING",
];

export const SALES_REPORT_ROLES: UserRole[] = [
  ...FULL_ACCESS,
  "KEPALA_SALES", "CREW_SALES", "SOTECH", "KEPALA_SOTECH",
  "KEPALA_ONPOINT", "ONPOINT", "KEPALA_ZENITH",
  "PKL_SALES",
];
// ── Marketing: boleh input leads channel FB/OLX/Carousel/Mitra/Reseller, dan
// HANYA role-role ini (+ FULL_ACCESS) yang boleh melakukan audit laporan.
export const SALES_REPORT_MARKETING_ROLES: UserRole[] = [
  "KEPALA_MARKETING", "MARKETING", "PKL_MARKETING",
];
export const SALES_REPORT_VIEW_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...SALES_REPORT_ROLES, ...SALES_REPORT_MARKETING_ROLES,
]));
export const SALES_REPORT_AUDIT_ROLES: UserRole[] = [
  ...FULL_ACCESS, ...SALES_REPORT_MARKETING_ROLES,
];
export const SALES_REPORT_DELETE_ROLES: UserRole[] = [...FULL_ACCESS];

// ─── Laporan Sales Online (laporan harian per sales + rekap) ────────────────
// Buat Laporan: per AKUN (bukan per role). Tambah/hapus akun cukup di daftar ini.
export const LAPORAN_SALES_ONLINE_INPUT_USER_IDS: string[] = [
  "26f13a77-9179-4ac7-97ec-e1dfa1af4096",
  "1b59e57c-94cf-4dd1-b5fb-7173ecb03cad",
  "19e0ef12-4f96-48cd-8b8a-d0663725030c",
  "0365d0cd-bfbf-4509-ac52-ec8df6655435",
  "157585d5-af25-4271-80c6-93160b3f8975",
  "d1364203-90b2-49d4-8fd2-54feee4f7b46",
  "a944c3d1-2088-46c7-b292-b1bb24110a5b",
  "5a0619d4-f9d3-423c-b72d-da43bf44bb1f",
];
// Role yang juga boleh Buat Laporan, di luar daftar akun di atas.
export const LAPORAN_SALES_ONLINE_INPUT_ROLES: UserRole[] = ["ADMIN", "KEPALA_SALES"];
export function canInputLaporanSalesOnline(userId?: string | null, roles: string[] = []): boolean {
  return (
    (!!userId && LAPORAN_SALES_ONLINE_INPUT_USER_IDS.includes(userId)) ||
    roles.some((r) => (LAPORAN_SALES_ONLINE_INPUT_ROLES as string[]).includes(r))
  );
}
// Riwayat Laporan & Rekap Sales: full access + Kepala Sales.
export const LAPORAN_SALES_ONLINE_REKAP_ROLES: UserRole[] = [...FULL_ACCESS, "KEPALA_SALES"];

// Role yang boleh SOFT-DELETE & RESTORE Laporan Harian Sales dari halaman Audit
// Marketing (akun mati / data invalid). FULL_ACCESS (Admin/Programmer/Asisten
// CEO) ikut karena punya akses penuh, plus tim marketing (PKL/MARKETING/KEPALA).
export const SALES_REPORT_SOFT_DELETE_ROLES: UserRole[] = [
  ...FULL_ACCESS,
  ...SALES_REPORT_MARKETING_ROLES,
];

// ─── Marketing Awareness (tab baru di Laporan Marketing) ────────────────────
// Tambah platform baru di registry (POST /api/marketing-platforms) dibatasi
// KETAT ke ADMIN, PROGRAMMER, KEPALA_MARKETING sesuai keputusan bisnis.
// Role lain (MARKETING, PKL_MARKETING, ASISTEN_CEO) tetap bisa LIHAT daftar
// platform untuk dropdown, tapi tidak bisa tambah entry baru.
export const MARKETING_PLATFORM_MANAGE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "KEPALA_MARKETING",
];

// ─── Data Analyst (hub analitik lintas divisi, read-only) ───────────────────
// Halaman view-only yang menampilkan funnel/dashboard dari banyak divisi.
// SENGAJA hanya Admin (requirement bisnis 2026-11-28). Kalau nanti Programmer
// / Asisten CEO / kepala divisi perlu akses, cukup tambahkan role-nya ke array
// di bawah — SATU-SATUNYA sumber "siapa boleh lihat Data Analyst" (dipakai di
// ROUTE_PERMISSIONS + Sidebar + API gate /api/data-analyst/*).
export const DATA_ANALYST_VIEW_ROLES: UserRole[] = ["ADMIN"];

// ─── Audit Marketing (Leads Sales per channel WA/FB/OLX/Carousell/Mitra/Reseller) ──
// Sengaja reuse role list yang sama persis dengan SALES_REPORT_* di atas — tim
// yang input & audit di kedua fitur ini orangnya sama, biar tidak dobel-maintain
// 2 daftar role yang isinya identik.
export const AUDIT_LEADS_INPUT_ROLES: UserRole[] = [...SALES_REPORT_ROLES];
export const AUDIT_LEADS_AUDIT_ROLES: UserRole[] = [...SALES_REPORT_MARKETING_ROLES];
export const AUDIT_LEADS_FULL_ACCESS_ROLES: UserRole[] = [...FULL_ACCESS];
export const AUDIT_LEADS_VIEW_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...AUDIT_LEADS_INPUT_ROLES, ...AUDIT_LEADS_AUDIT_ROLES, ...AUDIT_LEADS_FULL_ACCESS_ROLES,
]));
// Dipakai di withAuth(handler, roles) untuk PATCH/DELETE — gerbang KASAR di
// level route (siapa boleh sentuh endpoint sama sekali). Cek halus "pemilik
// hari ini vs sudah diaudit" tetap dilakukan manual di dalam handler (findOwned()).
export const AUDIT_LEADS_EDIT_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...AUDIT_LEADS_INPUT_ROLES, ...AUDIT_LEADS_FULL_ACCESS_ROLES,
]));

export const TODO_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER"];
export const MONITORING_CEO_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER"];

export const AI_CEO_ROLES: UserRole[] = ["ADMIN", "ASISTEN_CEO", "PROGRAMMER"];
export const ROLE_ACCESS_MANAGER_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"];

export const AI_ASSISTANT_ROLES: UserRole[] = [...ALL_ROLES];
export const NOTIFICATION_SETTINGS_ROLES: UserRole[] = [...FULL_ACCESS];

// ─── Pengingat Kontrak Akan Habis (Expiring Contracts) ───────────────────────
// Halaman monitoring karyawan yang kontraknya akan habis dalam H-7.
// SENGAJA hanya Admin (requirement bisnis). Kalau nanti Programmer juga perlu
// lihat, cukup tambahkan "PROGRAMMER" di array ini — satu-satunya sumber.
export const CONTRACT_EXPIRING_VIEW_ROLES: UserRole[] = ["ADMIN"];

// ─── Sistem Pelanggaran ───────────────────────────────────────────────────────
// MANAGE: tambah / tetapkan pelaku / batalkan / PHK. Algoritma: "hanya Admin"
//   — PROGRAMMER ikut utk maintenance (hapus di sini kalau mau strict Admin saja).
// WARNING: menandai teguran sudah dikirim manual di grup WA — dikeluarkan ATASAN
//   (kepala divisi terkait) + full access.
export const VIOLATION_MANAGE_ROLES: UserRole[] = ["ADMIN", "PROGRAMMER"];
export const VIOLATION_WARNING_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...VIOLATION_MANAGE_ROLES, "ASISTEN_CEO", ...KEPALA_DIVISI_ROLES,
]));

export const NOTIF_SOUND_KEYS = ["default", "urgent", "bell", "double_beep", "custom"] as const;

// ─── Jadwal Ronda ─────────────────────────────────────────────────────────────
// Siapa yang boleh SET/EDIT/HAPUS jadwal ronda — disamakan dengan pengatur
// Jadwal Shift: full access + semua kepala divisi. Absen ronda-nya sendiri
// (masuk/pulang) terbuka untuk semua role, sama seperti absen & lembur biasa.
export const RONDA_SCHEDULE_MANAGE_ROLES: UserRole[] = [
  ...FULL_ACCESS, "KEPALA_TEKNISI", "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_CC",
  "KEPALA_ONPOINT", "KEPALA_PENYEDIA_BARANG", "KEPALA_SOTECH",
  "KEPALA_PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
];

// ─── Route Permissions ────────────────────────────────────────────────────────
export const ROUTE_PERMISSIONS: Record<string, UserRole[]> = {
  "/dashboard/laptops/create": [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_TEKNISI"],
  "/dashboard/laptops/edit": [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG"],
  "/dashboard/units": [...ALL_UNITS_ROLES],
  "/api/item-outflows": [...ITEM_OUTFLOW_ROLES],
  // Search SN aksesoris & laptop untuk modal Pengambilan Barang. Dulu TIDAK
  // terdaftar di sini → middleware jatuh ke cabang dynamic-matrix (dyn.matched)
  // dan memblok role non-ADMIN yang tidak ada di matrix (mis. KEPALA_ADMIN_BARANG),
  // padahal mereka ada di ITEM_OUTFLOW_ROLES & tombolnya muncul. Disamakan dengan
  // siapa yang boleh membuat pengambilan.
  "/api/accessory-units": [...ITEM_OUTFLOW_ROLES],
  "/api/units/search-sn-kebutuhan": [...ITEM_OUTFLOW_ROLES],
  // Search SN (laptop + aksesoris) untuk modal Penyiapan Barang (CreateModal
  // di /dashboard/preparation & AddAccessoryModal di /dashboard/preparation/[id]).
  // Dulu TIDAK terdaftar → middleware jatuh ke dynamic-matrix & memblok role
  // non-ADMIN (mis. PENYEDIA_BARANG) walau modalnya muncul untuk mereka →
  // fetch 403 → hasil search kosong ("SN tidak nampil"). Gabungan role yang
  // boleh BUAT penyiapan (CreateModal) + role yang boleh SELESAIKAN/ADD unit
  // (AddAccessoryModal). Pola fix sama persis dgn /api/accessory-units di atas.
  "/api/units/search-sn": Array.from(new Set<UserRole>([
    ...PREPARATION_CREATE_ROLES,
    ...PREPARATION_DONE_ROLES,
  ])),
  // Peminjaman Barang — SEMUA role boleh buka & ajukan pinjam. `ALL_ROLES` tidak
  // bisa di-spread di sini (didefinisikan setelah ROUTE_PERMISSIONS), jadi ditulis
  // literal. Approve/reject tetap digate di handler pakai ITEM_LOAN_APPROVE_ROLES.
  "/dashboard/item-loans": [
    "ADMIN", "KEPALA_SALES", "CREW_SALES", "ACCOUNTING", "PURCHASING",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "TEKNISI", "KEPALA_TEKNISI", "PENGANTARAN", "MARKETING",
    "KEBERSIHAN", "KEPALA_MARKETING", "PROGRAMMER", "SOTECH", "ASISTEN_CEO",
    "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN", "KEPALA_ONPOINT",
    "ONPOINT", "KEPALA_SOTECH", "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH",
    "KEPALA_ZENITH", "PKL_PENYEDIA_BARANG", "PKL_SOTECH", "PKL_ONPOINT",
    "PKL_TEKNISI", "PKL_KONTEN", "PKL_PENGANTARAN", "PKL_CUSTOMER_SERVICE",
    "PKL_PENGELOLA_BARANG", "PKL_ACCOUNTING", "KEPALA_PENGELOLA_BARANG",
    "KEPALA_CC", "CUSTOMER_SERVICE", "SOLIT_JOGJA",
  ],
  "/api/item-loans": [
    "ADMIN", "KEPALA_SALES", "CREW_SALES", "ACCOUNTING", "PURCHASING",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "TEKNISI", "KEPALA_TEKNISI", "PENGANTARAN", "MARKETING",
    "KEBERSIHAN", "KEPALA_MARKETING", "PROGRAMMER", "SOTECH", "ASISTEN_CEO",
    "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN", "KEPALA_ONPOINT",
    "ONPOINT", "KEPALA_SOTECH", "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH",
    "KEPALA_ZENITH", "PKL_PENYEDIA_BARANG", "PKL_SOTECH", "PKL_ONPOINT",
    "PKL_TEKNISI", "PKL_KONTEN", "PKL_PENGANTARAN", "PKL_CUSTOMER_SERVICE",
    "PKL_PENGELOLA_BARANG", "PKL_ACCOUNTING", "KEPALA_PENGELOLA_BARANG",
    "KEPALA_CC", "CUSTOMER_SERVICE", "SOLIT_JOGJA",
  ],
  "/dashboard/laptops": [
    ...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "TEKNISI", "KEPALA_TEKNISI",
    "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH", "ACCOUNTING", "PURCHASING",
    "PENGANTARAN", "MARKETING", "KEBERSIHAN", "KEPALA_MARKETING",
    "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN",
    "KEPALA_SOTECH", "KEPALA_ONPOINT", "ONPOINT", "PKL", "CUSTOMER_SERVICE",
    "PKL_SALES", "PKL_ZENITH",
    "PKL_MARKETING", "PKL_PENYEDIA_BARANG", "PKL_SOTECH", "PKL_ONPOINT",
    "PKL_TEKNISI", "PKL_KONTEN", "PKL_PENGANTARAN",
    "PKL_CUSTOMER_SERVICE", "PKL_PENGELOLA_BARANG",
  ],
  "/dashboard/laptops/ready": [
    ...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH",
    "ACCOUNTING", "PURCHASING", "PENGANTARAN", "MARKETING", "KEBERSIHAN", "KEPALA_MARKETING",
    "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN",
    "KEPALA_ONPOINT", "ONPOINT", "PKL", "KEPALA_SOTECH",
    "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
       "TEKNISI", "KEPALA_TEKNISI", "CUSTOMER_SERVICE",
    "KEPALA_CC", // khusus Barang Siap Jual saja (lihat LAPTOP_READY_VIEW_ROLES)
    "SOLIT_JOGJA",
  ],
  "/dashboard/laptops/minus": [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI"],
  // Minus Siap Jual — ditulis literal (bukan spread) karena
  // LAPTOP_MINUS_SIAP_JUAL_VIEW_ROLES didefinisikan SETELAH ROUTE_PERMISSIONS.
  // HARUS disamakan manual dengan konstanta itu kalau daftar role diubah.
   "/dashboard/laptops/minus-siap-jual": ["ADMIN", "PROGRAMMER", "KEPALA_SALES", "CREW_SALES", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "PKL_SALES", "SOLIT_JOGJA"], "/dashboard/laptops/monitoring": [
    ...FULL_ACCESS, "ACCOUNTING", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_TEKNISI",
  ],
  // Riwayat SO gabungan (lintas semua laptop). Sengaja ditulis literal, BUKAN
  // pakai SO_HISTORY_VIEW_ROLES — constant itu didefinisikan setelah
  // ROUTE_PERMISSIONS di file ini (lihat komentar dekat SO_ROLES di bawah).
   "/dashboard/laptops/so-history": ["ADMIN", "PROGRAMMER", "KEPALA_PENGELOLA_BARANG", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG"],

    "/dashboard/data-barang": ["ADMIN", "PROGRAMMER", "ACCOUNTING", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_SOTECH", "KEPALA_SALES", "KEPALA_ONPOINT", "KEPALA_ZENITH", "PKL_PENGELOLA_BARANG", "KEPALA_MARKETING", "MARKETING", "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG"],
  "/dashboard/audit-barang-keluar": [...ITEM_OUTFLOW_ROLES],

  "/dashboard/warranty": [
    ...FULL_ACCESS, "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI",
    "KEPALA_SALES", "CREW_SALES", "SOTECH", "ACCOUNTING",
    "PENGANTARAN", "KEPALA_MARKETING", "KEPALA_ZENITH",
        "KEPALA_ONPOINT", "KEPALA_SOTECH",
    "PKL_SALES", "PKL_ZENITH",
    "SOLIT_JOGJA",
  ],

  "/dashboard/transactions": [
    ...FULL_ACCESS, "KEPALA_SALES", "CREW_SALES", "SOTECH", "ACCOUNTING",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "PENGANTARAN", "KEBERSIHAN", "KEPALA_MARKETING",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH", "KEPALA_ZENITH",
     ...TRANSACTION_VIEW,
    "PKL_SALES", "PKL_ZENITH", "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE",
    "SOLIT_JOGJA",
  ],
  // ✅ FIX: dulu "/dashboard/pending-orders" TIDAK terdaftar di sini, jadi
  // getEffectivePermissions() tidak pernah memasukkannya ke permission efektif
  // user → menu "Riwayat Pending" ikut tersaring hilang untuk role yang
  // mengandalkan daftar permission (mis. PENGELOLA_BARANG). Role di bawah ini
  // disamakan dengan whitelist withAuth di /api/transaction/pending/route.ts.
  "/dashboard/pending-orders": [
    "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
    "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "ACCOUNTING",
    "PENGANTARAN", "KEPALA_SOTECH", "SOTECH", "KEPALA_ONPOINT", "ONPOINT",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",  "SOLIT_JOGJA",
  ],
  "/api/transaction/pending": [
    "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
    "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "ACCOUNTING",
    "PENGANTARAN", "KEPALA_SOTECH", "SOTECH", "KEPALA_ONPOINT", "ONPOINT",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "SOLIT_JOGJA",
  ],
  "/dashboard": [...ALL_ROLES],
  "/dashboard/reports": [...FULL_ACCESS, "ACCOUNTING", "PURCHASING"],
  "/dashboard/users": ALL_ROLES.filter(r => !r.startsWith("PKL")),
  "/dashboard/attendance": [...ALL_ROLES],
  "/dashboard/daftar-hadir": [...ALL_ROLES],
  "/dashboard/attendance/overtime": [...ALL_ROLES],
  "/api/attendance/today": [...ALL_ROLES],

  "/dashboard/service": [...SERVICE_VIEW_ROLES],
  "/dashboard/service/antrian": [...SERVICE_VIEW_ROLES],
  "/dashboard/service/done": [...SERVICE_DONE_VIEW_ROLES],
  "/dashboard/service/history": [...SERVICE_VIEW_ROLES],
  "/dashboard/service/statistik": [...SERVICE_VIEW_ROLES],

  "/payment": [
    ...FULL_ACCESS, "KEPALA_SALES", "CREW_SALES", "SOTECH",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH", "PKL",
    "PKL_SALES", "PKL_ZENITH", "KEPALA_ZENITH", "CUSTOMER_SERVICE", "SOLIT_JOGJA",
  ],

  "/api/messages": ALL_ROLES.filter(r => !r.startsWith("PKL")),
  "/api/group-chat": ALL_ROLES.filter(r => !r.startsWith("PKL")),
  "/api/chat-groups": ALL_ROLES.filter(r => !r.startsWith("PKL")),
  "/api/push/subscribe": [...ALL_ROLES],

  "/api/laptops/create": [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_TEKNISI"],
    "/api/laptops": [
    ...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH",
    "TEKNISI", "KEPALA_TEKNISI", "ACCOUNTING", "PURCHASING", "PENGANTARAN",
    "MARKETING", "KEBERSIHAN", "KEPALA_MARKETING",
    "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN",
    "KEPALA_SOTECH", "KEPALA_ONPOINT", "ONPOINT",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
    "CUSTOMER_SERVICE",
     "PKL_PENGANTARAN", "PKL_CUSTOMER_SERVICE", "PKL_PENGELOLA_BARANG",
    "KEPALA_CC", // dipakai halaman Barang Siap Jual untuk fetch data
    "SOLIT_JOGJA",
  ],
  "/api/laptops/minus": [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI"],
    "/api/laptops/minus-siap-jual-units": ["ADMIN", "PROGRAMMER", "KEPALA_SALES", "CREW_SALES", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "PKL_SALES", "SOLIT_JOGJA"],
  // ── Team QC endpoints ──
  // Prefix ini menutup /api/laptops/qc & /api/laptops/qc/mark-minus. Ditulis
  // literal karena TEAM_QC_ROLES didefinisikan sebelum ROUTE_PERMISSIONS, jadi
  // sebenarnya bisa pakai spread — tapi biar konsisten dengan entry lain di sini.
  "/api/laptops/qc": ["ADMIN", "PROGRAMMER", "ASISTEN_CEO", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "PENYEDIA_BARANG", "PENGELOLA_BARANG", "KEPALA_PENGELOLA_BARANG", "PKL_PENGELOLA_BARANG"],  // Kelompok MSJ — ditulis literal (bukan spread) karena MSJ_GROUP_VIEW_ROLES
  // didefinisikan SETELAH ROUTE_PERMISSIONS. Samakan manual kalau daftar diubah.
  // Prefix ini menutup /api/msj-groups, /api/msj-groups/[id], /api/msj-groups/search-sn.
   "/api/msj-groups": ["ADMIN", "PROGRAMMER", "KEPALA_SALES", "CREW_SALES", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "PKL_SALES", "SOLIT_JOGJA"],
   "/api/laptops/so-history": ["ADMIN", "PROGRAMMER", "KEPALA_PENGELOLA_BARANG", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG"],
  "/api/dashboard": [...ALL_ROLES],
  "/api/transaction/create": [
    ...FULL_ACCESS, "KEPALA_SALES", "CREW_SALES", "SOTECH",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH", "KEPALA_ZENITH",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
    "CUSTOMER_SERVICE", "SOLIT_JOGJA",
  ],
  "/api/transaction": [
    ...FULL_ACCESS, "KEPALA_SALES", "ACCOUNTING", "PURCHASING", "CREW_SALES", "SOTECH",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "PENGANTARAN", "KEBERSIHAN", "KEPALA_MARKETING", "KEPALA_ZENITH",
    ...TRANSACTION_VIEW,
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH",
    "PKL_SALES", "PKL_ZENITH", "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE",
    "SOLIT_JOGJA",
  ],

  "/api/warranty": [
    ...FULL_ACCESS, "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI", "KEPALA_SALES",
    "CREW_SALES", "SOTECH", "ACCOUNTING", "PENGANTARAN", "KEPALA_MARKETING",
       "KEPALA_ONPOINT", "KEPALA_SOTECH", "KEPALA_ZENITH",
    "PKL_SALES", "PKL_ZENITH",
    "SOLIT_JOGJA",
  ],

  "/api/reports": [...FULL_ACCESS, "ACCOUNTING", "PURCHASING"],
  "/api/units/reserve": [
    ...FULL_ACCESS, "KEPALA_SALES", "CREW_SALES", "SOTECH",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH", "KEPALA_ZENITH",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
  ],
  "/api/units/hold": [
    ...FULL_ACCESS, "KEPALA_SALES", "CREW_SALES", "SOTECH", "KEPALA_ZENITH",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
  ],

  "/api/units/confirm-payment": [
    ...FULL_ACCESS,
    "KEPALA_SALES",
    "KEPALA_ZENITH",
    "CREW_SALES",
    "KEPALA_SOTECH",
    "SOTECH",
    "KEPALA_ONPOINT",
    "ONPOINT",
  ],

  "/api/users": [...FULL_ACCESS],
  "/api/attendance/manual": [...ALL_ROLES],
  "/api/attendance/salary": [...ALL_ROLES],
  "/api/attendance/leave": [...ALL_ROLES],
  "/api/attendance/day-off": [...ALL_ROLES],
  "/api/attendance/date-off": [...ALL_ROLES],
  "/api/attendance/shift-config": [
    ...FULL_ACCESS, "KEPALA_TEKNISI", "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_CC",
    "KEPALA_ONPOINT", "KEPALA_PENYEDIA_BARANG", "KEPALA_SOTECH",
    "KEPALA_PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
  ],

  "/api/attendance/schedule": [
    ...FULL_ACCESS, "KEPALA_TEKNISI", "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_CC",
    "KEPALA_ONPOINT", "KEPALA_PENYEDIA_BARANG", "KEPALA_SOTECH",
    "KEPALA_PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
  ], "/api/attendance/users": [...ALL_ROLES],
  "/api/attendance/kasbon-cicilan": [...FULL_ACCESS, "ACCOUNTING"], // ⬅️ BARU: Admin, Programmer, Asisten CEO, Accounting

  "/api/attendance/overtime": [...ALL_ROLES],
  "/api/attendance/overtime/rates": [
    ...FULL_ACCESS, "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_TEKNISI",
    "KEPALA_ONPOINT", "KEPALA_PENYEDIA_BARANG", "KEPALA_SOTECH",
    "KEPALA_PENGELOLA_BARANG",
  ],
  "/api/attendance": [...ALL_ROLES],
  "/api/attendance/ronda": [...ALL_ROLES],                          // absen ronda masuk/pulang — semua role
  "/api/attendance/ronda-schedule": [...RONDA_SCHEDULE_MANAGE_ROLES], // set jadwal ronda — manager only
  "/dashboard/daftar-hadir-ronda": [...ALL_ROLES],                  // list siapa saja yang ronda
  "/api/service": [...SERVICE_VIEW_ROLES],

  "/dashboard/management-seller": [...SELLER_FOLLOWUP_VIEW_ROLES],
  "/api/seller-followups": [...SELLER_FOLLOWUP_VIEW_ROLES],
  "/api/seller-pics": [...SELLER_FOLLOWUP_VIEW_ROLES],

  // ── Mitra & Reseller ──────────────────────────────────────────────────────
  "/dashboard/mitra-reseller": [...PARTNER_VIEW_ROLES],
  "/api/partners": [...PARTNER_VIEW_ROLES],
  "/api/partners/pending-count": [...PARTNER_VIEW_ROLES],

  // ── Preparation routes ─────────────────────────────────────────────────────
  "/dashboard/preparation": [...PREPARATION_VIEW_ROLES],
  "/dashboard/preparation/antrian": [...PREPARATION_ANTRIAN_VIEW_ROLES],
  "/dashboard/preparation/done": [...PREPARATION_DONE_ROLES],
  "/dashboard/preparation/siap-kirim": [...PREPARATION_DISPATCH_ROLES],
  "/dashboard/preparation/pengantaran": [...PREPARATION_DELIVERY_ROLES],
  "/dashboard/preparation/buat-pengantaran": [...PREPARATION_DIRECT_DELIVERY_ROLES],
  "/dashboard/preparation/history": [...PREPARATION_VIEW_ROLES],
  "/dashboard/preparation/statistik": [...DELIVERY_LEADERBOARD_VIEW_ROLES],

  "/api/preparation": [...PREPARATION_VIEW_ROLES],
  "/api/preparation/my-deliveries": [...PREPARATION_DELIVERY_ROLES],
  "/api/preparation/dispatch": [...PREPARATION_DISPATCH_ROLES],
  "/api/preparation/direct": [...PREPARATION_DIRECT_DELIVERY_ROLES],

  "/dashboard/preparation/riwayat-penyedia": [...PROVIDER_PERFORMANCE_VIEW_ROLES],
  "/api/preparation/provider-performance": [...PROVIDER_PERFORMANCE_VIEW_ROLES],

  // ── Cashflow ───────────────────────────────────────────────────────────────
  "/dashboard/cashflow": [...CASHFLOW_ROLES],
  "/dashboard/customer-birthdays": [...ALL_ROLES],
  "/api/transaction/customer-birthdays": [...ALL_ROLES],
  "/api/cashflow": [...CASHFLOW_ROLES],
  "/api/cashflow/audit-access": [...CASHFLOW_ROLES],
  // ⬅️ BARU — Endpoint CRUD kategori custom. GET boleh untuk semua CASHFLOW_ROLES
  // (dropdown butuh baca), sedangkan POST/PUT/DELETE/PATCH digate per-method di
  // handler pakai CASHFLOW_CATEGORY_MANAGE_ROLES (lebih sempit: ADMIN + ACCOUNTING).
  "/api/cashflow-categories": [...CASHFLOW_ROLES],

  "/dashboard/missions": [...ALL_ROLES],
  "/dashboard/missions/progress": [...ALL_ROLES],
  "/dashboard/missions/history": [...ALL_ROLES],
  "/api/missions": [...ALL_ROLES],

  "/dashboard/cc-reports": [...CC_REPORT_ROLES],
  "/api/cc-reports": [...CC_REPORT_ROLES],

  "/dashboard/leads-chat": [...LEADS_CHAT_ROLES],
  "/api/leads-chat": [...LEADS_CHAT_ROLES],

  "/dashboard/laporan-sales-online": [...LAPORAN_SALES_ONLINE_REKAP_ROLES],
  "/api/laporan-sales-online": [...LAPORAN_SALES_ONLINE_REKAP_ROLES],
  // Selain role ini, akun di LAPORAN_SALES_ONLINE_INPUT_USER_IDS juga boleh
  // (dibuka lewat middleware.ts).
  "/dashboard/laporan-sales-online/buat": [...LAPORAN_SALES_ONLINE_INPUT_ROLES],
  "/api/laporan-sales-online/today": [...LAPORAN_SALES_ONLINE_INPUT_ROLES],

  "/dashboard/laporan-harian-sales": [...SALES_REPORT_VIEW_ROLES],
  "/api/sales-reports": [...SALES_REPORT_VIEW_ROLES],
  "/api/sales-reports/audit": [...SALES_REPORT_AUDIT_ROLES],
  "/api/sales-reports/soft-delete": [...SALES_REPORT_SOFT_DELETE_ROLES],
  "/api/sales-reports/restore": [...SALES_REPORT_SOFT_DELETE_ROLES],
  "/api/sales-reports/deleted": [...SALES_REPORT_SOFT_DELETE_ROLES],
  "/dashboard/audit-leads/riwayat-hapus": [...SALES_REPORT_SOFT_DELETE_ROLES],

  "/dashboard/audit-leads": [...AUDIT_LEADS_VIEW_ROLES],
  "/api/audit-leads": [...AUDIT_LEADS_VIEW_ROLES],
  "/api/audit-leads/audit": [...AUDIT_LEADS_AUDIT_ROLES],
  "/api/sales-error-members": [...SALES_REPORT_AUDIT_ROLES],

  // Laporan Marketing → tab "Laporan Ads" (tabel ads_report_rows). WAJIB terdaftar
  // di sini — kalau tidak, middleware jatuh ke dynamic-matrix & blokir MARKETING
  // (redirect HTML → fetch gagal "Unexpected token '<'"). Role = sama dengan yang
  // boleh buka Laporan Marketing. Write tetap digate di handler pakai canManage(). 
  "/api/ads-report": [...SALES_REPORT_AUDIT_ROLES],

  // Tab "Awareness" di Laporan Marketing. View/POST awareness report sama role
  // dengan Laporan Marketing. POST ke /api/marketing-platforms digate KETAT di
  // handler pakai MARKETING_PLATFORM_MANAGE_ROLES (Admin, Programmer, Kepala
  // Marketing saja) — GET nya tetap bisa dibaca semua VIEW_ROLES buat dropdown.
  "/api/marketing-awareness": [...SALES_REPORT_AUDIT_ROLES],
  // Struktur baru hierarkis (toko → platform → akun) — 3 endpoint separate.
  // POST/DELETE digate di handler pakai MARKETING_PLATFORM_MANAGE_ROLES.
  "/api/marketing-brands": [...SALES_REPORT_AUDIT_ROLES],
  "/api/marketing-brand-platforms": [...SALES_REPORT_AUDIT_ROLES],
  "/api/marketing-platform-accounts": [...SALES_REPORT_AUDIT_ROLES],

  // Data Analyst — halaman + endpoint aggregator lintas divisi (read-only).
  // Semua endpoint di bawah /api/data-analyst/* di-gate sama.
  "/dashboard/data-analyst": [...DATA_ANALYST_VIEW_ROLES],
  "/api/data-analyst": [...DATA_ANALYST_VIEW_ROLES],

  "/dashboard/todos": [...TODO_ROLES],
  "/api/todos": [...TODO_ROLES],

  "/dashboard/akutansi": [...AKUNTANSI_ROLES],
  "/dashboard/monitoring-ceo": [...MONITORING_CEO_ROLES],
  "/dashboard/admin/notifikasi-pengantaran": [...NOTIFICATION_SETTINGS_ROLES],
  "/api/akutansi": [...AKUNTANSI_ROLES],
  "/dashboard/pengajuan-dana": [...FUND_REQUEST_VIEW_ROLES],
  "/api/pengajuan-dana": [...FUND_REQUEST_VIEW_ROLES],
  "/api/pengajuan-dana/execute-access": [...FUND_REQUEST_VIEW_ROLES],
  "/dashboard/fixed-assets": [...FIXED_ASSET_ROLES],
  "/api/fixed-assets": [...FIXED_ASSET_ROLES],
  "/api/financial-entries": [...FIXED_ASSET_ROLES],
  "/dashboard/fixed-assets/aset-matot": [...DEAD_ASSET_ROLES],
  "/api/dead-assets": [...DEAD_ASSET_ROLES],
  "/api/laptops/minus/decision": [...MINUS_REVIEW_ROLES],
  "/api/notification-settings": [...NOTIFICATION_SETTINGS_ROLES],
  "/dashboard/ai-ceo": [...AI_CEO_ROLES],
  "/api/ai-ceo": [...AI_CEO_ROLES],

  // Pengingat kontrak akan habis (H-7) — Admin only
  "/dashboard/contract-expiring": [...CONTRACT_EXPIRING_VIEW_ROLES],
  "/api/contracts/expiring": [...CONTRACT_EXPIRING_VIEW_ROLES],
  "/dashboard/tanya-ceo": [...AI_ASSISTANT_ROLES],
  "/api/ai-assistant": [...AI_ASSISTANT_ROLES],
  "/api/admin/pages": [...ROLE_ACCESS_MANAGER_ROLES],
  "/api/admin/role-permissions": [...ROLE_ACCESS_MANAGER_ROLES],
  // ✅ FIX: dulu tidak terdaftar di sini — middleware jadi default-allow
  // "siapa saja yang login" untuk rute admin roles ini (proteksi cuma
  // mengandalkan isRoleManager() internal). Disamakan dengan dua rute
  // saudaranya di atas untuk defense-in-depth.f
  "/api/admin/roles": [...ROLE_ACCESS_MANAGER_ROLES],

  "/dashboard/sop-divisi": [...ALL_ROLES],
  "/api/sop": [...ALL_ROLES],

  "/dashboard/profile": [...ALL_ROLES],
  "/dashboard/social": [...ALL_ROLES],
  "/api/profile": [...ALL_ROLES],
  "/api/profile/note": [...ALL_ROLES],
  "/api/profile/song": [...ALL_ROLES],
  "/api/achievements": [...ALL_ROLES],
  "/dashboard/lencana": [...ALL_ROLES],
  "/api/attendance/quality-rank": [...ALL_ROLES],

  // Sistem Pelanggaran — halaman + API GET terbuka utk semua; POST/PATCH (tulis)
  // di-gate di handler pakai VIOLATION_MANAGE/WARNING_ROLES.
  "/dashboard/pelanggaran": [...ALL_ROLES],
  "/api/violations": [...ALL_ROLES],

  // Solit Coins (gamifikasi) — semua role. UI berupa popup di halaman profil,
  // jadi tidak ada route halaman terpisah; cukup gate endpoint API-nya.
  "/api/coins": [...ALL_ROLES],

  // ── Kotak Surat (masukan anonim) ───────────────────────────────────────────
  // Halaman + API KIRIM: semua role KECUALI PKL. Ditulis pakai filter supaya
  // otomatis ikut kalau ada role non-PKL baru. Anonimitas di-enforce di layer
  // API (response tidak mengembalikan user_id/nama).
  "/dashboard/kotak-surat": ALL_ROLES.filter((r) => !isPKLRole(r)),
  "/api/kotak-surat": ALL_ROLES.filter((r) => !isPKLRole(r)),
  // Halaman + API ADMIN (lihat semua + hapus): FULL_ACCESS saja.
  "/dashboard/kotak-surat/admin": [...FULL_ACCESS],
  "/api/kotak-surat/admin": [...FULL_ACCESS],

  // ── Cashflow Pribadi (private per user, semua role boleh) ────────────────
  // Data 100% isolated per user_id di layer API. Semua role (termasuk PKL)
  // boleh kelola keuangan pribadi mereka sendiri. ADMIN TIDAK bisa lihat data
  // user lain — enforcement di API route pakai header x-user-id dari JWT.
  "/dashboard/cashflow-pribadi": [...ALL_ROLES],
  "/api/cashflow-pribadi": [...ALL_ROLES],

  // ── Drive (karyawan non-PKL). Admin-scope (set kuota / lihat semua drive) &
  // tolak PKL via raw-roles di-enforce DI DALAM handler + middleware. ──
  // Pengecualian: PKL_MARKETING boleh BUKA halaman Drive, tapi scope-nya cuma
  // Drive Divisi yang di-grant Kepala Marketing. Drive pribadi/karyawan tetap
  // ditolak karena disembunyikan di UI + handler personal pakai canUseDrive.
  "/dashboard/drive": [...DRIVE_ACCESS_ROLES, "PKL_MARKETING"],
  "/api/drive": [...DRIVE_ACCESS_ROLES, "PKL_MARKETING"],
};

export const PERMISSIONS = {
  VIEW_DASHBOARD: [...ALL_ROLES] as UserRole[],

  VIEW_FINANCIALS: ["ADMIN", "ACCOUNTING", "PROGRAMMER"] as UserRole[],
  VIEW_REPORTS: [...FULL_ACCESS, "ACCOUNTING", "PURCHASING"] as UserRole[],

  VIEW_TRANSACTIONS: [
    ...FULL_ACCESS, "KEPALA_SALES", "ACCOUNTING", "PURCHASING", "CREW_SALES", "SOTECH",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "PENGANTARAN", "KEBERSIHAN", "KEPALA_MARKETING", "MARKETING",
    ...TRANSACTION_VIEW,
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH", "KEPALA_ZENITH",
    "PKL_SALES", "PKL_ZENITH", "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE",
    "SOLIT_JOGJA",
  ] as UserRole[],

  CREATE_TRANSACTION: [
    ...FULL_ACCESS, "KEPALA_SALES", "CREW_SALES", "SOTECH",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH", "KEPALA_ZENITH",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
    "CUSTOMER_SERVICE",
    "SOLIT_JOGJA",
  ] as UserRole[],

EDIT_TRANSACTION: [
    ...FULL_ACCESS, "KEPALA_SALES", "KEPALA_ZENITH",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH",
    "PKL_SALES", "PKL_ZENITH",
  ] as UserRole[],

  RESTORE_TRANSACTION: [
    ...FULL_ACCESS,
    "KEPALA_SALES",
    "KEPALA_ZENITH",
    "KEPALA_SOTECH",
    "KEPALA_ONPOINT",
  ] as UserRole[],

  RESERVE_UNIT: [
    ...FULL_ACCESS,
    "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH",
    "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
  ] as UserRole[],

    VIEW_LAPTOPS: [
    ...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "TEKNISI", "KEPALA_TEKNISI",
    "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH", "ACCOUNTING", "PURCHASING", "PENGANTARAN", "MARKETING",
    "KEBERSIHAN", "KEPALA_MARKETING", "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN",
    "KEPALA_SOTECH", "KEPALA_ONPOINT", "ONPOINT", "PKL", "CUSTOMER_SERVICE",
    "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
    "PKL_PENGANTARAN", "PKL_CUSTOMER_SERVICE", "PKL_PENGELOLA_BARANG",
  ] as UserRole[],
  CREATE_LAPTOP: [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_TEKNISI"] as UserRole[],
  EDIT_LAPTOP: [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG"] as UserRole[],

  VIEW_BARCODE: [
    ...FULL_ACCESS, "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH", "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
    "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI", "ACCOUNTING", "PENGANTARAN", "MARKETING", "KEPALA_MARKETING",
    "KEPALA_ONPOINT", "KEPALA_SOTECH",
  ] as UserRole[],

    VIEW_UNITS: [
    ...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "TEKNISI", "KEPALA_TEKNISI",
    "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH", "ACCOUNTING", "PENGANTARAN", "MARKETING", "KEPALA_MARKETING",
    "KEPALA_SOTECH", "KEPALA_ONPOINT", "ONPOINT",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
    "PKL_PENGANTARAN", "PKL_CUSTOMER_SERVICE", "PKL_PENGELOLA_BARANG",
    "CUSTOMER_SERVICE",
  ] as UserRole[],
    CREATE_UNITS: [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_TEKNISI"] as UserRole[],
  EDIT_UNITS: [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_TEKNISI", "ACCOUNTING"] as UserRole[],

  VIEW_ALL_UNITS: [...ALL_UNITS_ROLES] as UserRole[],

  VIEW_WARRANTY: [
    ...FULL_ACCESS, "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI", "KEPALA_SALES", "CREW_SALES",
    "SOTECH", "ACCOUNTING", "PENGANTARAN", "KEPALA_MARKETING", "KEPALA_ZENITH",
    "KEPALA_ONPOINT", "KEPALA_SOTECH",
    "PKL_SALES", "PKL_ZENITH", "SOLIT_JOGJA",
  ] as UserRole[],
  EDIT_WARRANTY: [...FULL_ACCESS, "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI"] as UserRole[],

  VIEW_READY_LAPTOPS: [
    ...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH",
    "ACCOUNTING", "PURCHASING", "PENGANTARAN", "MARKETING", "KEBERSIHAN", "KEPALA_MARKETING",
    "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN",
    "TEKNISI", "KEPALA_TEKNISI",
    "KEPALA_ONPOINT", "ONPOINT", "KEPALA_SOTECH",
    "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
    "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
      "CUSTOMER_SERVICE",
    "KEPALA_CC", // FIX: sebelumnya belum ditambahkan, padahal LAPTOP_READY_VIEW_ROLES sudah — bikin akses "Barang Siap Jual" untuk KEPALA_CC tetap ketolak
    "SOLIT_JOGJA",
  ] as UserRole[],
  VIEW_MINUS_LAPTOPS: [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI"] as UserRole[],
  EDIT_MINUS_LAPTOPS: [...FULL_ACCESS, "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG", "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI"] as UserRole[],

  VIEW_SERVICE: [...SERVICE_VIEW_ROLES] as UserRole[],
  CREATE_SERVICE: [...SERVICE_CREATE_ROLES] as UserRole[],
  UPDATE_SERVICE_STATUS: [...SERVICE_TEKNISI_ROLES] as UserRole[],
  COMPLETE_SERVICE: [...SERVICE_TEKNISI_ROLES] as UserRole[],
    //  CHANGED (2026-11-15) — KEPALA_TEKNISI dikembalikan. UI read-only cukup
  //  di-enforce di done/page.tsx lewat `isReadOnlyViewer`, backend tidak perlu dibatasi.
  CONFIRM_SERVICE_PICKUP: [...FULL_ACCESS, "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI", "CUSTOMER_SERVICE"] as UserRole[],

  // ── Management Seller ──────────────────────────────────────────────────────
  VIEW_SELLER_FOLLOWUP: [...SELLER_FOLLOWUP_VIEW_ROLES] as UserRole[],
  VIEW_ALL_SELLER_FOLLOWUP: [...SELLER_FOLLOWUP_SUPERVISOR_ROLES] as UserRole[],
  MANAGE_SELLER_FOLLOWUP: [...SELLER_FOLLOWUP_MANAGE_ROLES] as UserRole[],
  DELETE_SELLER_FOLLOWUP: [...SELLER_FOLLOWUP_DELETE_ROLES] as UserRole[],
  FOLLOWUP_SELLER: [...SELLER_FOLLOWUP_ACTOR_ROLES] as UserRole[],
  VIEW_SELLER_PIC: [...SELLER_FOLLOWUP_VIEW_ROLES] as UserRole[],
  MANAGE_SELLER_PIC: [...SELLER_PIC_MANAGE_ROLES] as UserRole[],

  // ── Mitra & Reseller ──────────────────────────────────────────────────────
  VIEW_PARTNERS: [...PARTNER_VIEW_ROLES] as UserRole[],
  MANAGE_PARTNERS: [...PARTNER_MANAGE_ROLES] as UserRole[],

  // ── Preparation permissions ─────────────────────────────────────────────────
  VIEW_PREPARATION: [...PREPARATION_VIEW_ROLES] as UserRole[],
  CREATE_PREPARATION: [...PREPARATION_CREATE_ROLES] as UserRole[],
  DONE_PREPARATION: [...PREPARATION_DONE_ROLES] as UserRole[],
  DISPATCH_PREPARATION: [...PREPARATION_DISPATCH_ROLES] as UserRole[],
  CREATE_DIRECT_DELIVERY: [...PREPARATION_DIRECT_DELIVERY_ROLES] as UserRole[],
  DELIVERY_PREPARATION: [...PREPARATION_DELIVERY_ROLES] as UserRole[],
  CANCEL_PREPARATION: [...PREPARATION_CANCEL_ROLES] as UserRole[],
  FORCE_COMPLETE_PREPARATION: [...PREPARATION_FORCE_COMPLETE_ROLES] as UserRole[],

  VIEW_PROVIDER_PERFORMANCE: [...PROVIDER_PERFORMANCE_VIEW_ROLES] as UserRole[],

  // ── Voice HT ────────────────────────────────────────────────────────────────
  DELIVERY_VOICE: [...DELIVERY_VOICE_ROLES] as UserRole[],
  DELIVERY_VOICE_TARGET: [...DELIVERY_VOICE_TARGET_ROLES] as UserRole[],

  // ── Cashflow ───────────────────────────────────────────────────────────────
  VIEW_CASHFLOW: [...CASHFLOW_ROLES] as UserRole[],
  MANAGE_CASHFLOW: [...CASHFLOW_ROLES] as UserRole[],
  AUDIT_CASHFLOW: [...CASHFLOW_ROLES] as UserRole[],
  MANAGE_CASHFLOW_AUDIT_ACCESS: [...CASHFLOW_AUDIT_ACCESS_MANAGE_ROLES] as UserRole[],
  MANAGE_FUND_EXECUTE_ACCESS: [...FUND_EXECUTE_ACCESS_MANAGE_ROLES] as UserRole[],

  // ── Content Creator ─────────────────────────────────────────────────────────
  VIEW_CC_REPORT: [...CC_REPORT_ROLES] as UserRole[],
  MANAGE_CC_REPORT: [...CC_REPORT_ROLES] as UserRole[],
  DELETE_CC_REPORT: [...CC_REPORT_DELETE_ROLES] as UserRole[],

  // ── To-Do List ──────────────────────────────────────────────────────────────
  VIEW_TODOS: [...TODO_ROLES] as UserRole[],
  MANAGE_TODOS: [...TODO_ROLES] as UserRole[],

  // ── Notification Sound Settings ─────────────────────────────────────────────
  MANAGE_NOTIFICATION_SETTINGS: [...NOTIFICATION_SETTINGS_ROLES] as UserRole[],

  // ── AI CEO ───────────────────────────────────────────────────────────────────
  VIEW_AI_CEO: [...AI_CEO_ROLES] as UserRole[],
  VIEW_AI_ASSISTANT: [...AI_ASSISTANT_ROLES] as UserRole[],
} as const;

export function hasPermission(
  role: UserRole,
  allowed: readonly UserRole[] | UserRole[]
): boolean {
  return (allowed as UserRole[]).includes(role);
}

// ── Dashboard: tampilan per role ──────────────────────────────────────────
// Dashboard lengkap (semua card + chart + transaksi terbaru) HANYA untuk
// FULL_ACCESS (Admin, Programmer, Asisten CEO). Role lain dapat versi
// ringkas: Laptop Ready + widget "Top X Hari Ini" (beda per divisi) +
// Laptop Terlaris.
export const DASHBOARD_FULL_ROLES: UserRole[] = [...FULL_ACCESS];

// ─── Detail Top Sales: sembunyikan nominal Rupiah di samping jumlah transaksi ──
// Role di bawah ini di modal "Detail Top Sales" hanya lihat JUMLAH transaksi —
// nominal revenue (Rp ...) di samping "x transaksi" disembunyikan.
// Tambah role lain di sini kalau perlu perlakuan sama (mis. PKL_SALES).
export const SALES_DETAIL_HIDE_REVENUE_ROLES: UserRole[] = [
  "CREW_SALES",
  "KEPALA_SALES",
  "PKL_SALES",
  "SOTECH",
  "KEPALA_SOTECH",
  "ONPOINT",
  "KEPALA_ONPOINT",
  "KEPALA_ZENITH",
  "PKL_ZENITH",
  "PKL_SOTECH",
  "PKL_ONPOINT",
];

export function isDashboardLimited(role: string | null | undefined): boolean {
  if (!role) return false;
  return !(DASHBOARD_FULL_ROLES as string[]).includes(role);
}

export type DashboardTopWidgetSource = "sales" | "leaderboard" | "none";

export interface DashboardTopWidgetConfig {
  label: string;
  source: DashboardTopWidgetSource;
  /** substring yang dicocokkan ke field `role` hasil /api/leaderboard-kerja
   *  — HARUS disamakan manual dengan hasRole() di api/leaderboard-kerja/route.ts.
   *  Cuma dipakai kalau source === "leaderboard". */
  matchRole?: string;
}

// Role sales & variannya (onpoint/sotech/zenith) tetap pakai widget "Top
// Sales" existing — sumber datanya stats.topSales (hitung transaksi),
// BUKAN /api/leaderboard-kerja.
const DASHBOARD_SALES_LIKE_ROLES: UserRole[] = [
  "CREW_SALES", "KEPALA_SALES", "SOTECH", "KEPALA_SOTECH",
  "ONPOINT", "KEPALA_ONPOINT", "KEPALA_ZENITH",
  "PKL_SALES", "PKL_ZENITH", "PKL_SOTECH", "PKL_ONPOINT",
];

export function getDashboardTopWidgetConfig(
  role: string | null | undefined
): DashboardTopWidgetConfig {
  if (!role) return { label: "Top Hari Ini", source: "none" };

  if ((DASHBOARD_SALES_LIKE_ROLES as string[]).includes(role)) {
    return { label: "Top Sales Hari Ini", source: "sales" };
  }
  if (role.includes("TEKNISI")) {
    return { label: "Top Teknisi Hari Ini", source: "leaderboard", matchRole: "TEKNISI" };
  }
  if (role.includes("KONTEN") || role === "MARKETING" || role === "KEPALA_MARKETING") {
    return { label: "Top Konten Hari Ini", source: "leaderboard", matchRole: "KONTEN" };
  }
  if (role.includes("PENYEDIA")) {
    return { label: "Top Penyedia Barang Hari Ini", source: "leaderboard", matchRole: "PENYEDIA" };
  }
  if (role.includes("PENGANTARAN")) {
    return { label: "Top Pengantaran Hari Ini", source: "leaderboard", matchRole: "PENGANTARAN" };
  }
  if (role.includes("PENGELOLA")) {
    return { label: "Top Pengelola Barang Hari Ini", source: "leaderboard", matchRole: "PENGELOLA" };
  }
  if (role === "PURCHASING") {
    return { label: "Top Purchasing Hari Ini", source: "leaderboard", matchRole: "PURCHASING" };
  }
  if (role.includes("ACCOUNTING")) {
    return { label: "Top Accounting Hari Ini", source: "leaderboard", matchRole: "ACCOUNTING" };
  }

  // CUSTOMER_SERVICE, KEBERSIHAN, dll — belum ada skor di leaderboard-kerja,
  // widget "Top X" disembunyikan (cuma tampil Laptop Ready + Laptop Terlaris).
  return { label: "Top Hari Ini", source: "none" };
}

export const DIVISION_MAP: Record<string, UserRole[]> = {
  KEPALA_TEKNISI: [
    "TEKNISI", "PKL_TEKNISI",
    "CUSTOMER_SERVICE", "PKL_CUSTOMER_SERVICE",
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
  ],
  KEPALA_SALES: ["CREW_SALES", "PENGANTARAN", "PKL_SALES", "PKL_PENGANTARAN"],
  KEPALA_ZENITH: ["CREW_SALES", "PENGANTARAN", "PKL_SALES", "PKL_PENGANTARAN", "PKL_ZENITH"],
  KEPALA_MARKETING: ["MARKETING", "PKL_MARKETING"],
  // ✅ NEW — Kepala CC dipisah dari Kepala Marketing, khusus kelola KONTEN
  KEPALA_CC: ["KONTEN", "PKL_KONTEN"],
  KEPALA_ONPOINT: ["ONPOINT", "PKL_ONPOINT"],
  KEPALA_PENYEDIA_BARANG: ["PENYEDIA_BARANG", "PKL_PENYEDIA_BARANG"],
  KEPALA_SOTECH: ["SOTECH", "PKL_SOTECH"],
  KEPALA_PENGELOLA_BARANG: [
    "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "PKL_PENGELOLA_BARANG",
  ],
  // Kepala Admin Barang = kepala sub-tim Admin Barang. Boleh set absensi,
  // jadwal, lembur & ACC lembur bawahannya. Keputusan 30 Okt 2026: bawahan
  // HANYA ADMIN_BARANG — PKL_PENGELOLA_BARANG ranah Kepala Pengelola Barang.
  KEPALA_ADMIN_BARANG: ["ADMIN_BARANG", "PKL_ADMIN_BARANG"],
  // CUSTOMER_SERVICE diperlakukan setara kepala divisi untuk bawahannya sendiri
  // (PKL_CUSTOMER_SERVICE): boleh atur jadwal/absensi/lembur mereka. Tidak bisa
  // mengatur role lain, dan dirinya sendiri tetap bawahan KEPALA_TEKNISI.
  CUSTOMER_SERVICE: ["PKL_CUSTOMER_SERVICE"],
  ADMIN: ["PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG"],
};

export const PKL_ROLES: UserRole[] = [
  "PKL", "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
  "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
  "PKL_PENGANTARAN",
  "PKL_CUSTOMER_SERVICE",
  "PKL_PENGELOLA_BARANG",
  "PKL_ACCOUNTING",
];

export const PKL_VISIBLE_ROLES: UserRole[] = PKL_ROLES;

export const LAPTOP_VIEW_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
  "KEPALA_SALES", "KEPALA_ZENITH", "CREW_SALES", "SOTECH", "KEPALA_SOTECH",
  "ACCOUNTING", "PURCHASING", "PENGANTARAN",
  "MARKETING", "KEPALA_MARKETING",
  "PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG", "KONTEN",
  "KEPALA_ONPOINT", "ONPOINT",
  "KEPALA_TEKNISI", "TEKNISI",
  "PKL", "CUSTOMER_SERVICE",
  "PKL_MARKETING", "PKL_SALES", "PKL_ZENITH", "PKL_PENYEDIA_BARANG",
  "PKL_SOTECH", "PKL_ONPOINT", "PKL_TEKNISI", "PKL_KONTEN",
  "PKL_PENGANTARAN", "PKL_CUSTOMER_SERVICE", "PKL_PENGELOLA_BARANG",
];

export const LAPTOP_READY_VIEW_ROLES: UserRole[] = [
  ...LAPTOP_VIEW_ROLES,
  "KEPALA_CC", // khusus: KEPALA_CC hanya boleh lihat Barang Siap Jual, TIDAK boleh akses Data Barang penuh (LAPTOP_VIEW_ROLES)
  "SOLIT_JOGJA", // sama: hanya Barang Siap Jual, bukan Data Barang penuh
];

// ── Minus Siap Jual (unit minus yang sudah boleh dijual / bisa dibikin payment) ──
// Whitelist SENGAJA lebih sempit dari LAPTOP_READY_VIEW_ROLES — hanya tim inti
// yang perlu lihat barang minus-tapi-jual. Dipakai di route API
// (/api/laptops/minus-siap-jual-units), route halaman
// (/dashboard/laptops/minus-siap-jual), dan sidebar.
export const LAPTOP_MINUS_SIAP_JUAL_VIEW_ROLES: UserRole[] = [
  "ADMIN",
  "PROGRAMMER", // selalu akses penuh untuk maintenance
  "KEPALA_SALES",
  "CREW_SALES",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
  "KEPALA_PENGELOLA_BARANG",
  "PKL_SALES",
  "SOLIT_JOGJA",
];

// ── Kelompok Minus Siap Jual (MSJ Groups) ───────────────────────────────────
// VIEW: sama persis dengan whitelist halaman Minus Siap Jual (yang boleh buka
// halaman = boleh lihat kelompoknya). MANAGE (buat/ubah/hapus kelompok): lebih
// sempit — tim inti inventory + Kepala Sales, PKL & Crew Sales hanya lihat.
export const MSJ_GROUP_VIEW_ROLES: UserRole[] = [...LAPTOP_MINUS_SIAP_JUAL_VIEW_ROLES];
export const MSJ_GROUP_MANAGE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "KEPALA_SALES",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
];

export const LAPTOP_DELETE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "KEPALA_TEKNISI",
];

// ── Monitoring Stok: Role yang boleh akses dashboard monitoring siap jual vs terjual ──
export const MONITORING_STOCK_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO", "ACCOUNTING",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
  "KEPALA_TEKNISI",
];

// ─── PKL → Parent Role Mapping ────────────────────────────────────────────────
export const PKL_PARENT_ROLE: Partial<Record<UserRole, UserRole>> = {
  PKL_SALES: "CREW_SALES",
  PKL_ZENITH: "CREW_SALES", // sengaja SAMA kayak PKL_SALES sesuai requirement
  PKL_MARKETING: "MARKETING",
  PKL_PENYEDIA_BARANG: "PENYEDIA_BARANG",
  PKL_SOTECH: "SOTECH",
  PKL_ONPOINT: "ONPOINT",
  PKL_TEKNISI: "TEKNISI",
  PKL_KONTEN: "KONTEN",
  PKL_PENGANTARAN: "PENGANTARAN",
  PKL_CUSTOMER_SERVICE: "CUSTOMER_SERVICE",
  PKL_PENGELOLA_BARANG: "PENGELOLA_BARANG",
  // Admin Barang — akses disamakan dgn PKL Pengelola Barang (via parent
  // PENGELOLA_BARANG), TAPI bukan role magang (tidak masuk PKL_ROLES/laporan PKL).
  ADMIN_BARANG: "PENGELOLA_BARANG",
  PKL_ADMIN_BARANG: "PENGELOLA_BARANG", // parent identik dgn ADMIN_BARANG → akses efektif sama persis
  // PKL_ACCOUNTING SENGAJA TIDAK dimapping ke ACCOUNTING di sini — kalau
  // dimapping, dia bakal ikut ke-expand dapat semua akses ACCOUNTING
  // (termasuk Cashflow), padahal requirement-nya PKL Accounting cuma boleh
  // lihat sidebar Keuangan/Akutansi + absensi, TANPA Cashflow.
};

export function getPKLParentRole(role: string): UserRole | null {
  return (PKL_PARENT_ROLE[role as UserRole] ?? null) as UserRole | null;
}

export function expandRolesWithParents(userRoles: string[]): string[] {
  const set = new Set<string>(userRoles);
  for (const r of userRoles) {
    const parent = PKL_PARENT_ROLE[r as UserRole];
    if (parent) set.add(parent);
  }
  return Array.from(set);
}

export function getEffectivePrimaryRole(userRoles: string[]): UserRole {
  const primary = (userRoles[0] as UserRole) ?? "CREW_SALES";
  return (PKL_PARENT_ROLE[primary] ?? primary) as UserRole;
}

export function isPKLRole(role?: string): boolean {
  if (!role) return false;
  return role === "PKL" || role.startsWith("PKL_");
}

// ─── Role "Solit Jogja": Cashflow & Riwayat Transaksi DIKUNCI cabang Jogja ────
// SATU-SATUNYA sumber "role mana yang dikunci Jogja". Dipakai di backend
// (api/cashflow, api/transaction, api/transaction/create) untuk MEMAKSA
// branch=JOGJA (tidak bisa di-bypass dari client) & di UI untuk mengunci dropdown.
export const JOGJA_BRANCH_LOCKED_ROLES: UserRole[] = ["SOLIT_JOGJA"];
export function isJogjaBranchLockedRole(userRoles: string[]): boolean {
  return userRoles.some((r) => (JOGJA_BRANCH_LOCKED_ROLES as string[]).includes(r));
}

export function isFullAccess(role: string): boolean {
  return (["ADMIN", "PROGRAMMER", "ASISTEN_CEO", "ACCOUNTING"] as string[]).includes(role);
}
export function isDivisionHead(role: string): boolean {
  return Object.keys(DIVISION_MAP).includes(role);
}
export function getSubordinateRoles(headRole: string): UserRole[] {
  return DIVISION_MAP[headRole] ?? [];
}
export function isSubordinate(headRole: string, targetRole: string): boolean {
  return (getSubordinateRoles(headRole) as string[]).includes(targetRole);
}
export function canManageAttendance(role: string): boolean {
  return isFullAccess(role) || isDivisionHead(role);
}
export function canApproveOvertime(role: string): boolean {
  return isFullAccess(role) || isDivisionHead(role);
}
export function getManageableRoles(role: string): UserRole[] {
  if (isFullAccess(role)) return [...ALL_ROLES];
  if (isDivisionHead(role)) return getSubordinateRoles(role);
  return [];
}
export function canManageTargetRole(actorRole: string, targetRole: string): boolean {
  if (isFullAccess(actorRole)) return true;
  return isSubordinate(actorRole, targetRole);
}
export function canViewOvertimePay(role: string): boolean {
  const PAY_VIEW: UserRole[] = [
    "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
    "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_TEKNISI",
    "KEPALA_PENYEDIA_BARANG", "KEPALA_ONPOINT", "KEPALA_SOTECH",
    "KEPALA_PENYEDIA_BARANG", "KEPALA_ONPOINT", "KEPALA_SOTECH",
    "KEPALA_PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
  ];
  return (PAY_VIEW as string[]).includes(role);

}
// ─── Lembur Hari Libur: role yang nominalnya BOLEH di-custom admin ──────────
// Default-nya nominal lembur hari libur terkunci (Tepat waktu / Terlambat,
// beda untuk PKL). Role di bawah ini DIKECUALIKAN: admin boleh set nominal
// lembur hari libur mereka secara bebas saat Audit. Tambah role lain di sini
// kalau ke depan ada divisi lain yang perlu perlakuan sama.
export const HOLIDAY_OVERTIME_CUSTOM_PAY_ROLES: UserRole[] = [
  "PENGANTARAN",
  "PKL_PENGANTARAN",
];

export function isHolidayOvertimeCustomPayRole(role?: string | null): boolean {
  if (!role) return false;
  return (HOLIDAY_OVERTIME_CUSTOM_PAY_ROLES as string[]).includes(role);
}
export function canViewSalary(role: string): boolean {
  return (["ADMIN", "ASISTEN_CEO", "PROGRAMMER"] as string[]).includes(role);
}
export function getDivisionLabel(headRole: string): string {
  const labels: Record<string, string> = {
    KEPALA_TEKNISI: "Divisi Teknisi",
    KEPALA_SALES: "Divisi Sales",
    KEPALA_ZENITH: "Divisi Sales",
    KEPALA_MARKETING: "Divisi Marketing",
    KEPALA_ONPOINT: "Divisi Onpoint",
    KEPALA_PENYEDIA_BARANG: "Divisi Penyedia Barang",
    KEPALA_SOTECH: "Divisi Sotech",
    KEPALA_PENGELOLA_BARANG: "Divisi Pengelola Barang",
    KEPALA_ADMIN_BARANG: "Divisi Admin Barang",
    ADMIN: "Pengelola Barang",
  };
  return labels[headRole] ?? headRole.replace(/_/g, " ");
}

// ─── Multi-Role Helpers ───────────────────────────────────────────────────────

export function getPrimaryRole(roles: string[]): UserRole {
  return (roles[0] as UserRole) ?? "CREW_SALES";
}

export function hasAnyRole(
  userRoles: string[],
  allowed: readonly UserRole[] | UserRole[]
): boolean {
  return userRoles.some(r => (allowed as string[]).includes(r));
}

export function getEffectivePermissions(userRoles: string[]): Set<string> {
  const routes = new Set<string>();
  for (const [route, allowedRoles] of Object.entries(ROUTE_PERMISSIONS)) {
    if (userRoles.some(r => (allowedRoles as string[]).includes(r))) {
      routes.add(route);
    }
  }
  return routes;
}

export function mergeMenuGroups(
  roleMenus: Record<string, any[]>,
  userRoles: string[]
): any[] {
  const seenHrefs = new Set<string>();
  const result: any[] = [];

  for (const role of userRoles) {
    const groups = roleMenus[role] ?? [];
    for (const group of groups) {
      let existingGroup = result.find((g: any) => g.label === group.label);
      if (!existingGroup) {
        existingGroup = { label: group.label, items: [] };
        result.push(existingGroup);
      }
      for (const item of group.items) {
        if (!seenHrefs.has(item.href)) {
          seenHrefs.add(item.href);
          existingGroup.items.push(item);
        }
      }
    }
  }

  return result;
}

export function getEffectiveRedirect(
  userRoles: string[],
  redirectMap: Record<string, string>
): string {
  const PRIORITY_ROLES = ["ADMIN", "PROGRAMMER", "ASISTEN_CEO"];
  for (const r of userRoles) {
    if (PRIORITY_ROLES.includes(r)) return "/dashboard";
  }
  const primary = getPrimaryRole(userRoles);
  return redirectMap[primary] ?? "/dashboard";
}

export function isFullAccessMulti(userRoles: string[]): boolean {
  return userRoles.some(r => isFullAccess(r));
}

export function getEffectiveSubordinates(userRoles: string[]): UserRole[] {
  const result = new Set<UserRole>();
  for (const role of userRoles) {
    for (const sub of getSubordinateRoles(role)) {
      result.add(sub);
    }
  }
  return Array.from(result);
}

// ── Data Barang: Full Access (CRUD semua field unit termasuk SN & Sumber) ────
// Rafi, Lionel, Rehan, Yoga, Reinaldy → berada di role-role ini.
export const BARANG_FULL_ACCESS_ROLES: UserRole[] = [
  "ADMIN",
  "PROGRAMMER",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG",
  "KEPALA_PENGELOLA_BARANG",
];

// ── Role yang boleh melihat data sensitif unit (sumber, tgl masuk) ────────────
// Sales & role lain di luar list ini hanya lihat SN + Status.
// CATATAN: HARGA MODAL tidak lagi dikontrol di sini — lihat HARGA_MODAL_VIEW_ROLES
// di bawah (whitelist lebih sempit). Role di list ini tetap boleh lihat Sumber &
// Tgl Masuk, TAPI belum tentu boleh lihat Harga Modal.
export const BARANG_PRIVATE_VIEW_ROLES: UserRole[] = [
  ...BARANG_FULL_ACCESS_ROLES,
  "ASISTEN_CEO",
  "ACCOUNTING",
  "KEPALA_TEKNISI",
];

// ── Harga Modal (cost price) — WHITELIST KHUSUS, lebih ketat ──────────────────
// Keputusan bisnis 2026-12-05: Harga Modal unit HANYA boleh dilihat ADMIN &
// KEPALA_ADMIN_BARANG. Semua role lain — termasuk PENGELOLA_BARANG, ADMIN_BARANG,
// PKL_ADMIN_BARANG, KEPALA_PENGELOLA_BARANG, PKL_PENGELOLA_BARANG, bahkan
// ACCOUNTING/ASISTEN_CEO — TIDAK boleh. Pakai whitelist (bukan blacklist) supaya
// role baru otomatis ketolak. SATU-SATUNYA sumber "siapa boleh lihat harga
// modal" — dipakai di backend (strip data) & frontend (sembunyikan kolom).
export const HARGA_MODAL_VIEW_ROLES: UserRole[] = [
  "ADMIN",
  "KEPALA_ADMIN_BARANG",
];

/** True kalau salah satu role user boleh lihat Harga Modal. */
export function canViewHargaModal(userRoles: string[]): boolean {
  return hasAnyRole(userRoles, HARGA_MODAL_VIEW_ROLES);
}

// Field pada laptop_units / accessory_units yang termasuk "harga modal" dan
// WAJIB di-strip dari response untuk role yang tidak berhak. Kalau ternyata
// Biaya Sparepart ditampilkan di kolom terpisah dan BOLEH dilihat role lain,
// cukup hapus "sparepart_cost" dari array ini — berlaku ke semua endpoint.
// Hanya purchase_price yang dibatasi. sparepart_cost (Modal Sparepart) sengaja
// TIDAK di-strip — boleh dilihat role lain (keputusan 2026-12-05).
export const HARGA_MODAL_UNIT_FIELDS = ["purchase_price"] as const;

/** Hapus field harga modal dari satu object unit (dipakai di API route). */
export function stripHargaModalFromUnit<T extends Record<string, any>>(unit: T): T {
  const copy: T = { ...unit };
  for (const f of HARGA_MODAL_UNIT_FIELDS) delete (copy as any)[f];
  return copy;
}

// ── Data Barang: Role "lihat kolom dasar saja" ───────────────────────────────
// KEPALA_PENYEDIA_BARANG boleh buka halaman Data Barang TAPI hanya kolom
// No–Nama–Kategori–Merk–CPU–RAM–Storage–Spek. Semua kolom sensitif (harga,
// modal, sumber, SN, stok, SO, audit, aksi) + tombol Tambah/Export disembunyikan.
// Sengaja dipisah dari BARANG_PRIVATE_VIEW_ROLES: ini bukan soal "boleh lihat
// data privat atau tidak", tapi mode tampilan read-only terbatas khusus role ini.
export const BARANG_BASIC_VIEW_ONLY_ROLES: UserRole[] = [
  "KEPALA_PENYEDIA_BARANG",
  "PENYEDIA_BARANG",
];

export function isBarangBasicViewOnly(userRoles: string[]): boolean {
  // Mode "kolom dasar saja" hanya berlaku kalau user TIDAK punya role lain yang
  // berhak lihat data privat Data Barang. Kalau user dobel role — mis.
  // KEPALA_PENYEDIA_BARANG + KEPALA_PENGELOLA_BARANG — privilege yang lebih
  // tinggi menang, jadi dia tetap dapat tampilan lengkap seperti Admin.
  if (hasAnyRole(userRoles, BARANG_PRIVATE_VIEW_ROLES)) return false;
  return hasAnyRole(userRoles, BARANG_BASIC_VIEW_ONLY_ROLES);
}

// ── Data Barang: Role yang boleh akses fitur SO (Stock Opname) ───────────────
// Sengaja whitelist TERPISAH dari BARANG_PRIVATE_VIEW_ROLES — SO khusus tim
// Pengelola Barang saja (termasuk PKL-nya), tidak ikut Asisten CEO/Accounting/
// Kepala Teknisi yang tetap bisa lihat data privat Data Barang lainnya.
export const SO_ROLES: UserRole[] = [
  "ADMIN",
  "PROGRAMMER",
  "KEPALA_PENGELOLA_BARANG",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
  "PKL_PENGELOLA_BARANG",
  "ADMIN_BARANG",
  "PKL_ADMIN_BARANG",
];

// ── SO Terbatas (per-akun) ────────────────────────────────────────────────
// Akun spesifik (BUKAN role) yang boleh SO tapi HANYA untuk laptop yang masih
// ada stok Siap Jual (siap_jual > 0). Beda dari SO_ROLES di atas yang bebas
// SO model apa saja tanpa syarat stok. Tinggal tambah/hapus user id di array
// ini kalau mau kasih/cabut akses akun lain.
export const SO_LIMITED_USER_IDS: string[] = [
  "203810b5-f9e0-4de4-9495-e1378451fa29",
];

// ── Reset SO Manual (tombol "Reset SO" di halaman Data Barang) ───────────────
// SENGAJA dipisah dari SO_ROLES (yang untuk SET SO per-item) & dari
// BARANG_FULL_ACCESS_ROLES (scope terlalu luas untuk aksi destruktif). Reset
// SO meng-NULL-kan kolom so_at/so_by di 4 tabel sekaligus (laptops, laptop_units,
// accessories, accessory_units) — jadi harus dibatasi ketat. Keputusan 2026-11-07:
// hanya ADMIN, KEPALA_ADMIN_BARANG, dan ADMIN_BARANG. Dipakai di UI
// (UnifiedBarangContent) & di backend (/api/so/reset/route.ts) sebagai single
// source of truth. Tambah/hapus role di sini kalau mau ubah akses.
export const SO_RESET_ROLES: UserRole[] = [
  "ADMIN",
  "KEPALA_ADMIN_BARANG",
];

// ── Riwayat Transaksi: akses per-AKUN (bukan per-role) ───────────────────────
// Akun spesifik yang boleh buka /dashboard/transactions + /api/transaction
// SETARA KEPALA_MARKETING, walau role-nya cuma MARKETING. Pakai UUID users.id
// (BUKAN nomor telepon). Tambah/hapus user id di array ini.
export const TRANSACTION_VIEW_EXTRA_USER_IDS: string[] = [
  "20c4df76-db02-4e36-977b-27b76c7fa803", // Fikri Aryansyah (MARKETING)
];

/** True kalau user boleh LIHAT Riwayat Transaksi:
 *  - role-nya termasuk VIEW_TRANSACTIONS, ATAU
 *  - user id-nya di-whitelist di TRANSACTION_VIEW_EXTRA_USER_IDS. */
export function canViewTransactions(
  userRoles: string[],
  userId: string | null | undefined
): boolean {
  if (hasAnyRole(userRoles, PERMISSIONS.VIEW_TRANSACTIONS)) return true;
  return !!userId && TRANSACTION_VIEW_EXTRA_USER_IDS.includes(userId);
}

// ── Checklist Tes Kondisi (Laptop & Monitor) ─────────────────────────────
// Yang boleh ISI/UBAH checklist tes kondisi di form Data Barang: akun spesifik
// (Rafi Salim, Fikri Aryansyah) + semua role di CONDITION_CHECK_EDITOR_ROLES.
// User lain tetap bisa LIHAT hasilnya (read-only).
export const CONDITION_CHECK_EDITOR_USER_IDS: string[] = [
  "7594367d-b27b-49a8-a427-5ecb7fa2d21f",
  "20c4df76-db02-4e36-977b-27b76c7fa803",
];
export const CONDITION_CHECK_EDITOR_ROLES: UserRole[] = ["ADMIN", "PKL_PENGELOLA_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "PENYEDIA_BARANG", "PKL_PENYEDIA_BARANG", "KEPALA_PENYEDIA_BARANG"];

export function canEditConditionChecks(
  userId: string | null | undefined,
  userRoles: string[]
): boolean {
  if (hasAnyRole(userRoles, CONDITION_CHECK_EDITOR_ROLES)) return true;
  return !!userId && CONDITION_CHECK_EDITOR_USER_IDS.includes(userId);
}

/** Cek apakah user boleh SO baris laptop ini:
 *  - Role di SO_ROLES        → bebas, boleh SO model apa saja.
 *  - User id di SO_LIMITED_USER_IDS → HANYA boleh kalau siap_jual > 0. */
export function canSoLaptop(
  userRoles: UserRole[],
  userId: string | null | undefined,
  siapJual: number
): boolean {
  if (hasAnyRole(userRoles, SO_ROLES)) return true;
  if (userId && SO_LIMITED_USER_IDS.includes(userId)) return siapJual > 0;
  return false;
}

/** Versi canSoLaptop untuk endpoint SO per-UNIT (bukan per-model).
 *  - Role di SO_ROLES                → bebas, boleh SO unit apa saja.
 *  - User id di SO_LIMITED_USER_IDS  → HANYA boleh kalau unit ini statusnya
 *    SIAP_JUAL (padanan level-unit dari syarat "siap_jual > 0" di atas). */
export function canSoUnit(
  userRoles: string[],
  userId: string | null | undefined,
  unitStatus: string | null | undefined
): boolean {
  if (hasAnyRole(userRoles, SO_ROLES)) return true;
  if (userId && SO_LIMITED_USER_IDS.includes(userId)) return unitStatus === "SIAP_JUAL";
  return false;
}

// ── Riwayat SO: halaman gabungan (lintas semua laptop) di sidebar Inventaris,
// tepat di bawah "Monitoring Stok". HARUS disamakan MANUAL dengan entry
// ROUTE_PERMISSIONS "/dashboard/laptops/so-history" & "/api/laptops/so-history"
// di atas — constant ini didefinisikan setelah ROUTE_PERMISSIONS di file ini,
// jadi tidak bisa dipakai langsung di sana (const belum ter-inisialisasi).
export const SO_HISTORY_VIEW_ROLES: UserRole[] = [
  "ADMIN",
  "PROGRAMMER",
  "KEPALA_PENGELOLA_BARANG",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG",
  "ADMIN_BARANG",
  "PKL_ADMIN_BARANG",
];

// ── Data Barang: Role yang boleh melihat tab Data Laptop & Aksesoris ──────────
// Kepala Sales, Kepala Onpoint, Kepala Sotech, Crew Sales, dan Sales tidak diperbolehkan.
export const DATA_BARANG_LAPTOP_ROLES: UserRole[] = [
  ...FULL_ACCESS,
  "ACCOUNTING",
  "PURCHASING",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG",
  "KEPALA_PENGELOLA_BARANG",
  "PKL_PENGELOLA_BARANG",
  "TEKNISI",
  "KEPALA_TEKNISI",
  "PKL_TEKNISI",
  "KEPALA_ZENITH",
  "KEPALA_MARKETING",
  "MARKETING",
  "KEPALA_PENYEDIA_BARANG", // view-only kolom dasar (No–Spek) di tab Data Barang
  "PENYEDIA_BARANG",        // view-only kolom dasar + boleh isi Tes Kondisi (lihat CONDITION_CHECK_EDITOR_ROLES)
];

// ── Data Barang: Aksesoris (CRUD) — dipusatkan di sini supaya client
// (AccessoriesContent.tsx) dan server (api/accessories/*) pakai sumber yang sama,
// dipakai juga sebagai baseline "additive" saat OR dengan matrix Role & Hak Akses.
// Nilai persis sama seperti ALLOWED_ROLES/CREATE_ROLES/EDIT_ROLES yang tadinya
// duplikat lokal di src/app/api/accessories/**, TIDAK termasuk ACCOUNTING di
// create/edit (cuma ada di view) — supaya perilaku existing tidak berubah.
export const ACCESSORY_CREATE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "PENGELOLA_BARANG", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG", "KEPALA_PENGELOLA_BARANG",
  "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI",
];
export const ACCESSORY_VIEW_ROLES: UserRole[] = [
  ...ACCESSORY_CREATE_ROLES,
  "ADMIN_BARANG",
  "KEPALA_SALES", "CREW_SALES", "ACCOUNTING", "CUSTOMER_SERVICE",
  "KEPALA_ONPOINT", "ONPOINT",
  "KEPALA_SOTECH", "SOTECH",
  "KEPALA_ZENITH",
  "PKL_PENGELOLA_BARANG",
  "KEPALA_MARKETING", "MARKETING",
  "KEPALA_PENYEDIA_BARANG", // hanya view kolom dasar (No–Spek) di Data Barang
];
export const ACCESSORY_EDIT_ROLES: UserRole[] = [...ACCESSORY_CREATE_ROLES];

// ── Data Barang: Aksesoris — DELETE dipisah dari EDIT/CREATE.
// Pengelola Barang & Kepala Pengelola Barang tetap boleh create/edit aksesoris,
// tapi TIDAK boleh hapus — konsisten dengan aturan delete laptop.
export const ACCESSORY_DELETE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO",
  "TEKNISI", "KEPALA_TEKNISI", "PKL_TEKNISI",
];
export const ACCESSORY_AUDIT_ROLES: UserRole[] = ["ADMIN", "ACCOUNTING"];

// ── Audit per-UNIT Aksesoris (Kelola Unit Aksesoris) ─────────────────────────
// Dulu audit per-unit aksesoris ikut whitelist SO (SO_ROLES) saja. Supaya role
// yang memang bertugas audit (ACCESSORY_AUDIT_ROLES → ADMIN, ACCOUNTING) juga
// bisa menandai audit di halaman Kelola Unit, gabungkan keduanya di sini —
// PENGELOLA_BARANG dkk yang sudah bisa (lewat SO_ROLES) TIDAK hilang.
// SO sengaja TIDAK ikut diubah: Accounting cuma nambah akses AUDIT, bukan SO.
export const ACCESSORY_UNIT_AUDIT_ROLES: UserRole[] = Array.from(new Set<UserRole>([
  ...SO_ROLES,
  ...ACCESSORY_AUDIT_ROLES,
]));

// ── Peminjaman Barang (Item Loan) ───────────────────────────────────────────
// Menu sidebar sendiri di grup Inventaris (BUKAN tab Data Barang).
// VIEW: SEMUA role boleh buka halaman & mengajukan pinjaman.
// APPROVE: hanya Pengelola Barang, Kepala Pengelola Barang, Admin (+Programmer).
export const ITEM_LOAN_VIEW_ROLES: UserRole[] = [...ALL_ROLES];
export const ITEM_LOAN_APPROVE_ROLES: UserRole[] = [
  "ADMIN", "PROGRAMMER", "KEPALA_ADMIN_BARANG", "ADMIN_BARANG", "PKL_ADMIN_BARANG",
];

// ── Peminjaman Barang: Pengembalian atas nama user lain ──────────────────────
// Role yang boleh mengajukan pengembalian (request-return) ATAS NAMA peminjam
// lain — untuk kasus peminjam resign / tidak bisa mengembalikan sendiri.
// Flow tetap sama: APPROVED → RETURN_PENDING → Approver ACC → RETURNED.
export const ITEM_LOAN_ADMIN_RETURN_ROLES: UserRole[] = [
  "KEPALA_ADMIN_BARANG",
];
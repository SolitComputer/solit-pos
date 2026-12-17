import {
  isFullAccess,
  isDivisionHead,
  getSubordinateRoles,
} from "@/lib/permissions";

export interface AttendanceScope {
  all: boolean;
  pklOnly: boolean;        // ← true jika user adalah PKL (lihat sesama PKL)
  visibleIds: string[];
  manageableIds: string[];
}

// Helper: cek apakah role adalah PKL (termasuk PKL-Marketing, PKL-Sales, dll)
export function isPKLRole(role: string): boolean {
  return role === "PKL" || role.startsWith("PKL_") || role.startsWith("PKL-");
}

export async function getAttendanceScope(
  supabase: any,
  user: { id: string; role: string; roles?: string[] },
  opts: { viewAll?: boolean } = {}   // ← viewAll: KHUSUS Daftar Hadir (non-PKL lihat semua)
): Promise<AttendanceScope> {
  const userRoles: string[] = Array.isArray(user.roles) && user.roles.length > 0
    ? user.roles
    : [user.role];

  // ─── FULL ACCESS (ADMIN, PROGRAMMER, ASISTEN_CEO): lihat semua di mana pun ─
  if (userRoles.some(r => isFullAccess(r))) {
    return { all: true, pklOnly: false, visibleIds: [], manageableIds: [] };
  }

  // ─── PKL (semua varian): HANYA dirinya sendiri (Absensi & Daftar Hadir) ───
  if (userRoles.some(r => isPKLRole(r))) {
    return { all: false, pklOnly: true, visibleIds: [user.id], manageableIds: [] };
  }

  // ─── Halaman DAFTAR HADIR: non-PKL non-admin lihat SEMUA karyawan ─────────
  // Aktif cuma kalau endpoint dipanggil ?viewAll=1 (dari DaftarHadirCalendar).
  // Halaman Absensi TIDAK kirim flag ini → jatuh ke scope default di bawah.
  if (opts.viewAll) {
    return { all: true, pklOnly: false, visibleIds: [], manageableIds: [] };
  }

  // ─── DEFAULT (Absensi) · KEPALA DIVISI: dirinya + bawahannya ──────────────
  if (userRoles.some(r => isDivisionHead(r))) {
    const subordinateRoles = Array.from(
      new Set(userRoles.flatMap(r => getSubordinateRoles(r)))
    );
    let subIds: string[] = [];

    if (subordinateRoles.length > 0) {
      const { data, error } = await supabase
        .from("users")
        .select("id")
        .in("role", subordinateRoles)
        .eq("is_active", true);

      if (error) {
        console.error("[getAttendanceScope] gagal ambil bawahan:", error.message);
      } else {
        subIds = (data ?? []).map((u: any) => u.id);
      }
    }

    return {
      all: false,
      pklOnly: false,
      visibleIds: [...new Set([user.id, ...subIds])],
      manageableIds: subIds,
    };
  }

  // ─── DEFAULT (Absensi) · USER BIASA: hanya dirinya sendiri ────────────────
  return { all: false, pklOnly: false, visibleIds: [user.id], manageableIds: [] };
}
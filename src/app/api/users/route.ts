import { NextRequest, NextResponse } from "next/server";
import { withAuth, AuthUser } from "@/lib/auth";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { clearExpiredStoryFields } from "@/lib/expireStories";
import bcrypt from "bcryptjs";

const FULL_ACCESS_ROLES = new Set(["ADMIN", "PROGRAMMER", "ASISTEN_CEO"]);

// Hanya akun dengan ID ini yang boleh menghapus user permanen lewat
// Management User — dikunci per-akun, bukan per-role.
const DELETE_USER_ALLOWED_ID = "7b56de81-244e-42af-b2f6-0e29631c4114";

// Suffix nama user yang sudah diarsipkan. Dipakai di cron purge biar
// user "Ex Karyawan/PKL Solit" TIDAK ikut di-purge permanen — nama mereka
// harus tetap muncul di jurnal, cashflow, dan laporan lama selamanya.
const ARCHIVE_SUFFIXES = [" (Ex Karyawan Solit)", " (Ex PKL Solit)"];

// Role yang sudah dipensiunkan — tidak boleh di-assign ke user baru maupun
// ditambahkan ke user lama lewat edit/API. User yang SUDAH memilikinya tidak
// diutak-atik supaya datanya tidak hilang.
const DEPRECATED_ROLES = new Set(["KEPALA_ZENITH", "PKL_ZENITH"]);

function isFullAccess(roles: string[]): boolean {
  return roles.some(r => FULL_ACCESS_ROLES.has(r));
}

// ── Helper hapus foto profil dari storage saat akun dihapus total ──────────
const AVATAR_BUCKET = "avatars";
function extractAvatarPath(publicUrl: string): string | null {
  const marker = `/${AVATAR_BUCKET}/`;
  const idx = publicUrl.indexOf(marker);
  return idx === -1 ? null : publicUrl.slice(idx + marker.length);
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return "62" + digits.slice(1);
  if (digits.startsWith("8")) return "62" + digits;
  return digits;
}

// ── GET — ambil semua user ─────────────────────────────────────────────────
async function getHandler(req: NextRequest, ctx: any, user: AuthUser) {
  const userRoles: string[] = user.roles ?? [user.role];
  const { searchParams } = new URL(req.url);

  const FULL_ACCESS_SET = new Set(["ADMIN", "PROGRAMMER", "ASISTEN_CEO"]);
  const KEPALA_SET = new Set([
    "KEPALA_SALES", "KEPALA_MARKETING", "KEPALA_TEKNISI",
    "KEPALA_ONPOINT", "KEPALA_PENYEDIA_BARANG", "KEPALA_SOTECH",
  ]);

  const isAdmin = userRoles.some(r => FULL_ACCESS_SET.has(r));
  const isKepala = !isAdmin && userRoles.some(r => KEPALA_SET.has(r));

  // Anotasi ": string" WAJIB ada di sini — tanpa ini TypeScript menganggap
  // selectFields sebagai union 3 string literal raksasa, dan supabase-js coba
  // parsing tiap literalnya untuk infer bentuk hasil query. Untuk select-string
  // sepanjang ini, compiler jadi "meledak" — persis error build tadi.
  const selectFields: string = isAdmin
    ? "id, name, phone_number, email, role, roles, shift, gender, password_set, face_enrolled_at, face_embedding, force_logout_at, created_at, birth_date, profile_photo_url, bio, status_note, status_note_expires_at, song_title, song_artist, song_artwork_url, song_preview_url, song_clip_start, song_expires_at, biometric_enabled, contract_status, active_contract_id, contract_valid_until, is_active, deactivated_at, deactivated_by"
    : isKepala
      ? "id, name, phone_number, role, roles, shift, gender, birth_date, profile_photo_url, bio, status_note, status_note_expires_at, song_title, song_artist, song_artwork_url, song_preview_url, song_clip_start, song_expires_at, is_active"
      : "id, name, role, roles, gender, birth_date, profile_photo_url, bio, status_note, status_note_expires_at, song_title, song_artist, song_artwork_url, song_preview_url, song_clip_start, song_expires_at, is_active";

  const showTrash = isAdmin && searchParams.get("trash") === "1";

  let usersQuery = supabaseAdmin
    .from("users")
    .select(selectFields)
    .order("role")
    .order("name");

  // Default: sembunyikan akun yang sudah dihapus. Mode "trash" (khusus admin,
  // dipanggil lewat ?trash=1) kebalikannya — cuma tampilin yang dihapus, buat
  // halaman Sampah/restore.
  usersQuery = showTrash
    ? usersQuery.not("deleted_at", "is", null)
    : usersQuery.is("deleted_at", null);

  const { data, error } = await usersQuery;

  if (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }

  // Set user_id yang sudah punya kredensial WebAuthn tersimpan — buat bedain
  // "diaktifkan tapi belum daftar" vs "sudah terdaftar beneran"
  let enrolledBiometricIds = new Set<string>();
  if (isAdmin) {
    const { data: credRows } = await supabaseAdmin
      .from("user_webauthn_credentials")
      .select("user_id");
    enrolledBiometricIds = new Set((credRows ?? []).map((c: any) => c.user_id));
  }

  // Catatan/lagu yang sudah lewat 24 jam beneran dibersihkan dari database
  // di sini (bukan cuma disembunyikan di response) — sama seperti GET /api/profile.
  const expiryResults = await Promise.all(
    (data ?? []).map((u: any) => clearExpiredStoryFields(supabaseAdmin, u))
  );

  // Lookup id → nama dari data yang SUDAH diambil di atas. Tidak perlu query
  // tambahan ke DB cuma untuk tahu nama si penonaktif.
  const nameById = new Map<string, string>(
    (data ?? []).map((u: any) => [u.id, u.name])
  );

  const users = (data ?? []).map((u: any, i: number) => {
    const { noteExpired, songExpired } = expiryResults[i];
    return {
      ...u,
      roles: Array.isArray(u.roles) && u.roles.length > 0
        ? u.roles
        : [u.role].filter(Boolean),
      shift: u.shift ?? "PAGI",
      password_set: isAdmin ? (u.password_set ?? false) : false,
      face_embedding: isAdmin
        ? (u.face_embedding !== null && u.face_embedding !== undefined)
        : false,
      force_logout_at: isAdmin ? (u.force_logout_at ?? null) : null,
      biometric_enabled: isAdmin ? (u.biometric_enabled ?? false) : false,
      biometric_enrolled: isAdmin ? enrolledBiometricIds.has(u.id) : false,
      phone_number: (isAdmin || isKepala) ? (u.phone_number ?? null) : null,
      email: isAdmin ? (u.email ?? null) : null,
      birth_date: u.birth_date ?? null,
      gender: u.gender ?? null,
      // Default true — user lama sebelum migrasi tidak boleh tiba-tiba dianggap mati
           is_active: u.is_active ?? true,
      deactivated_at: isAdmin ? (u.deactivated_at ?? null) : null,
      // null kalau admin yang menonaktifkan sudah dihapus akunnya (FK jadi NULL)
            deactivated_by: isAdmin ? (u.deactivated_by ?? null) : null,
      deactivated_by_name: isAdmin && u.deactivated_by
        ? (nameById.get(u.deactivated_by) ?? null)
        : null,
      status_note: noteExpired ? null : (u.status_note ?? null),
      status_note_expires_at: noteExpired ? null : (u.status_note_expires_at ?? null),
      song_title: songExpired ? null : (u.song_title ?? null),
      song_artist: songExpired ? null : (u.song_artist ?? null),
      song_artwork_url: songExpired ? null : (u.song_artwork_url ?? null),
      song_preview_url: songExpired ? null : (u.song_preview_url ?? null),
      song_clip_start: songExpired ? 0 : (u.song_clip_start ?? 0),
      song_expires_at: songExpired ? null : (u.song_expires_at ?? null),
    };
  });

  // User nonaktif hanya tampil untuk admin (biar bisa diaktifkan kembali).
  // Role lain tidak perlu lihat akun yang sudah dimatikan.
  const visibleUsers = isAdmin ? users : users.filter((u) => u.is_active !== false);

  return NextResponse.json({ success: true, users: visibleUsers });
}

// ── POST — buat user baru ──────────────────────────────────────────────────
async function postHandler(req: NextRequest, ctx: any, user: AuthUser) {
  const userRoles: string[] = user.roles ?? [user.role];
  if (!isFullAccess(userRoles)) {
    return NextResponse.json({ success: false, message: "Akses ditolak" }, { status: 403 });
  }

  const body = await req.json();
  const { name, phone_number, roles: inputRoles, role: inputRole, shift = "PAGI", birth_date, gender } = body;

  // Support input roles array ATAU role tunggal (backward compat)
  const rolesArray: string[] = Array.isArray(inputRoles) && inputRoles.length > 0
    ? inputRoles
    : inputRole
      ? [inputRole]
      : [];

  // Role boleh KOSONG saat buat akun — di-assign nanti lewat Edit User.
  // Yang tetap wajib hanya nama & nomor WA.
  if (!name || !phone_number) {
    return NextResponse.json(
      { success: false, message: "Nama dan nomor WA wajib diisi" },
      { status: 400 }
    );
  }

  // User BARU tidak boleh pakai role yang sudah dipensiunkan, walau request
  // dikirim langsung ke API (bypass dropdown).
  const blockedNewRoles = rolesArray.filter((r) => DEPRECATED_ROLES.has(r));
  if (blockedNewRoles.length > 0) {
    return NextResponse.json(
      { success: false, message: `Role sudah tidak tersedia: ${blockedNewRoles.join(", ")}` },
      { status: 400 }
    );
  }

  const primaryRole = rolesArray[0] ?? ""; // "" kalau belum ada role — kolom role NOT NULL, tidak boleh null
  const normalizedPhone = normalizePhone(String(phone_number));

  const { data: existing } = await supabaseAdmin
    .from("users")
    .select("id")
    .eq("phone_number", normalizedPhone)
    .maybeSingle();

  if (existing) {
    return NextResponse.json(
      { success: false, message: "Nomor WA sudah terdaftar" },
      { status: 409 }
    );
  }

  const tempPassword = await bcrypt.hash(`temp_${Date.now()}`, 10);

  const { data: newUser, error } = await supabaseAdmin
    .from("users")
    .insert({
      name,
      phone_number: normalizedPhone,
      role: primaryRole,      // primary role (kolom lama)
      roles: rolesArray,      // semua roles (kolom baru)
      shift,
      password: tempPassword,
      password_set: false,
      created_by: user.id,
      birth_date: birth_date || null,
      gender: gender || null,
      is_active: true,
    })
    .select("id, name, phone_number, role, roles, shift, password_set, birth_date, gender, is_active")
    .single();

  if (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, user: newUser });
}

// ── PUT — update user ──────────────────────────────────────────────────────
async function putHandler(req: NextRequest, ctx: any, currentUser: AuthUser) {
  const currentUserRoles: string[] = currentUser.roles ?? [currentUser.role];
  if (!isFullAccess(currentUserRoles)) {
    return NextResponse.json({ success: false, message: "Akses ditolak" }, { status: 403 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, message: "Body tidak valid" }, { status: 400 });
  }

  const {
    id,
    name,
    phone_number,
    roles: inputRoles,
    role: inputRole,
    shift,
    birth_date,
    gender,
    _resetPassword,
    _forceLogout,
    _toggleBiometric,
    _resetBiometric,
    _toggleActive,
    _restore,
  } = body;

  if (!id) {
    return NextResponse.json({ success: false, message: "ID user wajib" }, { status: 400 });
  }

  // ── Handle RESTORE user dari arsip ─────────────────────────────────────────
  // Mengembalikan user arsip (soft-delete) ke Management User. Data identitas
  // asli (nama/email/no WA/role/roles) diambil dari snapshot archived_meta yang
  // disimpan saat arsip. Password lama TIDAK bisa dipulihkan (hash-nya ditimpa),
  // jadi password_set di-reset false → user bikin password baru saat login.
  // Akses: siapa pun yang lolos isFullAccess di atas (ADMIN/PROGRAMMER/ASISTEN_CEO).
  if (_restore === true) {
    const { data: target, error: fetchErr } = await supabaseAdmin
      .from("users")
      .select("id, name, role, roles, deleted_at, archived_meta")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json({ success: false, message: fetchErr.message }, { status: 500 });
    }
    if (!target) {
      return NextResponse.json({ success: false, message: "User tidak ditemukan" }, { status: 404 });
    }
    // Restore HANYA untuk user yang memang ada di arsip.
    if (!target.deleted_at) {
      return NextResponse.json(
        { success: false, message: "User ini tidak ada di arsip — tidak perlu di-restore" },
        { status: 400 }
      );
    }

    const meta = (target.archived_meta ?? null) as {
      name?: string; email?: string; phone_number?: string; role?: string; roles?: string[];
    } | null;

    // Nama: dari snapshot kalau ada, kalau tidak strip suffix "(Ex ...)".
    const strippedName = target.name.replace(/\s*\((?:Ex|EX) .*?\)\s*$/, "").trim();
    const restoredName = meta?.name ?? strippedName;
    // Role & kontak: dari snapshot. User lama (diarsipkan sebelum fitur ini)
    // tidak punya snapshot → role/kontak tidak bisa auto-pulih.
    const restoredRole = meta?.role ?? "";
    const restoredRoles = Array.isArray(meta?.roles) ? meta!.roles! : (restoredRole ? [restoredRole] : []);
    const restoredEmail = meta?.email ?? null;
    const restoredPhone = meta?.phone_number ?? null;

    // ── Anti-duplikasi: nomor/email asli bisa saja sudah dipakai akun aktif lain
    if (restoredPhone) {
      const { data: dup } = await supabaseAdmin
        .from("users").select("id")
        .eq("phone_number", restoredPhone).is("deleted_at", null).neq("id", id)
        .maybeSingle();
      if (dup) {
        return NextResponse.json(
          { success: false, message: "Gagal restore — nomor WA user ini sudah dipakai akun aktif lain. Ubah dulu nomor akun yang bentrok." },
          { status: 409 }
        );
      }
    }
    if (restoredEmail) {
      const { data: dup } = await supabaseAdmin
        .from("users").select("id")
        .eq("email", restoredEmail).is("deleted_at", null).neq("id", id)
        .maybeSingle();
      if (dup) {
        return NextResponse.json(
          { success: false, message: "Gagal restore — email user ini sudah dipakai akun aktif lain." },
          { status: 409 }
        );
      }
    }

    const restoreUpdates: Record<string, any> = {
      name: restoredName,
      role: restoredRole,
      roles: restoredRoles,
      is_active: true,
      deleted_at: null,
      deleted_by: null,
      deactivated_at: null,
      deactivated_by: null,
      force_logout_at: null,
      archived_meta: null,
      // Password lama sudah ditimpa saat arsip → paksa user set password baru.
      password_set: false,
    };
    // Tulis email/phone HANYA kalau snapshot-nya ada, supaya user lama tidak
    // malah ketimpa null yang bikin login error.
    if (restoredEmail !== null) restoreUpdates.email = restoredEmail;
    if (restoredPhone !== null) restoreUpdates.phone_number = restoredPhone;

    const { error: restoreErr } = await supabaseAdmin
      .from("users").update(restoreUpdates).eq("id", id);

    if (restoreErr) {
      return NextResponse.json({ success: false, message: restoreErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: meta
        ? `${restoredName} berhasil di-restore ke Management User. User set password baru saat login berikutnya.`
        : `${restoredName} berhasil di-restore. Catatan: akun lama (sebelum fitur snapshot) — role & nomor WA perlu di-set ulang lewat Edit User.`,
    });
  }

  // ── Handle force logout ────────────────────────────────────────────────────
  if (_forceLogout === true) {
    if (id === currentUser.id) {
      return NextResponse.json(
        { success: false, message: "Gunakan logout biasa untuk akun sendiri" },
        { status: 400 }
      );
    }
    const { error } = await supabaseAdmin
      .from("users")
      .update({ force_logout_at: new Date().toISOString() })
      .eq("id", id);

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }
    return NextResponse.json({
      success: true,
      message: "Session user berhasil di-logout.",
    });
  }

  // ── Handle aktif / nonaktif akun ───────────────────────────────────────────
  if (typeof _toggleActive === "boolean") {
    if (id === currentUser.id) {
      return NextResponse.json(
        { success: false, message: "Tidak bisa menonaktifkan akun sendiri" },
        { status: 400 }
      );
    }

        const nowIso = new Date().toISOString();
    const statusUpdates: Record<string, any> = {
      is_active: _toggleActive,
      deactivated_at: _toggleActive ? null : nowIso,
      // Dibersihkan saat diaktifkan lagi — biar tidak menyisakan jejak lama
      // yang menyesatkan kalau nanti dinonaktifkan orang lain.
      deactivated_by: _toggleActive ? null : currentUser.id,
    };

    // Saat dinonaktifkan, session yang sedang aktif ikut diakhiri —
    // kalau tidak, user masih bisa lanjut pakai app sampai token-nya habis.
    if (!_toggleActive) statusUpdates.force_logout_at = nowIso;

    const { error } = await supabaseAdmin
      .from("users")
      .update(statusUpdates)
      .eq("id", id);

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: _toggleActive
        ? "Akun berhasil diaktifkan kembali"
        : "Akun dinonaktifkan & session-nya diakhiri",
    });
  }
  // ── Handle toggle eligibility sidik jari/biometrik ─────────────────────────
  if (typeof _toggleBiometric === "boolean") {
    const { error } = await supabaseAdmin
      .from("users")
      .update({ biometric_enabled: _toggleBiometric })
      .eq("id", id);

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }
    return NextResponse.json({
      success: true,
      message: _toggleBiometric
        ? "Sidik jari diaktifkan — user akan diminta daftar di HP-nya"
        : "Sidik jari dinonaktifkan",
    });
  }

  // ── Handle reset kredensial sidik jari/biometrik ───────────────────────────
  if (_resetBiometric === true) {
    const { error } = await supabaseAdmin
      .from("user_webauthn_credentials")
      .delete()
      .eq("user_id", id);

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, message: "Kredensial sidik jari berhasil direset" });
  }

  // ── Handle reset password ──────────────────────────────────────────────────
  if (_resetPassword === true) {
    const tempPassword = await bcrypt.hash(`reset_${Date.now()}`, 10);
    const { error } = await supabaseAdmin
      .from("users")
      .update({ password: tempPassword, password_set: false })
      .eq("id", id);

    if (error) {
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, message: "Password berhasil direset" });
  }

  // ── Handle regular update ──────────────────────────────────────────────────
  const updates: Record<string, any> = {};

  if (name !== undefined && name !== null) updates.name = name;
  if (shift !== undefined && shift !== null) updates.shift = shift;

  // Update roles — support array atau string tunggal
  const rolesArray: string[] | null =
    Array.isArray(inputRoles) && inputRoles.length > 0
      ? inputRoles
      : inputRole
        ? [inputRole]
        : null;

  if (rolesArray !== null) {
    // Cegah PENAMBAHAN role yang sudah dipensiunkan lewat edit / API langsung.
    // User lama yang SUDAH punya role tsb tetap boleh menyimpannya (tidak
    // kehilangan data) — jadi yang diblokir hanya role deprecated yang BARU.
    const incomingDeprecated = rolesArray.filter((r) => DEPRECATED_ROLES.has(r));
    if (incomingDeprecated.length > 0) {
      const { data: currentRow } = await supabaseAdmin
        .from("users")
        .select("role, roles")
        .eq("id", id)
        .maybeSingle();

      const currentRoles: string[] =
        Array.isArray(currentRow?.roles) && currentRow!.roles.length > 0
          ? currentRow!.roles
          : currentRow?.role
            ? [currentRow.role]
            : [];

      const addingNew = incomingDeprecated.filter((r) => !currentRoles.includes(r));
      if (addingNew.length > 0) {
        return NextResponse.json(
          { success: false, message: `Role sudah tidak tersedia: ${addingNew.join(", ")}` },
          { status: 400 }
        );
      }
    }

    updates.roles = rolesArray;
    updates.role = rolesArray[0]; // sync primary role
  }

  if (birth_date !== undefined) updates.birth_date = birth_date || null;
  if (gender !== undefined) updates.gender = gender || null;
  if (phone_number !== undefined && phone_number !== null && phone_number !== "") {
    updates.phone_number = normalizePhone(String(phone_number));
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { success: false, message: "Tidak ada field yang diupdate" },
      { status: 400 }
    );
  }

  const { data, error } = await supabaseAdmin
    .from("users")
    .update(updates)
    .eq("id", id)
    .select("id, name, phone_number, role, roles, shift, birth_date, gender, is_active")
    .single();

  if (error) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, user: data });
}


// ── DELETE — arsipkan user sebagai Ex Karyawan / Ex PKL ────────────────────
// Catatan arsitektur: tombol "Hapus Akun" di UI sebenarnya memanggil endpoint
// ini untuk SOFT-DELETE + RENAME, bukan hard delete. Alasannya: FK dari tabel
// seperti sales_online_reports (CASCADE) dan journal_entries (SET NULL) akan
// bikin data historis hilang atau jadi "Unknown" kalau user beneran dihapus.
// Dengan pola ini, row user tetap ada di tabel, cuma nama & akses-nya diubah
// — jurnal lama tetap nunjukin "Nabila (Ex PKL Solit)" dengan benar.
async function deleteHandler(req: NextRequest, ctx: any, currentUser: AuthUser) {
  const currentUserRoles: string[] = currentUser.roles ?? [currentUser.role];
  if (!isFullAccess(currentUserRoles)) {
    return NextResponse.json({ success: false, message: "Akses ditolak" }, { status: 403 });
  }

  // Hapus akun dikunci khusus 1 ID — admin/programmer lain tetap punya
  // full access ke fitur lain, tapi tidak bisa mengarsipkan user.
  if (currentUser.id !== DELETE_USER_ALLOWED_ID) {
    return NextResponse.json(
      { success: false, message: "Akses ditolak — hanya akun tertentu yang bisa menghapus user" },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ success: false, message: "ID user wajib" }, { status: 400 });
  }
  if (id === currentUser.id) {
    return NextResponse.json(
      { success: false, message: "Tidak bisa menghapus akun sendiri" },
      { status: 400 }
    );
  }

  // Cek status user — biar pesan error-nya informatif (nama + apakah udah arsip).
  const { data: existingUser } = await supabaseAdmin
    .from("users")
    .select("name, role, deleted_at")
    .eq("id", id)
    .maybeSingle();

  if (!existingUser) {
    return NextResponse.json(
      { success: false, message: "User tidak ditemukan" },
      { status: 404 }
    );
  }

  if (existingUser.deleted_at) {
    return NextResponse.json(
      { success: false, message: "User ini sudah diarsipkan sebelumnya" },
      { status: 400 }
    );
  }

  // ARSIPKAN sebagai Ex Karyawan / Ex PKL (soft delete + rename).
  // Nama lama tetap muncul di jurnal, cashflow, dan sales report lama.
  const { error: rpcError } = await supabaseAdmin.rpc("archive_user_as_ex", {
    target_user_id: id,
    actor_user_id: currentUser.id,
  });

  if (rpcError) {
    return NextResponse.json(
      { success: false, message: `Gagal mengarsipkan user: ${rpcError.message}` },
      { status: 500 }
    );
  }

  const isPKL =
    existingUser.role?.startsWith("PKL") || existingUser.role?.includes("_PKL");
  const labelType = isPKL ? "Ex PKL" : "Ex Karyawan";

  return NextResponse.json({
    success: true,
    message: `${existingUser.name} berhasil diarsipkan sebagai ${labelType} Solit. Nama ini akan tetap muncul di jurnal & laporan lama.`,
  });
}

export const GET = withAuth(getHandler);
export const POST = withAuth(postHandler);
export const PUT = withAuth(putHandler);
export const DELETE = withAuth(deleteHandler);
// src/lib/driveServer.ts
// SERVER-ONLY helpers untuk Drive (pakai supabaseAdmin + crypto). JANGAN import di client.
import crypto from "crypto";
import { supabaseAdmin } from "@/services/supabaseAdmin";
import { AuthUser } from "@/lib/auth";
import { DEFAULT_QUOTA_BYTES, canAdminDrive } from "@/lib/drive";

const PIN_SECRET = process.env.SUPABASE_SERVICE_ROLE_KEY || "drive-pin-secret";
const PIN_COOKIE_TTL_SEC = 2 * 60 * 60; // 2 jam

// ── Roles dari AuthUser (raw, konsisten dgn middleware) ──────────────────────
export function getRoles(user: AuthUser): string[] {
  const anyUser = user as any;
  return Array.isArray(anyUser.roles) && anyUser.roles.length > 0
    ? anyUser.roles
    : [anyUser.role].filter(Boolean);
}

// ── PIN hashing (scrypt, tanpa dependency eksternal) ─────────────────────────
export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pin, salt, 32);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}
export function verifyPin(pin: string, stored: string | null): boolean {
  if (!stored) return false;
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(pin, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

// ── Cookie "sudah unlock PIN folder ini" (HMAC, stateless) ───────────────────
export function pinCookieName(folderId: string): string {
  return `drive_pin_${folderId}`;
}
export function signPinCookie(folderId: string, userId: string): string {
  const exp = Date.now() + PIN_COOKIE_TTL_SEC * 1000;
  const payload = `${folderId}.${userId}.${exp}`;
  const sig = crypto.createHmac("sha256", PIN_SECRET).update(payload).digest("hex");
  return `${payload}.${sig}`;
}
export function verifyPinCookie(value: string | undefined, folderId: string, userId: string): boolean {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  const [fid, uid, expStr, sig] = parts;
  if (fid !== folderId || uid !== userId) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = crypto.createHmac("sha256", PIN_SECRET).update(`${fid}.${uid}.${expStr}`).digest("hex");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const PIN_COOKIE_MAX_AGE = PIN_COOKIE_TTL_SEC;

// ── Tipe baris DB ────────────────────────────────────────────────────────────
export interface FolderRow {
  id: string; owner_id: string; parent_id: string | null; name: string;
  is_public: boolean; pin_hash: string | null; deleted_at: string | null;
  division_id: string | null; info_youtube_url: string | null;
}

// ── Rantai folder (self → ... → root) ────────────────────────────────────────
export async function getFolderChain(folderId: string): Promise<FolderRow[]> {
  const chain: FolderRow[] = [];
  let cur: string | null = folderId;
  let guard = 0;
  while (cur && guard++ < 60) {
    const res = await supabaseAdmin
      .from("drive_folders")
      .select("id, owner_id, parent_id, name, is_public, pin_hash, deleted_at, division_id, info_youtube_url")
      .eq("id", cur)
      .maybeSingle();
    const data = res.data as FolderRow | null;
    if (!data || data.deleted_at) break;
    chain.push(data);
    cur = data.parent_id;
  }
  return chain;
}

/** Folder ter-kunci PIN terdekat di rantai (chain[0] = target). */
export function nearestLockedFolder(chain: FolderRow[]): FolderRow | null {
  return chain.find((f) => !!f.pin_hash) ?? null;
}

// ── Otorisasi folder ─────────────────────────────────────────────────────────
export async function resolveFolderAccess(folderId: string, userId: string, roles: string[]) {
  const chain = await getFolderChain(folderId);
  if (chain.length === 0) return { folder: null as FolderRow | null, chain, canView: false, canEdit: false };
  const folder = chain[0];
  if (canAdminDrive(roles)) return { folder, chain, canView: true, canEdit: true };

  // Folder divisi: akses ditentukan keanggotaan divisi, BUKAN owner/PIN/share biasa.
  const divisionId = chain.map((f) => f.division_id).find((d) => !!d) ?? null;
  if (divisionId) {
    const acc = await resolveDivisionAccess(divisionId, userId, roles);
    return { folder, chain, canView: acc.canView, canEdit: acc.canEdit };
  }

  if (folder.owner_id === userId) return { folder, chain, canView: true, canEdit: true };

  const isPublic = chain.some((f) => f.is_public);
  const { data: shares } = await supabaseAdmin
    .from("drive_shares").select("permission")
    .eq("resource_type", "folder")
    .in("resource_id", chain.map((f) => f.id))
    .eq("shared_with_user_id", userId);
  const hasEditShare = (shares ?? []).some((s) => s.permission === "edit");
  const hasAnyShare = (shares ?? []).length > 0;

  return { folder, chain, canView: isPublic || hasAnyShare, canEdit: hasEditShare };
}

// ── Otorisasi file ───────────────────────────────────────────────────────────
export async function resolveFileAccess(
  file: { id: string; owner_id: string; folder_id: string | null },
  userId: string, roles: string[]
) {
  if (canAdminDrive(roles)) return { canView: true, canEdit: true, chain: [] as FolderRow[] };
  if (file.owner_id === userId) return { canView: true, canEdit: true, chain: [] as FolderRow[] };

  let folderAcc = { canView: false, canEdit: false, chain: [] as FolderRow[] };
  if (file.folder_id) {
    const acc = await resolveFolderAccess(file.folder_id, userId, roles);
    folderAcc = { canView: acc.canView, canEdit: acc.canEdit, chain: acc.chain };
  }
  const { data: shares } = await supabaseAdmin
    .from("drive_shares").select("permission")
    .eq("resource_type", "file").eq("resource_id", file.id).eq("shared_with_user_id", userId);
  const fileEdit = (shares ?? []).some((s) => s.permission === "edit");
  const fileView = (shares ?? []).length > 0;

  return {
    canView: folderAcc.canView || fileView,
    canEdit: folderAcc.canEdit || fileEdit,
    chain: folderAcc.chain,
  };
}

// ── Kuota ────────────────────────────────────────────────────────────────────
export async function getOrCreateQuota(userId: string) {
  const { data } = await supabaseAdmin
    .from("drive_quotas").select("user_id, max_bytes, used_bytes")
    .eq("user_id", userId).maybeSingle();
  if (data) return data as { user_id: string; max_bytes: number; used_bytes: number };
  const row = { user_id: userId, max_bytes: DEFAULT_QUOTA_BYTES, used_bytes: 0 };
  await supabaseAdmin.from("drive_quotas").insert(row);
  return row;
}
export async function addUsedBytes(userId: string, delta: number): Promise<void> {
  await supabaseAdmin.rpc("drive_add_used_bytes", { p_user: userId, p_delta: delta });
}

// ── Kumpulkan seluruh subtree (untuk hapus folder) ───────────────────────────
export async function collectSubtree(rootFolderId: string) {
  const folderIds: string[] = [];
  const files: { id: string; storage_path: string; size_bytes: number; owner_id: string }[] = [];
  const queue: string[] = [rootFolderId];
  let guard = 0;
  while (queue.length && guard++ < 100000) {
    const fid = queue.shift() as string;
    folderIds.push(fid);
    const { data: subs } = await supabaseAdmin.from("drive_folders").select("id").eq("parent_id", fid);
    for (const s of subs ?? []) queue.push(s.id);
    const { data: fs } = await supabaseAdmin
      .from("drive_files").select("id, storage_path, size_bytes, owner_id").eq("folder_id", fid);
    for (const f of fs ?? []) files.push(f as any);
  }
  return { folderIds, files };
}


// ── Drive Divisi ─────────────────────────────────────────────────────────────
export interface DivisionRow {
  id: string; slug: string; name: string;
  info_youtube_url: string | null; info_note: string | null; manage_role: string | null;
}

export async function getDivisionById(divisionId: string): Promise<DivisionRow | null> {
  const res = await supabaseAdmin
    .from("drive_divisions")
    .select("id, slug, name, info_youtube_url, info_note, manage_role")
    .eq("id", divisionId)
    .maybeSingle();
  return (res.data as DivisionRow | null) ?? null;
}

/** Hak user atas satu divisi. Admin & kepala divisi = manage penuh; sisanya lewat grant. */
export async function resolveDivisionAccess(divisionId: string, userId: string, roles: string[]) {
  const division = await getDivisionById(divisionId);
  if (!division) return { division: null as DivisionRow | null, canView: false, canEdit: false, canManage: false };

  if (canAdminDrive(roles)) return { division, canView: true, canEdit: true, canManage: true };
  if (division.manage_role && roles.includes(division.manage_role))
    return { division, canView: true, canEdit: true, canManage: true };

  const res = await supabaseAdmin
    .from("drive_division_access")
    .select("permission")
    .eq("division_id", divisionId)
    .eq("user_id", userId)
    .maybeSingle();
  const perm = (res.data as { permission: string } | null)?.permission ?? null;
  if (!perm) return { division, canView: false, canEdit: false, canManage: false };
  return { division, canView: true, canEdit: perm === "edit", canManage: false };
}

/** Semua divisi yang BOLEH dilihat user (buat kartu "Drive Divisi" di beranda). */
export async function getAccessibleDivisions(userId: string, roles: string[]) {
  const all = await supabaseAdmin
    .from("drive_divisions")
    .select("id, slug, name, info_youtube_url, info_note, manage_role")
    .order("name", { ascending: true });
  const divisions = (all.data as DivisionRow[] | null) ?? [];
  if (divisions.length === 0) return [];

  const isAdmin = canAdminDrive(roles);

  const grantRes = await supabaseAdmin
    .from("drive_division_access")
    .select("division_id, permission")
    .eq("user_id", userId);
  const grants = new Map<string, string>();
  for (const g of (grantRes.data as { division_id: string; permission: string }[] | null) ?? [])
    grants.set(g.division_id, g.permission);

  const out: (DivisionRow & { can_view: boolean; can_edit: boolean; can_manage: boolean })[] = [];
  for (const d of divisions) {
    const isHead = !!d.manage_role && roles.includes(d.manage_role);
    const grant = grants.get(d.id) ?? null;
    const canManage = isAdmin || isHead;
    const canView = canManage || !!grant;
    if (!canView) continue;
    out.push({ ...d, can_view: true, can_edit: canManage || grant === "edit", can_manage: canManage });
  }
  return out;
}
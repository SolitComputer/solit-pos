// src/lib/drive.ts
// Helper, tipe, dan konstanta untuk fitur Drive. Murni helper/tipe (aman di
// client & server) — SEMUA query DB ada di route handler, bukan di sini.
import { DRIVE_ADMIN_ROLES, DRIVE_QUOTA_MANAGE_ROLES, isPKLRole } from "@/lib/permissions";

// ── Storage ──────────────────────────────────────────────────────────────────
export const DRIVE_BUCKET = "drive";

// ── Kuota ────────────────────────────────────────────────────────────────────
const GB = 1024 ** 3;
export const DEFAULT_QUOTA_BYTES = 10 * GB; // 10 GB default
export const QUOTA_WARN_RATIO = 0.9;        // warning saat >= 90%

// ── Tipe ─────────────────────────────────────────────────────────────────────
export type DrivePermission = "view" | "edit";
export type DriveResourceType = "folder" | "file";

export interface DriveFolder {
  id: string;
  owner_id: string;
  parent_id: string | null;
  name: string;
  is_public: boolean;
  has_pin: boolean;        // turunan dari (pin_hash != null) — JANGAN kirim hash ke client
  created_at: string;
  updated_at: string;
}

export interface DriveFile {
  id: string;
  owner_id: string;
  folder_id: string | null;
  name: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string;
  updated_at: string;
}

export interface DriveQuota {
  user_id: string;
  max_bytes: number;
  used_bytes: number;
}

export interface DriveShare {
  id: string;
  resource_type: DriveResourceType;
  resource_id: string;
  shared_with_user_id: string;
  permission: DrivePermission;
}

export interface DriveShareLink {
  token: string;
  resource_type: DriveResourceType;
  resource_id: string;
  permission: DrivePermission;
  expires_at: string | null;
}

// ── Gating role ──────────────────────────────────────────────────────────────
/** Karyawan boleh pakai Drive kalau punya minimal 1 role NON-PKL (cek RAW roles). */
export function canUseDrive(userRoles: string[]): boolean {
  return userRoles.some((r) => !isPKLRole(r));
}
/** Admin Drive = akses SEMUA drive + bypass PIN. */
export function canAdminDrive(userRoles: string[]): boolean {
  return userRoles.some((r) => (DRIVE_ADMIN_ROLES as string[]).includes(r));
}
/** Boleh set kuota (maks GB) user lain. */
export function canManageQuota(userRoles: string[]): boolean {
  return userRoles.some((r) => (DRIVE_QUOTA_MANAGE_ROLES as string[]).includes(r));
}

// ── Helper file ──────────────────────────────────────────────────────────────
/** Path byte di bucket: pakai fileId (BUKAN nama asli) agar rename & nama dobel aman. */
export function buildStoragePath(ownerId: string, fileId: string): string {
  return `${ownerId}/${fileId}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** i;
  return `${val.toFixed(val >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function quotaPercent(used: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(100, Math.round((used / max) * 100));
}

export function isQuotaNearFull(used: number, max: number): boolean {
  return max > 0 && used / max >= QUOTA_WARN_RATIO;
}
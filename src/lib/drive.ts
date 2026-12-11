// src/lib/drive.ts
// Helper, tipe, dan konstanta untuk fitur Drive. Murni helper/tipe (aman di
// client & server) — SEMUA query DB ada di route handler, bukan di sini.
import { DRIVE_ADMIN_ROLES, DRIVE_QUOTA_MANAGE_ROLES, isPKLRole } from "@/lib/permissions";

// ── Storage ──────────────────────────────────────────────────────────────────
export const DRIVE_BUCKET = "drive";

// Folder channel yang otomatis dibuat tiap bikin folder baru di Drive Divisi.
export const DRIVE_DIVISION_CHANNELS = [
  "E-Commerce",
  "Story Instagram",
  "Mentahan Bahan Posting",
  "Story WhatsApp",
  "Bahan Story Toko",
] as const;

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
  division_id: string | null;       // null = folder drive biasa; terisi = milik divisi
  info_youtube_url: string | null;  // link (i) per folder
  info_note: string | null;         // catatan teks (i) per folder
  linked_laptop_id?: string | null;    // model laptop (Barang Siap Jual) yg di-link — hanya folder utama
  linked_laptop_label?: string | null; // teks tampilan barang terhubung
  checklist_done?: boolean;            // ceklis "dikerjakan" per folder channel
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
  kind?: "file" | "note";       // 'note' = catatan teks (caption), tanpa byte storage
  content?: string | null;      // isi note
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

// ── Drive Divisi ───────────────────────────────────────────────────────────
export interface DriveDivision {
  id: string;
  slug: string;
  name: string;
  info_youtube_url: string | null;
  info_note: string | null;
  manage_role: string | null;
  // diisi server per-request (hak user yang login):
  can_view?: boolean;
  can_edit?: boolean;
  can_manage?: boolean;
}

export interface DriveDivisionMember {
  id: string;            // id baris drive_division_access
  user_id: string;
  user_name: string;
  permission: DrivePermission;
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

// ── YouTube: ubah link apa pun jadi URL embed (buat popup iframe, BUKAN redirect) ──
/** Terima watch?v=, youtu.be/, /shorts/, /embed/ → kembalikan URL embed. null kalau bukan YouTube valid. */
export function youtubeEmbedUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const url = raw.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?[^]*?\bv=)([A-Za-z0-9_-]{11})/,
    /youtu\.be\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/embed\/([A-Za-z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return `https://www.youtube.com/embed/${m[1]}`;
  }
  return null;
}

// ── Drive Divisi: Pipeline checklist per item ─────────────────────────────────
export type DrivePipelineStage =
  | "checklist" | "promo_wa" | "rawat_akun" | "promosi_fb" | "promosi_ecom" | "promosi_sosmed";

// Urutan bertahap: tiap stage kebuka kalau stage sebelumnya sudah di-checklist.
// source: 'none' = cuma checkbox; 'custom' = dropdown opsi divisi; 'awareness' = dropdown akun Awareness.
export const DRIVE_PIPELINE_STAGES: { key: DrivePipelineStage; label: string; source: "none" | "custom" | "awareness" }[] = [
  { key: "checklist",      label: "Checklist",          source: "none" },
  { key: "promo_wa",       label: "Promo WA Internal",  source: "custom" },
  { key: "rawat_akun",     label: "Rawat Akun",         source: "awareness" },
  { key: "promosi_fb",     label: "Promosi FB",         source: "awareness" },
  { key: "promosi_ecom",   label: "Promosi E-commerce", source: "custom" },
  { key: "promosi_sosmed", label: "Promosi Sosmed",     source: "custom" },
];
export const DRIVE_PIPELINE_CUSTOM_STAGES: DrivePipelineStage[] = ["promo_wa", "promosi_ecom", "promosi_sosmed"];

export interface DrivePipelineStatus {
  resource_type: "folder" | "file";
  resource_id: string;
  stage: DrivePipelineStage;
  checked: boolean;
  value: string | null;
  value_ref: string | null;
}
export interface DrivePipelineOption { id: string; stage: DrivePipelineStage; label: string; }
export interface DriveAwarenessAccount { id: string; name: string; platform: string | null; brand: string | null; }
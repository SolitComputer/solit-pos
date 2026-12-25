"use client";
// Antrian upload Drive GLOBAL (di luar komponen React).
// Hidup di memori tab browser → upload tetap jalan walau user pindah halaman di dalam POS.
import { useSyncExternalStore } from "react";
import * as tus from "tus-js-client";
import { toast } from "sonner";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export type DriveUploadTarget =
  | { kind: "personal"; folderId: string | null }
  | { kind: "division"; divisionId: string; folderId: string | null };

export type DriveUploadJob = {
  id: string;
  name: string;
  size: number;
  kind: DriveUploadTarget["kind"];
  pct: number;
  status: "queued" | "uploading" | "done" | "error";
  error?: string;
};

type QueueItem = { id: string; file: File; target: DriveUploadTarget };

let jobs: DriveUploadJob[] = [];
const queue: QueueItem[] = [];
const items = new Map<string, QueueItem>(); // disimpan buat tombol "Ulangi"
const listeners = new Set<() => void>();
const idleListeners = new Set<() => void>();
let running = false;

const EMPTY: DriveUploadJob[] = [];

function notify() { listeners.forEach((l) => l()); }
function patchJob(id: string, p: Partial<DriveUploadJob>) {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...p } : j));
  notify();
}
function isBusy() { return jobs.some((j) => j.status === "queued" || j.status === "uploading"); }
function newId() { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }

// Upload resumable (TUS) — potong file jadi chunk 6MB (pindahan dari DriveClient, logic sama).
function uploadViaTus(file: File, bucketPath: string, token: string, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        apikey: SUPABASE_ANON_KEY,
        "x-signature": token,
        "x-upsert": "true",
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024,
      metadata: {
        bucketName: "drive",
        objectName: bucketPath,
        contentType: file.type || "application/octet-stream",
        cacheControl: "3600",
      },
      onError: (err) => reject(err),
      onProgress: (sent, total) => { if (onProgress && total > 0) onProgress(Math.round((sent / total) * 100)); },
      onSuccess: () => resolve(),
    });
    upload.start();
  });
}

// 1 file: minta link → upload TUS → daftarkan ke DB (endpoint & body sama persis dgn versi lama)
async function processOne({ id, file, target }: QueueItem) {
  patchJob(id, { status: "uploading", pct: 0, error: undefined });
  try {
    const base = target.kind === "personal"
      ? "/api/drive/files"
      : `/api/drive/divisions/${target.divisionId}/files`;

    const ur = await fetch(`${base}/upload-url`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(target.kind === "personal"
        ? { folderId: target.folderId, name: file.name, size: file.size, mimeType: file.type }
        : { folderId: target.folderId }),
    });
    const uj = await ur.json();
    if (!uj.success) throw new Error(uj.message ?? "Gagal minta link upload");

    await uploadViaTus(file, uj.path, uj.token, (pct) => patchJob(id, { pct }));

    const cr = await fetch(base, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(target.kind === "personal"
        ? { fileId: uj.fileId, folderId: target.folderId, name: file.name, mimeType: file.type }
        : { fileId: uj.fileId, folderId: target.folderId, name: file.name, mimeType: file.type, size: file.size }),
    });
    const cj = await cr.json();
    if (!cj.success) throw new Error(cj.message ?? "Gagal menyimpan data file");

    patchJob(id, { status: "done", pct: 100 });
    items.delete(id);
  } catch (e: any) {
    patchJob(id, { status: "error", error: e?.message ?? "Gagal upload" });
    toast.error(`${file.name}: ${e?.message ?? "gagal upload"}`);
  }
}

// Jalankan antrian satu per satu (sama seperti loop for lama)
async function runQueue() {
  if (running) return;
  running = true;
  while (queue.length > 0) await processOne(queue.shift()!);
  running = false;
  const ok = jobs.filter((j) => j.status === "done").length;
  if (ok > 0) toast.success(`${ok} file terupload`);
  idleListeners.forEach((l) => l());
}

/** Titipkan file ke antrian global. */
export function enqueueDriveUploads(list: File[], target: DriveUploadTarget) {
  if (list.length === 0) return;
  if (!isBusy()) { jobs = []; items.clear(); } // batch baru → bersihkan riwayat lama
  for (const file of list) {
    const item: QueueItem = { id: newId(), file, target };
    queue.push(item);
    items.set(item.id, item);
    jobs = [...jobs, { id: item.id, name: file.name, size: file.size, kind: target.kind, pct: 0, status: "queued" }];
  }
  notify();
  void runQueue();
}

export const driveUploads = {
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  getSnapshot() { return jobs; },
  /** Dipanggil sekali tiap antrian selesai semua → buat refresh daftar file. */
  onIdle(l: () => void) { idleListeners.add(l); return () => { idleListeners.delete(l); }; },
  retry(id: string) {
    const item = items.get(id);
    if (!item) return;
    patchJob(id, { status: "queued", pct: 0, error: undefined });
    queue.push(item);
    void runQueue();
  },
  dismiss() { if (isBusy()) return; jobs = []; items.clear(); notify(); },
};

/** Hook React: baca daftar upload dari antrian global. */
export function useDriveUploads() {
  return useSyncExternalStore(driveUploads.subscribe, driveUploads.getSnapshot, () => EMPTY);
}

// Kalau user refresh / tutup tab saat masih upload → browser minta konfirmasi dulu
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (!isBusy()) return;
    e.preventDefault();
    e.returnValue = ""; // wajib di Chrome supaya muncul dialog "Tinggalkan situs?"
  });
}
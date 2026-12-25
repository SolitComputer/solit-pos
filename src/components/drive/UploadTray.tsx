"use client";
// Kotak progress upload Drive — tampil di SEMUA halaman selama ada upload.
import { useState } from "react";
import { useDriveUploads, driveUploads } from "@/lib/driveUploadManager";
import { formatBytes } from "@/lib/drive";

export default function UploadTray() {
  const jobs = useDriveUploads();
  const [collapsed, setCollapsed] = useState(false);
  if (jobs.length === 0) return null;

  const active = jobs.filter((j) => j.status === "queued" || j.status === "uploading").length;
  const done = jobs.filter((j) => j.status === "done").length;
  const failed = jobs.filter((j) => j.status === "error").length;
  const title = active > 0
    ? `Mengupload… (${done + failed}/${jobs.length})`
    : failed > 0 ? `${done} berhasil, ${failed} gagal` : `${done} file terupload`;

  return (
    <div className="fixed right-3 sm:right-6 bottom-[calc(96px+env(safe-area-inset-bottom))] lg:bottom-24 z-[55] w-[calc(100vw-1.5rem)] max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200/80 overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 bg-slate-50 border-b border-slate-100">
        {active > 0 ? (
          <span className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin flex-shrink-0" />
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={failed > 0 ? "#e11d48" : "#059669"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0">
            {failed > 0 ? <><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></> : <path d="M20 6L9 17l-5-5" />}
          </svg>
        )}
        <p className="flex-1 min-w-0 text-sm font-semibold text-slate-800 truncate">{title}</p>
        <button type="button" onClick={() => setCollapsed((v) => !v)} aria-label={collapsed ? "Buka" : "Kecilkan"} className="p-1 rounded-lg text-slate-500 hover:bg-slate-200/60">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={collapsed ? "rotate-180" : ""}><path d="M6 9l6 6 6-6" /></svg>
        </button>
        {active === 0 && (
          <button type="button" onClick={() => driveUploads.dismiss()} aria-label="Tutup" className="p-1 rounded-lg text-slate-500 hover:bg-slate-200/60">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        )}
      </div>

      {!collapsed && (
        <ul className="max-h-64 overflow-y-auto divide-y divide-slate-100">
          {jobs.map((j) => (
            <li key={j.id} className="px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="flex-1 min-w-0 text-sm text-slate-700 truncate">{j.name}</span>
                <span className={`text-[11px] font-medium flex-shrink-0 ${j.status === "done" ? "text-emerald-600" : j.status === "error" ? "text-rose-600" : "text-slate-400"}`}>
                  {j.status === "done" ? "Selesai" : j.status === "error" ? "Gagal" : j.status === "uploading" ? `${j.pct}%` : `Antre · ${formatBytes(j.size)}`}
                </span>
              </div>
              {j.status === "uploading" && (
                <div className="mt-1.5 h-1.5 bg-indigo-100 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-300" style={{ width: `${j.pct}%` }} />
                </div>
              )}
              {j.status === "error" && (
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-rose-500 truncate">{j.error}</span>
                  <button type="button" onClick={() => driveUploads.retry(j.id)} className="text-[11px] font-semibold text-indigo-600 hover:underline flex-shrink-0">Ulangi</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {active > 0 && (
        <p className="px-4 py-2 text-[11px] text-slate-400 border-t border-slate-100">
          Boleh pindah halaman, upload tetap jalan. Jangan tutup / refresh tab.
        </p>
      )}
    </div>
  );
}
// src/app/dashboard/drive/page.tsx
import { Suspense } from "react";
import DriveClient from "./DriveClient";

export const metadata = { title: "Drive — Solit POS" };

// Suspense wajib: DriveClient pakai useSearchParams (hindari error build CSR bailout).
export default function Page() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Memuat Drive…</div>}>
      <DriveClient />
    </Suspense>
  );
}
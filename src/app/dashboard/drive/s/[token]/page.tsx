"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";

export default function ShareLinkPage() {
  const params = useParams();
  const router = useRouter();
  const token = String(params?.token ?? "");
  const [state, setState] = useState<"loading" | "error" | "file">("loading");
  const [err, setErr] = useState("");
  const [file, setFile] = useState<{ id: string; name: string } | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current || !token) return;
    ran.current = true;
    (async () => {
      try {
        const r = await fetch(`/api/drive/share-links/${token}`, { method: "POST" });
        const j = await r.json();
        if (!j.success) { setErr(j.message ?? "Link tidak valid"); setState("error"); return; }
        if (j.kind === "folder") {
          router.replace(`/dashboard/drive?ownerId=${j.ownerId}&folderId=${j.resourceId}`);
        } else {
          setFile({ id: j.resourceId, name: j.name });
          setState("file");
        }
      } catch (e: any) { setErr(e?.message ?? "Gagal membuka link"); setState("error"); }
    })();
  }, [token, router]);

  const openFile = async () => {
    if (!file) return;
    const r = await fetch(`/api/drive/files/${file.id}`, { cache: "no-store" });
    const j = await r.json();
    if (j.success && j.url) window.open(j.url, "_blank");
    else toast.error(j.message ?? "Gagal membuka file");
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-8 max-w-sm w-full text-center">
        {state === "loading" && <p className="text-sm text-slate-500">Membuka link…</p>}
        {state === "error" && (
          <>
            <p className="text-sm font-semibold text-rose-600">{err}</p>
            <button onClick={() => router.replace("/dashboard/drive")} className="mt-4 px-4 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">Ke Drive</button>
          </>
        )}
        {state === "file" && file && (
          <>
            <p className="text-sm text-slate-500">File dibagikan ke kamu:</p>
            <p className="text-base font-bold text-slate-900 mt-1 break-words">{file.name}</p>
            <button onClick={openFile} className="mt-4 px-4 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">Buka / Unduh</button>
          </>
        )}
      </div>
    </div>
  );
}
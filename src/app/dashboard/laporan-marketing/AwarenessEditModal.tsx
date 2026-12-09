"use client";

import { useEffect, useRef, useState } from "react";
import { X, Loader2, AlertTriangle, Upload, Clipboard, Pencil } from "lucide-react";
import { CurrencyInput } from "@/components/ui/CurrencyInputField";

const MAX_PHOTOS = 4;

function parseFotoUrls(val: string | null): string[] {
  if (!val) return [];
  if (val.startsWith("[")) {
    try { return JSON.parse(val); } catch { return []; }
  }
  return [val];
}

function compressImage(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const MAX = 1280;
      let w = img.width, h = img.height;
      if (w > MAX || h > MAX) {
        if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
        else { w = Math.round(w * MAX / h); h = MAX; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas not supported"));
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error("Compression failed"));
          resolve(new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.7,
      );
    };
    img.onerror = () => reject(new Error("Gagal memproses gambar"));
    img.src = URL.createObjectURL(file);
  });
}

interface Props {
  row: {
    id: string;
    jangkauan: number;
    foto_bukti_url: string | null;
    tanggal: string;
    merk?: string | null;
    account: {
      name: string;
      platform: { name: string; brand: { name: string } | null } | null;
    } | null;
  };
  onClose: () => void;
  onSuccess: () => void;
}

export default function AwarenessEditModal({ row, onClose, onSuccess }: Props) {
  const [jangkauan, setJangkauan] = useState(Number(row.jangkauan));
  const [merk, setMerk] = useState(row.merk ?? "");
  const [brands, setBrands] = useState<string[]>([]);
  const [editReason, setEditReason] = useState("");

  useEffect(() => {
    fetch("/api/laptops/brands").then((r) => r.json()).then((j) => {
      if (j.success) setBrands(j.data ?? []);
    }).catch(() => {});
  }, []);
  const existingUrls = parseFotoUrls(row.foto_bukti_url);
  const [keepUrls, setKeepUrls] = useState<string[]>(existingUrls);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [newPreviews, setNewPreviews] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const totalPhotos = keepUrls.length + newFiles.length;

  const removeExisting = (idx: number) => {
    setKeepUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const removeNew = (idx: number) => {
    setNewFiles((prev) => prev.filter((_, i) => i !== idx));
    setNewPreviews((prev) => {
      URL.revokeObjectURL(prev[idx]);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const addFiles = async (files: File[]) => {
    const remaining = MAX_PHOTOS - totalPhotos;
    if (remaining <= 0) return;
    const toAdd = files.slice(0, remaining);
    const compressed: File[] = [];
    const previews: string[] = [];
    for (const f of toAdd) {
      try {
        const c = await compressImage(f);
        compressed.push(c);
        previews.push(URL.createObjectURL(c));
      } catch {
        compressed.push(f);
        previews.push(URL.createObjectURL(f));
      }
    }
    setNewFiles((prev) => [...prev, ...compressed]);
    setNewPreviews((prev) => [...prev, ...previews]);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    addFiles(Array.from(files));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  useEffect(() => {
    const handler = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/")) {
          const f = items[i].getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        addFiles(imageFiles);
      }
    };
    document.addEventListener("paste", handler);
    return () => document.removeEventListener("paste", handler);
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!editReason.trim()) return setError("Alasan edit wajib diisi");
    if (jangkauan <= 0) return setError("Jangkauan harus > 0");

    try {
      setLoading(true);
      const uploadedUrls: string[] = [];
      for (const file of newFiles) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/marketing-awareness/upload", { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal upload foto");
        uploadedUrls.push(json.url);
      }

      const allUrls = [...keepUrls, ...uploadedUrls];

      const res = await fetch(`/api/marketing-awareness/${row.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jangkauan,
          foto_bukti_urls: allUrls,
          edit_reason: editReason.trim(),
          merk: merk || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Gagal menyimpan");
      onSuccess();
      onClose();
    } catch (err: any) { setError(err.message); } finally { setLoading(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] sm:mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center">
              <Pencil className="w-4 h-4 text-white" />
            </span>
            <div>
              <h2 className="font-bold text-gray-800 text-base">Edit Laporan</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                {row.account?.platform?.name} · {row.account?.name}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 px-5 py-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Jangkauan</label>
            <CurrencyInput value={jangkauan} onChange={setJangkauan} placeholder="0"
              className="w-full h-10 px-3 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white" />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Merk (dari Data Barang)</label>
            <select value={merk} onChange={(e) => setMerk(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white">
              <option value="">— Tidak ada —</option>
              {merk && !brands.includes(merk) && <option value={merk}>{merk}</option>}
              {brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Foto Bukti <span className="text-gray-400 font-normal ml-1">({totalPhotos}/{MAX_PHOTOS})</span>
            </label>
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple
              onChange={handleFileChange} className="hidden" />

            {(keepUrls.length > 0 || newPreviews.length > 0) && (
              <div className="flex flex-wrap gap-2 mb-2">
                {keepUrls.map((url, i) => (
                  <div key={`existing-${i}`} className="relative">
                    <img src={url} alt={`foto-${i + 1}`} className="h-20 w-20 object-cover rounded-xl border border-gray-200" />
                    <button type="button" onClick={() => removeExisting(i)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shadow-md">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
                {newPreviews.map((src, i) => (
                  <div key={`new-${i}`} className="relative">
                    <img src={src} alt={`foto-baru-${i + 1}`} className="h-20 w-20 object-cover rounded-xl border-2 border-violet-300" />
                    <span className="absolute top-0.5 left-0.5 text-[8px] font-bold bg-violet-600 text-white px-1 rounded">BARU</span>
                    <button type="button" onClick={() => removeNew(i)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shadow-md">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {totalPhotos < MAX_PHOTOS && (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-20 flex flex-col items-center justify-center gap-1 border-2 border-dashed border-gray-200 rounded-xl text-gray-400 hover:border-violet-300 hover:bg-violet-50/30 cursor-pointer transition-colors"
              >
                <Upload className="w-4 h-4" />
                <span className="text-[10px]">Tambah foto atau Ctrl+V paste</span>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Alasan Edit <span className="text-red-500">*</span>
            </label>
            <textarea
              autoFocus
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Jelaskan kenapa data ini diedit..."
              rows={3}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white resize-none"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
              <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-red-700">{error}</p>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} disabled={loading}
              className="flex-1 h-11 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 disabled:opacity-50">
              Batal
            </button>
            <button type="submit" disabled={loading}
              className="flex-1 h-11 bg-gradient-to-br from-amber-500 to-orange-500 text-white rounded-xl text-sm font-semibold hover:opacity-95 disabled:opacity-50 inline-flex items-center justify-center gap-2">
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? "Menyimpan..." : "Simpan Edit"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

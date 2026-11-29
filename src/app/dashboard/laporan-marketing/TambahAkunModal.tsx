"use client";
import { useMemo, useState } from "react";
import { X, Loader2, AlertTriangle, AtSign, Layers } from "lucide-react";

interface Props {
  brandPlatformId: string;
  platformName: string;
  brandName: string;
  onClose: () => void;
  onSuccess: (account?: { id: string; name: string; brand_platform_id: string }) => void;
}

export default function TambahAkunModal({ brandPlatformId, platformName, brandName, onClose, onSuccess }: Props) {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successCount, setSuccessCount] = useState(0);

  const parsed = useMemo(() => {
    return [...new Set(
      text.split(/[\n\r,;]+/).map((l) => l.trim()).filter(Boolean)
    )];
  }, [text]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsed.length === 0) return setError("Minimal satu nama akun wajib diisi");

    setLoading(true);
    setError("");
    setSuccessCount(0);

    try {
      if (parsed.length === 1) {
        const res = await fetch("/api/marketing-platform-accounts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ brand_platform_id: brandPlatformId, name: parsed[0] }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal");
        onSuccess(json.data);
      } else {
        const res = await fetch("/api/marketing-platform-accounts/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ brand_platform_id: brandPlatformId, names: parsed }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal menyimpan akun");
        setSuccessCount(json.count ?? parsed.length);
        onSuccess();
      }
    } catch (err: any) { setError(err.message); } finally { setLoading(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-500 flex items-center justify-center">
              <AtSign className="w-4 h-4 text-white" />
            </span>
            <div>
              <h2 className="font-bold text-gray-800 text-base">Tambah Akun</h2>
              <p className="text-xs text-gray-400 mt-0.5">Bisa tambah satu atau banyak sekaligus</p>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="px-5 py-4 space-y-3 overflow-y-auto flex-1">
          <div className="flex items-start gap-2 bg-violet-50 border border-violet-100 rounded-xl px-3 py-2.5">
            <div className="flex-shrink-0 mt-0.5 flex items-center gap-1">
              <Layers className="w-4 h-4 text-violet-600" />
            </div>
            <p className="text-xs text-violet-700">
              Akun akan masuk ke platform <strong className="font-bold">{platformName}</strong>
              <span className="text-violet-500"> di toko</span> <strong className="font-bold">{brandName}</strong>
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Nama / Handle Akun</label>
            <p className="text-[11px] text-gray-400 mb-2">
              Tulis atau paste list akun — pisahkan tiap akun dengan Enter, koma, atau titik koma
            </p>
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"@solitlaptop\nSolit Komputer\nRayhan Store\nSultan Laptop Official"}
              rows={5}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white resize-none"
            />
          </div>

          {parsed.length > 1 && (
            <div className="bg-violet-50 border border-violet-100 rounded-xl px-3 py-2.5 space-y-1.5">
              <p className="text-xs text-violet-700 font-semibold">
                {parsed.length} akun terdeteksi:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {parsed.map((name, i) => (
                  <span key={i} className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-violet-700 border border-violet-200">
                    <AtSign className="w-2.5 h-2.5" /> {name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {successCount > 0 && (
            <p className="text-xs text-emerald-600 font-semibold bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2">
              Berhasil menambah {successCount} akun!
            </p>
          )}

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
              className="flex-1 h-11 bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white rounded-xl text-sm font-semibold hover:opacity-95 disabled:opacity-50 inline-flex items-center justify-center gap-2">
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? "Menyimpan..." : parsed.length > 1 ? `Simpan ${parsed.length} Akun` : "Simpan Akun"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

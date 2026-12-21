"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X, Loader2, AlertTriangle, Plus, Search, Upload, Clipboard } from "lucide-react";
import { CurrencyInput } from "@/components/ui/CurrencyInputField";

interface Brand { id: string; name: string; }
interface Platform { id: string; name: string; brand_id: string; }
interface Account { id: string; name: string; brand_platform_id: string; }

interface Props {
  onClose: () => void;
  onSuccess: () => void;
  refreshKey: number;
}

const MAX_PHOTOS = 4;

function getYesterday(): string {
  const now = new Date();
  const wibMs = now.getTime() + (7 * 60 * 60 * 1000);
  const wibDate = new Date(wibMs);
  wibDate.setUTCDate(wibDate.getUTCDate() - 1);
  const y = wibDate.getUTCFullYear();
  const m = String(wibDate.getUTCMonth() + 1).padStart(2, "0");
  const d = String(wibDate.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatTanggal(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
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
          const name = file.name.replace(/\.\w+$/, ".jpg");
          resolve(new File([blob], name, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.7,
      );
    };
    img.onerror = () => reject(new Error("Gagal memproses gambar"));
    img.src = URL.createObjectURL(file);
  });
}

function SearchableSelect({
  label, value, options, onChange, placeholder, canAdd, onAdd, disabled,
}: {
  label: string; value: string; options: { id: string; name: string }[];
  onChange: (v: { id: string; name: string } | null) => void;
  placeholder: string; canAdd: boolean; onAdd: () => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selected = useMemo(() => options.find((o) => o.id === value), [options, value]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;
  }, [options, search]);

  return (
    <div>
      <label className="block text-xs font-semibold text-gray-700 mb-1.5">{label}</label>
      <div className="flex items-stretch gap-2">
        <div className="relative flex-1">
          <button type="button" onClick={() => !disabled && setOpen((v) => !v)} disabled={disabled}
            className={`w-full h-10 px-3 text-sm text-left bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-violet-500/20 ${disabled ? "opacity-50 cursor-not-allowed" : "hover:bg-gray-100"}`}>
            <span className={selected ? "text-gray-800" : "text-gray-400"}>
              {selected?.name || placeholder}
            </span>
          </button>
          {open && !disabled && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
              <div className="absolute z-20 mt-1 w-full bg-white border border-gray-100 rounded-xl shadow-xl overflow-hidden">
                <div className="p-2 border-b border-gray-100">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari..."
                      className="w-full pl-8 pr-2 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-violet-400" />
                  </div>
                </div>
                <div className="max-h-48 overflow-y-auto">
                  {filtered.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-gray-400">Belum ada data</div>
                  ) : filtered.map((opt) => (
                    <button key={opt.id} type="button"
                      onClick={() => { onChange(opt); setOpen(false); setSearch(""); }}
                      className={`w-full text-left px-3 py-2 text-xs hover:bg-violet-50 ${value === opt.id ? "bg-violet-50 text-violet-700 font-semibold" : "text-gray-700"}`}>
                      {opt.name}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
        {canAdd && (
          <button type="button" onClick={onAdd} disabled={disabled}
            title={`Tambah ${label.toLowerCase()} baru`}
            className={`w-10 h-10 shrink-0 flex items-center justify-center rounded-xl border ${disabled ? "bg-gray-100 border-gray-200 text-gray-300 cursor-not-allowed" : "bg-violet-50 border-violet-200 text-violet-600 hover:bg-violet-100"}`}>
            <Plus className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

function MerkMultiSelect({ label, selected, options, onChange }: {
  label: string;
  selected: string[];
  options: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
  }, [options, search]);
  const toggle = (val: string) => {
    if (selected.includes(val)) onChange(selected.filter((s) => s !== val));
    else onChange([...selected, val]);
  };
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-700 mb-1.5">{label}</label>
      <div className="relative">
        <button type="button" onClick={() => setOpen((v) => !v)}
          className="w-full min-h-[40px] px-3 py-2 text-sm text-left bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between gap-2 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-violet-500/20">
          <span className="flex flex-wrap gap-1 flex-1 min-w-0">
            {selected.length === 0 ? (
              <span className="text-gray-400">Pilih merk (boleh lebih dari 1)...</span>
            ) : selected.map((m) => (
              <span key={m} className="inline-flex items-center gap-1 text-[11px] font-semibold bg-violet-100 text-violet-700 px-2 py-0.5 rounded-full">
                {m}
                <span onClick={(e) => { e.stopPropagation(); toggle(m); }} className="cursor-pointer hover:text-violet-900">×</span>
              </span>
            ))}
          </span>
        </button>
        {open && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
            <div className="absolute z-20 mt-1 w-full bg-white border border-gray-100 rounded-xl shadow-xl overflow-hidden">
              <div className="p-2 border-b border-gray-100">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari..."
                    className="w-full pl-8 pr-2 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-violet-400" />
                </div>
              </div>
              <div className="max-h-48 overflow-y-auto">
                {filtered.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-gray-400">Belum ada data</div>
                ) : filtered.map((opt) => {
                  const checked = selected.includes(opt);
                  return (
                    <button key={opt} type="button" onClick={() => toggle(opt)}
                      className={`w-full text-left px-3 py-2 text-xs flex items-center gap-2 hover:bg-violet-50 ${checked ? "bg-violet-50/60 text-violet-700 font-semibold" : "text-gray-700"}`}>
                      <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${checked ? "bg-violet-600 border-violet-600 text-white" : "border-gray-300"}`}>
                        {checked && <span className="text-[10px] leading-none">✓</span>}
                      </span>
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function AwarenessFormModal({
  onClose, onSuccess, refreshKey,
}: Props) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [brandId, setBrandId] = useState("");
  const [platformId, setPlatformId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [jangkauan, setJangkauan] = useState(0);
  const [tanggal, setTanggal] = useState(getYesterday());
  const [dateMode, setDateMode] = useState<"single" | "range">("single");
  const [tanggalSelesai, setTanggalSelesai] = useState("");
   const [merks, setMerks] = useState<string[]>([]);
   const [merkList, setMerkList] = useState<string[]>([]);
  const [merkJangkauan, setMerkJangkauan] = useState<Record<string, number>>({});
  const [fotoFiles, setFotoFiles] = useState<File[]>([]);
  const [fotoPreviews, setFotoPreviews] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/marketing-brands").then((r) => r.json()).then((j) => {
      if (j.success) setBrands(j.data);
    });
  }, [refreshKey]);

  useEffect(() => {
    if (!brandId) { setPlatforms([]); return; }
    fetch(`/api/marketing-brand-platforms?brand_id=${brandId}`).then((r) => r.json()).then((j) => {
      if (j.success) setPlatforms(j.data);
    });
  }, [brandId, refreshKey]);

  useEffect(() => {
    if (!platformId) { setAccounts([]); return; }
    fetch(`/api/marketing-platform-accounts?brand_platform_id=${platformId}`).then((r) => r.json()).then((j) => {
      if (j.success) setAccounts(j.data);
    });
  }, [platformId, refreshKey]);

  // Merk dari Data Barang (distinct)
  useEffect(() => {
    fetch("/api/laptops/brands").then((r) => r.json()).then((j) => {
      if (j.success) setMerkList(j.data ?? []);
    }).catch(() => {});
  }, []);

  const addFiles = async (files: File[]) => {
    const remaining = MAX_PHOTOS - fotoFiles.length;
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
    setFotoFiles((prev) => [...prev, ...compressed]);
    setFotoPreviews((prev) => [...prev, ...previews]);
  };

  const removeFile = (idx: number) => {
    setFotoFiles((prev) => prev.filter((_, i) => i !== idx));
    setFotoPreviews((prev) => {
      URL.revokeObjectURL(prev[idx]);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    addFiles(Array.from(files));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handlePaste = (e: React.ClipboardEvent | ClipboardEvent) => {
    const items = (e as ClipboardEvent).clipboardData?.items ?? (e as React.ClipboardEvent).clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      addFiles(imageFiles);
    }
  };

  useEffect(() => {
    const handler = (e: ClipboardEvent) => handlePaste(e);
    document.addEventListener("paste", handler);
    return () => document.removeEventListener("paste", handler);
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!accountId) return setError("Pilih toko, platform, dan akun dulu");
    if (jangkauan < 0) return setError("Jangkauan harus >= 0");
    if (fotoFiles.length === 0) return setError("Minimal 1 foto bukti wajib diupload");
    if (dateMode === "range") {
      if (!tanggalSelesai) return setError("Pilih tanggal akhir, atau ganti ke mode 1 tanggal");
      if (tanggalSelesai < tanggal) return setError("Tanggal akhir tidak boleh sebelum tanggal mulai");
    }

    try {
      setLoading(true);
      const urls: string[] = [];
      for (const file of fotoFiles) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/marketing-awareness/upload", { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || "Gagal upload foto");
        urls.push(json.url);
      }

       const payload: Record<string, unknown> = {
        account_id: accountId,
        foto_bukti_urls: urls,
        tanggal,
        tanggal_selesai: dateMode === "range" ? tanggalSelesai : null,
      };
      if (merks.length > 0) {
        // 1 baris per merk + jangkauan masing-masing
        payload.merk_entries = merks.map((m) => ({ merk: m, jangkauan: Number(merkJangkauan[m] ?? 0) }));
      } else {
        payload.jangkauan = jangkauan;
        payload.merk = null;
      }

      const res = await fetch("/api/marketing-awareness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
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
          <div>
            <h2 className="font-bold text-gray-800 text-base">Tambah Laporan Awareness</h2>
            <p className="text-xs text-gray-400 mt-0.5">Catat jangkauan konten per akun</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1 px-5 py-4 space-y-3.5">
          <SearchableSelect label="Toko" value={brandId} options={brands}
            onChange={(v) => { setBrandId(v?.id || ""); setPlatformId(""); setAccountId(""); }}
            placeholder="Pilih toko..."
            canAdd={false}
            onAdd={() => {}} />

          <SearchableSelect label="Platform" value={platformId} options={platforms}
            onChange={(v) => { setPlatformId(v?.id || ""); setAccountId(""); }}
            placeholder={brandId ? "Pilih platform..." : "Pilih toko dulu"}
            canAdd={false}
            onAdd={() => {}}
            disabled={!brandId} />

          <SearchableSelect label="Daftar Akun" value={accountId} options={accounts}
            onChange={(v) => setAccountId(v?.id || "")}
            placeholder={platformId ? "Pilih akun..." : "Pilih platform dulu"}
            canAdd={false}
            onAdd={() => {}}
            disabled={!platformId} />
            
               <MerkMultiSelect label="Merk (dari Data Barang) — boleh lebih dari 1"
            selected={merks}
            options={merkList}
                  onChange={(next) => {
              setMerks(next);
              setMerkJangkauan((prev) => {
                const m: Record<string, number> = {};
                for (const k of next) m[k] = prev[k] ?? 0;
                return m;
              });
            }} />

                  {merks.length > 0 ? (
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Jangkauan per Merk</label>
              <div className="space-y-2">
                {merks.map((m) => (
                  <div key={m} className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center text-[11px] font-semibold bg-violet-100 text-violet-700 px-2 py-1 rounded-lg min-w-[88px] text-center">{m}</span>
                    <CurrencyInput
                      value={merkJangkauan[m] ?? 0}
                      onChange={(v) => setMerkJangkauan((prev) => ({ ...prev, [m]: v }))}
                      placeholder="0"
                      className="flex-1 h-10 px-3 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white"
                    />
                  </div>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-gray-400">Isi jangkauan tiap merk. Tiap merk disimpan jadi baris sendiri di laporan.</p>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Jangkauan</label>
              <CurrencyInput value={jangkauan} onChange={setJangkauan} placeholder="0"
                className="w-full h-10 px-3 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white" />
              <p className="mt-1 text-[11px] text-gray-400">Jumlah orang yang melihat konten</p>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Tanggal</label>

            {/* Toggle: 1 Tanggal / Rentang Tanggal */}
            <div className="inline-flex p-0.5 bg-gray-100 rounded-xl mb-2">
              <button
                type="button"
                onClick={() => setDateMode("single")}
                className={`px-3 h-8 text-xs font-semibold rounded-lg transition-colors ${dateMode === "single" ? "bg-white text-violet-700 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
              >
                1 Tanggal
              </button>
              <button
                type="button"
                onClick={() => setDateMode("range")}
                className={`px-3 h-8 text-xs font-semibold rounded-lg transition-colors ${dateMode === "range" ? "bg-white text-violet-700 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
              >
                Rentang Tanggal
              </button>
            </div>

            {dateMode === "single" ? (
              <input
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white"
              />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10px] text-gray-400 mb-1">Dari tanggal</span>
                  <input
                    type="date"
                    value={tanggal}
                    max={tanggalSelesai || undefined}
                    onChange={(e) => setTanggal(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-gray-400 mb-1">Sampai tanggal</span>
                  <input
                    type="date"
                    value={tanggalSelesai}
                    min={tanggal || undefined}
                    onChange={(e) => setTanggalSelesai(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-violet-500/20 focus:bg-white"
                  />
                </div>
              </div>
            )}

            <p className="mt-1 text-[11px] text-gray-400">
              {dateMode === "single"
                ? "Default: kemarin — bisa diubah sesuai kebutuhan"
                : "Tetap tersimpan sebagai 1 data dengan periode tanggal (mis. 7–8 Des)"}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Foto Bukti <span className="text-red-500">*</span>
              <span className="text-gray-400 font-normal ml-1">({fotoFiles.length}/{MAX_PHOTOS})</span>
            </label>
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple
              onChange={handleFileChange} className="hidden" />

            {fotoPreviews.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                {fotoPreviews.map((src, i) => (
                  <div key={i} className="relative">
                    <img src={src} alt={`foto-${i + 1}`} className="h-24 w-24 object-cover rounded-xl border border-gray-200" />
                    <button type="button" onClick={() => removeFile(i)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shadow-md">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {fotoFiles.length < MAX_PHOTOS && (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-24 flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-gray-200 rounded-xl text-gray-400 hover:border-violet-300 hover:bg-violet-50/30 cursor-pointer transition-colors"
              >
                <Upload className="w-5 h-5" />
                <span className="text-xs">Klik untuk upload foto (maks {MAX_PHOTOS})</span>
                <span className="flex items-center gap-1 text-[10px] text-gray-300">
                  <Clipboard className="w-3 h-3" />
                  atau Ctrl+V untuk paste dari clipboard
                </span>
              </div>
            )}
            <p className="mt-1 text-[11px] text-gray-400">Foto otomatis dikompress agar ukuran file kecil</p>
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
              className="flex-1 h-11 bg-gradient-to-br from-violet-600 to-fuchsia-500 text-white rounded-xl text-sm font-semibold hover:opacity-95 disabled:opacity-50 inline-flex items-center justify-center gap-2">
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? "Mengupload..." : "Simpan Laporan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

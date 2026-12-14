"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import { Plus, Camera, FolderOpen, Search, X } from "lucide-react";
import MarketingMascot from "@/components/marketing/MarketingMascot";
import type { DriveDivision } from "@/lib/drive";
import { toast } from "sonner";

interface Product {
  id: string;
  name: string;
  linked_laptop_label: string | null;
  created_at: string;
}

const toLocalDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function FotoProdukPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuthUser();

  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [date, setDate] = useState(() => toLocalDate(new Date()));
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const loadDivision = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const mkt = (j.divisions as DriveDivision[]).find((d) =>
        /marketing/i.test(d.name),
      );
      if (mkt) setDivisionId(mkt.id);
    } catch { /* abaikan */ }
  }, []);

  const loadProducts = useCallback(async () => {
    if (!divisionId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (date) qs.set("date", date);
      const r = await fetch(`/api/drive/divisions/${divisionId}/contents?${qs.toString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal memuat"); return; }
      setProducts(
        (j.folders ?? []).map((f: any) => ({
          id: f.id,
          name: f.name,
          linked_laptop_label: f.linked_laptop_label ?? null,
          created_at: f.created_at,
        })),
      );
    } catch (e: any) {
      toast.error("Gagal memuat produk");
    } finally {
      setLoading(false);
    }
  }, [divisionId, date]);

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => { if (divisionId) loadProducts(); }, [divisionId, loadProducts]);

  const displayName = user?.name?.split(" ")[0] || "User";

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-4 sm:py-6 space-y-5">
        {/* ── DATE BAR ── */}
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold text-fg-muted">Tanggal:</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium border border-line rounded-lg bg-surface text-fg focus:ring-2 focus:ring-primary/20 outline-none"
          />
        </div>

        {/* ── MASCOT + GREETING ── */}
        <div className="flex items-center gap-4 sm:gap-5 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent rounded-2xl p-4 sm:p-5 border border-primary/10">
          <div className="shrink-0">
            <MarketingMascot size={100} className="sm:hidden" />
            <MarketingMascot size={150} className="hidden sm:flex" />
          </div>
        </div>

        {/* ── HEADER + BUTTON ── */}
        <div className="flex items-center justify-between">
          <h3 className="text-sm sm:text-base font-bold text-fg">Daftar Produk</h3>
          <button
            onClick={() => setCreateOpen(true)}
            disabled={!divisionId}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-primary-fg bg-primary rounded-lg hover:brightness-110 transition disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Produk
          </button>
        </div>

        {/* ── TABEL PRODUK ── */}
        <div className="border border-line rounded-xl overflow-hidden bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-2/50">
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider">Tanggal</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider">Nama Produk</th>
                <th className="text-center px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider w-28">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3"><div className="h-4 w-20 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-40 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-16 rounded bg-surface-2 animate-pulse mx-auto" /></td>
                  </tr>
                ))
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-10 text-center">
                    <FolderOpen className="w-8 h-8 text-fg-subtle mx-auto mb-2" />
                    <p className="text-sm text-fg-muted">Belum ada produk untuk tanggal ini.</p>
                    <p className="text-xs text-fg-subtle mt-1">Klik &ldquo;+Produk&rdquo; untuk menambah.</p>
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.id} className="hover:bg-primary/[0.03] transition-colors">
                    <td className="px-4 py-3 text-xs text-fg-muted whitespace-nowrap">
                      {new Date(p.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-fg">{p.name}</span>
                      {p.linked_laptop_label && (
                        <span className="block text-[11px] text-fg-subtle mt-0.5">
                          Sumber Stok: {p.linked_laptop_label}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        onClick={() => router.push(`/dashboard/foto-produk/${p.id}`)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-primary bg-primary/10 rounded-lg hover:bg-primary/20 transition-colors"
                      >
                        Buka
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── MODAL +PRODUK ── */}
      {createOpen && divisionId && (
        <ProdukBaruModal
          divisionId={divisionId}
          date={date}
          onClose={() => setCreateOpen(false)}
          onCreated={() => { setCreateOpen(false); loadProducts(); }}
        />
      )}
    </DashboardLayout>
  );
}

function ProdukBaruModal({ divisionId, date, onClose, onCreated }: {
  divisionId: string; date: string;
  onClose: () => void; onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [laptop, setLaptop] = useState<{ id: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) { toast.error("Nama produk wajib diisi"); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/folders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          parentId: null,
          linkedLaptopId: laptop?.id ?? null,
          linkedLaptopLabel: laptop?.label ?? null,
          workDate: date,
        }),
      });
      const j = await r.json();
      if (j.success) { toast.success("Produk berhasil dibuat"); onCreated(); }
      else toast.error(j.message ?? "Gagal membuat produk");
    } catch {
      toast.error("Gagal membuat produk");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-surface border border-line rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-fg">Produk Baru</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-surface-2 text-fg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className="text-xs font-semibold text-fg-muted uppercase tracking-wider">Nama Produk</label>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder="Contoh: iPhone 15 Pro Max"
            className="w-full mt-1.5 px-3 py-2.5 border border-line rounded-lg bg-surface text-fg focus:ring-2 focus:ring-primary/20 outline-none text-sm"
            onKeyDown={(e) => { if (e.key === "Enter" && !busy) submit(); }}
          />
          <p className="text-[11px] text-fg-subtle mt-1">
            Otomatis dibuatkan folder channel (Mentahan Bahan Posting, E-Commerce, dll) di dalamnya.
          </p>
        </div>

        <div>
          <label className="text-xs font-semibold text-fg-muted uppercase tracking-wider">
            Hubungkan ke Barang Siap Jual <span className="text-fg-subtle normal-case font-normal">(opsional)</span>
          </label>
          <div className="mt-1.5">
            <LaptopPicker divisionId={divisionId} selected={laptop} onChange={setLaptop} />
          </div>
          <p className="text-[11px] text-fg-subtle mt-1">Cuma model yang masih ada unit Siap Jual yang muncul.</p>
        </div>

        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2.5 border border-line text-fg font-medium rounded-lg hover:bg-surface-2 text-sm transition">
            Batal
          </button>
          <button onClick={submit} disabled={busy} className="flex-1 py-2.5 bg-primary text-primary-fg font-semibold rounded-lg hover:brightness-110 text-sm transition disabled:opacity-50">
            {busy ? "..." : "Buat Produk"}
          </button>
        </div>
      </div>
    </div>
  );
}

function LaptopPicker({ divisionId, selected, onChange }: {
  divisionId: string;
  selected: { id: string; label: string } | null;
  onChange: (v: { id: string; label: string } | null) => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; meta: string; siap_count: number }[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/drive/divisions/${divisionId}/laptops?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" });
        const j = await r.json();
        if (j.success) setResults(j.laptops ?? []);
      } catch { /* abaikan */ }
    }, 250);
    return () => clearTimeout(t);
  }, [q, divisionId]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 bg-primary/10 border border-primary/20 rounded-lg px-3 py-2">
        <span className="text-sm text-fg truncate">{selected.label}</span>
        <button type="button" onClick={() => onChange(null)} className="text-xs text-red-500 hover:underline flex-shrink-0">Lepas</button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-fg-subtle" />
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          placeholder="Cari model barang siap jual..."
          className="w-full pl-8 pr-3 py-2.5 border border-line rounded-lg bg-surface text-fg focus:ring-2 focus:ring-primary/20 outline-none text-sm"
        />
      </div>
      {open && results.length > 0 && (
        <div className="mt-1.5 w-full bg-surface border border-line rounded-lg max-h-48 overflow-y-auto divide-y divide-line">
          {results.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => { onChange({ id: l.id, label: l.meta ? `${l.name} · ${l.meta}` : l.name }); setOpen(false); setQ(""); }}
              className="w-full text-left px-3 py-2 hover:bg-primary/[0.06] transition-colors"
            >
              <span className="block text-sm text-fg truncate">{l.name}</span>
              <span className="block text-[11px] text-fg-subtle truncate">{l.meta}{l.meta ? " · " : ""}{l.siap_count} siap jual</span>
            </button>
          ))}
        </div>
      )}
      {open && results.length === 0 && q.trim() && (
        <div className="mt-1.5 px-3 py-2 text-xs text-fg-subtle border border-line rounded-lg">
          Tidak ada barang siap jual yang cocok.
        </div>
      )}
    </div>
  );
}

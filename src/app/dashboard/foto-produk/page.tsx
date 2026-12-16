"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import { Plus, Camera, FolderOpen, Search, X, Settings, CalendarDays, ArrowRight } from "lucide-react";
import MarketingMascot, { type MascotSettings } from "@/components/marketing/MarketingMascot";
import MascotSettingsModal from "@/components/marketing/MascotSettingsModal";
import MarketingCalendar from "@/components/marketing/MarketingCalendar";
import { SectionHeader, EmptyState, btnPrimary, btnSecondary } from "@/components/marketing/MarketingSection";
import MarketingBackButton from "@/components/marketing/MarketingBackButton";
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
  const [mascotSettings, setMascotSettings] = useState<MascotSettings | null>(null);
  const [mascotModalOpen, setMascotModalOpen] = useState(false);
  const [canManage, setCanManage] = useState(false);

  const loadDivision = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const mkt = (j.divisions as (DriveDivision & { can_manage?: boolean })[]).find((d) =>
        /marketing/i.test(d.name),
      );
      if (mkt) {
        setDivisionId(mkt.id);
        setCanManage(!!mkt.can_manage);
      }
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

  const loadMascotSettings = useCallback(async () => {
    if (!divisionId) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/mascot-settings?pageKey=foto-produk`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setMascotSettings(j.settings);
    } catch { /* fallback default */ }
  }, [divisionId]);

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => { if (divisionId) { loadProducts(); loadMascotSettings(); } }, [divisionId, loadProducts, loadMascotSettings]);

  const displayName = user?.name?.split(" ")[0] || "User";

  const prettyDate = new Date(date + "T00:00:00").toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-7 space-y-6">
        {/* ── HERO: Kalender (kiri) + Maskot (kanan) ── */}
        <div
          className={[
            "relative isolate overflow-hidden rounded-[24px]",
            "bg-surface border border-line",
            "shadow-[0_1px_2px_rgba(15,23,42,.04),0_18px_44px_-22px_rgba(8,145,178,.3)]",
            "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_18px_44px_-22px_rgba(6,182,212,.2)]",
          ].join(" ")}
        >
          {/* gradient primary tipis */}
          <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.07] via-transparent to-primary/[0.03] pointer-events-none" />
          {/* glow blobs */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -left-16 -top-20 w-56 h-56 rounded-full bg-primary/15 dark:bg-primary/[0.1] blur-[70px]" />
            <div className="absolute right-10 -bottom-20 w-52 h-52 rounded-full bg-primary/10 dark:bg-primary/[0.08] blur-[70px]" />
          </div>

          {/* Back button di dalam hero, pojok kiri atas */}
          <div className="relative z-20 pt-3 pl-3.5 sm:pt-3.5 sm:pl-5">
            <MarketingBackButton />
          </div>

          <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-stretch sm:justify-between gap-4 sm:gap-5 px-4 pb-4 sm:px-5 sm:pb-5 pt-0.5">
            {/* LEFT: Calendar block */}
            <div className="w-full sm:w-auto shrink-0 flex flex-col items-center sm:items-start gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary bg-primary/10 border border-primary/15 px-2.5 py-1 rounded-full uppercase tracking-wider">
                <CalendarDays className="w-3 h-3" />
                Tanggal Kerja
              </div>
              <MarketingCalendar value={date} onChange={setDate} />
            </div>

            {/* MIDDLE: Date info (desktop lg+) — di sm/md disembunyiin biar maskot gede muat */}
            <div className="hidden lg:flex flex-1 flex-col justify-center px-2 min-w-0">
              <p className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">
                Produk untuk tanggal
              </p>
              <h2 className="text-lg lg:text-xl font-extrabold text-fg mt-1 leading-tight">
                {prettyDate}
              </h2>
              <p className="text-xs text-fg-muted mt-1.5 leading-relaxed">
                Pilih tanggal di kalender untuk lihat produk pada hari itu.
              </p>
            </div>

            {/* RIGHT: Mascot — vertical center biar sejajar di tengah tinggi hero */}
            <div className="shrink-0 relative self-center">
              <MarketingMascot size={100} className="sm:hidden" settings={mascotSettings} />
              <MarketingMascot size={150} className="hidden sm:flex" settings={mascotSettings} />
              {canManage && (
                <button
                  type="button"
                  onClick={() => setMascotModalOpen(true)}
                  className="absolute -bottom-1 right-0 p-1.5 rounded-full bg-surface border border-line shadow-md text-fg-muted hover:text-primary hover:border-primary/40 hover:shadow-lg transition-all"
                  title="Atur Maskot"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ── SECTION HEADER ── */}
        <SectionHeader
          title="Daftar Produk"
          subtitle={prettyDate}
          icon={<Camera className="w-4 h-4" />}
          count={!loading && products.length > 0 ? products.length : undefined}
          action={
            <button
              onClick={() => setCreateOpen(true)}
              disabled={!divisionId}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" />
              Produk Baru
            </button>
          }
        />

        {/* ── TABEL PRODUK (desktop) ── */}
        <div className="hidden sm:block">
          <div className="border border-line rounded-2xl overflow-hidden bg-surface shadow-[0_1px_2px_rgba(15,23,42,.04),0_10px_30px_-22px_rgba(15,23,42,.14)] dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_10px_30px_-22px_rgba(0,0,0,.4)]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-surface-2/60">
                  <th className="text-left px-5 py-3.5 text-[11px] font-bold text-fg-muted uppercase tracking-wider">Tanggal</th>
                  <th className="text-left px-5 py-3.5 text-[11px] font-bold text-fg-muted uppercase tracking-wider">Nama Produk</th>
                  <th className="text-right px-5 py-3.5 text-[11px] font-bold text-fg-muted uppercase tracking-wider w-32">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i}>
                      <td className="px-5 py-4"><div className="h-4 w-24 rounded bg-surface-2 animate-pulse" /></td>
                      <td className="px-5 py-4"><div className="h-4 w-56 rounded bg-surface-2 animate-pulse" /></td>
                      <td className="px-5 py-4"><div className="h-7 w-16 rounded-lg bg-surface-2 animate-pulse ml-auto" /></td>
                    </tr>
                  ))
                ) : products.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-0">
                      <EmptyState
                        icon={<FolderOpen className="w-6 h-6" />}
                        title="Belum ada produk"
                        description="Belum ada produk untuk tanggal ini. Tambah produk baru untuk mulai kelola fotonya."
                        action={
                          <button
                            onClick={() => setCreateOpen(true)}
                            disabled={!divisionId}
                            className={btnPrimary}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Produk Baru
                          </button>
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  products.map((p) => (
                    <tr key={p.id} className="group hover:bg-primary/[0.04] transition-colors">
                      <td className="px-5 py-3.5 text-xs text-fg-muted whitespace-nowrap">
                        {new Date(p.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="font-semibold text-fg group-hover:text-primary transition-colors">{p.name}</span>
                        {p.linked_laptop_label && (
                          <span className="block text-[11px] text-fg-subtle mt-0.5">
                            Sumber Stok: <span className="font-medium text-fg-muted">{p.linked_laptop_label}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          onClick={() => router.push(`/dashboard/foto-produk/${p.id}`)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-primary bg-primary/10 border border-primary/15 rounded-lg hover:bg-primary/15 hover:border-primary/30 transition-all"
                        >
                          Buka
                          <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── KARTU PRODUK (mobile) ── */}
        <div className="sm:hidden space-y-3">
          {loading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-2xl bg-surface border border-line p-4 animate-pulse space-y-2">
                <div className="h-3 w-24 rounded bg-surface-2" />
                <div className="h-4 w-48 rounded bg-surface-2" />
              </div>
            ))
          ) : products.length === 0 ? (
            <div className="rounded-2xl bg-surface border border-line">
              <EmptyState
                icon={<FolderOpen className="w-6 h-6" />}
                title="Belum ada produk"
                description="Belum ada produk untuk tanggal ini. Tambah produk baru untuk mulai."
                action={
                  <button
                    onClick={() => setCreateOpen(true)}
                    disabled={!divisionId}
                    className={btnPrimary}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Produk Baru
                  </button>
                }
              />
            </div>
          ) : (
            products.map((p) => (
              <button
                key={p.id}
                onClick={() => router.push(`/dashboard/foto-produk/${p.id}`)}
                className="group w-full text-left rounded-2xl bg-surface border border-line p-4 hover:border-primary/30 hover:shadow-md active:scale-[0.99] transition-all"
              >
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <span className="text-[11px] font-semibold text-fg-muted">
                    {new Date(p.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-primary bg-primary/10 border border-primary/15 px-2 py-0.5 rounded-full">
                    Buka
                    <ArrowRight className="w-2.5 h-2.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
                <p className="font-bold text-fg leading-tight group-hover:text-primary transition-colors">
                  {p.name}
                </p>
                {p.linked_laptop_label && (
                  <p className="text-[11px] text-fg-subtle mt-1">
                    Sumber Stok: <span className="font-medium text-fg-muted">{p.linked_laptop_label}</span>
                  </p>
                )}
              </button>
            ))
          )}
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

      {/* ── MODAL ATUR MASKOT ── */}
      {mascotModalOpen && divisionId && (
        <MascotSettingsModal
          divisionId={divisionId}
          pageKey="foto-produk"
          initial={mascotSettings ?? { defaultPose: "wave", texts: {} }}
          onClose={() => setMascotModalOpen(false)}
          onSaved={(s) => setMascotSettings(s)}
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-surface border border-line w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl shadow-[0_24px_60px_-20px_rgba(0,0,0,.45)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,.8)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-line bg-gradient-to-b from-primary/[0.04] to-transparent">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Plus className="w-4 h-4" />
            </span>
            <h3 className="text-base font-bold text-fg">Produk Baru</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-2 text-fg-muted hover:text-fg transition-colors" aria-label="Tutup">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
          <div>
            <label className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">Nama Produk</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder="Contoh: iPhone 15 Pro Max"
              className="w-full mt-1.5 px-3.5 py-2.5 border border-line rounded-xl bg-surface text-fg focus:ring-2 focus:ring-primary/20 focus:border-primary/50 outline-none text-sm transition-all"
              onKeyDown={(e) => { if (e.key === "Enter" && !busy) submit(); }}
            />
            <p className="text-[11px] text-fg-subtle mt-1.5 leading-relaxed">
              Otomatis dibuatkan folder channel (Mentahan Bahan Posting, E-Commerce, dll) di dalamnya.
            </p>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">
              Hubungkan ke Barang Siap Jual <span className="text-fg-subtle normal-case font-normal">(opsional)</span>
            </label>
            <div className="mt-1.5">
              <LaptopPicker divisionId={divisionId} selected={laptop} onChange={setLaptop} />
            </div>
            <p className="text-[11px] text-fg-subtle mt-1.5 leading-relaxed">Cuma model yang masih ada unit Siap Jual yang muncul.</p>
          </div>

          <div className="flex gap-2 pt-1">
            <button onClick={onClose} className="flex-1 py-2.5 border border-line text-fg font-semibold rounded-xl hover:bg-surface-2 text-sm transition-colors">
              Batal
            </button>
            <button onClick={submit} disabled={busy} className="flex-1 py-2.5 bg-primary text-primary-fg font-bold rounded-xl hover:brightness-110 text-sm transition-all disabled:opacity-50 shadow-[0_6px_16px_-10px_rgb(var(--primary-glow)/0.7)]">
              {busy ? "Menyimpan..." : "Buat Produk"}
            </button>
          </div>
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
      <div className="flex items-center justify-between gap-2 bg-primary/10 border border-primary/20 rounded-xl px-3.5 py-2.5">
        <span className="text-sm font-semibold text-fg truncate">{selected.label}</span>
        <button type="button" onClick={() => onChange(null)} className="text-[11px] font-bold text-red-500 hover:text-red-600 bg-red-500/10 hover:bg-red-500/15 px-2 py-0.5 rounded-md transition-colors flex-shrink-0">
          Lepas
        </button>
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
          className="w-full pl-9 pr-3 py-2.5 border border-line rounded-xl bg-surface text-fg focus:ring-2 focus:ring-primary/20 focus:border-primary/50 outline-none text-sm transition-all"
        />
      </div>
      {open && results.length > 0 && (
        <div className="mt-1.5 w-full bg-surface border border-line rounded-xl max-h-48 overflow-y-auto divide-y divide-line shadow-[0_8px_24px_-12px_rgba(15,23,42,.18)] dark:shadow-[0_8px_24px_-12px_rgba(0,0,0,.6)]">
          {results.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => { onChange({ id: l.id, label: l.meta ? `${l.name} · ${l.meta}` : l.name }); setOpen(false); setQ(""); }}
              className="w-full text-left px-3.5 py-2.5 hover:bg-primary/[0.07] transition-colors"
            >
              <span className="block text-sm font-semibold text-fg truncate">{l.name}</span>
              <span className="block text-[11px] text-fg-subtle truncate mt-0.5">{l.meta}{l.meta ? " · " : ""}{l.siap_count} siap jual</span>
            </button>
          ))}
        </div>
      )}
      {open && results.length === 0 && q.trim() && (
        <div className="mt-1.5 px-3.5 py-2.5 text-xs text-fg-subtle border border-line rounded-xl bg-surface-2/40">
          Tidak ada barang siap jual yang cocok.
        </div>
      )}
    </div>
  );
}

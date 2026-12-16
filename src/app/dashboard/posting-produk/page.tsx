"use client";

import { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import type { DriveDivision } from "@/lib/drive";
import { Send, FolderOpen, CalendarDays, Settings, Eye, X, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import PostingWizard from "@/components/marketing/PostingWizard";
import MarketingBackButton from "@/components/marketing/MarketingBackButton";
import MarketingMascot, { type MascotSettings } from "@/components/marketing/MarketingMascot";
import MascotSettingsModal from "@/components/marketing/MascotSettingsModal";
import MarketingCalendar from "@/components/marketing/MarketingCalendar";
import { SectionHeader, EmptyState } from "@/components/marketing/MarketingSection";

interface ChannelState {
  id: string;
  name: string;
  state: string;
  postings: { internal: string[]; fb: string[]; ecom: string[]; sosmed: string[] };
}

interface CampaignProduct {
  id: string;
  name: string;
  linked_laptop_label: string | null;
  created_at: string;
  channels: ChannelState[];
  rawat: string[];
}

const toLocalDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const CHANNEL_DISPLAY: Record<string, string> = {
  "Mentahan Bahan Posting": "Mentahan foto",
};

export default function PostingProdukPage() {
  const { user, loading: authLoading } = useAuthUser();

  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [date, setDate] = useState(() => toLocalDate(new Date()));
  const [products, setProducts] = useState<CampaignProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [fbAccounts, setFbAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [ecomAccounts, setEcomAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [threadsAccounts, setThreadsAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [webAccountName, setWebAccountName] = useState<string | null>(null);

  const [wizardProduct, setWizardProduct] = useState<CampaignProduct | null>(null);
  const [viewProduct, setViewProduct] = useState<CampaignProduct | null>(null);

  const [mascotSettings, setMascotSettings] = useState<MascotSettings | null>(null);
  const [mascotModalOpen, setMascotModalOpen] = useState(false);

  const loadDivision = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const mkt = (j.divisions as (DriveDivision & { can_edit?: boolean; can_manage?: boolean })[]).find((d) =>
        /marketing/i.test(d.name),
      );
      if (mkt) {
        setDivisionId(mkt.id);
        setCanEdit(!!mkt.can_edit);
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
          channels: (f.channels ?? []).map((c: any) => ({
            id: c.id,
            name: c.name,
            state: c.state,
            postings: c.postings ?? { internal: [], fb: [], ecom: [], sosmed: [] },
          })),
          rawat: f.rawat ?? [],
        })),
      );
      setGroups(j.groups ?? []);
      setFbAccounts(j.fbAccounts ?? []);
      setEcomAccounts(j.ecomAccounts ?? []);
      setThreadsAccounts(j.threadsAccounts ?? []);
    } catch {
      toast.error("Gagal memuat produk");
    } finally {
      setLoading(false);
    }
  }, [divisionId, date]);

  const loadWebAccount = useCallback(async () => {
    if (!divisionId) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/awareness-accounts`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const web = (j.accounts ?? []).find((a: any) => (a.platform ?? "").toLowerCase() === "web");
      if (web) setWebAccountName(web.name);
    } catch { /* abaikan */ }
  }, [divisionId]);

  const loadMascotSettings = useCallback(async () => {
    if (!divisionId) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/mascot-settings?pageKey=posting-produk`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setMascotSettings(j.settings);
    } catch { /* fallback default */ }
  }, [divisionId]);

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => {
    if (divisionId) {
      loadProducts();
      loadWebAccount();
      loadMascotSettings();
    }
  }, [divisionId, loadProducts, loadWebAccount, loadMascotSettings]);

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
        {/* ── HERO: Kalender (kiri) + Teks (tengah) + Maskot (kanan) ── */}
        <div
          className={[
            "relative isolate overflow-hidden rounded-[24px]",
            "bg-surface border border-line",
            "shadow-[0_1px_2px_rgba(15,23,42,.04),0_18px_44px_-22px_rgba(8,145,178,.3)]",
            "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_18px_44px_-22px_rgba(6,182,212,.2)]",
          ].join(" ")}
        >
          <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.07] via-transparent to-primary/[0.03] pointer-events-none" />
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -left-16 -top-20 w-56 h-56 rounded-full bg-primary/15 dark:bg-primary/[0.1] blur-[70px]" />
            <div className="absolute right-10 -bottom-20 w-52 h-52 rounded-full bg-primary/10 dark:bg-primary/[0.08] blur-[70px]" />
          </div>

          {/* Back button inside hero, top-left */}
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

            {/* MIDDLE: Date info (desktop lg+) */}
            <div className="hidden lg:flex flex-1 flex-col justify-center px-2 min-w-0">
              <p className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">
                Produk untuk tanggal
              </p>
              <h2 className="text-lg lg:text-xl font-extrabold text-fg mt-1 leading-tight">
                {prettyDate}
              </h2>
              <p className="text-xs text-fg-muted mt-1.5 leading-relaxed">
                {authLoading ? "Memuat…" : `Hai ${displayName}! Klik produk untuk mulai posting.`}
              </p>
            </div>

            {/* RIGHT: Mascot */}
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
          icon={<Send className="w-4 h-4" />}
          count={!loading && products.length > 0 ? products.length : undefined}
        />

        {/* ── TABEL PRODUK (desktop) ── */}
        <div className="hidden sm:block">
          <div className="border border-line rounded-2xl overflow-hidden bg-surface shadow-[0_1px_2px_rgba(15,23,42,.04),0_10px_30px_-22px_rgba(15,23,42,.14)] dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_10px_30px_-22px_rgba(0,0,0,.4)]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-surface-2/60">
                  <th className="text-left px-5 py-3.5 text-[11px] font-bold text-fg-muted uppercase tracking-wider">Tanggal</th>
                  <th className="text-left px-5 py-3.5 text-[11px] font-bold text-fg-muted uppercase tracking-wider">Nama Produk</th>
                  <th className="text-left px-5 py-3.5 text-[11px] font-bold text-fg-muted uppercase tracking-wider">Konten ACC</th>
                  <th className="text-right px-5 py-3.5 text-[11px] font-bold text-fg-muted uppercase tracking-wider w-40">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i}>
                      <td className="px-5 py-4"><div className="h-4 w-24 rounded bg-surface-2 animate-pulse" /></td>
                      <td className="px-5 py-4"><div className="h-4 w-56 rounded bg-surface-2 animate-pulse" /></td>
                      <td className="px-5 py-4"><div className="h-4 w-40 rounded bg-surface-2 animate-pulse" /></td>
                      <td className="px-5 py-4"><div className="h-7 w-28 rounded-lg bg-surface-2 animate-pulse ml-auto" /></td>
                    </tr>
                  ))
                ) : products.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-0">
                      <EmptyState
                        icon={<FolderOpen className="w-6 h-6" />}
                        title="Belum ada produk"
                        description="Belum ada produk untuk tanggal ini."
                      />
                    </td>
                  </tr>
                ) : (
                  products.map((p) => {
                    const accChannels = p.channels.filter((c) => c.state === "selesai");
                    return (
                      <tr
                        key={p.id}
                        onClick={() => setWizardProduct(p)}
                        className="group hover:bg-primary/[0.04] transition-colors cursor-pointer"
                      >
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
                        <td className="px-5 py-3.5">
                          {accChannels.length === 0 ? (
                            <span className="text-xs text-fg-subtle italic">Belum ada konten ACC</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {accChannels.map((c) => (
                                <span key={c.id} className="text-[11px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                                  {CHANNEL_DISPLAY[c.name] ?? c.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setViewProduct(p); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-fg-muted bg-surface-2 border border-line rounded-lg hover:bg-surface-2/80 hover:border-line hover:text-fg transition-all"
                            >
                              <Eye className="w-3 h-3" />
                              Lihat
                            </button>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setWizardProduct(p); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-primary bg-primary/10 border border-primary/15 rounded-lg hover:bg-primary/15 hover:border-primary/30 transition-all"
                            >
                              Posting
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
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
                description="Belum ada produk untuk tanggal ini."
              />
            </div>
          ) : (
            products.map((p) => {
              const accChannels = p.channels.filter((c) => c.state === "selesai");
              return (
                <div
                  key={p.id}
                  className="rounded-2xl bg-surface border border-line p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-fg-muted">
                      {new Date(p.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewProduct(p)}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-fg-muted bg-surface-2 border border-line px-2 py-0.5 rounded-full"
                      >
                        <Eye className="w-2.5 h-2.5" />
                        Lihat
                      </button>
                      <button
                        type="button"
                        onClick={() => setWizardProduct(p)}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-primary bg-primary/10 border border-primary/15 px-2 py-0.5 rounded-full"
                      >
                        Posting
                        <ArrowRight className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                  <p className="font-bold text-fg leading-tight">{p.name}</p>
                  {p.linked_laptop_label && (
                    <p className="text-[11px] text-fg-subtle">
                      Sumber Stok: <span className="font-medium text-fg-muted">{p.linked_laptop_label}</span>
                    </p>
                  )}
                  {accChannels.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {accChannels.map((c) => (
                        <span key={c.id} className="text-[10px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                          {CHANNEL_DISPLAY[c.name] ?? c.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── WIZARD POPUP ── */}
      {wizardProduct && divisionId && (
        <PostingWizard
          divisionId={divisionId}
          product={wizardProduct}
          groups={groups}
          fbAccounts={fbAccounts}
          ecomAccounts={ecomAccounts}
          threadsAccounts={threadsAccounts}
          webAccountName={webAccountName}
          canEdit={canEdit}
          onClose={() => setWizardProduct(null)}
          onPosted={() => { setWizardProduct(null); loadProducts(); }}
        />
      )}

      {/* ── LIHAT POSTING DETAIL ── */}
      {viewProduct && (
        <PostingDetailModal
          product={viewProduct}
          groups={groups}
          fbAccounts={fbAccounts}
          ecomAccounts={ecomAccounts}
          threadsAccounts={threadsAccounts}
          webAccountName={webAccountName}
          onClose={() => setViewProduct(null)}
        />
      )}

      {/* ── MODAL ATUR MASKOT ── */}
      {mascotModalOpen && divisionId && (
        <MascotSettingsModal
          divisionId={divisionId}
          pageKey="posting-produk"
          initial={mascotSettings ?? { defaultPose: "wave", texts: {} }}
          onClose={() => setMascotModalOpen(false)}
          onSaved={(s) => setMascotSettings(s)}
        />
      )}
    </DashboardLayout>
  );
}

function PostingDetailModal({ product, groups, fbAccounts, ecomAccounts, threadsAccounts, webAccountName, onClose }: {
  product: CampaignProduct;
  groups: { id: string; name: string }[];
  fbAccounts: { id: string; name: string; brand: string | null }[];
  ecomAccounts: { id: string; name: string; brand: string | null }[];
  threadsAccounts: { id: string; name: string; brand: string | null }[];
  webAccountName: string | null;
  onClose: () => void;
}) {
  const resolveName = (id: string, type: "internal" | "fb" | "ecom" | "sosmed") => {
    if (type === "internal") return groups.find((g) => g.id === id)?.name ?? id;
    if (type === "fb") {
      const a = fbAccounts.find((x) => x.id === id);
      return a ? (a.brand ? `${a.name} (${a.brand})` : a.name) : id;
    }
    if (type === "ecom") {
      const a = ecomAccounts.find((x) => x.id === id);
      return a ? (a.brand ? `${a.name} (${a.brand})` : a.name) : id;
    }
    if (id === "x") return "X (Twitter)";
    if (id === "web") return webAccountName ? `Web — ${webAccountName}` : "Web";
    return threadsAccounts.find((x) => x.id === id)?.name ?? id;
  };

  const PLATFORM_LABELS: Record<string, string> = {
    internal: "Internal (Grup)",
    fb: "Facebook",
    ecom: "E-Commerce",
    sosmed: "Sosial Media",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-surface border border-line w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl shadow-[0_24px_60px_-20px_rgba(0,0,0,.45)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,.8)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-line bg-gradient-to-b from-primary/[0.04] to-transparent">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Eye className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-fg truncate">Status Posting</h3>
              <p className="text-[11px] text-fg-muted truncate">{product.name}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-2 text-fg-muted hover:text-fg transition-colors" aria-label="Tutup">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4 max-h-[65vh] overflow-y-auto">
          {product.channels.length === 0 ? (
            <p className="text-sm text-fg-muted text-center py-6">Belum ada channel untuk produk ini.</p>
          ) : (
            product.channels.map((ch) => {
              const label = CHANNEL_DISPLAY[ch.name] ?? ch.name;
              const p = ch.postings;
              const platforms = (["internal", "fb", "ecom", "sosmed"] as const).filter(
                (k) => p[k].length > 0,
              );
              const hasAny = platforms.length > 0;

              return (
                <div key={ch.id} className="rounded-xl border border-line bg-surface-2/30 p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-sm font-bold text-fg">{label}</span>
                    {ch.state === "selesai" ? (
                      <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/15 px-2 py-0.5 rounded-full">ACC</span>
                    ) : (
                      <span className="text-[10px] font-semibold text-fg-subtle bg-surface-2 border border-line px-2 py-0.5 rounded-full">
                        {ch.state === "dikerjakan" ? "Dikerjakan" : "Belum"}
                      </span>
                    )}
                  </div>
                  {!hasAny ? (
                    <p className="text-xs text-fg-subtle italic">Belum diposting ke platform manapun.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {platforms.map((type) => (
                        <div key={type} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                          <span className="text-[11px] font-semibold text-fg-muted shrink-0">{PLATFORM_LABELS[type]}:</span>
                          {p[type].map((id) => (
                            <span key={id} className="text-[11px] text-fg bg-surface border border-line px-1.5 py-px rounded-md">
                              {resolveName(id, type)}
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState, useEffect, useCallback } from "react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import type { DriveDivision } from "@/lib/drive";
import { Send, FolderOpen } from "lucide-react";
import { toast } from "sonner";
import PostingWizard from "@/components/marketing/PostingWizard";
import MarketingBackButton from "@/components/marketing/MarketingBackButton";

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
  const [date, setDate] = useState(() => toLocalDate(new Date()));
  const [products, setProducts] = useState<CampaignProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [fbAccounts, setFbAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [ecomAccounts, setEcomAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [threadsAccounts, setThreadsAccounts] = useState<{ id: string; name: string; brand: string | null }[]>([]);
  const [webAccountName, setWebAccountName] = useState<string | null>(null);

  const [wizardProduct, setWizardProduct] = useState<CampaignProduct | null>(null);

  const loadDivision = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const mkt = (j.divisions as (DriveDivision & { can_edit?: boolean })[]).find((d) =>
        /marketing/i.test(d.name),
      );
      if (mkt) {
        setDivisionId(mkt.id);
        setCanEdit(!!mkt.can_edit);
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

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => {
    if (divisionId) {
      loadProducts();
      loadWebAccount();
    }
  }, [divisionId, loadProducts, loadWebAccount]);

  const displayName = user?.name?.split(" ")[0] || "User";

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-4 sm:py-6 space-y-5">
        <MarketingBackButton />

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
        <div className="flex items-center gap-4 sm:gap-5 bg-gradient-to-r from-violet-500/10 via-violet-500/5 to-transparent rounded-2xl p-4 sm:p-5 border border-violet-500/10">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 border-dashed border-violet-400/30 flex items-center justify-center shrink-0 bg-violet-500/5">
            <Send className="w-7 h-7 sm:w-8 sm:h-8 text-violet-400/40" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-fg leading-snug">
              Mau posting produk apa hari ini, {authLoading ? "..." : displayName}?
            </h2>
            <p className="text-xs text-fg-muted mt-1">
              Klik nama produk untuk mulai posting ke platform.
            </p>
          </div>
        </div>

        {/* ── HEADER ── */}
        <h3 className="text-sm sm:text-base font-bold text-fg">Daftar Produk</h3>

        {/* ── TABEL PRODUK ── */}
        <div className="border border-line rounded-xl overflow-hidden bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-2/50">
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider w-32">Tanggal</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider">Nama Produk</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider">Konten</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3"><div className="h-4 w-20 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-40 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-48 rounded bg-surface-2 animate-pulse" /></td>
                  </tr>
                ))
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-10 text-center">
                    <FolderOpen className="w-8 h-8 text-fg-subtle mx-auto mb-2" />
                    <p className="text-sm text-fg-muted">Belum ada produk untuk tanggal ini.</p>
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const accChannels = p.channels.filter((c) => c.state === "selesai");
                  const kontenText = accChannels.length === 0
                    ? "Belum ada konten ACC"
                    : accChannels.map((c) => CHANNEL_DISPLAY[c.name] ?? c.name).join(", ");

                  return (
                    <tr
                      key={p.id}
                      onClick={() => setWizardProduct(p)}
                      className="hover:bg-primary/[0.04] transition-colors cursor-pointer"
                    >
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
                      <td className="px-4 py-3">
                        {accChannels.length === 0 ? (
                          <span className="text-xs text-fg-subtle italic">{kontenText}</span>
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
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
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
    </DashboardLayout>
  );
}

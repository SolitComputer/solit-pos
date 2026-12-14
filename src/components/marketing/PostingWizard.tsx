"use client";

import { useState, useEffect } from "react";
import { X, Check, ChevronRight, Send, Globe, ShoppingBag, Megaphone, MessageCircle } from "lucide-react";
import { toast } from "sonner";

const CHANNEL_DISPLAY: Record<string, string> = {
  "Mentahan Bahan Posting": "Mentahan foto",
};

const CATALOG_CATEGORIES: { slug: string; label: string }[] = [
  { slug: "design", label: "Design" },
  { slug: "gaming", label: "Gaming" },
  { slug: "Kantor", label: "Kantor" },
  { slug: "kuliah", label: "Kuliah" },
  { slug: "pelajar", label: "Pelajar" },
  { slug: "premium", label: "Premium" },
];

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
  channels: ChannelState[];
  rawat: string[];
}

type PostItem = { id: string; name: string; sub?: string };

interface Platform {
  key: string;
  kind: string;
  label: string;
  icon: React.ReactNode;
  items: PostItem[];
  eligibleFilter?: (channelName: string) => boolean;
}

const isInternalChannel = (name: string) => {
  const n = (name ?? "").trim().toLowerCase();
  return n.includes("whatsapp") || n.includes("mentahan") || n.includes("story toko") || n.includes("commerce");
};

interface Props {
  divisionId: string;
  product: CampaignProduct;
  groups: { id: string; name: string }[];
  fbAccounts: { id: string; name: string; brand: string | null }[];
  ecomAccounts: { id: string; name: string; brand: string | null }[];
  threadsAccounts: { id: string; name: string; brand: string | null }[];
  webAccountName: string | null;
  canEdit: boolean;
  onClose: () => void;
  onPosted: () => void;
}

export default function PostingWizard({
  divisionId, product, groups, fbAccounts, ecomAccounts, threadsAccounts,
  webAccountName, canEdit, onClose, onPosted,
}: Props) {
  const accChannels = product.channels.filter((c) => c.state === "selesai");

  const [selectedChannels, setSelectedChannels] = useState<Record<string, boolean>>({});
  const [selectedPlatform, setSelectedPlatform] = useState<string | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [webCats, setWebCats] = useState<string[]>([]);
  const [webCatsLoading, setWebCatsLoading] = useState(false);
  const [sending, setSending] = useState(false);

  const platforms: Platform[] = [
    {
      key: "internal",
      kind: "internal",
      label: "Posting Internal",
      icon: <MessageCircle className="w-4 h-4" />,
      items: groups.map((g) => ({ id: g.id, name: g.name })),
      eligibleFilter: isInternalChannel,
    },
    {
      key: "fb",
      kind: "fb",
      label: "Posting FB",
      icon: <Megaphone className="w-4 h-4" />,
      items: fbAccounts.map((a) => ({ id: a.id, name: a.name, sub: a.brand ?? undefined })),
    },
    {
      key: "ecom",
      kind: "ecom",
      label: "Posting E-Commerce",
      icon: <ShoppingBag className="w-4 h-4" />,
      items: ecomAccounts.map((a) => ({ id: a.id, name: a.name })),
    },
    {
      key: "sosmed",
      kind: "sosmed",
      label: "Posting Sosmed",
      icon: <Globe className="w-4 h-4" />,
      items: [
        ...threadsAccounts.map((a) => ({ id: a.id, name: a.name })),
        { id: "x", name: "X" },
        { id: "web", name: webAccountName ? `Web - ${webAccountName}` : "Web" },
      ],
    },
  ];

  const chosenChannelIds = Object.keys(selectedChannels).filter((k) => selectedChannels[k]);
  const chosenChannels = accChannels.filter((c) => chosenChannelIds.includes(c.id));
  const activePlatform = platforms.find((p) => p.key === selectedPlatform);

  const eligibleChannels = activePlatform?.eligibleFilter
    ? chosenChannels.filter((c) => activePlatform.eligibleFilter!(c.name))
    : chosenChannels;

  const ineligibleCount = chosenChannels.length - eligibleChannels.length;

  const isWeb = selectedPlatform === "sosmed" && selectedTarget === "web";

  useEffect(() => {
    if (!isWeb) return;
    setWebCatsLoading(true);
    (async () => {
      try {
        const r = await fetch(
          `/api/drive/divisions/${divisionId}/folders/${product.id}/categories`,
          { cache: "no-store" },
        );
        const j = await r.json();
        if (j.success) setWebCats(Array.isArray(j.categories) ? j.categories : []);
      } catch { /* abaikan */ } finally { setWebCatsLoading(false); }
    })();
  }, [isWeb, divisionId, product.id]);

  const postingsOf = (ch: ChannelState, kind: string) =>
    ((ch.postings as any)?.[kind] ?? []) as string[];

  const channelsToPost = selectedTarget
    ? eligibleChannels.filter((c) => !postingsOf(c, activePlatform!.kind).includes(selectedTarget))
    : [];

  const alreadyPosted = selectedTarget
    ? eligibleChannels.filter((c) => postingsOf(c, activePlatform!.kind).includes(selectedTarget))
    : [];

  const doPost = async () => {
    if (!activePlatform || !selectedTarget || channelsToPost.length === 0) return;
    setSending(true);
    try {
      if (isWeb) {
        try {
          await fetch(`/api/drive/divisions/${divisionId}/folders/${product.id}/categories`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ categories: webCats }),
          });
        } catch { /* abaikan — posting tetap jalan */ }
      }

      let ok = 0;
      for (const ch of channelsToPost) {
        const folderId = activePlatform.kind === "internal" ? ch.id : ch.id;
        const r = await fetch(`/api/drive/divisions/${divisionId}/folders/${folderId}/postings`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            group: selectedTarget,
            sent: true,
            kind: activePlatform.kind,
          }),
        });
        const j = await r.json();
        if (j.success) ok++;
        else toast.error(`Gagal: ${j.message ?? "unknown"}`);
      }
      if (ok > 0) toast.success(`${ok} konten berhasil diposting`);
      onPosted();
    } catch (e: any) {
      toast.error(e?.message ?? "Gagal posting");
    } finally {
      setSending(false);
    }
  };

  const toggleCat = (slug: string) =>
    setWebCats((prev) => prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-surface border border-line rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        {/* ── HEADER ── */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-bold text-fg">{product.name}</h3>
            {product.linked_laptop_label && (
              <p className="text-[11px] text-fg-subtle mt-0.5">Sumber Stok: {product.linked_laptop_label}</p>
            )}
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-2 text-fg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── BODY ── */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">

          {/* STEP 1: Pilih Konten */}
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-fg-muted mb-2">
              1 · Pilih konten <span className="normal-case font-normal text-fg-subtle">(hanya yang sudah ACC)</span>
            </p>
            {accChannels.length === 0 ? (
              <p className="text-xs text-fg-subtle px-1 py-2">Belum ada channel yang selesai di-ACC.</p>
            ) : (
              <div className="space-y-1">
                {accChannels.map((ch) => {
                  const label = CHANNEL_DISPLAY[ch.name] ?? ch.name;
                  const checked = !!selectedChannels[ch.id];
                  return (
                    <label
                      key={ch.id}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                        checked ? "bg-primary/10 border border-primary/20" : "bg-surface-2/50 border border-transparent hover:bg-surface-2"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedChannels((prev) => ({
                            ...prev,
                            [ch.id]: !prev[ch.id],
                          }))
                        }
                        className="rounded border-line text-primary focus:ring-primary/30"
                      />
                      <span className="text-xs font-semibold text-fg">{label}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* STEP 2: Pilih Platform */}
          {chosenChannelIds.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-fg-muted mb-2">
                2 · Pilih platform
              </p>
              <div className="grid grid-cols-2 gap-2">
                {platforms.map((p) => {
                  const active = selectedPlatform === p.key;
                  const eligCount = p.eligibleFilter
                    ? chosenChannels.filter((c) => p.eligibleFilter!(c.name)).length
                    : chosenChannels.length;
                  const disabled = eligCount === 0 || p.items.length === 0;

                  return (
                    <button
                      key={p.key}
                      onClick={() => {
                        setSelectedPlatform(active ? null : p.key);
                        setSelectedTarget(null);
                      }}
                      disabled={disabled}
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-all ${
                        active
                          ? "bg-primary text-primary-fg border-primary"
                          : disabled
                            ? "bg-surface-2/50 text-fg-subtle border-transparent opacity-50 cursor-not-allowed"
                            : "bg-surface border-line text-fg hover:border-primary/40 hover:bg-primary/[0.04]"
                      }`}
                    >
                      {p.icon}
                      <span className="truncate">{p.label}</span>
                      {eligCount < chosenChannels.length && eligCount > 0 && !active && (
                        <span className="ml-auto text-[10px] text-fg-subtle">({eligCount} konten)</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {activePlatform && ineligibleCount > 0 && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-2 px-1">
                  {ineligibleCount} konten tidak eligible untuk {activePlatform.label}
                  {activePlatform.key === "internal" && " (hanya Story WA, Mentahan foto, Bahan Story Toko, E-Commerce)"}
                  .
                </p>
              )}
            </div>
          )}

          {/* STEP 3: Pilih Tujuan/Akun */}
          {activePlatform && eligibleChannels.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-fg-muted mb-2">
                3 · Pilih tujuan
              </p>
              {activePlatform.items.length === 0 ? (
                <p className="text-xs text-fg-subtle px-1 py-2">Belum ada tujuan.</p>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {activePlatform.items.map((it) => {
                    const active = selectedTarget === it.id;
                    return (
                      <button
                        key={it.id}
                        onClick={() => setSelectedTarget(active ? null : it.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs border transition-all ${
                          active
                            ? "bg-primary text-primary-fg border-primary"
                            : "bg-surface border-line text-fg hover:border-primary/40"
                        }`}
                      >
                        <span className="text-left truncate">
                          {it.name}
                          {it.sub && (
                            <span className={`block text-[10px] truncate ${active ? "text-primary-fg/70" : "text-fg-subtle"}`}>
                              {it.sub}
                            </span>
                          )}
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STEP Web: Kategori Katalog */}
          {isWeb && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-fg-muted mb-2">
                Kategori Katalog solit03
              </p>
              {webCatsLoading ? (
                <p className="text-[11px] text-fg-subtle">Memuat…</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {CATALOG_CATEGORIES.map((c) => {
                    const on = webCats.includes(c.slug);
                    return (
                      <button
                        key={c.slug}
                        onClick={() => toggleCat(c.slug)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                          on
                            ? "bg-primary text-primary-fg border-primary"
                            : "bg-surface text-fg border-line hover:border-primary/40"
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* RINGKASAN + STATUS */}
          {selectedTarget && activePlatform && (
            <div className="bg-surface-2/50 rounded-xl p-3 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-fg-muted">Ringkasan</p>
              {eligibleChannels.map((ch) => {
                const label = CHANNEL_DISPLAY[ch.name] ?? ch.name;
                const posted = postingsOf(ch, activePlatform.kind).includes(selectedTarget);
                return (
                  <div key={ch.id} className="flex items-center justify-between text-xs px-1">
                    <span className="text-fg">{label}</span>
                    {posted ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                        <Check className="w-3 h-3" /> Sudah diposting
                      </span>
                    ) : (
                      <span className="text-amber-600 dark:text-amber-400 font-medium">Belum</span>
                    )}
                  </div>
                );
              })}
              {alreadyPosted.length === eligibleChannels.length && eligibleChannels.length > 0 && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold pt-1 text-center">
                  Semua konten sudah diposting ke tujuan ini.
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── FOOTER ── */}
        <div className="px-5 py-3 border-t border-line shrink-0 flex items-center justify-between gap-3">
          <button onClick={onClose} className="px-4 py-2 text-xs font-medium text-fg border border-line rounded-lg hover:bg-surface-2 transition">
            Tutup
          </button>
          {canEdit && selectedTarget && channelsToPost.length > 0 && (
            <button
              onClick={doPost}
              disabled={sending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-primary-fg bg-primary rounded-lg hover:brightness-110 transition disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? "Mengirim..." : `Kirim (${channelsToPost.length})`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

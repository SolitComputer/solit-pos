"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import type { DriveDivision } from "@/lib/drive";
import { Camera, Palette, CheckCircle2, Clock, CircleDashed, ChevronRight, ImageIcon, Settings } from "lucide-react";
import MarketingMascot, { type MascotSettings } from "@/components/marketing/MarketingMascot";
import MascotSettingsModal from "@/components/marketing/MascotSettingsModal";
import { SectionHeader, EmptyState } from "@/components/marketing/MarketingSection";
import MarketingBackButton from "@/components/marketing/MarketingBackButton";
import { toast } from "sonner";

const CHANNEL_DISPLAY: Record<string, { label: string; team: "Foto" | "Poster" }> = {
  "Mentahan Bahan Posting": { label: "Mentahan foto", team: "Foto" },
  "E-Commerce":            { label: "E-Commerce",     team: "Poster" },
  "Story Instagram":       { label: "Story Instagram", team: "Poster" },
  "Story WhatsApp":        { label: "Story WhatsApp",  team: "Poster" },
  "Bahan Story Toko":      { label: "Bahan Story Toko", team: "Poster" },
};

interface Channel {
  id: string;
  name: string;
  state: "belum" | "dikerjakan" | "selesai";
  approval: { total: number; approved: number };
}

function StatusBadge({ state }: { state: string }) {
  switch (state) {
    case "selesai":
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/15 px-2 py-0.5 rounded-full whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3" /> Selesai
        </span>
      );
    case "dikerjakan":
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/15 px-2 py-0.5 rounded-full whitespace-nowrap">
          <Clock className="w-3 h-3" /> Dikerjakan
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-subtle bg-surface-2 border border-line px-2 py-0.5 rounded-full whitespace-nowrap">
          <CircleDashed className="w-3 h-3" /> Belum
        </span>
      );
  }
}

function TeamIcon({ team }: { team: "Foto" | "Poster" }) {
  if (team === "Foto") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary bg-primary/10 border border-primary/15 px-2 py-0.5 rounded-full">
        <Camera className="w-3 h-3" /> Foto
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-600 dark:text-violet-400 bg-violet-500/10 border border-violet-500/15 px-2 py-0.5 rounded-full">
      <Palette className="w-3 h-3" /> Poster
    </span>
  );
}

export default function FotoProdukDetailPage() {
  const params = useParams();
  const router = useRouter();
  const campaignId = params.id as string;
  const { user } = useAuthUser();

  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [campaignName, setCampaignName] = useState("");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [mascotSettings, setMascotSettings] = useState<MascotSettings | null>(null);
  const [mascotModalOpen, setMascotModalOpen] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [canEdit, setCanEdit] = useState(false);

  const loadDivision = useCallback(async () => {
    try {
      const r = await fetch("/api/drive/divisions", { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      const mkt = (j.divisions as (DriveDivision & { can_manage?: boolean; can_edit?: boolean })[]).find((d) =>
        /marketing/i.test(d.name),
      );
      if (mkt) {
        setDivisionId(mkt.id);
        setCanManage(!!mkt.can_manage);
        setCanEdit(!!mkt.can_edit);
      }
    } catch { /* abaikan */ }
  }, []);

  const loadChannels = useCallback(async () => {
    if (!divisionId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ divisionId, campaignId });
      const r = await fetch(`/api/marketing/foto-produk/channels?${qs.toString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal memuat"); return; }
      setChannels(j.channels ?? []);
    } catch {
      toast.error("Gagal memuat data channel");
    } finally {
      setLoading(false);
    }
  }, [divisionId, campaignId]);

  const loadCampaignName = useCallback(async () => {
    if (!divisionId) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/contents?folderId=${campaignId}`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      if (j.currentFolder?.name) setCampaignName(j.currentFolder.name);
    } catch { /* abaikan */ }
  }, [divisionId, campaignId]);

  const loadMascotSettings = useCallback(async () => {
    if (!divisionId) return;
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/mascot-settings?pageKey=foto-produk-detail`, { cache: "no-store" });
      const j = await r.json();
      if (j.success) setMascotSettings(j.settings);
    } catch { /* fallback default */ }
  }, [divisionId]);

  const toggleChecklist = useCallback(async (channelId: string, done: boolean) => {
    if (!divisionId) return;
    setChannels((prev) =>
      prev.map((c) => c.id === channelId ? { ...c, state: done ? "selesai" : "dikerjakan" } : c),
    );
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/folders/${channelId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checklistDone: done }),
      });
      const j = await r.json();
      if (!j.success) {
        toast.error(j.message ?? "Gagal mengubah status");
        loadChannels();
      }
    } catch {
      toast.error("Gagal mengubah status");
      loadChannels();
    }
  }, [divisionId, loadChannels]);

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => {
    if (divisionId) {
      loadChannels();
      loadCampaignName();
      loadMascotSettings();
    }
  }, [divisionId, loadChannels, loadCampaignName, loadMascotSettings]);

  const totalChannels = channels.length;
  const totalSelesai = channels.filter((c) => c.state === "selesai").length;

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-7 space-y-6">
        {/* ── HERO HEADER ── */}
        <div
          className={[
            "relative isolate overflow-hidden rounded-[24px]",
            "bg-surface border border-line",
            "shadow-[0_1px_2px_rgba(15,23,42,.04),0_18px_44px_-22px_rgba(8,145,178,.3)]",
            "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_18px_44px_-22px_rgba(6,182,212,.2)]",
          ].join(" ")}
        >
          <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.08] via-transparent to-primary/[0.03] pointer-events-none" />
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -left-14 -top-16 w-52 h-52 rounded-full bg-primary/15 dark:bg-primary/[0.1] blur-[70px]" />
          </div>

          {/* Back button di dalam hero, pojok kiri atas */}
          <div className="relative z-20 pt-3 pl-3 sm:pt-4 sm:pl-5">
            <MarketingBackButton />
          </div>

          <div className="relative z-10 flex items-center gap-5 sm:gap-6 px-5 pb-5 sm:px-6 sm:pb-6 -mt-1">
            <div className="flex-1 min-w-0">
              {/* breadcrumb kecil */}
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-fg-muted mb-1.5">
                <span>Marketing</span>
                <ChevronRight className="w-3 h-3 text-fg-subtle" />
                <span>Foto Produk</span>
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-lg sm:text-2xl font-extrabold text-fg tracking-tight truncate min-w-0">
                  {campaignName || "Produk"}
                </h1>
              </div>
              <p className="text-xs sm:text-sm text-fg-muted mt-2 leading-relaxed">
                Detail tugas per channel — foto &amp; poster.
              </p>
              {totalChannels > 0 && !loading && (
                <div className="mt-3 inline-flex items-center gap-2 text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/15 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3 h-3" />
                    {totalSelesai}/{totalChannels} selesai
                  </span>
                </div>
              )}
            </div>
            <div className="shrink-0 relative self-center">
              <MarketingMascot size={120} className="sm:hidden" settings={mascotSettings} />
              <MarketingMascot size={180} className="hidden sm:flex" settings={mascotSettings} />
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
          title="Channel Produk"
          subtitle="Pilih channel untuk upload foto / poster"
          icon={<ImageIcon className="w-4 h-4" />}
          count={!loading && totalChannels > 0 ? `${totalChannels} channel` : undefined}
        />

        {/* ── CHANNEL CARDS ── */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="bg-surface border border-line rounded-2xl p-4 space-y-3 animate-pulse">
                <div className="flex items-center justify-between">
                  <div className="h-5 w-16 rounded-full bg-surface-2" />
                  <div className="h-4 w-4 rounded bg-surface-2" />
                </div>
                <div className="h-5 w-32 rounded bg-surface-2" />
                <div className="h-5 w-20 rounded-full bg-surface-2" />
              </div>
            ))}
          </div>
        ) : channels.length === 0 ? (
          <div className="rounded-2xl bg-surface border border-line">
            <EmptyState
              icon={<ImageIcon className="w-6 h-6" />}
              title="Belum ada channel"
              description="Belum ada channel untuk produk ini."
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {channels.map((ch) => {
              const display = CHANNEL_DISPLAY[ch.name];
              const team = display?.team ?? "Poster";
              const label = display?.label ?? ch.name;
              const isSelesai = ch.state === "selesai";

              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => router.push(`/dashboard/foto-produk/${campaignId}/${ch.id}`)}
                  className={[
                    "group relative text-left overflow-hidden",
                    "rounded-2xl bg-surface border border-line p-4 sm:p-5",
                    "shadow-[0_1px_2px_rgba(15,23,42,.03),0_8px_24px_-18px_rgba(15,23,42,.15)]",
                    "dark:shadow-[0_1px_2px_rgba(0,0,0,.25),0_8px_24px_-18px_rgba(0,0,0,.5)]",
                    "hover:border-primary/35 hover:-translate-y-0.5",
                    "hover:shadow-[0_1px_2px_rgba(15,23,42,.03),0_18px_40px_-20px_rgba(8,145,178,.25)]",
                    "dark:hover:shadow-[0_1px_2px_rgba(0,0,0,.25),0_18px_40px_-20px_rgba(6,182,212,.18)]",
                    "transition-all duration-[200ms] ease-out",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                  ].join(" ")}
                >
                  {/* status strip di kiri kartu kalau selesai */}
                  {isSelesai && (
                    <span className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b from-emerald-400 to-emerald-600" />
                  )}

                  {/* glow halus pojok kanan atas */}
                  <span className="absolute -top-10 -right-10 w-28 h-28 rounded-full bg-primary/10 opacity-0 group-hover:opacity-70 blur-2xl transition-opacity duration-[200ms]" />

                  <div className="relative flex items-center justify-between mb-3">
                    <TeamIcon team={team} />
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-line bg-surface text-fg-subtle group-hover:bg-primary group-hover:text-primary-fg group-hover:border-transparent group-hover:shadow-[0_6px_14px_-8px_rgb(var(--primary-glow)/0.7)] transition-all duration-[200ms]">
                      <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-px transition-transform" />
                    </span>
                  </div>
                  <p className="relative text-sm sm:text-base font-bold text-fg leading-tight mb-2 line-clamp-2 group-hover:text-primary transition-colors">
                    {label}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge state={ch.state} />
                    {canEdit && (
                      <label
                        className={[
                          "inline-flex items-center gap-1.5 text-[11px] font-semibold select-none transition-colors",
                          ch.state === "belum"
                            ? "text-fg-subtle/50 cursor-not-allowed"
                            : "text-fg-muted cursor-pointer hover:text-fg",
                        ].join(" ")}
                        title={ch.state === "belum" ? "Belum ada isi — tidak bisa ditandai selesai" : "Tandai selesai dicek"}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className="accent-emerald-500 w-3.5 h-3.5"
                          disabled={ch.state === "belum"}
                          checked={ch.state === "selesai"}
                          onChange={(e) => toggleChecklist(ch.id, e.target.checked)}
                        />
                        Selesai
                      </label>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {mascotModalOpen && divisionId && (
        <MascotSettingsModal
          divisionId={divisionId}
          pageKey="foto-produk-detail"
          initial={mascotSettings ?? { defaultPose: "wave", texts: {} }}
          onClose={() => setMascotModalOpen(false)}
          onSaved={(s) => setMascotSettings(s)}
        />
      )}
    </DashboardLayout>
  );
}

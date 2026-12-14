"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuthUser } from "@/hooks/useAuthUser";
import type { DriveDivision } from "@/lib/drive";
import { Camera, Palette, CheckCircle2, Clock, CircleDashed, ChevronRight, ArrowLeft } from "lucide-react";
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
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
          <CheckCircle2 className="w-3 h-3" /> Selesai
        </span>
      );
    case "dikerjakan":
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full">
          <Clock className="w-3 h-3" /> Dikerjakan
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-subtle bg-surface-2 px-2 py-0.5 rounded-full">
          <CircleDashed className="w-3 h-3" /> Belum
        </span>
      );
  }
}

function TeamIcon({ team }: { team: "Foto" | "Poster" }) {
  if (team === "Foto") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
        <Camera className="w-3.5 h-3.5" /> Foto
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-600 dark:text-violet-400">
      <Palette className="w-3.5 h-3.5" /> Poster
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

  useEffect(() => { loadDivision(); }, [loadDivision]);
  useEffect(() => {
    if (divisionId) {
      loadChannels();
      loadCampaignName();
    }
  }, [divisionId, loadChannels, loadCampaignName]);

  return (
    <DashboardLayout>
      <div className="px-4 sm:px-8 lg:px-10 py-4 sm:py-6 space-y-5">
        {/* ── HEADER ── */}
        <div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => router.back()}
              aria-label="Kembali"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-fg-muted hover:bg-primary/10 hover:text-primary transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-lg sm:text-xl font-extrabold text-fg tracking-tight">
              {campaignName || "Produk"}
            </h1>
          </div>
          <p className="text-xs text-fg-muted mt-1">
            Detail tugas per channel — foto &amp; poster.
          </p>
        </div>

        {/* ── TABEL CHANNEL ── */}
        <div className="border border-line rounded-xl overflow-hidden bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-2/50">
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider w-28">Tugas Team</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider">Nama</th>
                <th className="text-center px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider w-28">Status</th>
                <th className="text-center px-4 py-3 text-xs font-bold text-fg-muted uppercase tracking-wider w-16"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3"><div className="h-4 w-14 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-32 rounded bg-surface-2 animate-pulse" /></td>
                    <td className="px-4 py-3"><div className="h-4 w-20 rounded bg-surface-2 animate-pulse mx-auto" /></td>
                    <td className="px-4 py-3" />
                  </tr>
                ))
              ) : channels.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center">
                    <p className="text-sm text-fg-muted">Belum ada channel untuk produk ini.</p>
                  </td>
                </tr>
              ) : (
                channels.map((ch) => {
                  const display = CHANNEL_DISPLAY[ch.name];
                  const team = display?.team ?? "Poster";
                  const label = display?.label ?? ch.name;

                  return (
                    <tr
                      key={ch.id}
                      onClick={() => router.push(`/dashboard/foto-produk/${campaignId}/${ch.id}`)}
                      className="hover:bg-primary/[0.04] transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <TeamIcon team={team} />
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-fg">{label}</span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <StatusBadge state={ch.state} />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <ChevronRight className="w-4 h-4 text-fg-subtle mx-auto" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}

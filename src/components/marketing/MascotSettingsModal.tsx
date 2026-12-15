"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { MASCOT_POSES, type PoseKey, type MascotSettings } from "./MarketingMascot";

interface Props {
  divisionId: string;
  pageKey: string;
  initial: MascotSettings;
  onClose: () => void;
  onSaved: (s: MascotSettings) => void;
}

export default function MascotSettingsModal({ divisionId, pageKey, initial, onClose, onSaved }: Props) {
  const [defaultPose, setDefaultPose] = useState<PoseKey>(initial.defaultPose);
  const [texts, setTexts] = useState<Record<PoseKey, string>>(() => {
    const out: Record<string, string> = {};
    for (const p of MASCOT_POSES) out[p.key] = initial.texts[p.key] ?? "";
    return out as Record<PoseKey, string>;
  });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/drive/divisions/${divisionId}/mascot-settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageKey,
          defaultPose,
          textWave: texts.wave || null,
          textPoint: texts.point || null,
          textCheer: texts.cheer || null,
          textIdea: texts.idea || null,
          textWarning: texts.warning || null,
        }),
      });
      const j = await r.json();
      if (!j.success) { toast.error(j.message ?? "Gagal menyimpan"); return; }
      toast.success("Setting maskot disimpan");
      const saved: MascotSettings = {
        defaultPose,
        texts: {
          wave: texts.wave || null,
          point: texts.point || null,
          cheer: texts.cheer || null,
          idea: texts.idea || null,
          warning: texts.warning || null,
        },
      };
      onSaved(saved);
      onClose();
    } catch {
      toast.error("Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-surface w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b border-line flex items-center justify-between shrink-0">
          <h3 className="text-lg font-bold text-fg">Atur Maskot</h3>
          <button onClick={onClose} className="p-1.5 text-fg-muted hover:text-fg hover:bg-surface-2 rounded-lg" aria-label="Tutup">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <p className="text-xs text-fg-muted">Pilih pose default & atur teks bubble tiap pose. Kosongkan teks untuk pakai teks bawaan.</p>

          {MASCOT_POSES.map((pose) => (
            <div
              key={pose.key}
              className={`flex items-start gap-3 p-3 rounded-xl border transition-colors ${
                defaultPose === pose.key ? "border-primary/40 bg-primary/[0.04]" : "border-line"
              }`}
            >
              <button
                type="button"
                onClick={() => setDefaultPose(pose.key)}
                className="shrink-0 relative"
              >
                <img
                  src={pose.src}
                  alt={pose.name}
                  className="w-14 h-14 object-contain"
                  draggable={false}
                />
                {defaultPose === pose.key && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-primary text-primary-fg text-[10px] font-bold flex items-center justify-center">
                    ✓
                  </span>
                )}
              </button>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="text-sm font-bold text-fg">{pose.name}</span>
                  {defaultPose === pose.key && (
                    <span className="text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded-full">Default</span>
                  )}
                  {defaultPose !== pose.key && (
                    <button
                      type="button"
                      onClick={() => setDefaultPose(pose.key)}
                      className="text-[10px] font-medium text-fg-muted hover:text-primary transition"
                    >
                      Jadikan default
                    </button>
                  )}
                </div>
                <input
                  value={texts[pose.key]}
                  onChange={(e) => setTexts((prev) => ({ ...prev, [pose.key]: e.target.value }))}
                  maxLength={100}
                  placeholder={pose.defaultText}
                  className="w-full px-2.5 py-2 border border-line rounded-lg text-xs bg-surface text-fg placeholder:text-fg-subtle/50 focus:ring-2 focus:ring-primary/20 outline-none"
                />
                <span className="text-[10px] text-fg-subtle mt-0.5 block text-right">{texts[pose.key].length}/100</span>
              </div>
            </div>
          ))}
        </div>

        <div className="p-5 border-t border-line shrink-0 flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 border border-line text-fg font-medium rounded-lg hover:bg-surface-2 text-sm transition">
            Batal
          </button>
          <button onClick={save} disabled={busy} className="flex-1 py-2.5 bg-primary text-primary-fg font-semibold rounded-lg hover:brightness-110 text-sm transition disabled:opacity-50">
            {busy ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      </div>
    </div>
  );
}

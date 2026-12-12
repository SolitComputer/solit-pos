"use client";

import { useState, useEffect } from "react";
import { Ban, X, RefreshCw, Trash2 } from "lucide-react";
import { useRegisterOverlay } from "@/contexts/OverlayContext";
import MerkSelect from "@/components/cc/MerkSelect";
import {
  type CCReport, type CCPosting, type CCBrand,
  CC_STATUS_META, CC_PLATFORMS, PLATFORM_COLOR, platformLabel, CC_BRANDS, BRAND_META, DEFAULT_BRAND,
  computeStatus, canStartPosting, canFinish, isoToLocalInput, localInputToIso, durationLabel,
} from "@/lib/ccReports";
import { parsePostUrl, isAutoSyncPlatform, SYNC_STATUS_META, type SyncStatus } from "@/lib/ccMetrics";

interface Props {
  report: CCReport;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}

type Tab = "take" | "edit" | "posting";

const INPUT =
  "w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none transition focus:border-gray-300 focus:ring-4 focus:ring-gray-900/5";

export default function CCReportModal({ report, canManage, onClose, onChanged }: Props) {
  useRegisterOverlay();
  const status = report.status ?? computeStatus(report);
  const meta = CC_STATUS_META[status];

  //  Alur baru: posting kebuka HANYA setelah tahap Edit selesai.
  const canPost = canStartPosting(report);
  const finished = Boolean(report.posting_done);
  const readyToFinish = canFinish(report);

  // 🚫 Konten yang sudah di-Cancel terkunci total — tidak bisa diubah lagi dari sisi mana pun.
  const locked = Boolean(report.is_cancelled);

  const [tab, setTab] = useState<Tab>(
    report.edit_done ? "posting" : report.take_done ? "edit" : "take"
  );

  const [take, setTake] = useState({
    videographer: report.videographer ?? "",
    videographer_user_id: report.videographer_user_id ?? "",
    talent: report.talent ?? "",
    talent_user_id: report.talent_user_id ?? "",
    location: report.location ?? "",
    equipment: report.equipment ?? "",
    take_start: isoToLocalInput(report.take_start),
    take_end: isoToLocalInput(report.take_end),
    take_received_editor: isoToLocalInput(report.take_received_editor),
  });

  const [edit, setEdit] = useState({
    editor_name: report.editor_name ?? "",
    editor_user_id: report.editor_user_id ?? "",
    editor_work: report.editor_work ?? "",
    device: report.device ?? "", //  Device sekarang bagian dari tahap Editing, bukan Take
    edit_start: isoToLocalInput(report.edit_start),
    edit_end: isoToLocalInput(report.edit_end),
    ready_folder_link: report.ready_folder_link ?? "",
  });

  const [saving, setSaving] = useState(false);
  const [brand, setBrand] = useState<CCBrand>(report.brand ?? DEFAULT_BRAND);

  // ── Merk laptop yang diposting (sumber: Data Barang, dedupe laptop only) ──
  const [merk, setMerk] = useState(report.posting_merk ?? "");
  const [merkOptions, setMerkOptions] = useState<string[]>([]);
  const [merkLoading, setMerkLoading] = useState(true);
  useEffect(() => {
    fetch("/api/cc-reports/laptop-brands")
      .then((r) => r.json())
      .then((d) => { if (d.success) setMerkOptions(d.brands ?? []); })
      .catch(() => { })
      .finally(() => setMerkLoading(false));
  }, []);
  // Kalau merk tersimpan tidak ada di daftar (mis. merk-nya sudah dihapus dari
  // Data Barang), tetap tampilkan sebagai opsi biar nilainya tidak "hilang".
  const merkChoices = merk && !merkOptions.includes(merk) ? [merk, ...merkOptions] : merkOptions;

  // Daftar user divisi Konten untuk dropdown Videographer / Talent / Editor.
  const [kontenUsers, setKontenUsers] = useState<{ id: string; name: string; role: string }[]>([]);
  useEffect(() => {
    fetch("/api/cc-reports/konten-users")
      .then((r) => r.json())
      .then((d) => { if (d.success) setKontenUsers(d.users); })
      .catch(() => { });
  }, []);

  const changeBrand = async (b: CCBrand) => {
    const prev = brand;
    setBrand(b);
    try {
      await patch({ brand: b });
    } catch {
      setBrand(prev);
    }
  };

  const changeMerk = async (m: string) => {
    const prev = merk;
    setMerk(m);
    try {
      await patch({ posting_merk: m || null });
    } catch {
      setMerk(prev);
    }
  };

  const patch = async (payload: Record<string, unknown>) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/cc-reports/${report.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) alert(json.error ?? "Gagal menyimpan");
      else onChanged();
    } finally {
      setSaving(false);
    }
  };

  const saveTake = (markDone: boolean) =>
    patch({
      videographer: take.videographer,
      videographer_user_id: take.videographer_user_id || null,
      talent: take.talent,
      talent_user_id: take.talent_user_id || null,
      location: take.location,
      equipment: take.equipment,
      take_start: localInputToIso(take.take_start),
      take_end: localInputToIso(take.take_end),
      take_received_editor: localInputToIso(take.take_received_editor),
      ...(markDone ? { take_done: true } : {}),
    });

  const saveEdit = async (markDone: boolean) => {
    await patch({
      editor_name: edit.editor_name,
      editor_user_id: edit.editor_user_id || null,
      editor_work: edit.editor_work,
      device: edit.device, //  ikut disimpan dari tab Editing
      edit_start: localInputToIso(edit.edit_start),
      edit_end: localInputToIso(edit.edit_end),
      ready_folder_link: edit.ready_folder_link,
      ...(markDone ? { edit_done: true, needs_revision: false } : {}),
    });
    if (markDone) setTab("posting"); //  langsung lempar ke posting
  };

  const toggleFinish = async () => {
    if (finished) {
      if (!confirm("Buka kembali konten ini? Status akan kembali ke 'Sudah Posting'.")) return;
      await patch({ posting_done: false });
    } else {
      await patch({ posting_done: true });
    }
  };

  // ✕ Cancel Konten — menggantikan "Tandai Perlu Revisi". Sekali di-cancel, konten
  //    terkunci total (lihat `locked`) dan statusnya berubah jadi "Batal".
  const handleCancelContent = async () => {
    if (
      !confirm(
        `Batalkan konten "${report.title}"? Setelah dibatalkan, konten TIDAK BISA diubah lagi (data tidak dihapus).`
      )
    )
      return;
    setSaving(true);
    try {
      const res = await fetch(`/api/cc-reports/${report.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_cancelled: true }),
      });
      const json = await res.json();
      if (json.success) {
        onChanged();
        onClose();
      } else alert(json.error ?? "Gagal membatalkan konten");
    } finally {
      setSaving(false);
    }
  };

  const steps = [
    { done: report.take_done, label: "Take" },
    { done: report.edit_done, label: "Edit" },
    { done: (report.postings?.length ?? 0) > 0, label: "Posting" },
    { done: finished, label: "Selesai" },
  ];
  const progress = (steps.filter((s) => s.done).length / steps.length) * 100;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-gray-900/40 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-gray-200 sm:max-w-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="border-b border-gray-100 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-black tracking-tight text-gray-900">{report.title}</h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${meta.className}`}>
                  {meta.label}
                </span>

                {/*  Brand tujuan — bisa diubah kapan saja (kecuali sudah di-cancel) */}
                <div className="relative">
                  <span
                    className="pointer-events-none absolute left-2 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full"
                    style={{ background: BRAND_META[brand].color }}
                  />
                  <select
                    value={brand}
                    onChange={(e) => changeBrand(e.target.value as CCBrand)}
                    disabled={saving || locked}
                    className="appearance-none rounded-md border border-gray-200 bg-white py-0.5 pl-6 pr-6 text-[11px] font-bold text-gray-700 outline-none transition focus:ring-2 focus:ring-gray-900/10 disabled:opacity-50"
                  >
                    {CC_BRANDS.map((b) => (
                      <option key={b} value={b}>{BRAND_META[b].label}</option>
                    ))}
                  </select>
                  <svg
                    className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400"
                    width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>

                {/*  Merk laptop yang diposting — ambil dari Data Barang, searchable */}
                <MerkSelect
                  value={merk}
                  options={merkChoices}
                  loading={merkLoading}
                  disabled={saving || locked}
                  onChange={changeMerk}
                  placeholder="Merk: —"
                  className="flex items-center justify-between gap-1 rounded-md border border-gray-200 bg-white py-0.5 pl-2 pr-2 text-[11px] font-bold text-gray-700 outline-none transition focus:ring-2 focus:ring-gray-900/10 disabled:opacity-50"
                />
              </div>
            </div>
            <button
              onClick={onClose}
              className="rounded-xl p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
              aria-label="Tutup"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          {/* Progress bar */}
          <div className="mt-4">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-emerald-500 transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[10px] font-bold uppercase tracking-wide text-gray-400">
              {steps.map((s) => (
                <span key={s.label} className={s.done ? "text-emerald-600" : ""}>
                  {s.done ? " " : ""}{s.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-gray-100 bg-gray-50/70 p-2">
          {([
            ["take", " Take", report.take_done, true],
            ["edit", " Editing", report.edit_done, true],
            ["posting", " Posting", (report.postings?.length ?? 0) > 0, canPost],
          ] as [Tab, string, boolean, boolean][]).map(([key, text, done, unlocked]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex-1 rounded-xl py-2 text-xs font-bold transition sm:text-sm
                ${tab === key
                  ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200"
                  : unlocked
                    ? "text-gray-500 hover:bg-white/60"
                    : "text-gray-300 hover:bg-white/40"}`}
            >
              {!unlocked && " "}{text}{done && tab !== key ? " " : ""}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-gray-50/40 p-5">
          {/*  Banner terkunci — tampil di semua tab kalau konten sudah di-cancel */}
          {locked && (
            <div className="rounded-xl border border-gray-200 bg-gray-100 p-3 text-xs font-medium text-gray-600">
              <Ban className="inline w-4 h-4 mr-1 text-red-600" /> Konten ini sudah <b>dibatalkan (Cancel)</b> dan tidak bisa diubah lagi.
            </div>
          )}

          {/* Datalist bersama untuk combobox Videographer / Talent / Editor.
              Dirender sekali di sini supaya ketiga tab bisa pakai id yang sama. */}
          <datalist id="cc-konten-users">
            {kontenUsers.map((u) => (
              <option key={u.id} value={u.name} />
            ))}
          </datalist>

          {/* ── TAKE ── */}
          {tab === "take" && (
            <div className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-gray-100">
              {report.take_done && !report.edit_done && (
                <div className="rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs font-medium text-amber-800">
                  Take sudah selesai — sekarang <b>wajib lewat tahap Editing</b> dulu sebelum bisa posting.
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <MultiPersonComboField
                  label="Videographer"
                  listId="cc-konten-users"
                  options={kontenUsers}
                  disabled={locked}
                  value={take.videographer}
                  onChange={(name, userId) => setTake({ ...take, videographer: name, videographer_user_id: userId })}
                />
                <MultiPersonComboField
                  label="Talent"
                  listId="cc-konten-users"
                  options={kontenUsers}
                  disabled={locked}
                  value={take.talent}
                  onChange={(name, userId) => setTake({ ...take, talent: name, talent_user_id: userId })}
                />
                <Field label="Tempat">
                  <input className={INPUT} disabled={locked} value={take.location} onChange={(e) => setTake({ ...take, location: e.target.value })} />
                </Field>
                <Field label="Alat yang Dipakai">
                  <input className={INPUT} disabled={locked} value={take.equipment} onChange={(e) => setTake({ ...take, equipment: e.target.value })} />
                </Field>
                <Field label="Mulai">
                  <input type="datetime-local" className={INPUT} disabled={locked} value={take.take_start} onChange={(e) => setTake({ ...take, take_start: e.target.value })} />
                </Field>
                <Field label="Selesai">
                  <input type="datetime-local" className={INPUT} disabled={locked} value={take.take_end} onChange={(e) => setTake({ ...take, take_end: e.target.value })} />
                </Field>
                <Field label="Diterima Editor">
                  <input type="datetime-local" className={INPUT} disabled={locked} value={take.take_received_editor} onChange={(e) => setTake({ ...take, take_received_editor: e.target.value })} />
                </Field>
                <div className="flex items-end">
                  <p className="text-xs text-gray-400">
                    Durasi take:{" "}
                    <b className="text-gray-700">
                      {durationLabel(localInputToIso(take.take_start), localInputToIso(take.take_end))}
                    </b>
                  </p>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button onClick={() => saveTake(false)} disabled={saving || locked}
                  className="flex-1 rounded-xl border border-gray-200 bg-white py-2.5 text-sm font-bold text-gray-700 transition hover:bg-gray-50 disabled:opacity-40">
                  Simpan Draft
                </button>
                <button onClick={() => saveTake(true)} disabled={saving || locked}
                  className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40">
                  {report.take_done ? "Update & Tetap Selesai" : "Tandai Take Selesai "}
                </button>
              </div>
            </div>
          )}

          {/* ── EDIT ── */}
          {tab === "edit" && (
            <div className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-gray-100">
              {report.needs_revision && (
                <div className="rounded-xl border border-red-100 bg-red-50 p-3 text-xs font-medium text-red-800">
                  Konten ini ditandai <b>perlu revisi</b>. Perbarui hasil edit sesuai catatan, lalu tandai Edit selesai lagi untuk menghapus status Revisi. Posting tetap bisa diakses selama proses ini.
                </div>
              )}
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs font-medium text-blue-800">
                Tahap <b>Editing</b> adalah gerbang menuju Posting. Selesaikan tahap ini untuk membuka tab Posting.
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <MultiPersonComboField
                  label="Nama Editor"
                  listId="cc-konten-users"
                  options={kontenUsers}
                  disabled={locked}
                  value={edit.editor_name}
                  onChange={(name, userId) => setEdit({ ...edit, editor_name: name, editor_user_id: userId })}
                />
                <Field label="Dikerjakan Editor (catatan)">
                  <input className={INPUT} disabled={locked} value={edit.editor_work} onChange={(e) => setEdit({ ...edit, editor_work: e.target.value })} />
                </Field>
                <Field label="Device">
                  <input className={INPUT} placeholder="cth: iPhone 15 Pro, Sony A7III" disabled={locked}
                    value={edit.device} onChange={(e) => setEdit({ ...edit, device: e.target.value })} />
                </Field>
                <Field label="Jam Mulai">
                  <input type="datetime-local" className={INPUT} disabled={locked} value={edit.edit_start} onChange={(e) => setEdit({ ...edit, edit_start: e.target.value })} />
                </Field>
                <Field label="Jam Selesai">
                  <input type="datetime-local" className={INPUT} disabled={locked} value={edit.edit_end} onChange={(e) => setEdit({ ...edit, edit_end: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Link Folder Siap Posting">
                    <input className={INPUT} placeholder="https://drive.google.com/..." disabled={locked} value={edit.ready_folder_link}
                      onChange={(e) => setEdit({ ...edit, ready_folder_link: e.target.value })} />
                  </Field>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button onClick={() => saveEdit(false)} disabled={saving || locked}
                  className="flex-1 rounded-xl border border-gray-200 bg-white py-2.5 text-sm font-bold text-gray-700 transition hover:bg-gray-50 disabled:opacity-40">
                  Simpan Draft
                </button>
                <button onClick={() => saveEdit(true)} disabled={saving || locked}
                  className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40">
                  {report.edit_done ? "Update & Tetap Selesai" : "Tandai Edit Selesai → Posting "}
                </button>
              </div>
            </div>
          )}

          {/* ── POSTING ── */}
          {tab === "posting" && (
            <PostingSection
              report={report}
              canPost={canPost}
              finished={finished}
              readyToFinish={readyToFinish}
              saving={saving}
              locked={locked}
              onToggleFinish={toggleFinish}
              onChanged={onChanged}
            />
          )}
        </div>
        {/* Footer */}
        {canManage && !report.is_cancelled && (
          <div className="border-t border-gray-100 bg-white p-3">
            <button onClick={handleCancelContent} disabled={saving}
              className="w-full rounded-xl py-2 text-sm font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-40">
              Batalkan Konten
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[11px] font-bold uppercase tracking-wide text-gray-400">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/**
 * Combobox nama MULTI-ORANG: chip + autocomplete.
 * - Beberapa nama disimpan sebagai 1 string digabung koma ("Andi, Budi") →
 *   kolom DB (talent/videographer/editor_name) TIDAK berubah (tetap text).
 * - userId yang dikirim = id konten-user PERTAMA yang cocok (buat atribusi poin/
 *   leaderboard yang kolomnya cuma muat 1 orang). Nama non-konten tetap tampil,
 *   cuma tidak dapat poin.
 * - Tambah nama: ketik lalu Enter, pisah pakai koma, atau klik ke luar (blur).
 *   Hapus: tombol × di chip, atau Backspace saat input kosong.
 */
function MultiPersonComboField({
  label, value, listId, options, disabled, onChange,
}: {
  label: string;
  value: string;
  listId: string;
  options: { id: string; name: string }[];
  disabled?: boolean;
  onChange: (name: string, userId: string) => void;
}) {
  const [draft, setDraft] = useState("");

  const names = value.split(",").map((s) => s.trim()).filter(Boolean);

  const isKnown = (nm: string) =>
    options.some((u) => u.name.trim().toLowerCase() === nm.trim().toLowerCase());

  // id konten-user pertama yang cocok (urut nama) → dipakai untuk _user_id
  const resolveFirstId = (list: string[]) => {
    for (const nm of list) {
      const hit = options.find((u) => u.name.trim().toLowerCase() === nm.trim().toLowerCase());
      if (hit) return hit.id;
    }
    return "";
  };

  // commit daftar nama ke parent (dedup case-insensitive, buang kosong)
  const commit = (list: string[]) => {
    const seen = new Set<string>();
    const clean = list
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((s) => {
        const k = s.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    onChange(clean.join(", "), resolveFirstId(clean));
  };

  const addName = (raw: string) => {
    const nm = raw.trim();
    if (!nm) return;
    commit([...names, nm]);
    setDraft("");
  };

  const removeAt = (idx: number) => commit(names.filter((_, i) => i !== idx));

  return (
    <Field label={label}>
      <div
        className={`flex flex-wrap items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-2 py-1.5 text-sm transition focus-within:border-gray-300 focus-within:ring-4 focus-within:ring-gray-900/5 ${disabled ? "pointer-events-none opacity-60" : ""
          }`}
      >
        {names.map((nm, i) => (
          <span
            key={`${nm}-${i}`}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold ${isKnown(nm)
              ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200"
              : "bg-gray-100 text-gray-600 ring-1 ring-gray-200"
              }`}
          >
            {nm}
            {!disabled && (
              <button
                type="button"
                onClick={() => removeAt(i)}
                className="opacity-60 transition hover:opacity-100"
                aria-label={`Hapus ${nm}`}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}

        <input
          className="min-w-[7rem] flex-1 bg-transparent px-1 py-0.5 text-gray-800 outline-none"
          list={listId}
          disabled={disabled}
          value={draft}
          placeholder={names.length ? "Tambah nama…" : "Pilih / ketik nama… (opsional)"}
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(",")) v.split(",").forEach(addName); // tempel "Andi, Budi"
            else setDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addName(draft);
            } else if (e.key === "Backspace" && !draft && names.length) {
              removeAt(names.length - 1);
            }
          }}
          onBlur={() => addName(draft)}
        />
      </div>
    </Field>
  );
}

/* ── Sub-komponen posting ─────────────────────────────────────────────────── */
function PostingSection({
  report, canPost, finished, readyToFinish, saving, locked, onToggleFinish, onChanged,
}: {
  report: CCReport;
  canPost: boolean;
  finished: boolean;
  readyToFinish: boolean;
  saving: boolean;
  locked: boolean;
  onToggleFinish: () => void;
  onChanged: () => void;
}) {
  const [postings, setPostings] = useState<CCPosting[]>(report.postings ?? []);

  // toko tujuan konten ini (multi-toko). fallback ke [brand utama] kalau brands kosong.
  const reportBrands = (
    report.brands?.length ? report.brands : [report.brand]
  ).filter(Boolean) as CCBrand[];
  const [postBrand, setPostBrand] = useState<CCBrand>(reportBrands[0] ?? report.brand);
  const [platform, setPlatform] = useState<string>("Instagram");
  const [url, setUrl] = useState("");
  const [adding, setAdding] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const input =
    "w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm outline-none transition focus:ring-4 focus:ring-gray-900/5";

  const onUrlChange = (v: string) => {
    setUrl(v);
    const parsed = parsePostUrl(v);
    if (parsed && (CC_PLATFORMS as readonly string[]).includes(parsed.platform)) {
      setPlatform(parsed.platform);
    }
  };

  const reloadPostings = async () => {
    const res = await fetch(`/api/cc-reports/${report.id}/postings`);
    const json = await res.json();
    if (json.success) setPostings(json.postings);
    onChanged();
  };

  const addPosting = async () => {
    setAdding(true);
    try {
      const res = await fetch(`/api/cc-reports/${report.id}/postings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand: postBrand,
          platform,
          post_url: url.trim() || null,
          posted_at: new Date().toISOString(),
        }),
      });
      const json = await res.json();

      if (!json.success) {
        alert(json.error ?? "Gagal menambah posting");
        return;
      }

      setUrl("");
      await reloadPostings();
      //  error sync TIDAK lagi disembunyikan
      if (json.message && !json.synced) {
        alert(`Metrik tidak bisa ditarik otomatis:\n\n${json.message}\n\nSilakan isi View/Like/Komen manual.`);
      }
    } finally {
      setAdding(false);
    }
  };

  const updatePosting = async (p: CCPosting, patch: Partial<CCPosting>) => {
    const res = await fetch(`/api/cc-reports/${report.id}/postings/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    await reloadPostings();

    //  kalau link diubah tapi sync gagal → kasih tau
    if ("post_url" in patch && json.message && !json.synced) {
      alert(`Metrik tidak bisa ditarik otomatis:\n\n${json.message}`);
    }
  };

  const syncOne = async (postingId: string) => {
    setSyncingId(postingId);
    try {
      const res = await fetch(`/api/cc-reports/${report.id}/postings/${postingId}/sync`, {
        method: "POST",
      });
      const json = await res.json();
      await reloadPostings();
      if (json.success && !json.synced) {
        alert(json.message ?? "Metrik tidak bisa ditarik otomatis.");
      }
    } finally {
      setSyncingId(null);
    }
  };

  // 🗑️ Hapus satu posting (DELETE /postings/[postingId]).
  const deletePosting = async (postingId: string) => {
    if (!confirm("Hapus posting ini? Data metrik yang sudah dicatat ikut terhapus.")) return;
    setDeletingId(postingId);
    try {
      const res = await fetch(`/api/cc-reports/${report.id}/postings/${postingId}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({ success: false }));
      if (json.success) await reloadPostings();
      else alert(json.error ?? "Gagal menghapus posting");
    } finally {
      setDeletingId(null);
    }
  };

  //  Gerbang: harus lewat Editing dulu
  if (!canPost) {
    return (
      <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm text-amber-800">
        <p className="mb-1 font-black"> Posting masih terkunci</p>
        <p>
          Tahap <b>Editing</b> wajib ditandai selesai dulu.
          {report.take_done
            ? " Take sudah beres — tinggal serahkan ke editor dan selesaikan tab Editing."
            : " Kalau konten ini tidak butuh take, langsung isi tab Editing saja."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Banner selesai */}
      {finished && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 p-3">
          <div className="text-xs font-medium text-emerald-800">
            <b>Konten sudah ditandai selesai.</b>
            {report.posting_done_at && (
              <span className="ml-1 text-emerald-600">
                {new Date(report.posting_done_at).toLocaleString("id-ID")}
              </span>
            )}
          </div>
          {!locked && (
            <button
              onClick={onToggleFinish}
              disabled={saving}
              className="flex-shrink-0 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-40"
            >
              Buka Lagi
            </button>
          )}
        </div>
      )}

      {/* Tambah posting */}
      {!finished && !locked && (
        <div className="space-y-2 rounded-2xl bg-white p-3 ring-1 ring-gray-100">
          <input
            className={input}
            placeholder="Tempel link posting (YouTube / IG / TikTok / Shopee…)"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
          />
          <div className="flex gap-2">
            {reportBrands.length > 1 && (
              <select
                value={postBrand}
                onChange={(e) => setPostBrand(e.target.value as CCBrand)}
                className={input + " flex-1"}
                title="Toko tujuan posting ini"
              >
                {reportBrands.map((b) => (
                  <option key={b} value={b}>{BRAND_META[b].label}</option>
                ))}
              </select>
            )}
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} className={input + " flex-1"}>
              {CC_PLATFORMS.map((p) => (
                <option key={p} value={p}>{platformLabel(p)}</option>
              ))}
            </select>
            <button
              onClick={addPosting}
              disabled={adding}
              className="rounded-lg bg-gray-900 px-4 py-1.5 text-sm font-bold text-white transition hover:bg-gray-800 disabled:opacity-40"
            >
              {adding ? "Menarik…" : "+ Tambah"}
            </button>
          </div>

          <p className="text-[11px] text-gray-400">
            YouTube · Instagram · TikTok → metrik ditarik <b>otomatis</b> dari link. Platform lain diisi manual.
          </p>
        </div>
      )}

      {postings.length === 0 ? (
        <p className="py-8 text-center text-sm text-gray-400">Belum ada posting. Tambah link di atas.</p>
      ) : (
        postings.map((p) => {
          const auto = isAutoSyncPlatform(p.platform);
          const st = (p.sync_status ?? "PENDING") as SyncStatus;
          const sm = SYNC_STATUS_META[st];
          const busy = syncingId === p.id;
          const rowDisabled = finished || locked;
          const bMeta = (p.brand && BRAND_META[p.brand as CCBrand]) || null; // badge toko posting
          const rowIsFacebook = p.platform.toLowerCase().includes("facebook"); // toggle Ads khusus FB
          return (
            <div key={p.id} className="space-y-2 rounded-2xl bg-white p-3 ring-1 ring-gray-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-black text-gray-800">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: PLATFORM_COLOR[p.platform] ?? "#6b7280" }}
                  />
                  {platformLabel(p.platform)}
                  {reportBrands.length > 1 && bMeta && (
                    <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${bMeta.className}`}>
                      {bMeta.label}
                    </span>
                  )}
                  <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${sm.className}`}>
                    {sm.label}
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  {/* ── Toggle Ads/Organik: khusus Facebook, di samping icon hapus ── */}
                  {rowIsFacebook && (
                    <div className="flex items-center gap-0.5 rounded-lg bg-gray-100 p-0.5">
                      <button
                        type="button"
                        disabled={rowDisabled}
                        onClick={() => updatePosting(p, { is_ads: false })}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition disabled:opacity-50 ${
                          !p.is_ads ? "bg-white text-gray-800 shadow-sm" : "text-gray-400 hover:text-gray-600"
                        }`}
                      >
                        Organik
                      </button>
                      <button
                        type="button"
                        disabled={rowDisabled}
                        onClick={() => updatePosting(p, { is_ads: true })}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition disabled:opacity-50 ${
                          p.is_ads ? "bg-blue-600 text-white shadow-sm" : "text-gray-400 hover:text-gray-600"
                        }`}
                      >
                        Ads
                      </button>
                    </div>
                  )}
                  {!rowDisabled && auto && p.post_url && (
                    <button
                      onClick={() => syncOne(p.id)}
                      disabled={busy}
                      className="rounded-lg bg-gray-100 px-2.5 py-1 text-[11px] font-bold text-gray-700 transition hover:bg-gray-200 disabled:opacity-40"
                    >
                      {busy ? "Sync…" : <><RefreshCw className="inline w-4 h-4 mr-1" /> Sync</>}
                    </button>
                  )}
                  {!rowDisabled && (
                    <button
                      onClick={() => deletePosting(p.id)}
                      disabled={deletingId === p.id}
                      title="Hapus posting"
                      aria-label="Hapus posting"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {p.sync_error && st !== "OK" && (
                <p className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-700">
                  {p.sync_error}
                </p>
              )}

              <input
                className={input}
                placeholder="Link posting (https://...)"
                defaultValue={p.post_url ?? ""}
                disabled={rowDisabled}
                onBlur={(e) =>
                  e.target.value !== (p.post_url ?? "") && updatePosting(p, { post_url: e.target.value })
                }
              />
              <input
                type="datetime-local"
                className={input}
                defaultValue={isoToLocalInput(p.posted_at)}
                disabled={rowDisabled}
                onBlur={(e) => updatePosting(p, { posted_at: localInputToIso(e.target.value) })}
              />

              {/* ── Awareness: View ── */}
              <div>
                <p className="mb-1 text-[10px] font-black uppercase tracking-wide text-violet-500">Awareness</p>
                <div className="grid grid-cols-3 gap-2">
                  <MetricInput
                    label="View"
                    value={p.views}
                    disabled={rowDisabled || (auto && st === "OK")}
                    title={auto && st === "OK" ? "Diisi otomatis dari API — klik ↻ Sync untuk update" : undefined}
                    syncKey={p.last_synced_at ?? ""}
                    onCommit={(v) => updatePosting(p, { views: v })}
                  />
                </div>
              </div>

              {/* ── Interest: Like, Komen, Posting Ulang, Share, Simpan ── */}
              <div>
                <p className="mb-1 text-[10px] font-black uppercase tracking-wide text-rose-500">Interest</p>
                <div className="grid grid-cols-3 gap-2">
                  <MetricInput
                    label="Like" value={p.likes}
                    disabled={rowDisabled || (auto && st === "OK")}
                    title={auto && st === "OK" ? "Diisi otomatis dari API — klik ↻ Sync untuk update" : undefined}
                    syncKey={p.last_synced_at ?? ""}
                    onCommit={(v) => updatePosting(p, { likes: v })}
                  />
                  <MetricInput
                    label="Komen" value={p.comments}
                    disabled={rowDisabled || (auto && st === "OK")}
                    title={auto && st === "OK" ? "Diisi otomatis dari API — klik ↻ Sync untuk update" : undefined}
                    syncKey={p.last_synced_at ?? ""}
                    onCommit={(v) => updatePosting(p, { comments: v })}
                  />
                  <MetricInput label="Posting Ulang" value={p.reposts} disabled={rowDisabled}
                    onCommit={(v) => updatePosting(p, { reposts: v })} />
                  <MetricInput label="Share" value={p.shares} disabled={rowDisabled}
                    onCommit={(v) => updatePosting(p, { shares: v })} />
                  <MetricInput label="Simpan" value={p.saves} disabled={rowDisabled}
                    onCommit={(v) => updatePosting(p, { saves: v })} />
                </div>
              </div>

              {p.last_synced_at && (
                <p className="text-[10px] text-gray-400">
                  Sync terakhir: {new Date(p.last_synced_at).toLocaleString("id-ID")}
                </p>
              )}
            </div>
          );
        })
      )}

      {/*  Tombol SELESAI */}
      {!finished && !locked && (
        <button
          onClick={onToggleFinish}
          disabled={!readyToFinish || saving}
          className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-black text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 disabled:shadow-none"
        >
          {readyToFinish
            ? "Tandai Konten Selesai "
            : "Tambah minimal 1 posting untuk menyelesaikan"}


        </button>
      )}
    </div>
  );
}

/* Input metrik angka — kosong = null (belum diisi), beda dari 0. */
function MetricInput({
  label, value, disabled, title, syncKey, onCommit,
}: {
  label: string;
  value: number | null;
  disabled?: boolean;
  title?: string;
  syncKey?: string;
  onCommit: (v: number | null) => void;
}) {
  const cls =
    "w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm outline-none transition focus:ring-4 focus:ring-gray-900/5 disabled:bg-gray-50 disabled:text-gray-400";
  return (
    <div>
      <label className="text-[10px] font-bold uppercase text-gray-400">{label}</label>
      <input
        type="number"
        min={0}
        className={cls}
        disabled={disabled}
        title={title}
        placeholder="—"
        defaultValue={value ?? ""}
        key={`${label}-${value ?? "null"}-${syncKey ?? ""}`}
        onBlur={(e) => {
          const raw = e.target.value.trim();
          const next = raw === "" ? null : Number(raw);
          if (!Number.isNaN(next as number) && next !== value) onCommit(next);
        }}
      />
    </div>
  );
}
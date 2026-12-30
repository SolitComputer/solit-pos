"use client";

import DashboardLayout from "@/components/layout/DashboardLayout";
import { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { isKasbonCicilanCategory, type CustomCashflowCategory } from "@/lib/cashflow";
import { notifyPengajuanDanaResolved } from "@/hooks/usePengajuanDanaNotify";
import { notifyPengajuanDanaExecuteResolved } from "@/hooks/usePengajuanDanaExecuteNotify";
import BranchPaymentFields, { type BranchPaymentValue, cashSourceLabel } from "@/components/cashflow/BranchPaymentFields";
import CategorySelect from "@/components/cashflow/CategorySelect";
import { canEditNoteKembalian } from "@/lib/fundConfig";
import PosPengeluaranSelect, { EMPTY_POS, type PosValue } from "@/components/cashflow/PosPengeluaranSelect"; // ⬅️ BARU
import { KELOMPOK_NON_BIAYA, isKelompok, isKelompokPengajuan, isPosOf, posLabel } from "@/lib/posPengeluaran"; // ⬅️ BARU
import {
  FileText, Wallet, CheckCircle2, Landmark, Pin,
  Plus, X, CheckCheck, RotateCcw, Banknote,
  ClipboardList, Clock, CircleDollarSign, Camera, Image as ImageIcon, Pencil,
  Search, ChevronLeft, ChevronRight, Bell, BellRing, Ban, MapPin, Shield,
  StickyNote,
} from "lucide-react";

interface FundRequest {
  id: string;
  requester_id: string;
  requester_name: string;
  purpose: string;
  amount: number;
  payment_method: "CASH" | "SALDO";
  branch: "UTAMA" | "JOGJA";
  cash_location?: "UTAMA" | "JOGJA" | null; // ← akun kas fisik (120/121); NULL = Saldo (110)
  divisi: string | null; // ← divisi LAMA (sebelum Kelompok/Pos) — cuma ditampilkan sbg fallback
  kelompok_pengeluaran: string | null; // ⬅️ BARU: OPERASIONAL / PERBELANJAAN / NON_BIAYA
  pos_pengeluaran: string | null;      // ⬅️ BARU: divisi / jenis belanja
  is_approved: boolean;
  approved_by_id: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  is_executed: boolean;
  executed_by_id: string | null;
  executed_by_name: string | null;
  executed_at: string | null;
  is_rejected: boolean;
  rejected_by_id: string | null;
  rejected_by_name: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  is_cancelled: boolean;
  cancelled_by_id: string | null;
  cancelled_by_name: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  realisasi_cashflow_id: string | null;
  realisasi_nominal: number | null;
  realisasi_by_id: string | null;
  realisasi_by_name: string | null;
  realisasi_at: string | null;
  // ⬅️ BARU: note kembalian — hanya diisi oleh user whitelist
  note_kembalian: string | null;
  note_kembalian_by: string | null;
  note_kembalian_at: string | null;
  // ⬅️ BARU: foto bukti reimburse yang diisi dari Solit Chat (Mira). path-nya
  // disimpan di kolom bukti_foto_path, URL signed-nya diisi server-side jadi
  // bukti_url (expired 1 jam). Dua-duanya optional — nullable kalau pengajuan
  // ini tidak menyertakan foto bukti.
  bukti_foto_path: string | null;
  bukti_url: string | null;
}

interface Meta {
  approverIds: string[];
  executorIds: string[];
}

type StatusFilter =
  | "all"
  | "approved"
  | "not_approved"
  | "rejected"
  | "executed"
  | "not_executed"
  | "realized"
  | "not_realized"
  | "cancelled";

const CREATE_ROLES = [
  "ADMIN", "PROGRAMMER", "ASISTEN_CEO", "PURCHASING",
  "KEPALA_SALES", "KEPALA_ZENITH", "KEPALA_MARKETING", "KEPALA_TEKNISI",
  "KEPALA_ONPOINT", "KEPALA_PENYEDIA_BARANG", "KEPALA_SOTECH", "KEPALA_PENGELOLA_BARANG",
  "KEPALA_CC", "KEPALA_ADMIN_BARANG",
];



// ── Pagination: jumlah baris per halaman tabel Pengajuan Dana ─────────────────
const ITEMS_PER_PAGE = 10;

// ⬅️ BARU: token fokus aksesibel — pakai warna indigo yang memang sudah jadi warna
// utama halaman ini (tombol, focus ring input, dst), bukan warna baru. Dipakai di
// tombol-tombol yang sebelumnya belum punya state fokus yang kelihatan.
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus-visible:ring-offset-2 focus-visible:ring-offset-white";

// ⬅️ BARU: avatar inisial dipakai di baris tabel & kartu mobile — sebelumnya logic
// warna+inisial ini disalin dua kali persis sama, sekarang satu fungsi & satu komponen
// saja. Warnanya SAMA PERSIS seperti sebelumnya, cuma tidak lagi diduplikasi.
const AVATAR_GRADIENTS = [
  "from-indigo-500 to-purple-600",
  "from-rose-500 to-amber-500",
  "from-blue-500 to-teal-500",
  "from-violet-500 to-indigo-600",
];
function avatarGradient(id: string | null | undefined): string {
  if (!id) return AVATAR_GRADIENTS[0];
  const sum = Math.abs(id.split("").reduce((acc, c) => acc + c.charCodeAt(0), 0));
  return AVATAR_GRADIENTS[sum % AVATAR_GRADIENTS.length];
}
function avatarInitials(name: string | null | undefined): string {
  if (!name) return "?";
  return name.split(" ").slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase() || "?";
}
function RequesterAvatar({ id, name, size = "w-8 h-8" }: { id: string; name: string; size?: string }) {
  return (
    <div className={`${size} rounded-2xl bg-gradient-to-br ${avatarGradient(id)} text-white font-bold flex items-center justify-center text-[11px] flex-shrink-0`}>
      {avatarInitials(name)}
    </div>
  );
}

function formatRupiah(n: number | null | undefined): string {
  const val = typeof n === "number" && Number.isFinite(n) ? n : 0;
  return "Rp " + val.toLocaleString("id-ID");
}

function fmtShort(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `Rp ${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `Rp ${(abs / 1_000_000).toFixed(1)}Jt`;
  if (abs >= 1_000) return `Rp ${(abs / 1_000).toFixed(0)}Rb`;
  return `Rp ${abs}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

// ⬅️ BARU: format jam saja (HH.MM) — dipakai di kolom Tanggal supaya kelihatan
// jam input-nya, tanpa mengubah formatDate yang sudah dipakai di tempat lain.
function formatTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit", minute: "2-digit",
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

/* ════════════════════════════════════════════════════════════════════════════
 *  STATUS BADGE
 * ════════════════════════════════════════════════════════════════════════════ */
function StatusPill({ approved, executed, rejected, cancelled }: { approved: boolean; executed: boolean; rejected: boolean; cancelled?: boolean }) {
  if (cancelled) {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
        <Ban className="w-3 h-3" />
        <span className="line-through decoration-slate-400/60 decoration-[1.5px]">Dibatalkan</span>
      </span>
    );
  }
  if (executed) {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-600 border border-emerald-200/80">
        <CheckCircle2 className="w-3 h-3" />
        Selesai
      </span>
    );
  }
  if (approved) {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-600 border border-blue-200/80">
        <CheckCheck className="w-3 h-3" />
        Disetujui
      </span>
    );
  }
  if (rejected) {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-600 border border-rose-200/80">
        <X className="w-3 h-3" />
        Ditolak
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-600 border border-amber-200/80">
      <Clock className="w-3 h-3 animate-pulse" />
      Menunggu
    </span>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  PAYMENT METHOD BADGE
 * ════════════════════════════════════════════════════════════════════════════ */
function PaymentMethodBadge({ method, cashLocation }: { method: "CASH" | "SALDO"; cashLocation?: "UTAMA" | "JOGJA" | null }) {
  if (method === "SALDO") {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-600 border border-indigo-200/80">
        <Landmark className="w-3 h-3" />
        Saldo
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-teal-50 text-teal-600 border border-teal-200/80">
      <Banknote className="w-3 h-3" />
      {cashSourceLabel(method, cashLocation ?? null)}
    </span>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  LOKASI (BRANCH) — label + badge. Disimpan di DB sbg UTAMA/JOGJA,
 *  ditampilkan ke user sbg Depok/Jogja. Mau jadi "Utama"? ganti di sini SAJA.
 * ════════════════════════════════════════════════════════════════════════════ */
const BRANCH_LABEL: Record<"UTAMA" | "JOGJA", string> = {
  UTAMA: "Cabang Utama",
  JOGJA: "Cabang Jogja",
};

function LocationBadge({ branch }: { branch: "UTAMA" | "JOGJA" }) {
  const isJogja = branch === "JOGJA";
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border ${isJogja
      ? "bg-orange-50 text-orange-600 border-orange-200/80"
      : "bg-sky-50 text-sky-600 border-sky-200/80"}`}>
      <MapPin className="w-3 h-3" />
      {BRANCH_LABEL[branch]}
    </span>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  KELOMPOK + POS pengeluaran (menggantikan dropdown Divisi).
 *  Dropdown-nya pakai komponen bersama PosPengeluaranSelect.
 * ════════════════════════════════════════════════════════════════════════════ */
function posValueOf(fr: Pick<FundRequest, "kelompok_pengeluaran" | "pos_pengeluaran">): PosValue {
  const k = fr.kelompok_pengeluaran;
  if (k === KELOMPOK_NON_BIAYA) return { kelompok: KELOMPOK_NON_BIAYA, pos: null };
  if (isKelompok(k) && isPosOf(k, fr.pos_pengeluaran)) return { kelompok: k, pos: fr.pos_pengeluaran };
  return EMPTY_POS;
}

/** Teks tampil: "Operasional · Marketing"; data lama → "Divisi: …"; kosong → null. */
function posText(fr: Pick<FundRequest, "kelompok_pengeluaran" | "pos_pengeluaran" | "divisi">): string | null {
  return posLabel(fr.kelompok_pengeluaran, fr.pos_pengeluaran) ?? (fr.divisi ? `Divisi: ${fr.divisi}` : null);
}

/* ════════════════════════════════════════════════════════════════════════════
 *  SUMMARY CARD (matches dashboard card style)
 * ════════════════════════════════════════════════════════════════════════════ */
function SummaryCard({
  icon,
  label,
  value,
  color,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  color: "slate" | "indigo" | "emerald" | "blue" | "teal";
  sub?: string;
}) {
  // ⬅️ BARU: badge ikon sekarang gradient solid (warna yang SAMA per kartu, cuma
  // lebih pekat) supaya kartu kaca ini terasa lebih "hidup" di atas hero gelap.
  const iconBg = {
    slate: "bg-gradient-to-br from-slate-400 to-slate-600 text-white shadow-slate-500/30",
    indigo: "bg-gradient-to-br from-indigo-400 to-indigo-600 text-white shadow-indigo-500/30",
    emerald: "bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-emerald-500/30",
    blue: "bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-blue-500/30",
    teal: "bg-gradient-to-br from-teal-400 to-teal-600 text-white shadow-teal-500/30",
  };
  const valueColor = {
    slate: "text-slate-900",
    indigo: "text-indigo-700",
    emerald: "text-emerald-700",
    blue: "text-blue-700",
    teal: "text-teal-700",
  };
  return (
    <div className="group bg-white/90 backdrop-blur-md rounded-2xl p-4 sm:p-5 shadow-sm border border-white/70 transition-all hover:-translate-y-1 hover:shadow-lg flex flex-col justify-between h-full">
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider leading-tight">{label}</span>
        <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 shadow-md ${iconBg[color]}`}>
          {icon}
        </div>
      </div>
      <div>
        <p className={`text-xl sm:text-2xl font-extrabold tabular-nums ${valueColor[color]}`}>{value}</p>
        {sub && <p className="text-[10px] text-slate-400 font-semibold mt-1">{sub}</p>}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  FORM MODAL
 * ════════════════════════════════════════════════════════════════════════════ */
function FormModal({
  open, onClose, onSubmit, submitting,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (purpose: string, amount: number, paymentMethod: "CASH" | "SALDO", branch: "UTAMA" | "JOGJA", cashLocation: "UTAMA" | "JOGJA" | null, pos: PosValue) => Promise<void>;
  submitting: boolean;
}) {
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");
  // ⬅️ BARU: Cabang + Metode (Cash Utama/Jogja / Saldo) — semua null dulu, user WAJIB pilih.
  const [bpf, setBpf] = useState<BranchPaymentValue>({ branch: null, paymentMethod: null, cashLocation: null });
  // ⬅️ BARU: Kelompok + Pos — kosong dulu, user WAJIB pilih sendiri (tanpa default).
  const [posVal, setPosVal] = useState<PosValue>(EMPTY_POS);
  const backdropRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      setPurpose("");
      setAmount("");
      setBpf({ branch: null, paymentMethod: null, cashLocation: null });
      setPosVal(EMPTY_POS);
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  const handleAmountChange = (val: string) => {
    const digits = val.replace(/\D/g, "");
    if (!digits) { setAmount(""); return; }
    setAmount(parseInt(digits, 10).toLocaleString("id-ID"));
  };

  const handleSubmit = async () => {
    if (!purpose.trim()) { toast.error("Kebutuhan wajib diisi"); return; }
    const num = parseInt(amount.replace(/\D/g, ""), 10);
    if (!num || num <= 0) { toast.error("Nominal harus lebih dari 0"); return; }
    // ⬅️ BARU: Cabang & Metode wajib dipilih dulu.
    if (!bpf.branch) { toast.error("Pilih Cabang dulu"); return; }
    if (!posVal.kelompok || (posVal.kelompok !== KELOMPOK_NON_BIAYA && !posVal.pos)) { toast.error("Pilih Kelompok & Pos pengeluaran dulu"); return; }
    if (!bpf.paymentMethod) { toast.error("Pilih Metode Pembayaran dulu"); return; }
    await onSubmit(purpose.trim(), num, bpf.paymentMethod, bpf.branch, bpf.cashLocation, posVal);
  };

  if (!open) return null;

  return (
    <div
      ref={backdropRef}
      onClick={(e) => e.target === backdropRef.current && onClose()}
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      style={{ animation: "pdBackdropIn 0.2s ease-out both" }}
    >
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" />

      <div
        className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl shadow-black/10 overflow-hidden border border-slate-100"
        style={{ animation: "pdModalIn 0.3s cubic-bezier(0.16,1,0.3,1) both" }}
      >
        {/* Header */}
        <div className="relative overflow-hidden bg-gradient-to-r from-blue-100/90 via-indigo-100/80 to-purple-100/90 px-6 py-5 border-b border-indigo-100/60">
          <div className="absolute inset-0 pointer-events-none opacity-30 overflow-hidden">
            <svg className="absolute -right-6 -bottom-8 w-48 h-32" viewBox="0 0 200 130" fill="none">
              <circle cx="140" cy="80" r="80" fill="url(#mGrad1)" />
              <defs>
                <linearGradient id="mGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#818cf8" />
                  <stop offset="100%" stopColor="#c084fc" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-white/80 flex items-center justify-center shadow-sm">
                <CircleDollarSign className="w-5 h-5 text-indigo-600" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 tracking-tight">Ajukan Dana Baru</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">Isi formulir pengajuan dana operasional</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className={`w-9 h-9 rounded-full bg-white/60 hover:bg-white flex items-center justify-center text-slate-500 hover:text-slate-800 transition-all shadow-sm border border-white/50 ${FOCUS_RING}`}
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">
              Kebutuhan Untuk Apa <span className="text-red-500">*</span>
            </label>
            <textarea
              ref={inputRef}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              rows={3}
              placeholder="Contoh: Pembelian alat cleaning untuk divisi Teknisi"
              className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/15 focus:bg-white transition-all resize-none placeholder:text-slate-400"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">
              Nominal <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">Rp</span>
              <input
                type="text"
                inputMode="numeric"
                value={amount}
                onChange={(e) => handleAmountChange(e.target.value)}
                placeholder="0"
                className="w-full pl-12 pr-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/15 focus:bg-white transition-all placeholder:text-slate-400 tabular-nums font-bold"
              />
            </div>
          </div>
          <BranchPaymentFields
            value={bpf}
            onChange={setBpf}
            required
            idPrefix="ajukan"
            afterBranch={<PosPengeluaranSelect value={posVal} onChange={setPosVal} required allowNonBiaya idPrefix="ajukan" />}
          />
        </div>

        {/* Footer */}
        <div className="px-6 pb-6 flex items-center gap-3 justify-end">
          <button
            onClick={onClose}
            disabled={submitting}
            className={`px-5 py-2.5 text-sm font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-full transition disabled:opacity-50 ${FOCUS_RING}`}
          >
            Batal
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className={`px-6 py-2.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 rounded-full shadow-md shadow-indigo-500/20 hover:shadow-indigo-500/30 hover:-translate-y-0.5 active:translate-y-0 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${FOCUS_RING}`}
          >
            {submitting ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Mengirim...
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <Plus className="w-4 h-4" />
                Kirim Pengajuan
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Kompresi foto sebelum upload (sama seperti di halaman Cashflow) ──────────
async function compressImageFile(file: File, maxDimension = 1600, quality = 0.75): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    let { width, height } = bitmap;
    if (width > maxDimension || height > maxDimension) {
      const scale = maxDimension / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );
    if (!blob) return file;
    const newName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], newName || "photo.jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

/* ════════════════════════════════════════════════════════════════════════════
 *  PHOTO PICKER (sama seperti di halaman Cashflow)
 * ════════════════════════════════════════════════════════════════════════════ */
function PhotoPicker({ value, onChange }: { value: File | null; onChange: (f: File | null) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const handleFile = (f: File | null) => { onChange(f); setPreview(f ? URL.createObjectURL(f) : null); };
  const remove = () => {
    handleFile(null);
    if (fileRef.current) fileRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
  };

  return (
    <div>
      <label className="block text-xs font-bold text-slate-700 mb-2">Foto Bukti <span className="text-slate-400 font-normal">(opsional)</span></label>
      {preview ? (
        <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
          <img src={preview} alt="Preview" className="w-full max-h-48 object-cover" />
          <button type="button" onClick={remove} className={`absolute top-2 right-2 w-7 h-7 rounded-full bg-red-500 text-white flex items-center justify-center shadow-md hover:bg-red-600 transition ${FOCUS_RING}`}><X className="w-3.5 h-3.5" /></button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {[{ ref: cameraRef, icon: <Camera size={20} />, label: "Kamera" }, { ref: fileRef, icon: <ImageIcon size={20} />, label: "Galeri" }].map(({ ref, icon, label }) => (
            <button key={label} type="button" onClick={() => (ref as React.RefObject<HTMLInputElement>).current?.click()} className={`flex flex-col items-center justify-center gap-1.5 h-16 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-600 transition ${FOCUS_RING}`}>
              {icon}
              <span className="text-[11px] font-semibold">{label}</span>
            </button>
          ))}
        </div>
      )}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(ev) => handleFile(ev.target.files?.[0] ?? null)} />
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(ev) => handleFile(ev.target.files?.[0] ?? null)} />
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  EDIT METODE MODAL — hanya untuk ganti Cash/Saldo pada pengajuan yang sudah
 *  ada. Kebutuhan & Nominal SENGAJA tidak ditampilkan di sini supaya tidak
 *  bisa diedit.
 * ════════════════════════════════════════════════════════════════════════════ */
function EditMetodeModal({
  fundRequest, onClose, onSaved,
}: {
  fundRequest: FundRequest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [bpf, setBpf] = useState<BranchPaymentValue>({
    branch: fundRequest.branch === "JOGJA" ? "JOGJA" : "UTAMA",
    paymentMethod: fundRequest.payment_method,
    cashLocation: fundRequest.payment_method === "SALDO" ? null : (fundRequest.cash_location ?? "UTAMA"),
  });
  const [posVal, setPosVal] = useState<PosValue>(() => posValueOf(fundRequest)); // ⬅️ BARU
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/pengajuan-dana/${fundRequest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_payment_method", payment_method: bpf.paymentMethod, cash_location: bpf.cashLocation, branch: bpf.branch, kelompok_pengeluaran: posVal.kelompok ?? undefined, pos_pengeluaran: posVal.pos ?? undefined }),
      });
      const json = await res.json();
      if (!json.success) { toast.error(json.message || "Gagal mengubah metode pembayaran"); return; }
      toast.success("Metode pembayaran berhasil diperbarui");
      onSaved();
      onClose();
    } catch { toast.error("Terjadi kesalahan koneksi"); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-sm rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
        <div className="h-1 bg-gradient-to-r from-indigo-400 to-purple-500" />
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Wallet size={16} /></div>
            <div>
              <p className="text-sm font-bold text-slate-900">Ubah Metode Pembayaran</p>
              <p className="text-[11px] text-slate-400 line-clamp-1 max-w-[220px]">{fundRequest.purpose}</p>
            </div>
          </div>
          <button onClick={onClose} className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-2">
          <BranchPaymentFields
            value={bpf}
            onChange={setBpf}
            required
            idPrefix="editmetode"
            afterBranch={<PosPengeluaranSelect value={posVal} onChange={setPosVal} allowNonBiaya idPrefix="editmetode" />}
          />
          <p className="text-[10px] text-slate-400 pt-1">Kebutuhan & nominal tidak bisa diubah dari sini.</p>
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex gap-3 bg-slate-50/60">
          <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-slate-200 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 transition disabled:opacity-50 ${FOCUS_RING}`}>Batal</button>
          <button onClick={submit} disabled={saving} className={`flex-1 h-10 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 transition disabled:opacity-60 ${FOCUS_RING}`}>{saving ? "Menyimpan..." : "Simpan"}</button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  REJECT MODAL — tolak pengajuan yang belum disetujui, alasan opsional
 * ════════════════════════════════════════════════════════════════════════════ */
function RejectModal({
  fundRequest, onClose, onSaved,
}: {
  fundRequest: FundRequest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/pengajuan-dana/${fundRequest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject", reason: reason.trim() || undefined }),
      });
      const json = await res.json();
      if (!json.success) { toast.error(json.message || "Gagal menolak pengajuan"); return; }
      // Stop alarm SEKETIKA begitu ditolak — tanpa nunggu poll 15 detik.
      notifyPengajuanDanaResolved(fundRequest.id);
      toast.success("Pengajuan berhasil ditolak");
      onSaved();
      onClose();
    } catch { toast.error("Terjadi kesalahan koneksi"); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-sm rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
        <div className="h-1 bg-gradient-to-r from-rose-400 to-red-500" />
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center"><Ban size={16} /></div>
            <div>
              <p className="text-sm font-bold text-slate-900">Tolak Pengajuan Dana</p>
              <p className="text-[11px] text-slate-400 line-clamp-1 max-w-[220px]">{fundRequest.purpose}</p>
            </div>
          </div>
          <button onClick={onClose} className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-2">
          <label className="block text-xs font-bold text-slate-700 mb-1">Alasan Penolakan <span className="text-slate-400 font-normal">(opsional)</span></label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="Contoh: Belum mendesak, ajukan lagi bulan depan"
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-400/15 focus:bg-white transition-all resize-none placeholder:text-slate-400"
          />
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex gap-3 bg-slate-50/60">
          <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-slate-200 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 transition disabled:opacity-50 ${FOCUS_RING}`}>Batal</button>
          <button onClick={submit} disabled={saving} className={`flex-1 h-10 bg-rose-600 text-white rounded-xl text-sm font-medium hover:bg-rose-700 transition disabled:opacity-60 ${FOCUS_RING}`}>{saving ? "Menyimpan..." : "Tolak Pengajuan"}</button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  CANCEL MODAL — batalkan pengajuan yang SUDAH dieksekusi tapi BELUM
 *  direalisasi. Status jadi final "Dibatalkan", jalur realisasi tertutup.
 *  Alasan opsional (jejak audit). Boleh: eksekutor baris itu sendiri / ADMIN.
 * ════════════════════════════════════════════════════════════════════════════ */
function CancelModal({
  fundRequest, onClose, onSaved,
}: {
  fundRequest: FundRequest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/pengajuan-dana/${fundRequest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", reason: reason.trim() || undefined }),
      });
      const json = await res.json();
      if (!json.success) { toast.error(json.message || "Gagal membatalkan pengajuan"); return; }
      toast.success("Pengajuan berhasil dibatalkan");
      onSaved();
      onClose();
    } catch { toast.error("Terjadi kesalahan koneksi"); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-sm rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
        <div className="h-1 bg-gradient-to-r from-slate-400 to-rose-500" />
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center"><Ban size={16} /></div>
            <div>
              <p className="text-sm font-bold text-slate-900">Batalkan Pengajuan Dana</p>
              <p className="text-[11px] text-slate-400 line-clamp-1 max-w-[220px]">{fundRequest.purpose}</p>
            </div>
          </div>
          <button onClick={onClose} className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-2">
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-700 font-medium">
            Pengajuan ini sudah dieksekusi. Dengan membatalkan, pengajuan tidak diteruskan ke realisasi (tidak masuk Cashflow).
          </div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Alasan Pembatalan <span className="text-slate-400 font-normal">(opsional)</span></label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="Contoh: Barang batal dibeli, dana dikembalikan"
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-400/15 focus:bg-white transition-all resize-none placeholder:text-slate-400"
          />
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex gap-3 bg-slate-50/60">
          <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-slate-200 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 transition disabled:opacity-50 ${FOCUS_RING}`}>Kembali</button>
          <button onClick={submit} disabled={saving} className={`flex-1 h-10 bg-rose-600 text-white rounded-xl text-sm font-medium hover:bg-rose-700 transition disabled:opacity-60 ${FOCUS_RING}`}>{saving ? "Memproses..." : "Batalkan Pengajuan"}</button>
        </div>
      </div>
    </div>
  );
}


/* ════════════════════════════════════════════════════════════════════════════
 *  REALISASI MODAL — isi realisasi setelah pengajuan dieksekusi, otomatis
 *  sinkron ke Cashflow (Uang Keluar) lewat /api/pengajuan-dana/[id]/realisasi
 * ════════════════════════════════════════════════════════════════════════════ */
function RealisasiModal({
  fundRequest, onClose, onSaved, customCategories, // ⬅️ BARU: terima daftar kategori custom dari parent
}: {
  fundRequest: FundRequest;
  onClose: () => void;
  onSaved: () => void;
  customCategories: CustomCashflowCategory[]; // ⬅️ BARU
}) {
  const isEdit = !!fundRequest.realisasi_cashflow_id;
  type RealisasiItem = { category: string; nominal: string; target_user_id: string };
  const [items, setItems] = useState<RealisasiItem[]>([
    { category: "", nominal: fundRequest.realisasi_nominal ? String(fundRequest.realisasi_nominal) : "", target_user_id: "" }, // ⬅️ kategori KOSONG (poin 5)
  ]);
  const addItem = () => setItems((prev) => [...prev, { category: "", nominal: "", target_user_id: "" }]);
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));
  const updateItem = (idx: number, patch: Partial<RealisasiItem>) =>
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  // ⬅️ BARU: daftar karyawan utk "Untuk Karyawan" per baris Kasbon/Cicilan
  const [targetUsers, setTargetUsers] = useState<{ id: string; name: string; role: string }[]>([]);
  useEffect(() => {
    fetch("/api/cashflow/users").then((r) => r.json()).then((d) => { if (d.success) setTargetUsers(d.data || []); }).catch(() => { });
  }, []);
  const [keterangan, setKeterangan] = useState(fundRequest.purpose);
  const [tanggal, setTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [bpf, setBpf] = useState<BranchPaymentValue>({
    branch: fundRequest.branch === "JOGJA" ? "JOGJA" : "UTAMA",
    paymentMethod: fundRequest.payment_method,
    cashLocation: fundRequest.payment_method === "SALDO" ? null : (fundRequest.cash_location ?? "UTAMA"),
  });
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<"idle" | "uploading" | "done">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const submit = async () => {
    if (items.some((it) => !it.category)) { // ⬅️ validasi kategori (poin 5)
      setError("Pilih kategori dulu untuk setiap baris");
      return;
    }
    if (items.some((it) => !it.nominal || !Number.isFinite(Number(it.nominal)) || Number(it.nominal) <= 0)) {
      setError("Nominal setiap kategori harus lebih dari 0");
      return;
    }
    if (items.some((it) => isKasbonCicilanCategory(it.category) && !it.target_user_id)) {
      setError("Pilih karyawan dulu untuk baris Kasbon/Cicilan");
      return;
    }
    setSaving(true); setError("");
    try {
      let photoUrl: string | null = null;
      if (photoFile) {
        setUploadProgress("uploading");
        const compressed = await compressImageFile(photoFile);
        const fd = new FormData();
        fd.append("file", compressed);
        const upRes = await fetch("/api/cashflow/upload", { method: "POST", body: fd });
        const upJson = await upRes.json();
        if (!upJson.success) { setError(upJson.message || "Gagal upload foto"); setSaving(false); setUploadProgress("idle"); return; }
        photoUrl = upJson.url;
        setUploadProgress("done");
      }
      // ⬅️ BARU: kirim semua baris Kategori+Nominal sekaligus sebagai items[] —
      // backend (realisasi/route.ts) insert satu baris cashflow_entries per item,
      // realisasi_cashflow_id tetap nunjuk ke entry PERTAMA.
      const res = await fetch(`/api/pengajuan-dana/${fundRequest.id}/realisasi`, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((it) => ({
            category: it.category,
            nominal: Number(it.nominal),
            target_user_id: isKasbonCicilanCategory(it.category) ? it.target_user_id : null, // ⬅️ BARU
          })),
          keterangan: keterangan.trim() || fundRequest.purpose,
          tanggal,
          payment_method: bpf.paymentMethod,
          cash_location: bpf.cashLocation,
          branch: bpf.branch, // ← cabang realisasi
          ...(photoUrl ? { photo_url: photoUrl } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) { setError(json.message || "Gagal menyimpan realisasi"); return; }
      toast.success(isEdit ? "Realisasi berhasil diperbarui" : "Realisasi tersimpan & tersinkron ke Cashflow");
      onSaved();
      onClose();
    } catch { setError("Terjadi kesalahan koneksi"); }
    finally { setSaving(false); setUploadProgress("idle"); }
  };

  const inputCls = "w-full h-10 border border-slate-200 rounded-xl px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-400/30 focus:border-teal-400 transition";
  const savingLabel = uploadProgress === "uploading" ? "Mengupload foto..." : saving ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Simpan Realisasi";

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
        <div className="h-1 bg-gradient-to-r from-teal-400 to-emerald-500" />
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center"><Banknote size={16} /></div>
            <div>
              <p className="text-sm font-bold text-slate-900">{isEdit ? "Edit Realisasi Pengajuan Dana" : "Realisasi Pengajuan Dana"}</p>
              <p className="text-[11px] text-slate-400 line-clamp-1 max-w-[220px]">{fundRequest.purpose}</p>
            </div>
          </div>
          <button onClick={onClose} className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
          <BranchPaymentFields value={bpf} onChange={setBpf} required idPrefix="real" />
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700">Kategori &amp; Nominal</label>
              <button type="button" onClick={addItem} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold text-teal-600 bg-teal-50 border border-teal-200 hover:bg-teal-100 active:scale-95 transition ${FOCUS_RING}`}>
                <Plus className="w-3.5 h-3.5" /> Tambah Kategori
              </button>
            </div>
            <div className="space-y-2">
              {items.map((it, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 shrink-0 flex items-center justify-center rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-400">{idx + 1}</span>
                    <CategorySelect
                      direction="OUT"
                      value={it.category}
                      onChange={(cat) => updateItem(idx, { category: cat })}
                      customCategories={customCategories}
                      required
                      className={`${inputCls} bg-white flex-1 min-w-0`}
                    />
                    <input type="number" min={0} value={it.nominal} onChange={(e) => updateItem(idx, { nominal: e.target.value })} placeholder="0" className={`${inputCls} bg-white w-28 sm:w-32 shrink-0 font-mono text-right`} autoFocus={idx === 0} />
                    <button type="button" onClick={() => removeItem(idx)} disabled={items.length === 1} className={`shrink-0 w-8 h-8 rounded-xl text-slate-300 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition disabled:opacity-0 disabled:pointer-events-none ${FOCUS_RING}`}>
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {/* ⬅️ BARU: pilih karyawan utk baris Kasbon/Cicilan */}
                  {isKasbonCicilanCategory(it.category) && (
                    <div className="flex items-center gap-2 pl-7">
                      <span className="text-[10px] font-bold text-teal-600 shrink-0">Untuk:</span>
                      <select value={it.target_user_id} onChange={(e) => updateItem(idx, { target_user_id: e.target.value })} className={`${inputCls} bg-white flex-1 min-w-0`}>
                        <option value="">— Pilih karyawan —</option>
                        {targetUsers.map((u) => (
                          <option key={u.id} value={u.id}>{u.name}{u.role ? ` — ${u.role.replace(/_/g, " ")}` : ""}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {items.some((it) => it.nominal && Number(it.nominal) > 0) && (
              <div className="flex items-center justify-between pt-2.5 border-t border-slate-200">
                <span className="text-[11px] font-semibold text-slate-500">Total{items.length > 1 ? ` (${items.length} kategori)` : ""}</span>
                <span className="text-sm font-black text-teal-600 font-mono tabular-nums">{formatRupiah(items.reduce((s, it) => s + (Number(it.nominal) || 0), 0))}</span>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">Tanggal</label>
            <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">Keterangan</label>
            <textarea value={keterangan} onChange={(e) => setKeterangan(e.target.value)} rows={2} className={`${inputCls.replace("h-10", "")} py-2 resize-none`} />
            <p className="text-[10px] text-slate-400 mt-1">Otomatis terisi dari Kebutuhan — boleh diubah.</p>
          </div>
          <PhotoPicker value={photoFile} onChange={setPhotoFile} />
          {error && <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">{error}</div>}
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex gap-3 bg-slate-50/60">
          <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-slate-200 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 transition disabled:opacity-50 ${FOCUS_RING}`}>Batal</button>
          <button onClick={submit} disabled={saving} className={`flex-1 h-10 bg-teal-600 text-white rounded-xl text-sm font-medium hover:bg-teal-700 transition disabled:opacity-60 ${FOCUS_RING}`}>{savingLabel}</button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  DETAIL MODAL — tampilkan Kebutuhan (keterangan) secara lengkap & jelas,
 *  plus info tanggal+jam disetujui / dieksekusi / direalisasi
 * ════════════════════════════════════════════════════════════════════════════ */
function DetailModal({
  fundRequest, onClose, canEditMetode, onEditMetode, onViewBukti,
}: {
  fundRequest: FundRequest;
  onClose: () => void;
  canEditMetode?: boolean;
  onEditMetode?: () => void;
  // ⬅️ BARU: callback buka lightbox foto bukti dari dalam modal detail
  onViewBukti?: (url: string) => void;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
        <div className="h-1 bg-gradient-to-r from-indigo-400 to-purple-500" />
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <RequesterAvatar id={fundRequest.requester_id} name={fundRequest.requester_name} size="w-10 h-10" />
            <div>
              <p className="text-sm font-bold text-slate-900">Detail Pengajuan Dana</p>
              <p className="text-[11px] text-slate-400">{fundRequest.requester_name}</p>
            </div>
          </div>
          <button onClick={onClose} className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Kebutuhan</p>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{fundRequest.purpose}</p>
          </div>
          {/* ⬅️ BARU: Foto Bukti (dari Mira di chat app) — tampil versi lebih besar */}
          {fundRequest.bukti_url && (
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Foto Bukti</p>
              <button
                type="button"
                onClick={() => onViewBukti?.(fundRequest.bukti_url!)}
                title="Klik untuk lihat versi full"
                className={`block w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 hover:border-indigo-300 hover:shadow-md transition-all ${FOCUS_RING}`}
              >
                <img
                  src={fundRequest.bukti_url}
                  alt="Foto bukti pengajuan"
                  className="w-full max-h-72 object-contain bg-slate-100"
                  loading="lazy"
                />
              </button>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Nominal</p>
              <p className="text-sm font-extrabold text-slate-900">{formatRupiah(fundRequest.amount)}</p>
            </div>
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Metode</p>
              <div className="flex items-center gap-1.5">
                <PaymentMethodBadge method={fundRequest.payment_method} />
                {canEditMetode && (
                  <button
                    type="button"
                    onClick={onEditMetode}
                    title="Ubah metode pembayaran"
                    className={`w-6 h-6 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-500 hover:text-indigo-600 flex items-center justify-center transition flex-shrink-0 ${FOCUS_RING}`}
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Diajukan</p>
              <p className="text-sm text-slate-700">{formatDateTime(fundRequest.created_at)}</p>
            </div>
          </div>
          {fundRequest.payment_method === "CASH" && (
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Cabang</p>
              <LocationBadge branch={fundRequest.branch} />
            </div>
          )}
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Kelompok / Pos</p>
            <p className="text-sm font-semibold text-slate-700">{posText(fundRequest) ?? "—"}</p>
          </div>
          <div className="border-t border-slate-100 pt-3 space-y-2.5">
            {fundRequest.is_rejected && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500 flex-shrink-0">Ditolak oleh</span>
                <span className="text-xs font-semibold text-rose-600 text-right">
                  {fundRequest.rejected_by_name} · {formatDateTime(fundRequest.rejected_at)}
                  {fundRequest.rejection_reason ? ` — "${fundRequest.rejection_reason}"` : ""}
                </span>
              </div>
            )}
            {fundRequest.is_cancelled && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500 flex-shrink-0">Dibatalkan oleh</span>
                <span className="text-xs font-semibold text-slate-500 text-right">
                  {fundRequest.cancelled_by_name} · {formatDateTime(fundRequest.cancelled_at)}
                  {fundRequest.cancellation_reason ? ` — "${fundRequest.cancellation_reason}"` : ""}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 flex-shrink-0">Disetujui oleh</span>
              <span className="text-xs font-semibold text-slate-700 text-right">
                {fundRequest.approved_by_name ? `${fundRequest.approved_by_name} · ${formatDateTime(fundRequest.approved_at)}` : "Belum disetujui"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 flex-shrink-0">Dieksekusi oleh</span>
              <span className="text-xs font-semibold text-slate-700 text-right">
                {fundRequest.executed_by_name ? `${fundRequest.executed_by_name} · ${formatDateTime(fundRequest.executed_at)}` : "Belum dieksekusi"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 flex-shrink-0">Direalisasi oleh</span>
              <span className="text-xs font-semibold text-slate-700 text-right">
                {fundRequest.realisasi_by_name ? `${fundRequest.realisasi_by_name} · ${formatDateTime(fundRequest.realisasi_at)}` : "Belum direalisasi"}
              </span>
            </div>
          </div>
          {/* ⬅️ BARU: Note Kembalian di detail modal */}
          {fundRequest.note_kembalian && (
            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center gap-2 mb-1.5">
                <StickyNote className="w-3.5 h-3.5 text-amber-600" />
                <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">Note Kembalian</p>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap bg-amber-50/60 border border-amber-200/60 rounded-xl px-3 py-2">{fundRequest.note_kembalian}</p>
              {(fundRequest.note_kembalian_by || fundRequest.note_kembalian_at) && (
                <p className="text-[10px] text-slate-400 mt-1.5">
                  {fundRequest.note_kembalian_by ? `Noted oleh ${fundRequest.note_kembalian_by}` : "Terakhir diubah"}
                  {fundRequest.note_kembalian_at ? ` · ${formatDateTime(fundRequest.note_kembalian_at)}` : ""}
                </p>
              )}
            </div>
          )}
        </div>
        <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/60">
          <button onClick={onClose} className={`w-full h-10 bg-slate-100 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-200 transition ${FOCUS_RING}`}>Tutup</button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  PAGINATION — kontrol halaman untuk tabel Pengajuan Dana (next/prev + nomor)
 * ════════════════════════════════════════════════════════════════════════════ */
function Pagination({
  currentPage, totalPages, onPageChange,
}: {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;

  const windowSize = 5;
  let start = Math.max(1, currentPage - Math.floor(windowSize / 2));
  let end = Math.min(totalPages, start + windowSize - 1);
  start = Math.max(1, end - windowSize + 1);
  const pages: number[] = [];
  for (let p = start; p <= end; p++) pages.push(p);

  const btnBase = `min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center ${FOCUS_RING}`;
  const btnIdle = "bg-slate-50 text-slate-500 hover:bg-slate-100";
  const btnActive = "bg-indigo-600 text-white shadow-sm shadow-indigo-500/20";
  const btnDisabled = "disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-4 mt-2 border-t border-slate-100">
      <button
        type="button"
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage === 1}
        title="Halaman sebelumnya"
        className={`${btnBase} ${btnIdle} ${btnDisabled}`}
      >
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>

      {start > 1 && (
        <>
          <button type="button" onClick={() => onPageChange(1)} className={`${btnBase} ${btnIdle}`}>1</button>
          {start > 2 && <span className="text-slate-300 text-xs px-1">…</span>}
        </>
      )}

      {pages.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onPageChange(p)}
          className={`${btnBase} ${p === currentPage ? btnActive : btnIdle}`}
        >
          {p}
        </button>
      ))}

      {end < totalPages && (
        <>
          {end < totalPages - 1 && <span className="text-slate-300 text-xs px-1">…</span>}
          <button type="button" onClick={() => onPageChange(totalPages)} className={`${btnBase} ${btnIdle}`}>{totalPages}</button>
        </>
      )}

      <button
        type="button"
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage === totalPages}
        title="Halaman berikutnya"
        className={`${btnBase} ${btnIdle} ${btnDisabled}`}
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  NOTIFICATION BELL — lonceng + daftar pengajuan yang masih menunggu ACC.
 *  Desktop: dropdown di bawah lonceng. HP: bottom sheet via portal, hanya
 *  muncul saat lonceng di-tap (tidak menutupi halaman terus-terusan).
 * ════════════════════════════════════════════════════════════════════════════ */
function NotificationBell({
  items, canAct, busyMap, onApprove, onReject, onOpenDetail, onViewAll,
}: {
  items: FundRequest[];
  canAct: boolean;
  busyMap: Record<string, boolean>;
  onApprove: (id: string) => void;
  onReject: (row: FundRequest) => void;
  onOpenDetail: (row: FundRequest) => void;
  onViewAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const count = items.length;

  // Tutup panel kalau klik/tap di luar (desktop & HP) atau tekan Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t) || sheetRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Tutup panel dulu sebelum buka modal lain (Tolak / Detail / Lihat semua)
  const closeThen = (fn: () => void) => { setOpen(false); fn(); };

  const panelBody = (
    <>
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <BellRing className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-extrabold text-slate-900">Menunggu Persetujuan</p>
            <p className="text-[11px] text-slate-400">
              {count > 0 ? `${count} pengajuan belum di-ACC` : "Semua pengajuan sudah diproses"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Tutup notifikasi"
          className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {count === 0 ? (
        <div className="py-10 text-center px-4">
          <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-emerald-50 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-emerald-500" />
          </div>
          <p className="text-sm font-bold text-slate-600">Tidak ada pengajuan yang menunggu</p>
        </div>
      ) : (
        <ul className="flex-1 overflow-y-auto overscroll-contain divide-y divide-slate-50">
          {items.map((r) => {
            const busy = busyMap[r.id] ?? false;
            return (
              <li key={r.id} className="px-4 py-3 hover:bg-slate-50/70 transition-colors">
                <div className="flex items-start gap-3">
                  <RequesterAvatar id={r.requester_id} name={r.requester_name} size="w-9 h-9" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-800 truncate">{r.requester_name}</p>
                      <span className="text-[10px] text-slate-400 whitespace-nowrap">{formatDateTime(r.created_at)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => closeThen(() => onOpenDetail(r))}
                      title="Lihat detail lengkap"
                      className="text-left w-full"
                    >
                      <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed mt-0.5">{r.purpose}</p>
                    </button>
                    <div className="flex items-center justify-between gap-2 mt-2">
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums">{formatRupiah(r.amount)}</span>
                      {canAct && (
                        <div className="flex gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onApprove(r.id)}
                            disabled={busy}
                            className={`h-8 px-3 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 text-[11px] font-bold hover:bg-emerald-100 active:scale-95 transition disabled:opacity-50 ${FOCUS_RING}`}
                          >
                            {busy ? "Memproses..." : "Setujui"}
                          </button>
                          <button
                            type="button"
                            onClick={() => closeThen(() => onReject(r))}
                            disabled={busy}
                            className={`h-8 px-3 rounded-full bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-bold hover:bg-rose-100 active:scale-95 transition disabled:opacity-50 ${FOCUS_RING}`}
                          >
                            Tolak
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {count > 0 && (
        <div className="px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-100 bg-slate-50/60">
          <button
            type="button"
            onClick={() => closeThen(onViewAll)}
            className={`w-full h-10 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition ${FOCUS_RING}`}
          >
            Lihat semua di tabel
          </button>
        </div>
      )}
    </>
  );

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifikasi pengajuan dana${count > 0 ? `, ${count} menunggu persetujuan` : ""}`}
        aria-expanded={open}
        className={`relative w-10 h-10 rounded-full flex items-center justify-center border transition-all ${FOCUS_RING} ${count > 0
          ? "bg-amber-50 border-amber-200 text-amber-600 hover:bg-amber-100"
          : "bg-white border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-600"
          }`}
      >
        {count > 0 ? <BellRing className="w-[18px] h-[18px] pd-bell-shake" /> : <Bell className="w-[18px] h-[18px]" />}
        {count > 0 && (
          <span className="absolute -top-1 -right-1 flex">
            <span className="absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-60 animate-ping" />
            <span className="relative min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center ring-2 ring-white tabular-nums">
              {count > 99 ? "99+" : count}
            </span>
          </span>
        )}
      </button>

      {/* Desktop: dropdown di bawah lonceng */}
      {open && (
        <div
          role="dialog"
          aria-label="Notifikasi pengajuan dana"
          className="hidden md:flex flex-col absolute right-0 top-full mt-2 w-[380px] max-h-[480px] bg-white rounded-2xl shadow-2xl shadow-slate-900/10 border border-slate-100 overflow-hidden"
          style={{ animation: "pdSlideUp 0.2s ease-out both" }}
        >
          {panelBody}
        </div>
      )}

      {/* HP: bottom sheet via portal supaya tidak ketimpa elemen lain */}
      {open && createPortal(
        <div className="md:hidden">
          <div
            className="fixed inset-0 z-[65] bg-slate-900/40 backdrop-blur-[2px]"
            style={{ animation: "pdBackdropIn 0.2s ease-out both" }}
          />
          <div
            ref={sheetRef}
            role="dialog"
            aria-label="Notifikasi pengajuan dana"
            className="fixed inset-x-0 bottom-0 z-[66] flex flex-col max-h-[80vh] bg-white rounded-t-3xl shadow-2xl border-t border-slate-100"
            style={{ animation: "pdSlideUp 0.25s ease-out both" }}
          >
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="w-10 h-1 rounded-full bg-slate-200" />
            </div>
            {panelBody}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  EXECUTE ACCESS MODAL — atur akun Admin/Purchasing mana yang boleh Eksekusi.
 *  Nyontek "Akses Audit" di Cashflow (checkbox per akun).
 * ════════════════════════════════════════════════════════════════════════════ */
type ExecuteAccessRow = {
  user_id: string;
  name: string;
  role: string;
  roles: string[];
  is_active: boolean;
};

function ExecuteAccessModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ExecuteAccessRow[]>([]);
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedOk, setSavedOk] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const res = await fetch("/api/pengajuan-dana/execute-access", { cache: "no-store" });
      const json = await res.json();
      if (json.success) setRows(json.data ?? []);
      else setError(json.message || "Gagal memuat daftar akun");
    } catch { setError("Terjadi kesalahan koneksi"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const effectiveState = (row: ExecuteAccessRow) => changed[row.user_id] ?? row.is_active;
  const toggle = (userId: string, current: boolean) => {
    setSavedOk(false);
    setChanged((prev) => ({ ...prev, [userId]: !current }));
  };
  const filteredRows = rows.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
  const hasChanges = Object.keys(changed).length > 0;

  const submit = async () => {
    if (!hasChanges) return;
    setSaving(true); setError(""); setSavedOk(false);
    try {
      const items = Object.entries(changed).map(([user_id, is_active]) => ({ user_id, is_active }));
      const res = await fetch("/api/pengajuan-dana/execute-access", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const json = await res.json();
      if (!json.success) { setError(json.message || "Gagal menyimpan"); return; }
      setChanged({});
      setSavedOk(true);
      await load();
      onSaved(); // refresh data utama → tombol Eksekusi ikut update
    } catch { setError("Terjadi kesalahan koneksi"); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
        <div className="h-1 bg-gradient-to-r from-indigo-400 to-purple-500" />
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Shield size={17} /></div>
            <div>
              <p className="text-sm font-bold text-slate-900">Akses Eksekusi Pengajuan Dana</p>
              <p className="text-[11px] text-slate-400">Pilih akun yang boleh menekan tombol Eksekusi</p>
            </div>
          </div>
          <button onClick={onClose} className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-[11px] text-amber-700">
            Izin eksekusi <b>tidak otomatis</b> dari role. Hanya akun yang dicentang di sini yang bisa menekan tombol Eksekusi — berlaku untuk Admin maupun Purchasing.
          </div>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              type="text" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama akun…"
              className="w-full h-11 border border-slate-200 rounded-xl pl-9 pr-3.5 text-sm bg-white outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/15 transition"
            />
          </div>
          <div className="border border-slate-100 rounded-xl max-h-80 overflow-y-auto divide-y divide-slate-50">
            {loading ? (
              <div className="p-6 text-center text-sm text-slate-400">Memuat…</div>
            ) : filteredRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">Tidak ada akun ditemukan</div>
            ) : (
              filteredRows.map((row) => {
                const checked = effectiveState(row);
                const overridden = changed[row.user_id] !== undefined && changed[row.user_id] !== row.is_active;
                return (
                  <label key={row.user_id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50 transition-colors">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{row.name}</p>
                      <p className="text-[10px] text-slate-400">{row.role.replace(/_/g, " ")}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {overridden && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-600 border border-amber-100">Diubah</span>
                      )}
                      <input type="checkbox" checked={checked} onChange={() => toggle(row.user_id, checked)} className="w-4 h-4 accent-indigo-600" />
                    </div>
                  </label>
                );
              })
            )}
          </div>
          {error && <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">{error}</div>}
          {savedOk && !hasChanges && <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs text-emerald-700">Perubahan tersimpan.</div>}
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex gap-3 bg-slate-50/60">
          <button onClick={onClose} className={`flex-1 h-10 bg-white border border-slate-200 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 transition ${FOCUS_RING}`}>Tutup</button>
          <button onClick={submit} disabled={saving || !hasChanges} className={`flex-1 h-10 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 transition disabled:opacity-60 ${FOCUS_RING}`}>{saving ? "Menyimpan..." : "Simpan Perubahan"}</button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  BUKTI LIGHTBOX — tampilkan foto bukti pengajuan versi full. Minim, fokus
 *  cuma di gambarnya; klik luar / tombol X / ESC untuk tutup. Foto sendiri
 *  di-serve lewat signed URL yang dibuat di API (expired 1 jam).
 * ════════════════════════════════════════════════════════════════════════════ */
function BuktiLightbox({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm" />
      <div className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup foto bukti"
          className={`absolute -top-2 -right-2 sm:top-2 sm:right-2 w-9 h-9 rounded-full bg-white text-slate-700 hover:bg-slate-100 flex items-center justify-center shadow-lg z-10 ${FOCUS_RING}`}
        >
          <X className="w-4 h-4" />
        </button>
        <img
          src={url}
          alt="Foto bukti pengajuan dana"
          className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain bg-slate-100"
        />
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={`mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/90 text-slate-700 text-xs font-bold hover:bg-white transition ${FOCUS_RING}`}
        >
          <ImageIcon className="w-3.5 h-3.5" />
          Buka di tab baru
        </a>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  NOTE KEMBALIAN MODAL — isi/edit catatan kembalian pengajuan dana.
 *  Hanya untuk user yang ada di whitelist (lib/fundConfig.ts).
 * ════════════════════════════════════════════════════════════════════════════ */
function NoteKembalianModal({
  fundRequest, onClose, onSaved,
}: {
  fundRequest: FundRequest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState(fundRequest.note_kembalian ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/pengajuan-dana/${fundRequest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_note_kembalian", note_kembalian: note.trim() || null }),
      });
      const json = await res.json();
      if (!json.success) { toast.error(json.message || "Gagal menyimpan note kembalian"); return; }
      toast.success(note.trim() ? "Note kembalian tersimpan" : "Note kembalian dihapus");
      onSaved();
      onClose();
    } catch { toast.error("Terjadi kesalahan koneksi"); }
    finally { setSaving(false); }
  };

  const hasExisting = !!fundRequest.note_kembalian;

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-md rounded-2xl shadow-2xl overflow-hidden border border-slate-100">
        <div className="h-1 bg-gradient-to-r from-amber-400 to-orange-500" />
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center"><StickyNote size={16} /></div>
            <div>
              <p className="text-sm font-bold text-slate-900">{hasExisting ? "Edit Note Kembalian" : "Tambah Note Kembalian"}</p>
              <p className="text-[11px] text-slate-400 line-clamp-1 max-w-[260px]">{fundRequest.purpose}</p>
            </div>
          </div>
          <button onClick={onClose} className={`w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition ${FOCUS_RING}`}><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">
          <div className="rounded-xl bg-amber-50/60 border border-amber-200/60 px-3 py-2 text-[11px] text-amber-700">
            Catatan kembalian berguna kalau pengajuan ini punya sisa dana yang perlu dicatat (misal: nominal realisasi lebih kecil dari pengajuan, atau ada kembalian dari pembelian).
          </div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Note Kembalian</label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={4}
            placeholder="Contoh: Sisa Rp 15.000 dari pembelian paket data, disetor kembali ke kas Utama"
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/15 focus:bg-white transition-all resize-none placeholder:text-slate-400"
            autoFocus
          />
          {hasExisting && (
            <p className="text-[10px] text-slate-400">
              Noted oleh <b>{fundRequest.note_kembalian_by ?? "-"}</b> · {formatDateTime(fundRequest.note_kembalian_at)}
            </p>
          )}
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex gap-3 bg-slate-50/60">
          <button onClick={onClose} disabled={saving} className={`flex-1 h-10 bg-white border border-slate-200 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 transition disabled:opacity-50 ${FOCUS_RING}`}>Batal</button>
          <button onClick={submit} disabled={saving} className={`flex-1 h-10 bg-amber-600 text-white rounded-xl text-sm font-medium hover:bg-amber-700 transition disabled:opacity-60 ${FOCUS_RING}`}>{saving ? "Menyimpan..." : hasExisting && !note.trim() ? "Hapus Note" : "Simpan Note"}</button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════
 *  MAIN PAGE
 * ════════════════════════════════════════════════════════════════════════════ */
export default function PengajuanDanaPage() {
  const [data, setData] = useState<FundRequest[]>([]);
  const [meta, setMeta] = useState<Meta>({ approverIds: [], executorIds: [] });
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>(""); // ⬅️ BARU: untuk cek whitelist Note Kembalian
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  const [detailTarget, setDetailTarget] = useState<FundRequest | null>(null);
  const [realisasiTarget, setRealisasiTarget] = useState<FundRequest | null>(null);
  const [editMetodeTarget, setEditMetodeTarget] = useState<FundRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<FundRequest | null>(null);
  // ⬅️ BARU: target modal pembatalan setelah eksekusi
  const [cancelTarget, setCancelTarget] = useState<FundRequest | null>(null);
  // ⬅️ BARU: target modal edit Note Kembalian
  const [noteKembalianTarget, setNoteKembalianTarget] = useState<FundRequest | null>(null);
  // ⬅️ BARU: URL foto bukti yang sedang dilihat full-size (lightbox). null = tutup.
  const [buktiViewerUrl, setBuktiViewerUrl] = useState<string | null>(null);
  const [showExecuteAccessModal, setShowExecuteAccessModal] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  // ⬅️ BARU: daftar kategori custom cashflow — di-fetch sekali saat mount, dipakai modal Realisasi.
  // Satu sumber dengan dropdown kategori di halaman /dashboard/cashflow, jadi kategori baru yang
  // dibuat di "Kelola Kategori" otomatis muncul di sini tanpa perlu refactor besar.
  const [customCategories, setCustomCategories] = useState<CustomCashflowCategory[]>([]);
  // ⬅️ BARU: target scroll dari tombol "Lihat semua di tabel" di panel lonceng
  const tableRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.user) {
          setUserId(d.user.id);
          setUserName(d.user.name ?? ""); // ⬅️ BARU: untuk cek whitelist Note Kembalian
          setUserRoles(d.user.roles ?? [d.user.role].filter(Boolean));
        }
      })
      .catch(() => { });
  }, []);

  // ⬅️ BARU: fetch daftar kategori custom cashflow — satu sumber dengan halaman Cashflow.
  // Endpoint /api/cashflow memang berat (bawa semua entry), tapi response-nya include
  // `custom_categories[]` yang kita butuhkan. Alternatif ringan: GET /api/cashflow-categories
  // langsung — lebih hemat bandwidth karena gak ikut ambil entries.
  const fetchCustomCategories = useCallback(async () => {
    try {
      const res = await fetch("/api/cashflow-categories", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.success) {
        // Filter: cuma kategori aktif + arah OUT atau BOTH (realisasi selalu OUT)
        const activeOutCategories = (json.data ?? []).filter(
          (c: CustomCashflowCategory) =>
            c.is_active && (c.direction === "OUT" || c.direction === "BOTH")
        );
        setCustomCategories(activeOutCategories);
      }
    } catch {
      // Silent fail — kalau endpoint belum ready, dropdown tetap jalan pakai kategori bawaan
    }
  }, []);

  useEffect(() => { fetchCustomCategories(); }, [fetchCustomCategories]);

  // ⬅️ BARU: parameter `silent` — dipakai polling supaya tidak spam toast error
  // kalau koneksi HP lagi jelek.
  const fetchData = useCallback(async (silent = false) => {
    try {
      const res = await fetch("/api/pengajuan-dana");
      const json = await res.json();
      if (json.success) {
        // Normalisasi: pastikan field yang dipakai fungsi format/avatar TIDAK
        // pernah null — satu baris data cacat tak lagi bisa bikin halaman crash
        // saat di-search (search memproses SEMUA baris, termasuk baris lama).
        const safeRows: FundRequest[] = (json.data ?? []).map((r: FundRequest) => ({
          ...r,
          requester_id: r.requester_id ?? "",
          requester_name: r.requester_name?.trim() || "Tanpa Nama",
          amount: typeof r.amount === "number" && Number.isFinite(r.amount) ? r.amount : 0,
          payment_method: r.payment_method === "SALDO" ? "SALDO" : "CASH",
          branch: r.branch === "JOGJA" ? "JOGJA" : "UTAMA",
          cash_location: r.cash_location === "JOGJA" ? "JOGJA" : r.cash_location === "UTAMA" ? "UTAMA" : null,
          divisi: typeof r.divisi === "string" && r.divisi ? r.divisi : null,
          kelompok_pengeluaran: isKelompokPengajuan(r.kelompok_pengeluaran) ? r.kelompok_pengeluaran : null, // ⬅️ BARU
          pos_pengeluaran: typeof r.pos_pengeluaran === "string" ? r.pos_pengeluaran : null, // ⬅️ BARU
          created_at: r.created_at ?? new Date(0).toISOString(),
          // ⬅️ BARU: note kembalian — fallback ke null kalau kolom belum ada / belum diisi
          note_kembalian: typeof r.note_kembalian === "string" ? r.note_kembalian : null,
          note_kembalian_by: r.note_kembalian_by ?? null,
          note_kembalian_at: r.note_kembalian_at ?? null,
          // ⬅️ BARU: foto bukti dari Mira (chat) — path mentah & signed URL
          bukti_foto_path: typeof r.bukti_foto_path === "string" ? r.bukti_foto_path : null,
          bukti_url: typeof r.bukti_url === "string" ? r.bukti_url : null,
        }));
        setData(safeRows);
        if (json.meta) setMeta(json.meta);
      }
    } catch { if (!silent) toast.error("Gagal memuat data"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // ⬅️ BARU: refresh tiap 30 detik (hanya saat tab aktif) supaya badge lonceng
  // ikut update kalau ada pengajuan baru masuk, tanpa reload halaman.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") fetchData(true);
    }, 30_000);
    return () => clearInterval(t);
  }, [fetchData]);

  const canCreate = userRoles.some((r) => CREATE_ROLES.includes(r));
  const canApprove = userId ? meta.approverIds.includes(userId) : false;
  // Eksekusi dikontrol per-akun lewat panel Akses Eksekusi (checkbox), BUKAN auto
  // per role. meta.executorIds = daftar akun yang dicentang (is_active).
  const canExecute = userId ? meta.executorIds.includes(userId) : false;
  // Yang boleh BUKA & atur panel Akses Eksekusi (ganti di sini kalau mau cuma ADMIN).
  const canManageExecuteAccess = userRoles.some((r) => ["ADMIN", "PURCHASING"].includes(r));
  // ⬅️ BARU: lonceng untuk approver + ADMIN (tombol Setujui/Tolak tetap ikut canApprove)
  const showBell = canApprove || userRoles.includes("ADMIN");
  // ⬅️ BARU: siapa yang boleh isi Note Kembalian (whitelist di fundConfig.ts)
  const canEditNote = canEditNoteKembalian(userName);

  const handleSubmit = async (purpose: string, amount: number, paymentMethod: "CASH" | "SALDO", branch: "UTAMA" | "JOGJA", cashLocation: "UTAMA" | "JOGJA" | null, pos: PosValue) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/pengajuan-dana", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose, amount, payment_method: paymentMethod, branch, cash_location: cashLocation, kelompok_pengeluaran: pos.kelompok, pos_pengeluaran: pos.pos }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.message);
      toast.success("Pengajuan dana berhasil diajukan");
      setShowModal(false);
      fetchData();
    } catch (err: any) { toast.error(err.message || "Gagal mengajukan dana"); }
    finally { setSubmitting(false); }
  };

  const handleAction = async (id: string, action: string) => {
    setActionLoading((p) => ({ ...p, [id]: true }));
    try {
      const res = await fetch(`/api/pengajuan-dana/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.message);
      // Stop alarm SEKETIKA begitu disetujui — tanpa nunggu poll 15 detik.
      // (reject punya jalurnya sendiri di RejectModal, lihat di bawah.)
      if (action === "approve") notifyPengajuanDanaResolved(id);
      // ⬅️ BARU: begitu eksekutor klik Eksekusi, alarm "silakan dieksekusi"
      // mati seketika tanpa nunggu polling 15 detik berikutnya di klien.
      if (action === "execute") notifyPengajuanDanaExecuteResolved(id);
      const msgs: Record<string, string> = {
        approve: "Pengajuan disetujui", unapprove: "Persetujuan dibatalkan",
        execute: "Ditandai sudah dieksekusi", unexecute: "Status eksekusi dibatalkan",
        unreject: "Penolakan dibatalkan", uncancel: "Pembatalan dibatalkan",
      };
      toast.success(msgs[action] || "Berhasil");
      fetchData();
    } catch (err: any) { toast.error(err.message || "Gagal memproses"); }
    finally { setActionLoading((p) => ({ ...p, [id]: false })); }
  };



  // ⬅️ BARU: dari panel lonceng → filter tabel ke "Belum Disetujui" lalu scroll ke tabel
  const handleViewAllPending = () => {
    setStatusFilter("not_approved");
    setSearchQuery("");
    setCurrentPage(1);
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const totalNominal = data.reduce((s, r) => s + r.amount, 0);
  const totalRealisasi = data.reduce((s, r) => s + (r.realisasi_nominal ?? 0), 0);
  const totalApproved = data.filter((r) => r.is_approved).length;
  const totalNotApproved = data.length - totalApproved;
  const totalRejected = data.filter((r) => r.is_rejected).length;
  const totalExecuted = data.filter((r) => r.is_executed).length;
  const totalNotExecuted = data.length - totalExecuted;
  const totalRealized = data.filter((r) => r.realisasi_cashflow_id).length;
  const totalNotRealized = data.length - totalRealized;
  // ⬅️ BARU: hitung total pengajuan yang dibatalkan setelah eksekusi
  const totalCancelled = data.filter((r) => r.is_cancelled).length;

  // ⬅️ BARU: pengajuan status "Menunggu" (belum di-ACC & belum ditolak), terbaru di atas
  const pendingApprovalData = data
    .filter((r) => !r.is_approved && !r.is_rejected)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const filteredData = data.filter((r) => {
    if (statusFilter === "approved" && !r.is_approved) return false;
    if (statusFilter === "not_approved" && r.is_approved) return false;
    if (statusFilter === "rejected" && !r.is_rejected) return false;
    if (statusFilter === "executed" && !r.is_executed) return false;
    if (statusFilter === "not_executed" && r.is_executed) return false;
    if (statusFilter === "realized" && !r.realisasi_cashflow_id) return false;
    if (statusFilter === "not_realized" && r.realisasi_cashflow_id) return false;
    // ⬅️ BARU: filter khusus pengajuan yang dibatalkan
    if (statusFilter === "cancelled" && !r.is_cancelled) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      // ⬅️ BARU: status "dibatalkan" didahulukan supaya ikut kena pencarian
      const statusText = r.is_cancelled ? "dibatalkan" : r.is_executed ? "selesai" : r.is_approved ? "disetujui" : r.is_rejected ? "ditolak" : "menunggu";
      const haystack = [
        r.requester_name,
        r.purpose,
        String(r.amount ?? ""),
        formatRupiah(r.amount),
        r.payment_method,
        BRANCH_LABEL[r.branch],
        posText(r), // ⬅️ BARU: Kelompok/Pos (atau divisi lama)
        statusText,
        formatDate(r.created_at),
      ].filter(Boolean).join(" ").toLowerCase();

      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  // ── Pagination: potong filteredData jadi per-halaman ─────────────────────────
  const totalPages = Math.max(1, Math.ceil(filteredData.length / ITEMS_PER_PAGE));
  const paginatedData = filteredData.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [totalPages, currentPage]);

  const FILTERS: { key: StatusFilter; label: string; count: number; icon: React.ReactNode }[] = [
    { key: "all", label: "Semua", count: data.length, icon: <ClipboardList className="w-3 h-3" /> },
    { key: "approved", label: "Sudah Disetujui", count: totalApproved, icon: <CheckCheck className="w-3 h-3" /> },
    { key: "not_approved", label: "Belum Disetujui", count: totalNotApproved, icon: <Clock className="w-3 h-3" /> },
    { key: "rejected", label: "Ditolak", count: totalRejected, icon: <X className="w-3 h-3" /> },
    { key: "executed", label: "Sudah Eksekusi", count: totalExecuted, icon: <Banknote className="w-3 h-3" /> },
    { key: "not_executed", label: "Belum Eksekusi", count: totalNotExecuted, icon: <Clock className="w-3 h-3" /> },
    { key: "realized", label: "Sudah Realisasi", count: totalRealized, icon: <CheckCircle2 className="w-3 h-3" /> },
    { key: "not_realized", label: "Belum Realisasi", count: totalNotRealized, icon: <Clock className="w-3 h-3" /> },
    // ⬅️ BARU: chip filter untuk pengajuan yang dibatalkan
    { key: "cancelled", label: "Dibatalkan", count: totalCancelled, icon: <Ban className="w-3 h-3" /> },
  ];

  const CARD_STYLE = "bg-white rounded-3xl p-5 sm:p-6 border border-slate-100 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)] hover:shadow-[0_10px_30px_-6px_rgba(99,102,241,0.12)] transition-all duration-300";

  return (
    <DashboardLayout>
      <style dangerouslySetInnerHTML={{
        __html: `
        @keyframes pdBackdropIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes pdModalIn { from { opacity: 0; transform: scale(0.95) translateY(10px) } to { opacity: 1; transform: scale(1) translateY(0) } }
        @keyframes pdSlideUp { from { opacity: 0; transform: translateY(16px) } to { opacity: 1; transform: translateY(0) } }
        @keyframes pdFadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes pdBellShake { 0%, 50%, 100% { transform: rotate(0) } 10%, 30% { transform: rotate(-14deg) } 20%, 40% { transform: rotate(14deg) } }
        .pd-bell-shake { animation: pdBellShake 2.2s ease-in-out infinite; transform-origin: 50% 0; }
        @media (prefers-reduced-motion: reduce) { .pd-bell-shake { animation: none; } }
        .animate-shimmer { animation: shimmer 1.5s ease-in-out infinite; background-size: 200% 100%; }
        @keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
      `}} />

      <div className="space-y-4 sm:space-y-6 max-w-[1400px] mx-auto px-3 sm:px-4 py-2">

        {/* ── Header ─────────────────────────────────────────────────────────── */}
        {/* ⬅️ BARU: relative z-30 supaya dropdown lonceng tidak tertimpa hero banner */}
        <div className="relative z-30 flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2"
          style={{ animation: "pdFadeIn 0.3s ease-out both" }}>
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 items-center justify-center shadow-lg shadow-indigo-500/30 flex-shrink-0">
              <CircleDollarSign className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Pengajuan Dana</h1>
              <p className="text-xs text-slate-400 font-medium mt-1">
                Dana operasional — disetujui CEO, dieksekusi Purchasing
              </p>
            </div>
          </div>
          {/* ⬅️ BARU: lonceng notifikasi + tombol Ajukan Dana dalam satu baris */}
          <div className="flex items-center gap-2 flex-wrap justify-end self-end md:self-auto">
            {showBell && (
              <NotificationBell
                items={pendingApprovalData}
                canAct={canApprove}
                busyMap={actionLoading}
                onApprove={(id) => handleAction(id, "approve")}
                onReject={setRejectTarget}
                onOpenDetail={setDetailTarget}
                onViewAll={handleViewAllPending}
              />
            )}
            {canManageExecuteAccess && (
              <button
                onClick={() => setShowExecuteAccessModal(true)}
                title="Atur akun yang boleh Eksekusi"
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:border-indigo-200 hover:text-indigo-600 font-bold text-sm transition-all ${FOCUS_RING}`}
              >
                <Shield className="w-4 h-4" />
                <span className="hidden sm:inline">Akses Eksekusi</span>
              </button>
            )}
            {canCreate && (
              <button
                onClick={() => setShowModal(true)}
                className={`inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-sm rounded-full shadow-md shadow-indigo-500/20 hover:shadow-indigo-500/30 hover:-translate-y-0.5 transition-all ${FOCUS_RING}`}
              >
                <Plus className="w-4 h-4" />
                Ajukan Dana
              </button>
            )}
          </div>
        </div>

        {/* ── Hero Banner — sekarang gradient indigo/ungu pekat (bukan pastel tipis),
             satu-satunya elemen "berani" di halaman ini. Warnanya tetap indigo & purple
             yang sudah jadi identitas halaman — cuma lebih jenuh/pekat, bukan warna baru. */}
        <div
          className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-purple-900 p-4 sm:p-7 shadow-[0_20px_50px_-20px_rgba(79,70,229,0.45)]"
          style={{ animation: "pdSlideUp 0.4s ease-out both" }}
        >
          {/* Decorative blobs + cahaya lembut */}
          <div className="absolute inset-0 pointer-events-none opacity-60 overflow-hidden">
            <svg className="absolute -right-10 -bottom-10 w-[500px] h-[300px]" viewBox="0 0 500 300" fill="none">
              <circle cx="350" cy="200" r="180" fill="url(#pdWaveGrad1)" opacity="0.55" />
              <circle cx="200" cy="150" r="120" fill="url(#pdWaveGrad2)" opacity="0.45" />
              <defs>
                <linearGradient id="pdWaveGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#818cf8" />
                  <stop offset="100%" stopColor="#c084fc" />
                </linearGradient>
                <linearGradient id="pdWaveGrad2" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor="#818cf8" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="pointer-events-none absolute -top-16 -left-10 w-56 h-56 rounded-full bg-white/[0.06] blur-3xl" />

          <div className="relative z-10 space-y-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-lg sm:text-2xl font-extrabold text-white tracking-tight">Ringkasan Pengajuan</h2>
                <p className="text-xs sm:text-sm text-indigo-200/80 font-medium mt-0.5">
                  Rekap seluruh pengajuan dana operasional
                </p>
              </div>

              {/* ⬅️ BARU: pipeline 4 tahap — Diajukan → Disetujui → Dieksekusi → Direalisasi.
                  Murni turunan dari angka yang sudah dihitung di atas (data.length,
                  totalApproved, dst), tidak ada state baru, cuma cara menampilkannya
                  yang lebih pas dengan alur kerja pengajuan dana itu sendiri. */}
              <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto max-w-full" style={{ scrollbarWidth: "none", msOverflowStyle: "none" } as React.CSSProperties}>
                {[
                  { label: "Diajukan", count: data.length, icon: <ClipboardList className="w-3.5 h-3.5" /> },
                  { label: "Disetujui", count: totalApproved, icon: <CheckCheck className="w-3.5 h-3.5" /> },
                  { label: "Dieksekusi", count: totalExecuted, icon: <Banknote className="w-3.5 h-3.5" /> },
                  { label: "Direalisasi", count: totalRealized, icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
                ].map((stage, i, arr) => (
                  <div key={stage.label} className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    <div className="flex items-center gap-1.5 sm:gap-2 pl-2.5 pr-3 py-1.5 rounded-full bg-white/10 backdrop-blur-sm border border-white/10">
                      <span className="text-white/60">{stage.icon}</span>
                      <span className="text-xs font-extrabold text-white tabular-nums">{stage.count}</span>
                      <span className="hidden sm:inline text-[10px] text-indigo-200/70 font-semibold">{stage.label}</span>
                    </div>
                    {i < arr.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-white/25 shrink-0" />}
                  </div>
                ))}
              </div>
            </div>

            {/* Stat Cards inside banner */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4">
              <SummaryCard
                icon={<ClipboardList className="w-4 h-4" />}
                label="Total Pengajuan"
                value={data.length.toString()}
                color="slate"
              />
              <SummaryCard
                icon={<Wallet className="w-4 h-4" />}
                label="Total Nominal Pengajuan"
                value={formatRupiah(totalNominal)}
                color="indigo"
              />
              <SummaryCard
                icon={<Banknote className="w-4 h-4" />}
                label="Total Nominal Realisasi"
                value={formatRupiah(totalRealisasi)}
                color="teal"
              />
              <SummaryCard
                icon={<CheckCircle2 className="w-4 h-4" />}
                label="Disetujui"
                value={`${totalApproved} / ${data.length}`}
                color="emerald"
              />
              <SummaryCard
                icon={<Landmark className="w-4 h-4" />}
                label="Sudah Eksekusi"
                value={`${totalExecuted} / ${data.length}`}
                color="blue"
              />
            </div>
          </div>
        </div>

        {/* ── Kriteria Persetujuan ───────────────────────────────────────────── */}
        <div
          className={`${CARD_STYLE} flex items-start gap-4`}
          style={{ animation: "pdSlideUp 0.45s ease-out both" }}
        >
          <div className="w-9 h-9 rounded-2xl bg-amber-100 flex items-center justify-center flex-shrink-0">
            <Pin className="w-4 h-4 text-amber-600" />
          </div>
          <div>
            <p className="text-[12px] font-bold text-amber-700 uppercase tracking-wider mb-2">
              Kriteria Persetujuan CEO
            </p>
            <div className="flex flex-wrap gap-2">
              {["Urgent & Mendesak", "Memberikan Value", "Berdampak Positif", "Benar-benar Diperlukan"].map((item, i) => (
                <span key={item} className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200/60">
                  <span className="w-4 h-4 rounded-full bg-amber-200 text-amber-700 flex items-center justify-center text-[10px] font-extrabold flex-shrink-0">{i + 1}</span>
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* ── Table ─────────────────────────────────────────────────────────── */}
        <div
          ref={tableRef}
          className={`${CARD_STYLE} scroll-mt-24`}
          style={{ animation: "pdSlideUp 0.5s ease-out both" }}
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 flex items-center justify-center">
                <FileText className="w-4 h-4 text-indigo-600" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Daftar Pengajuan Dana</h3>
                <p className="text-[11px] text-slate-400 font-medium">
                  {filteredData.length === data.length
                    ? `${data.length} total pengajuan`
                    : `${filteredData.length} dari ${data.length} pengajuan`}
                  {filteredData.length > 0 && ` · Halaman ${currentPage}/${totalPages}`}
                </p>
              </div>
            </div>
          </div>

          {/* ── Pencarian ─────────────────────────────────────────────────── */}
          <div className="relative mb-4">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              placeholder="Cari nama pengaju, kebutuhan, nominal, metode, atau status..."
              className="w-full pl-10 pr-9 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/15 focus:bg-white transition-all placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => { setSearchQuery(""); setCurrentPage(1); }}
                className={`absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-500 flex items-center justify-center transition ${FOCUS_RING}`}
                aria-label="Hapus pencarian"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* ── Filter Status ──────────────────────────────────────────────── */}
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Filter Status</p>
          <div className="flex flex-wrap gap-1.5 sm:gap-2 mb-4">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => { setStatusFilter(f.key); setCurrentPage(1); }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${FOCUS_RING} ${statusFilter === f.key
                  ? "bg-indigo-600 text-white border-indigo-600 shadow-sm shadow-indigo-500/20"
                  : "bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 hover:text-slate-700"
                  }`}
              >
                <span className={statusFilter === f.key ? "text-white" : "text-slate-400"}>{f.icon}</span>
                {f.label}
                <span
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold ${statusFilter === f.key
                    ? "bg-white/25 text-white"
                    : "bg-white text-slate-500 border border-slate-200"
                    }`}
                >
                  {f.count}
                </span>
              </button>
            ))}
          </div>

          {loading ? (
            <div className="py-16 text-center space-y-3">
              <div className="inline-block w-8 h-8 border-[3px] border-indigo-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-slate-400">Memuat data pengajuan…</p>
            </div>
          ) : data.length === 0 ? (
            <div className="py-16 text-center">
              <div className="w-16 h-16 mx-auto mb-4 rounded-3xl bg-indigo-50 flex items-center justify-center">
                <Banknote className="w-7 h-7 text-indigo-300" />
              </div>
              <p className="text-sm font-bold text-slate-600">Belum ada pengajuan dana</p>
              <p className="text-xs text-slate-400 mt-1">Klik tombol "Ajukan Dana" untuk membuat pengajuan baru</p>
              {canCreate && (
                <button
                  onClick={() => setShowModal(true)}
                  className={`mt-4 inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-full shadow-md shadow-indigo-500/20 transition-all hover:-translate-y-0.5 ${FOCUS_RING}`}
                >
                  <Plus className="w-4 h-4" />
                  Ajukan Sekarang
                </button>
              )}
            </div>
          ) : filteredData.length === 0 ? (
            <div className="py-16 text-center">
              <div className="w-16 h-16 mx-auto mb-4 rounded-3xl bg-slate-50 flex items-center justify-center">
                <FileText className="w-7 h-7 text-slate-300" />
              </div>
              <p className="text-sm font-bold text-slate-600">Tidak ada pengajuan untuk filter atau pencarian ini</p>
              <button
                onClick={() => { setStatusFilter("all"); setSearchQuery(""); setCurrentPage(1); }}
                className={`mt-4 inline-flex items-center gap-2 px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-bold rounded-full transition-all ${FOCUS_RING}`}
              >
                <RotateCcw className="w-4 h-4" />
                Tampilkan Semua
              </button>
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto -mx-1 rounded-2xl border border-slate-100">
                <table className="w-full text-sm min-w-[1460px]">
                  <thead className="sticky top-0 z-10 bg-white">
                    <tr className="border-b border-slate-100">
                      <th className="text-left px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider w-10">No</th>
                      <th className="text-left px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Pengajuan</th>
                      <th className="text-left px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Kebutuhan</th>
                      {/* ⬅️ BARU: kolom foto bukti reimburse dari Mira (chat app) */}
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider w-16">Bukti</th>
                      <th className="text-right px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Nominal</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Metode</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Cabang</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Kelompok / Pos</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Status</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider border-l border-slate-100">Persetujui</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Eksekusi</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Realisasi</th>
                      {/* ⬅️ BARU: kolom Note Kembalian */}
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Note Kembalian</th>
                      <th className="text-center px-4 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider">Tanggal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {paginatedData.map((row, idx) => {
                      const busy = actionLoading[row.id] ?? false;
                      const canRealisasiRow = row.executed_by_id === userId || userRoles.includes("ADMIN");

                      return (
                        <tr
                          key={row.id}
                          className={`group hover:bg-slate-50/60 transition-colors ${idx % 2 === 1 ? "bg-slate-50/30" : ""}`}
                          style={{ animation: `pdSlideUp 0.3s ease-out both`, animationDelay: `${idx * 40}ms` }}
                        >
                          <td className="px-4 py-4 text-slate-400 font-semibold tabular-nums text-xs">{(currentPage - 1) * ITEMS_PER_PAGE + idx + 1}</td>
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2.5">
                              <RequesterAvatar id={row.requester_id} name={row.requester_name} />
                              <p className="font-bold text-slate-800 text-sm truncate max-w-[160px]">{row.requester_name}</p>
                            </div>
                          </td>

                          <td className="px-4 py-4 max-w-[340px]">
                            <button
                              type="button"
                              onClick={() => setDetailTarget(row)}
                              title="Klik untuk lihat detail lengkap"
                              className="text-left w-full"
                            >
                              <p className="text-slate-600 text-sm line-clamp-3 leading-relaxed">{row.purpose}</p>
                            </button>
                          </td>

                          {/* ⬅️ BARU: cell foto bukti — thumbnail kalau ada, "—" kalau null */}
                          <td className="px-4 py-4 text-center">
                            {row.bukti_url ? (
                              <button
                                type="button"
                                onClick={() => setBuktiViewerUrl(row.bukti_url)}
                                title="Lihat foto bukti"
                                className={`inline-block w-11 h-11 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 hover:border-indigo-300 hover:shadow-md transition-all hover:scale-105 active:scale-95 ${FOCUS_RING}`}
                              >
                                <img
                                  src={row.bukti_url}
                                  alt="Foto bukti"
                                  className="w-full h-full object-cover"
                                  loading="lazy"
                                />
                              </button>
                            ) : (
                              <span className="text-slate-300 text-xs">—</span>
                            )}
                          </td>

                          <td className="px-4 py-4 text-right">
                            <span className="font-extrabold text-slate-900 tabular-nums text-sm">{formatRupiah(row.amount)}</span>
                          </td>

                          <td className="px-4 py-4 text-center">
                            {userRoles.includes("ADMIN") ? (
                              <button
                                type="button"
                                onClick={() => setEditMetodeTarget(row)}
                                title="Klik untuk ubah metode pembayaran"
                              >
                                <PaymentMethodBadge method={row.payment_method} />
                              </button>
                            ) : (
                              <PaymentMethodBadge method={row.payment_method} />
                            )}
                          </td>

                          <td className="px-4 py-4 text-center">
                            {row.payment_method === "CASH" ? <LocationBadge branch={row.branch} /> : <span className="text-slate-300 text-xs">—</span>}
                          </td>

                          <td className="px-4 py-4 text-center">
                            {posText(row) ? (
                              <span className="text-xs font-semibold text-slate-600 whitespace-nowrap">{posText(row)}</span>
                            ) : (
                              <span className="text-slate-300 text-xs">—</span>
                            )}
                          </td>

                          <td className="px-4 py-4 text-center">
                            <StatusPill approved={row.is_approved} executed={row.is_executed} rejected={row.is_rejected} cancelled={row.is_cancelled} />
                          </td>

                          {/* Persetujui */}
                          <td className="px-4 py-4 text-center border-l border-slate-100">
                            {row.is_approved ? (
                              <div className="inline-flex flex-col items-center gap-1">
                                <button
                                  onClick={() => canApprove && !row.is_executed ? handleAction(row.id, "unapprove") : undefined}
                                  disabled={busy || !canApprove || row.is_executed}
                                  title={canApprove && !row.is_executed ? "Batalkan persetujuan" : `Oleh ${row.approved_by_name}`}
                                  className={`w-8 h-8 rounded-2xl flex items-center justify-center transition-all ${FOCUS_RING} ${canApprove && !row.is_executed
                                    ? "bg-emerald-500 text-white shadow-sm shadow-emerald-500/30 hover:bg-emerald-600 cursor-pointer active:scale-90"
                                    : "bg-emerald-100 text-emerald-600 cursor-default"
                                    }`}
                                >
                                  <CheckCheck className="w-4 h-4" />
                                </button>
                                <span className="text-[10px] text-slate-400 max-w-[92px] truncate">{row.approved_by_name}</span>
                                <span className="text-[9px] text-slate-400 max-w-[92px] text-center leading-tight">{formatDateTime(row.approved_at)}</span>
                              </div>
                            ) : row.is_rejected ? (
                              <div className="inline-flex flex-col items-center gap-1">
                                <button
                                  onClick={() => canApprove ? handleAction(row.id, "unreject") : undefined}
                                  disabled={busy || !canApprove}
                                  title={canApprove ? "Batalkan penolakan" : `Ditolak oleh ${row.rejected_by_name}`}
                                  className={`w-8 h-8 rounded-2xl flex items-center justify-center transition-all ${FOCUS_RING} ${canApprove
                                    ? "bg-rose-500 text-white shadow-sm shadow-rose-500/30 hover:bg-rose-600 cursor-pointer active:scale-90"
                                    : "bg-rose-100 text-rose-600 cursor-default"
                                    }`}
                                >
                                  <X className="w-4 h-4" />
                                </button>
                                <span className="text-[10px] text-slate-400 max-w-[92px] truncate">{row.rejected_by_name}</span>
                                <span className="text-[9px] text-slate-400 max-w-[92px] text-center leading-tight">{formatDateTime(row.rejected_at)}</span>
                              </div>
                            ) : canApprove ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() => handleAction(row.id, "approve")}
                                  disabled={busy}
                                  title="Setujui pengajuan"
                                  className={`w-8 h-8 rounded-2xl border-2 border-dashed border-slate-200 hover:border-emerald-400 hover:bg-emerald-50 flex items-center justify-center transition-all hover:scale-110 active:scale-90 disabled:opacity-50 ${FOCUS_RING}`}
                                >
                                  {busy
                                    ? <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-emerald-500 rounded-full animate-spin" />
                                    : <CheckCheck className="w-4 h-4 text-slate-300 group-hover:text-emerald-500" />
                                  }
                                </button>
                                <button
                                  onClick={() => setRejectTarget(row)}
                                  disabled={busy}
                                  title="Tolak pengajuan"
                                  className={`w-8 h-8 rounded-2xl border-2 border-dashed border-slate-200 hover:border-rose-400 hover:bg-rose-50 flex items-center justify-center transition-all hover:scale-110 active:scale-90 disabled:opacity-50 ${FOCUS_RING}`}
                                >
                                  <X className="w-4 h-4 text-slate-300 group-hover:text-rose-500" />
                                </button>
                              </div>
                            ) : (
                              <div className="w-8 h-8 rounded-2xl border-2 border-slate-100 bg-slate-50 mx-auto" />
                            )}
                          </td>

                          {/* Eksekusi */}
                          <td className="px-4 py-4 text-center">
                            {row.is_executed ? (
                              <div className="inline-flex flex-col items-center gap-1">
                                <span
                                  title={`Sudah dieksekusi oleh ${row.executed_by_name} — tidak bisa dibatalkan`}
                                  className="w-8 h-8 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center cursor-default"
                                >
                                  <Banknote className="w-4 h-4" />
                                </span>
                                <span className="text-[10px] text-slate-400 max-w-[92px] truncate">{row.executed_by_name}</span>
                                <span className="text-[9px] text-slate-400 max-w-[92px] text-center leading-tight">{formatDateTime(row.executed_at)}</span>
                              </div>
                            ) : canExecute ? (
                              <button
                                onClick={() => row.is_approved ? handleAction(row.id, "execute") : toast.error("Harus disetujui dulu")}
                                disabled={busy || !row.is_approved}
                                title={row.is_approved ? "Tandai sudah dieksekusi" : "Harus disetujui dulu"}
                                className={`w-8 h-8 rounded-2xl border-2 border-dashed flex items-center justify-center mx-auto transition-all disabled:opacity-30 disabled:cursor-not-allowed ${FOCUS_RING} ${row.is_approved
                                  ? "border-slate-200 hover:border-blue-400 hover:bg-blue-50 hover:scale-110 active:scale-90"
                                  : "border-slate-100 bg-slate-50"
                                  }`}
                              >
                                {busy
                                  ? <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-blue-500 rounded-full animate-spin" />
                                  : <Banknote className="w-4 h-4 text-slate-300" />
                                }
                              </button>
                            ) : (
                              <div className={`w-8 h-8 rounded-2xl border-2 mx-auto ${row.is_approved ? "border-slate-200 bg-slate-50" : "border-slate-100 bg-slate-50"}`} />
                            )}
                          </td>

                          {/* Realisasi / Batalkan */}
                          {/* ⬅️ BARU: kolom ini sekarang punya 2 jalur setelah eksekusi —
                            Isi Realisasi ATAU Batalkan. Baris yang sudah dibatalkan tampil
                            abu-abu dengan opsi uncancel (eksekutor/ADMIN). */}
                          <td className="px-4 py-4 text-center">
                            {row.is_cancelled ? (
                              <div className="inline-flex flex-col items-center gap-1">
                                <button
                                  onClick={() => canRealisasiRow ? handleAction(row.id, "uncancel") : undefined}
                                  disabled={busy || !canRealisasiRow}
                                  title={canRealisasiRow ? "Batalkan pembatalan" : `Dibatalkan oleh ${row.cancelled_by_name}`}
                                  className={`w-8 h-8 rounded-2xl flex items-center justify-center transition-all ${FOCUS_RING} ${canRealisasiRow
                                    ? "bg-slate-400 text-white shadow-sm hover:bg-slate-500 cursor-pointer active:scale-90"
                                    : "bg-slate-100 text-slate-500 cursor-default"
                                    }`}
                                >
                                  <RotateCcw className="w-4 h-4" />
                                </button>
                                <span className="text-[10px] text-slate-500 font-semibold">Dibatalkan</span>
                                <span className="text-[10px] text-slate-400 max-w-[92px] truncate">{row.cancelled_by_name}</span>
                                <span className="text-[9px] text-slate-400 max-w-[92px] text-center leading-tight">{formatDateTime(row.cancelled_at)}</span>
                              </div>
                            ) : row.realisasi_cashflow_id ? (
                              <div className="inline-flex flex-col items-center gap-1">
                                <span
                                  title={`Realisasi sudah final · Direalisasi oleh ${row.realisasi_by_name ?? "-"}`}
                                  className="w-8 h-8 rounded-2xl bg-teal-100 text-teal-600 flex items-center justify-center cursor-default"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </span>
                                <span className="text-[10px] text-slate-500 font-semibold max-w-[92px] truncate">{formatRupiah(row.realisasi_nominal ?? 0)}</span>
                                <span className="text-[9px] text-slate-400 max-w-[92px] truncate">{row.realisasi_by_name}</span>
                                <span className="text-[9px] text-slate-400 max-w-[92px] text-center leading-tight">{formatDateTime(row.realisasi_at)}</span>
                              </div>
                            ) : row.is_executed ? (
                              canRealisasiRow ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    onClick={() => setRealisasiTarget(row)}
                                    title="Isi realisasi pengeluaran"
                                    className={`w-8 h-8 rounded-2xl border-2 border-dashed border-slate-200 hover:border-teal-400 hover:bg-teal-50 flex items-center justify-center transition-all hover:scale-110 active:scale-90 ${FOCUS_RING}`}
                                  >
                                    <Banknote className="w-4 h-4 text-slate-300 group-hover:text-teal-500" />
                                  </button>
                                  <button
                                    onClick={() => setCancelTarget(row)}
                                    title="Batalkan pengajuan (tidak jadi direalisasi)"
                                    className={`w-8 h-8 rounded-2xl border-2 border-dashed border-slate-200 hover:border-rose-400 hover:bg-rose-50 flex items-center justify-center transition-all hover:scale-110 active:scale-90 ${FOCUS_RING}`}
                                  >
                                    <X className="w-4 h-4 text-slate-300 group-hover:text-rose-500" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[10px] text-amber-500 font-semibold" title={`Hanya ${row.executed_by_name} yang bisa mengisi realisasi ini`}>Menunggu</span>
                              )
                            ) : (
                              <div className="w-8 h-8 rounded-2xl border-2 border-slate-100 bg-slate-50 mx-auto" title="Harus dieksekusi dulu" />
                            )}
                          </td>

                          {/* ⬅️ BARU: cell Note Kembalian — read-only untuk semua, editable utk whitelist */}
                          <td className="px-4 py-4 text-center">
                            {row.note_kembalian ? (
                              <div className="inline-flex flex-col items-center gap-1 max-w-[180px]">
                                <button
                                  type="button"
                                  onClick={() => canEditNote ? setNoteKembalianTarget(row) : setDetailTarget(row)}
                                  title={canEditNote ? "Klik untuk edit note kembalian" : row.note_kembalian}
                                  className={`w-8 h-8 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center transition ${canEditNote ? `hover:bg-amber-200 cursor-pointer ${FOCUS_RING}` : "cursor-default"}`}
                                >
                                  <StickyNote className="w-4 h-4" />
                                </button>
                                <span className="text-[10px] text-slate-500 line-clamp-2 leading-tight text-center">{row.note_kembalian}</span>
                                {row.note_kembalian_by && <span className="text-[10px] text-slate-400 max-w-[92px] truncate">{row.note_kembalian_by}</span>}
                                {row.note_kembalian_at && <span className="text-[9px] text-slate-400 max-w-[92px] text-center leading-tight">{formatDateTime(row.note_kembalian_at)}</span>}
                              </div>
                            ) : canEditNote ? (
                              <button
                                type="button"
                                onClick={() => setNoteKembalianTarget(row)}
                                title="Tambah note kembalian"
                                className={`w-8 h-8 rounded-2xl border-2 border-dashed border-slate-200 hover:border-amber-400 hover:bg-amber-50 flex items-center justify-center mx-auto transition-all hover:scale-110 active:scale-90 ${FOCUS_RING}`}
                              >
                                <Plus className="w-4 h-4 text-slate-300 group-hover:text-amber-500" />
                              </button>
                            ) : (
                              <span className="text-slate-300 text-xs">—</span>
                            )}
                          </td>

                          <td className="px-4 py-4 text-center">
                            <div className="flex flex-col items-center leading-tight">
                              <span className="text-xs text-slate-500 font-medium whitespace-nowrap tabular-nums">{formatDate(row.created_at)}</span>
                              <span className="text-[10px] text-slate-400 whitespace-nowrap tabular-nums">{formatTime(row.created_at)}</span>
                            </div>
                          </td>

                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* ── Kartu Mobile — tampil di HP (< md), gantiin tabel yg susah dibaca di layar kecil ── */}
              <div className="md:hidden space-y-3">
                {paginatedData.map((row, idx) => {
                  const busy = actionLoading[row.id] ?? false;
                  const canRealisasiRow = row.executed_by_id === userId || userRoles.includes("ADMIN");

                  return (
                    <div
                      key={row.id}
                      className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm space-y-3"
                      style={{ animation: "pdSlideUp 0.3s ease-out both", animationDelay: `${idx * 40}ms` }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <RequesterAvatar id={row.requester_id} name={row.requester_name} size="w-9 h-9" />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800 text-sm truncate">{row.requester_name}</p>
                            <p className="text-[11px] text-slate-400 tabular-nums">{formatDate(row.created_at)} · {formatTime(row.created_at)}</p>
                          </div>
                        </div>
                        <StatusPill approved={row.is_approved} executed={row.is_executed} rejected={row.is_rejected} cancelled={row.is_cancelled} />
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailTarget(row)}
                        title="Klik untuk lihat detail lengkap"
                        className="text-left w-full"
                      >
                        <p className="text-slate-600 text-sm line-clamp-2 leading-relaxed">{row.purpose}</p>
                      </button>

                      <p className="text-[11px] text-slate-400">
                        Kelompok/Pos: <span className="font-semibold text-slate-600">{posText(row) ?? "—"}</span>
                      </p>

                      {/* ⬅️ BARU: foto bukti di kartu mobile — thumbnail yang bisa diklik */}
                      {row.bukti_url && (
                        <button
                          type="button"
                          onClick={() => setBuktiViewerUrl(row.bukti_url)}
                          title="Lihat foto bukti"
                          className={`inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5 pr-3 hover:border-indigo-300 hover:bg-white transition ${FOCUS_RING}`}
                        >
                          <span className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                            <img src={row.bukti_url} alt="Foto bukti" className="w-full h-full object-cover" loading="lazy" />
                          </span>
                          <span className="text-[11px] font-semibold text-slate-600">Foto bukti</span>
                        </button>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <span className="font-extrabold text-slate-900 tabular-nums text-sm">{formatRupiah(row.amount)}</span>
                        <div className="flex items-center gap-1.5">
                          {row.payment_method === "CASH" && <LocationBadge branch={row.branch} />}
                          {userRoles.includes("ADMIN") ? (
                            <button type="button" onClick={() => setEditMetodeTarget(row)} title="Klik untuk ubah metode pembayaran">
                              <PaymentMethodBadge method={row.payment_method} />
                            </button>
                          ) : (
                            <PaymentMethodBadge method={row.payment_method} />
                          )}
                        </div>
                      </div>

                      {row.is_approved ? (
                        <p className="text-[11px] text-slate-400">
                          Disetujui oleh <span className="font-semibold text-slate-600">{row.approved_by_name}</span> · {formatDateTime(row.approved_at)}
                        </p>
                      ) : row.is_rejected ? (
                        <p className="text-[11px] text-rose-500">
                          Ditolak oleh <span className="font-semibold">{row.rejected_by_name}</span>{row.rejection_reason ? ` — "${row.rejection_reason}"` : ""}
                        </p>
                      ) : canApprove ? (
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleAction(row.id, "approve")}
                            disabled={busy}
                            className={`flex-1 h-10 rounded-xl bg-emerald-50 text-emerald-600 text-xs font-bold border border-emerald-200 active:scale-95 transition disabled:opacity-50 ${FOCUS_RING}`}
                          >
                            {busy ? "Memproses..." : "Setujui"}
                          </button>
                          <button
                            onClick={() => setRejectTarget(row)}
                            disabled={busy}
                            className={`flex-1 h-10 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold border border-rose-200 active:scale-95 transition disabled:opacity-50 ${FOCUS_RING}`}
                          >
                            Tolak
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-amber-500 font-semibold">Menunggu persetujuan</p>
                      )}

                      {row.is_approved && !row.is_executed && canExecute && (
                        <button
                          onClick={() => handleAction(row.id, "execute")}
                          disabled={busy}
                          className={`w-full h-10 rounded-xl bg-blue-50 text-blue-600 text-xs font-bold border border-blue-200 active:scale-95 transition disabled:opacity-50 ${FOCUS_RING}`}
                        >
                          {busy ? "Memproses..." : "Tandai Sudah Dieksekusi"}
                        </button>
                      )}

                      {/* ⬅️ BARU: tombol Isi Realisasi + Batalkan (hanya kalau belum direalisasi & belum dibatalkan) */}
                      {row.is_executed && !row.realisasi_cashflow_id && !row.is_cancelled && (
                        canRealisasiRow ? (
                          <div className="flex gap-2">
                            <button
                              onClick={() => setRealisasiTarget(row)}
                              className={`flex-1 h-10 rounded-xl bg-teal-50 text-teal-600 text-xs font-bold border border-teal-200 active:scale-95 transition ${FOCUS_RING}`}
                            >
                              Isi Realisasi
                            </button>
                            <button
                              onClick={() => setCancelTarget(row)}
                              className={`flex-1 h-10 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold border border-rose-200 active:scale-95 transition ${FOCUS_RING}`}
                            >
                              Batalkan
                            </button>
                          </div>
                        ) : (
                          <p className="text-[11px] text-amber-500 font-semibold">Menunggu realisasi dari {row.executed_by_name}</p>
                        )
                      )}

                      {/* ⬅️ BARU: baris info "Dibatalkan oleh …" + link uncancel di mobile */}
                      {row.is_cancelled && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
                            <Ban className="w-3 h-3" />
                            <span className="line-through decoration-slate-400/60">Dibatalkan</span>
                          </div>
                          <p className="text-[10px] text-slate-400">
                            {row.cancelled_by_name} · {formatDateTime(row.cancelled_at)}
                            {row.cancellation_reason ? ` — "${row.cancellation_reason}"` : ""}
                          </p>
                          {canRealisasiRow && (
                            <button onClick={() => handleAction(row.id, "uncancel")} className={`inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 ${FOCUS_RING}`}>
                              <RotateCcw className="w-3 h-3" /> Batalkan pembatalan
                            </button>
                          )}
                        </div>
                      )}

                      {row.realisasi_cashflow_id && (
                        <p className="text-[11px] text-teal-600 font-semibold">
                          Realisasi {formatRupiah(row.realisasi_nominal ?? 0)} · {row.realisasi_by_name} · {formatDateTime(row.realisasi_at)}
                        </p>
                      )}

                      {/* ⬅️ BARU: section Note Kembalian di kartu mobile */}
                      {(row.note_kembalian || canEditNote) && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700">
                              <StickyNote className="w-3 h-3" />
                              Note Kembalian
                            </div>
                            {canEditNote && (
                              <button
                                onClick={() => setNoteKembalianTarget(row)}
                                className={`text-[10px] font-semibold text-amber-600 hover:text-amber-700 inline-flex items-center gap-1 ${FOCUS_RING}`}
                              >
                                <Pencil className="w-3 h-3" />
                                {row.note_kembalian ? "Edit" : "Tambah"}
                              </button>
                            )}
                          </div>
                          {row.note_kembalian ? (
                            <>
                              <p className="text-[11px] text-slate-700 leading-relaxed whitespace-pre-wrap">{row.note_kembalian}</p>
                              {(row.note_kembalian_by || row.note_kembalian_at) && (
                                <p className="text-[10px] text-slate-400 mt-0.5">
                                  {row.note_kembalian_by ? `Noted oleh ${row.note_kembalian_by}` : ""}
                                  {row.note_kembalian_at ? ` · ${formatDateTime(row.note_kembalian_at)}` : ""}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic">Belum ada note kembalian</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {!loading && filteredData.length > 0 && (
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          )}
        </div>
      </div>

      {/* Modal */}
      <FormModal
        open={showModal}
        onClose={() => setShowModal(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
      />

      {realisasiTarget && (
        <RealisasiModal
          fundRequest={realisasiTarget}
          onClose={() => setRealisasiTarget(null)}
          onSaved={() => { fetchData(); fetchCustomCategories(); }}
          customCategories={customCategories}
        />
      )}

      {editMetodeTarget && (
        <EditMetodeModal
          fundRequest={editMetodeTarget}
          onClose={() => setEditMetodeTarget(null)}
          onSaved={fetchData}
        />
      )}

      {rejectTarget && (
        <RejectModal
          fundRequest={rejectTarget}
          onClose={() => setRejectTarget(null)}
          onSaved={fetchData}
        />
      )}

      {showExecuteAccessModal && (
        <ExecuteAccessModal
          onClose={() => setShowExecuteAccessModal(false)}
          onSaved={fetchData}
        />
      )}

      {/* ⬅️ BARU: render modal pembatalan setelah eksekusi */}
      {cancelTarget && (
        <CancelModal
          fundRequest={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onSaved={fetchData}
        />
      )}


      {detailTarget && (
        <DetailModal
          fundRequest={detailTarget}
          onClose={() => setDetailTarget(null)}
          canEditMetode={userRoles.includes("ADMIN")}
          onEditMetode={() => {
            setEditMetodeTarget(detailTarget);
            setDetailTarget(null);
          }}
          onViewBukti={(url) => setBuktiViewerUrl(url)}
        />
      )}

      {/* ⬅️ BARU: render modal Note Kembalian */}
      {noteKembalianTarget && (
        <NoteKembalianModal
          fundRequest={noteKembalianTarget}
          onClose={() => setNoteKembalianTarget(null)}
          onSaved={fetchData}
        />
      )}

      {/* ⬅️ BARU: lightbox foto bukti pengajuan */}
      {buktiViewerUrl && (
        <BuktiLightbox url={buktiViewerUrl} onClose={() => setBuktiViewerUrl(null)} />
      )}
    </DashboardLayout>
  );
}
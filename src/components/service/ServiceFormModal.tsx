"use client";
// src/components/service/ServiceFormModal.tsx

import { useState, useEffect } from "react";
import { useRegisterOverlay } from "@/contexts/OverlayContext";

// Target edit — dibuat longgar (semua opsional) supaya objek ServiceOrder penuh
// tetap bisa dioper langsung tanpa bentrok tipe.
export interface ServiceEditTarget {
  id: string;
  nama?: string | null;
  no_hp?: string | null;
  alamat?: string | null;
  type_laptop?: string | null;
  cpu?: string | null;
  ram?: string | null;
  storage?: string | null;
  kelengkapan?: string | null;
  keluhan?: string | null;
  hasil_analisa?: string | null;
  branch?: string | null;
  //  NEW — field pembayaran (buat mode edit payment)
  payment_amount?: number | null;
  payment_method?: string | null;
  payment_note?: string | null;
  payment_status?: string | null;
  payment_confirmed_at?: string | null; //  NEW — penanda "sudah ada catatan pembayaran"
}

interface ServiceFormModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  editOrder?: ServiceEditTarget | null; // ← kalau diisi → modal jadi mode EDIT
  canEditPayment?: boolean; //  NEW — izinkan edit pembayaran (admin)
}

const EMPTY_FORM = {
  nama: "",
  no_hp: "",
  alamat: "",
  type_laptop: "",
  cpu: "",
  ram: "",
  storage: "",
  kelengkapan: "",
  keluhan: "",
  hasil_analisa: "",
  branch: "UTAMA" as "UTAMA" | "JOGJA", // ← cabang servis, default Utama
};

type FormData = typeof EMPTY_FORM;
type FieldKey = keyof FormData;

const FIELDS: Array<{
  key: FieldKey;
  label: string;
  required?: boolean;
  placeholder?: string;
  type?: "text" | "textarea";
  cols?: number;
}> = [
  // Row 1: pelanggan
  { key: "nama",        label: "Nama Pelanggan",  required: true,  placeholder: "Nama lengkap", cols: 1 },
  { key: "no_hp",       label: "No HP",           required: true,  placeholder: "08xx-xxxx-xxxx", cols: 1 },
  { key: "alamat",      label: "Alamat",           placeholder: "Alamat pelanggan", cols: 2 },
  // Row 2: laptop
  { key: "type_laptop", label: "Type Laptop",      required: true,  placeholder: "cth: Lenovo ThinkPad X1", cols: 1 },
  { key: "cpu",         label: "CPU / Processor",  placeholder: "cth: Intel Core i5-1135G7", cols: 1 },
  { key: "ram",         label: "RAM",              placeholder: "cth: 8GB DDR4", cols: 1 },
  { key: "storage",     label: "Storage",          placeholder: "cth: 256GB SSD", cols: 1 },
  { key: "kelengkapan", label: "Kelengkapan",      placeholder: "cth: Charger, tas, mouse", cols: 2 },
  // Row 3: keluhan
  { key: "keluhan",      label: "Keluhan",          required: true, type: "textarea", placeholder: "Deskripsikan keluhan pelanggan secara detail", cols: 2 },
  { key: "hasil_analisa", label: "Diagnosa Sementara",  type: "textarea", placeholder: "Opsional — bisa diisi teknisi nanti", cols: 2 },
];

export default function ServiceFormModal({ open, onClose, onSuccess, editOrder, canEditPayment }: ServiceFormModalProps) {
  useRegisterOverlay(open);
  const isEdit = !!editOrder;
  //  NEW — payment cuma bisa diedit kalau: mode edit + role admin + order sudah ada pembayaran
  //  CHANGED — pakai payment_confirmed_at, bukan nominal > 0, supaya order Klaim
  //  Garansi (Rp 0) juga bisa diedit jadi berbayar (dan sebaliknya).
  const canPay = isEdit && !!canEditPayment && !!editOrder?.payment_confirmed_at;
  const [form, setForm] = useState<FormData>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Step 1: preview / konfirmasi
  const [step, setStep] = useState<"form" | "confirm">("form");

  //  NEW — state pembayaran (mode edit). amount disimpan sebagai string angka mentah.
  const [pay, setPay] = useState<{ amount: string; method: string; note: string }>({
    amount: "", method: "CASH", note: "",
  });

  // Prefill form saat modal dibuka. Mode edit → isi dari editOrder,
  // mode tambah → reset ke EMPTY_FORM. Jalan tiap `open`/`editOrder` berubah.
  useEffect(() => {
    if (!open) return;
    if (editOrder) {
      setForm({
        nama: editOrder.nama ?? "",
        no_hp: editOrder.no_hp ?? "",
        alamat: editOrder.alamat ?? "",
        type_laptop: editOrder.type_laptop ?? "",
        cpu: editOrder.cpu ?? "",
        ram: editOrder.ram ?? "",
        storage: editOrder.storage ?? "",
        kelengkapan: editOrder.kelengkapan ?? "",
        keluhan: editOrder.keluhan ?? "",
        hasil_analisa: editOrder.hasil_analisa ?? "",
        branch: editOrder.branch === "JOGJA" ? "JOGJA" : "UTAMA",
      });
      //  NEW — prefill payment buat mode edit
      setPay({
        amount: editOrder.payment_amount != null ? String(editOrder.payment_amount) : "",
        method: editOrder.payment_method || "CASH",
        note: editOrder.payment_note || "",
      });
    } else {
      setForm(EMPTY_FORM);
      setPay({ amount: "", method: "CASH", note: "" });
    }
    setStep("form");
    setError("");
  }, [open, editOrder]);

  if (!open) return null;

  const handleChange = (key: FieldKey, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
    setError("");
  };

  const handleNext = () => {
    // Validasi
    if (!form.nama.trim() || !form.no_hp.trim() || !form.type_laptop.trim() || !form.keluhan.trim()) {
      setError("Nama, No HP, Type Laptop, dan Keluhan wajib diisi.");
      return;
    }
    setStep("confirm");
  };

  const handleSubmit = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        editOrder ? `/api/service/${editOrder.id}` : "/api/service",
        {
          method: editOrder ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          // Mode edit kirim action "edit"; mode tambah kirim form apa adanya.
          body: JSON.stringify(
            editOrder
              ? {
                  action: "edit",
                  ...form,
                  ...(canPay ? {
                    edit_payment: true,
                    payment_amount: Number(pay.amount || 0),
                    payment_method: pay.method,
                    payment_note: pay.note,
                  } : {}),
                }
              : form
          ),
        }
      );
      const json = await res.json();
      if (!json.success) throw new Error(json.message);
      setForm(EMPTY_FORM);
      setStep("form");
      onSuccess();
      onClose();
    } catch (e: any) {
      setError(e.message || "Gagal menyimpan formulir");
      setStep("form");
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading) return;
    setForm(EMPTY_FORM);
    setStep("form");
    setError("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={handleClose}
      />

      {/* Modal */}
      <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-[#1a1a2e]">
              {step === "form"
                ? (isEdit ? "Edit Data Servis" : "Buat Formulir Servis")
                : (isEdit ? "Konfirmasi Perubahan" : "Konfirmasi Formulir")}
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {step === "form"
                ? (isEdit ? "Perbarui data pelanggan / laptop yang salah atau berubah" : "Isi data pelanggan dan laptop yang akan diservis")
                : "Periksa kembali data sebelum menyimpan"}
            </p>
          </div>
          <button
            onClick={handleClose}
            disabled={loading}
            className="p-2 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Step indicator */}
        <div className="px-6 pt-3 flex items-center gap-2">
          <div className={`h-1.5 w-16 rounded-full transition-colors ${step === "form" ? "bg-[#1a1a2e]" : "bg-[#1a1a2e]"}`} />
          <div className={`h-1.5 w-16 rounded-full transition-colors ${step === "confirm" ? "bg-[#1a1a2e]" : "bg-gray-200"}`} />
          <span className="text-xs text-gray-400 ml-1">
            {step === "form" ? "Langkah 1: Isi data" : "Langkah 2: Konfirmasi"}
          </span>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {step === "form" ? (
            <div className="grid grid-cols-2 gap-4">
              {/* ── Pilih Cabang (multi-branch) ── */}
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                  Cabang <span className="text-red-500 ml-0.5">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { value: "UTAMA", label: "🏢 Cabang Utama", desc: "Pusat" },
                    { value: "JOGJA", label: "📍 Cabang Jogja", desc: "Jogja" },
                  ] as const).map(o => (
                    <button key={o.value} type="button"
                      onClick={() => handleChange("branch", o.value)}
                      className={`flex flex-col items-start gap-0.5 px-3 py-2.5 rounded-xl border text-left transition ${form.branch === o.value
                        ? "border-[#1a1a2e] bg-[#1a1a2e]/5 ring-2 ring-[#1a1a2e]/15"
                        : "border-gray-200 bg-white hover:border-gray-300"
                        }`}
                    >
                      <span className={`text-sm font-semibold ${form.branch === o.value ? "text-[#1a1a2e]" : "text-gray-600"}`}>{o.label}</span>
                      <span className="text-[10px] text-gray-400">{o.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Sections */}
              <div className="col-span-2">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                  Data Pelanggan
                </p>
              </div>
              {FIELDS.filter(f => ["nama","no_hp","alamat"].includes(f.key)).map(f => (
                <div key={f.key} className={f.cols === 2 ? "col-span-2" : "col-span-1"}>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    {f.label}
                    {f.required && <span className="text-red-500 ml-0.5">*</span>}
                  </label>
                  <input
                    type="text"
                    value={form[f.key]}
                    onChange={e => handleChange(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1a1a2e]/20 focus:border-[#1a1a2e] transition placeholder:text-gray-300"
                  />
                </div>
              ))}

              <div className="col-span-2 pt-2">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                  Data Laptop
                </p>
              </div>
              {FIELDS.filter(f => ["type_laptop","cpu","ram","storage","kelengkapan"].includes(f.key)).map(f => (
                <div key={f.key} className={f.cols === 2 ? "col-span-2" : "col-span-1"}>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    {f.label}
                    {f.required && <span className="text-red-500 ml-0.5">*</span>}
                  </label>
                  <input
                    type="text"
                    value={form[f.key]}
                    onChange={e => handleChange(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1a1a2e]/20 focus:border-[#1a1a2e] transition placeholder:text-gray-300"
                  />
                </div>
              ))}

              <div className="col-span-2 pt-2">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                  Keluhan & Analisa
                </p>
              </div>
              {FIELDS.filter(f => ["keluhan","hasil_analisa"].includes(f.key)).map(f => (
                <div key={f.key} className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    {f.label}
                    {f.required && <span className="text-red-500 ml-0.5">*</span>}
                  </label>
                  <textarea
                    value={form[f.key]}
                    onChange={e => handleChange(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    rows={3}
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1a1a2e]/20 focus:border-[#1a1a2e] transition placeholder:text-gray-300 resize-none"
                  />
                </div>
              ))}

              {/*  NEW — Edit Pembayaran (admin, mode edit, order sudah ada pembayaran) */}
              {canPay && (
                <>
                  <div className="col-span-2 pt-2">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                      Pembayaran
                    </p>
                  </div>
                  <div className="col-span-1">
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Nominal</label>
                    <input
                      inputMode="numeric"
                      value={pay.amount ? Number(pay.amount).toLocaleString("id-ID") : ""}
                      onChange={e => setPay(p => ({ ...p, amount: e.target.value.replace(/\D/g, "") }))}
                      placeholder="0"
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1a1a2e]/20 focus:border-[#1a1a2e] transition placeholder:text-gray-300"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Metode</label>
                    <select
                      value={pay.method}
                      onChange={e => setPay(p => ({ ...p, method: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#1a1a2e]/20 focus:border-[#1a1a2e] transition"
                    >
                      <option value="CASH">Cash / Tunai</option>
                      <option value="TRANSFER">Transfer Bank</option>
                      <option value="QRIS">QRIS</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Catatan Pembayaran</label>
                    <input
                      type="text"
                      value={pay.note}
                      onChange={e => setPay(p => ({ ...p, note: e.target.value }))}
                      placeholder="Opsional"
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1a1a2e]/20 focus:border-[#1a1a2e] transition placeholder:text-gray-300"
                    />
                  </div>
                  {editOrder?.payment_status === "DP" && (
                    <div className="col-span-2 -mt-1">
                      <p className="text-[11px] text-amber-600">Order status DP — ubah nominal di sini hanya memperbarui jumlah yang sudah dibayar; total tagihan & sisa tidak diubah.</p>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            /* STEP 2: Konfirmasi */
                 <div className="space-y-5">
              <ConfirmSection title="Cabang" rows={[
                { label: "Cabang", value: form.branch === "JOGJA" ? "📍 Cabang Jogja" : "🏢 Cabang Utama" },
              ]} />
              <ConfirmSection title="Data Pelanggan" rows={[
                { label: "Nama", value: form.nama },
                { label: "No HP", value: form.no_hp },
                { label: "Alamat", value: form.alamat || "—" },
              ]} />
              <ConfirmSection title="Data Laptop" rows={[
                { label: "Type Laptop", value: form.type_laptop },
                { label: "CPU", value: form.cpu || "—" },
                { label: "RAM", value: form.ram || "—" },
                { label: "Storage", value: form.storage || "—" },
                { label: "Kelengkapan", value: form.kelengkapan || "—" },
              ]} />
              <ConfirmSection title="Keluhan & Analisa" rows={[
                { label: "Keluhan", value: form.keluhan },
                { label: "Diagnosa Sementara", value: form.hasil_analisa || "—" },
              ]} />
              {canPay && (
                <ConfirmSection title="Pembayaran" rows={[
                  { label: "Nominal", value: pay.amount ? `Rp ${Number(pay.amount).toLocaleString("id-ID")}` : "Rp 0" },
                  { label: "Metode", value: pay.method },
                  { label: "Catatan", value: pay.note || "—" },
                ]} />
              )}
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="mt-4 px-3 py-2.5 bg-red-50 border border-red-100 rounded-xl text-sm text-red-600">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between gap-3">
          <button
            onClick={step === "form" ? handleClose : () => setStep("form")}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-gray-800 hover:bg-gray-50 rounded-xl transition"
          >
            {step === "form" ? "Batal" : "← Kembali Edit"}
          </button>

          {step === "form" ? (
            <button
              onClick={handleNext}
              className="px-5 py-2 bg-[#1a1a2e] text-white text-sm font-semibold rounded-xl hover:bg-[#2d2d4a] transition"
            >
              Lanjut Konfirmasi →
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="px-5 py-2 bg-emerald-600 text-white text-sm font-semibold rounded-xl hover:bg-emerald-700 transition disabled:opacity-60 flex items-center gap-2"
            >
              {loading && (
                <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
                </svg>
              )}
              {loading ? "Menyimpan..." : (isEdit ? " Simpan Perubahan" : " Simpan Formulir")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── ConfirmSection helper ─────────────────────────────────────────────────────
function ConfirmSection({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: string }[];
}) {
  return (
    <div>
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">
        {title}
      </p>
      <div className="bg-gray-50 rounded-xl overflow-hidden border border-gray-100">
        {rows.map((r, i) => (
          <div
            key={r.label}
            className={`flex gap-3 px-4 py-2.5 ${i > 0 ? "border-t border-gray-100" : ""}`}
          >
            <span className="text-xs text-gray-500 w-32 flex-shrink-0 font-medium pt-0.5">
              {r.label}
            </span>
            <span className="text-sm text-gray-800 whitespace-pre-wrap break-words min-w-0">
              {r.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
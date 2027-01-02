// src/app/dashboard/laporan-sales-online/buat/page.tsx
"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, ClipboardList, Loader2 } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { CurrencyInput } from "@/components/ui/CurrencyInputField";
import { ErrorBox, PageHeader } from "@/components/laporan-sales-online/LaporanUI";
import {
  fetchApi,
  formatJamWib,
  formatTanggal,
  getErrorMessage,
  MAX_NILAI_CLOSING,
  MAX_PRODUK_LENGTH,
  type SalesDailyReport,
  type SalesReportInput,
  type TodayReportData,
} from "@/lib/laporan-sales-online";

interface FormState {
  ada_closing: boolean | null; // null = belum dipilih
  jumlah_closing: string;
  nilai_closing: number;
  produk_terjual: string;
  prospek_baru: string;
  prospek_follow_up: string;
}

type CountField = "jumlah_closing" | "prospek_baru" | "prospek_follow_up";

const EMPTY_FORM: FormState = {
  ada_closing: null,
  jumlah_closing: "",
  nilai_closing: 0,
  produk_terjual: "",
  prospek_baru: "",
  prospek_follow_up: "",
};

const CLOSING_OPTIONS = [
  { value: true, label: "Ya" },
  { value: false, label: "Tidak" },
];

const INPUT_CLASS =
  "w-full rounded-xl border border-gray-200 bg-white px-3.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-400 disabled:opacity-50 disabled:cursor-not-allowed";

function toForm(report: SalesDailyReport | null): FormState {
  if (!report) return EMPTY_FORM;
  const adaClosing = report.jumlah_closing > 0;
  return {
    ada_closing: adaClosing,
    jumlah_closing: adaClosing ? String(report.jumlah_closing) : "",
    nilai_closing: report.nilai_closing,
    produk_terjual: report.produk_terjual ?? "",
    prospek_baru: String(report.prospek_baru),
    prospek_follow_up: String(report.prospek_follow_up),
  };
}

/** Pesan error pertama yang ditemukan, null kalau form sudah lengkap. */
function validateForm(form: FormState): string | null {
  if (form.ada_closing === null) return "Pilih Ya atau Tidak dulu di bagian Ada closing hari ini.";
  if (form.ada_closing) {
    if (Number(form.jumlah_closing) < 1) return "Jumlah closing wajib diisi minimal 1.";
    if (form.nilai_closing < 1) return "Nilai closing wajib diisi.";
    if (!form.produk_terjual.trim()) return "Produk yang terjual wajib diisi.";
  }
  if (form.prospek_baru === "") return "Prospek baru hari ini wajib diisi. Isi 0 kalau tidak ada.";
  if (form.prospek_follow_up === "") return "Yang masih follow up wajib diisi. Isi 0 kalau tidak ada.";
  return null;
}

function toInput(form: FormState): SalesReportInput {
  return {
    jumlah_closing: form.ada_closing ? Number(form.jumlah_closing) : 0,
    nilai_closing: form.ada_closing ? form.nilai_closing : 0,
    produk_terjual: form.ada_closing ? form.produk_terjual.trim() : null,
    prospek_baru: Number(form.prospek_baru),
    prospek_follow_up: Number(form.prospek_follow_up),
  };
}

/** Satu baris "label : isi". Di HP label ada di atas isian. */
function FormRow({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[13rem_1fr] sm:gap-4 sm:items-center">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-medium text-gray-700">{label}</label>
      ) : (
        <span className="text-sm font-medium text-gray-700">{label}</span>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export default function BuatLaporanPage() {
  const [data, setData] = useState<TodayReportData | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");
      const result = await fetchApi<TodayReportData>("/api/laporan-sales-online/today");
      setData(result);
      setForm(toForm(result.report));
      setFormError("");
      setSavedMessage("");
    } catch (err) {
      setLoadError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      await load();
    };
    void init();
  }, [load]);

  const updateForm = (changes: Partial<FormState>) => {
    setSavedMessage("");
    setForm((prev) => ({ ...prev, ...changes }));
  };

  const chooseClosing = (adaClosing: boolean) =>
    updateForm(
      adaClosing
        ? { ada_closing: true }
        : { ada_closing: false, jumlah_closing: "", nilai_closing: 0, produk_terjual: "" }
    );

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!data) return;
    setSavedMessage("");

    const invalid = validateForm(form);
    setFormError(invalid ?? "");
    if (invalid) return;

    try {
      setSaving(true);
      const report = await fetchApi<SalesDailyReport>("/api/laporan-sales-online", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report_date: data.date, ...toInput(form) }),
      });
      setData((prev) => (prev ? { ...prev, report } : prev));
      setForm(toForm(report));
      setSavedMessage(`Laporan tersimpan pukul ${formatJamWib(report.updated_at)}.`);
    } catch (err) {
      setFormError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const renderCount = (key: CountField, label: string, disabled = false) => (
    <FormRow label={label} htmlFor={key}>
      <input
        id={key}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
        placeholder="0"
        disabled={disabled}
        value={form[key]}
        onChange={(e) => updateForm({ [key]: e.target.value.replace(/\D/g, "") })}
        className={`${INPUT_CLASS} h-11 tabular-nums`}
      />
    </FormRow>
  );

  // Kolom closing baru bisa diisi setelah memilih "Ya".
  const closingDisabled = !form.ada_closing;

  return (
    <DashboardLayout>
      <div className="max-w-2xl mx-auto space-y-4 sm:space-y-5 p-3 sm:p-6 pb-24">
        <PageHeader
          icon={ClipboardList}
          title="Buat Laporan"
          description="Isi sekali sehari. Masih bisa diperbarui sampai pukul 23.59."
          loading={loading}
          onRefresh={load}
        />

        {loadError && <ErrorBox message={loadError} />}

        {!data && loading && (
          <div className="flex items-center justify-center py-20 text-gray-500">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        )}

        {data && (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 sm:px-6 divide-y divide-gray-100"
          >
            <div className="space-y-3 py-5">
              <FormRow label="Tanggal">
                <p className="text-sm font-semibold text-gray-900">{formatTanggal(data.date, "long")}</p>
              </FormRow>
              <FormRow label="Nama">
                <p className="text-sm font-semibold text-gray-900">{data.user_name}</p>
              </FormRow>
            </div>

            <div className="space-y-4 py-5">
              <FormRow label="Ada closing hari ini?">
                <div role="group" aria-label="Ada closing hari ini?" className="grid grid-cols-2 gap-2">
                  {CLOSING_OPTIONS.map((option) => {
                    const active = form.ada_closing === option.value;
                    return (
                      <button
                        key={option.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => chooseClosing(option.value)}
                        className={`h-11 rounded-xl border text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 ${
                          active
                            ? "bg-violet-600 border-violet-600 text-white"
                            : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </FormRow>
              {renderCount("jumlah_closing", "Jumlah closing", closingDisabled)}
              <FormRow label="Nilai closing (Rp)" htmlFor="nilai_closing">
                <CurrencyInput
                  id="nilai_closing"
                  value={form.nilai_closing}
                  max={MAX_NILAI_CLOSING}
                  disabled={closingDisabled}
                  onChange={(value) => updateForm({ nilai_closing: value })}
                  className={`${INPUT_CLASS} h-11 tabular-nums`}
                />
              </FormRow>
              <FormRow label="Produk yang terjual" htmlFor="produk_terjual">
                <textarea
                  id="produk_terjual"
                  rows={3}
                  maxLength={MAX_PRODUK_LENGTH}
                  disabled={closingDisabled}
                  placeholder="Contoh: ThinkPad X280 2 unit, Dell 7490 1 unit"
                  value={form.produk_terjual}
                  onChange={(e) => updateForm({ produk_terjual: e.target.value })}
                  className={`${INPUT_CLASS} py-2.5 resize-y block`}
                />
              </FormRow>
            </div>

            <div className="space-y-4 py-5">
              {renderCount("prospek_baru", "Prospek baru hari ini")}
              {renderCount("prospek_follow_up", "Yang masih follow up")}

              {formError && <ErrorBox message={formError} />}
              {savedMessage && (
                <p role="status" className="flex items-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {savedMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full h-11 rounded-xl bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 disabled:opacity-60 transition-colors flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                {saving ? "Menyimpan..." : data.report ? "Perbarui Laporan" : "Simpan Laporan"}
              </button>
            </div>
          </form>
        )}
      </div>
    </DashboardLayout>
  );
}
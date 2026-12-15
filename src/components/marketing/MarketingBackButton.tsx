"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useAuthUser } from "@/hooks/useAuthUser";
import { MARKETING_NAVBAR_ROLES } from "@/lib/permissions";

const MARKETING_ROLES = new Set<string>(MARKETING_NAVBAR_ROLES as unknown as string[]);

/* ============================================================
   MarketingBackButton — tombol "Kembali" kecil, ghost, dengan
   ikon ArrowLeft. Dipakai di POJOK KIRI ATAS AREA KONTEN tiap
   halaman sub Marketing (audit-marketing, foto-produk + sub,
   posting-produk, barang-siap-jual, laporan-marketing, dll).

   ROLE-AWARE: cuma render buat role Marketing (yang pakai
   MarketingNavbar). Role lain yang kebetulan buka halaman share
   (mis. /dashboard/laptops/ready) nggak ikut kelihatan tombolnya.

   onClick → router.back() dengan fallback kalau nggak ada history.
   ============================================================ */
export default function MarketingBackButton({
  fallbackHref = "/dashboard/marketing",
  label = "Kembali",
  className = "",
}: {
  fallbackHref?: string;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const { user } = useAuthUser();

  const roles =
    Array.isArray(user?.roles) && user.roles.length > 0
      ? user.roles
      : user?.role
        ? [user.role]
        : [];
  const isMarketing = roles.some((r) => MARKETING_ROLES.has(r));

  if (!isMarketing) return null;

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(fallbackHref);
    }
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      aria-label={label}
      className={[
        "group inline-flex items-center gap-1.5 -ml-1 px-2.5 py-1.5 rounded-lg",
        "text-xs font-semibold text-fg-muted hover:text-primary",
        "hover:bg-surface-2 transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
        className,
      ].join(" ")}
    >
      <ArrowLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5" />
      {label}
    </button>
  );
}

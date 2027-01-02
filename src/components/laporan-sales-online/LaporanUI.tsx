// src/components/laporan-sales-online/LaporanUI.tsx
"use client";

import type { ComponentType, ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

type IconType = ComponentType<{ className?: string }>;

export function PageHeader({
  icon: Icon,
  title,
  description,
  loading,
  onRefresh,
}: {
  icon: IconType;
  title: string;
  description: string;
  loading: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex items-start gap-3">
        <span className="mt-0.5 w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-violet-600 flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">{title}</h1>
          <p className="text-gray-500 text-xs sm:text-sm mt-1 max-w-md leading-relaxed">{description}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        aria-label="Refresh data"
        className="flex items-center justify-center gap-1.5 h-10 px-3 sm:px-4 rounded-full text-xs sm:text-sm font-medium bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-60 transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        <span className="hidden sm:inline">Refresh</span>
      </button>
    </div>
  );
}

export function StatTile({
  label,
  value,
  caption,
  icon: Icon,
  iconClass = "bg-violet-50 text-violet-600",
  className = "",
}: {
  label: string;
  value: string;
  caption?: string;
  icon: IconType;
  iconClass?: string;
  className?: string;
}) {
  return (
    <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm px-3.5 py-3 sm:px-4 sm:py-3.5 min-w-0 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-gray-500">{label}</p>
        <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${iconClass}`}>
          <Icon className="w-3.5 h-3.5" />
        </span>
      </div>
      <p className="text-base sm:text-xl font-bold text-gray-900 mt-1 tabular-nums break-words">{value}</p>
      {caption && <p className="text-[11px] text-gray-500 mt-0.5">{caption}</p>}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({ icon: Icon, children }: { icon: IconType; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center px-6 py-12">
      <span className="w-11 h-11 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </span>
      <p className="text-sm text-gray-500 mt-3 max-w-xs">{children}</p>
    </div>
  );
}
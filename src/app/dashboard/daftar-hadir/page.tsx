"use client";

import DashboardLayout from "@/components/layout/DashboardLayout";
import { CalendarDays } from "lucide-react";
import DaftarHadirCalendar from "@/components/attendance/DaftarHadirCalendar";

export default function DaftarHadirPage() {
  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5 sm:space-y-6">
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex w-11 h-11 rounded-2xl bg-gradient-to-br from-[#1a1a2e] to-[#16213e] items-center justify-center shadow-lg shadow-[#1a1a2e]/20 flex-shrink-0">
            <CalendarDays className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight bg-gradient-to-r from-[#1a1a2e] to-[#16213e] bg-clip-text text-transparent">Daftar Hadir</h1>
            <p className="text-xs text-gray-400 mt-1">Klik tanggal untuk lihat kehadiran hari itu</p>
          </div>
        </div>
        <DaftarHadirCalendar />
      </div>
    </DashboardLayout>
  );
}
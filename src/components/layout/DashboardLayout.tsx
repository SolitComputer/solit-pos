"use client";

import Sidebar from "./Sidebar";
import { usePresence } from "@/hooks/usePresence";
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import DeliveryAlertListener from "../preparation/DeliveryAlertListener";
import { HTCallProvider } from "@/contexts/HTCallContext";
import ConfirmDialog from "../ui/ConfirmDialog";
import { MissionSoundNotifier } from "@/components/layout/MissionSoundNotifier";
import { useMissionSound } from "@/hooks/useMissionSound";
import { SellerReminderNotifier } from "@/components/layout/SellerReminderNotifier";
import { ReminderPopupModal } from "@/components/layout/ReminderPopupModal";
import { unlockReminderAudio } from "@/lib/reminderSound";
import PatchNoteFab from "@/components/ui/PatchNoteFab";
import BackButton from "@/components/ui/BackButton";
import { useAuthUser } from "@/hooks/useAuthUser";
import { isPrepSilent } from "@/lib/prepAlarm";
import { expandRolesWithParents, MARKETING_NAVBAR_ROLES } from "@/lib/permissions";
import MarketingNavbar from "@/components/marketing/MarketingNavbar";
import PengajuanDanaNotifier from "@/components/layout/PengajuanDanaNotifier";
import PengajuanDanaExecuteNotifier from "@/components/layout/PengajuanDanaExecuteNotifier";
import ItemLoanNotifier from "@/components/layout/ItemLoanNotifier";
import ItemLoanReminderNotifier from "@/components/layout/ItemLoanReminderNotifier";
import VehiclePendingNotifier from "@/components/layout/VehiclePendingNotifier";
import JurnalChangedNotifier from "@/components/layout/JurnalChangedNotifier";
import SellerFollowupBanner from "@/components/layout/SellerFollowupBanner";

function ScrollRestorer() {
  const pathname = usePathname();
  const positions = useRef<Record<string, number>>({});
  const isFirstVisit = useRef<Record<string, boolean>>({});

  useEffect(() => {
    const saved = positions.current[pathname];
    const firstVisit = !isFirstVisit.current[pathname];

    if (firstVisit) {
      isFirstVisit.current[pathname] = true;
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (saved !== undefined) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: saved, behavior: "instant" });
      });
    }

    const handleScroll = () => { positions.current[pathname] = window.scrollY; };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [pathname]);

  return null;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  usePresence();

  const pathname = usePathname();
  const router = useRouter();
  const isDashboardHome = pathname === "/dashboard";

  // ── userId untuk sound notifier ────────────────────────────────────────────
  // Pakai shared cache dari useAuthUser — tidak fetch terpisah lagi
  const { user: authUser } = useAuthUser();
  const soundUserId = authUser?.id ?? null;

  // ── Role-based global mute: ADMIN/PROGRAMMER/ASISTEN_CEO tidak bunyi apapun ─
  const authUserRoles: string[] = Array.isArray(authUser?.roles) && authUser.roles.length > 0
    ? authUser.roles
    : authUser?.role ? [authUser.role] : [];
  const isSilentAdmin = isPrepSilent(null, expandRolesWithParents(authUserRoles));
  const isMarketingRole = authUserRoles.some(
    (r) => (MARKETING_NAVBAR_ROLES as string[]).includes(r),
  );

  useEffect(() => {
    if (isMarketingRole && pathname === "/dashboard") {
      router.replace("/dashboard/marketing");
    }
  }, [isMarketingRole, pathname, router]);

  // ── Mission sound ──────────────────────────────────────────────────────────
  const { playMissionSound, unlockAudio } = useMissionSound();

  // Ref untuk hindari stale closure di event handler
  const unlockRef = useRef(unlockAudio);
  useEffect(() => { unlockRef.current = unlockAudio; }, [unlockAudio]);

  return (
    <HTCallProvider>
      {/*
       * onClick / onKeyDown / onTouchStart → unlock AudioContext.
       * Interaksi pertama user di mana saja dalam dashboard
       * akan membuka kunci autoplay browser.
       */}
      <div
        className="flex min-h-screen bg-gradient-to-br from-[#F5F6FB] to-[#EEF0FA]"
        onClick={() => { void unlockRef.current(); unlockReminderAudio(); }}
        onKeyDown={() => { void unlockRef.current(); unlockReminderAudio(); }}
        onTouchStart={() => { void unlockRef.current(); unlockReminderAudio(); }}
      >
        <ScrollRestorer />
        {!isMarketingRole && <Sidebar />}
        {!isSilentAdmin && <DeliveryAlertListener />}

        {!isSilentAdmin && (
          <MissionSoundNotifier
            userId={soundUserId}
            unlockAudio={unlockAudio}
            playMissionSound={playMissionSound}
          />
        )}

        <SellerReminderNotifier userId={isSilentAdmin ? null : soundUserId} />
        <ReminderPopupModal userId={soundUserId} />
        <PatchNoteFab />
        <PengajuanDanaNotifier userRoles={authUserRoles} userId={soundUserId} />
        {/* ⬅️ BARU: notif eksekusi — self-gate ke user yang dicentang di
            modal "Akses Eksekusi" (meta.executorIds). Tidak perlu userRoles
            karena akses eksekusi di-manage per-akun, bukan per-role. */}
        <PengajuanDanaExecuteNotifier userId={soundUserId} />
        <ItemLoanNotifier userRoles={authUserRoles} userId={soundUserId} />
        {/* Pengingat 2 hari sekali untuk peminjam yang punya pinjaman APPROVED.
            Self-gate ke user yg sedang login di dalam endpoint — tidak perlu role filter.
            Dibungkus !isSilentAdmin karena pengingatnya diam-diam saja (toast). */}
        <ItemLoanReminderNotifier />
        {/* Notifikasi ACC kendaraan — self-gate ke Kepala Sales di dalam komponen.
            Sengaja TIDAK dibungkus !isSilentAdmin karena Kepala Sales bukan role
            yang dibisukan global. */}
        <VehiclePendingNotifier userRoles={authUserRoles} />
        {/* Notif perubahan jurnal — self-gate ke user yang di-whitelist di
                journal_notif_recipients.enabled (dikelola dari modal "Kelola Notif"
                di Jurnal Umum). Tidak perlu userRoles — API filter per-akun.
                Tidak dibungkus !isSilentAdmin karena tidak bersuara (silent popup). */}
        <JurnalChangedNotifier userId={soundUserId} />
        <div className="flex-1 flex flex-col min-w-0">
          {/* Marketing roles: persistent navbar. Other roles: sidebar + mobile topbar. */}
          {isMarketingRole ? (
            <MarketingNavbar userRoles={authUserRoles} />
          ) : (
            <div className="lg:hidden h-12 bg-white border-b border-gray-100 flex items-center px-4 flex-shrink-0 sticky top-0 z-30">
              {isDashboardHome ? <div className="w-9 ml-12" /> : <BackButton className="ml-12" />}
              <span className="text-sm font-bold text-[#1a1a2e] tracking-tight mx-auto">
                Solit POS
              </span>
              <div className="w-9 ml-12" />
            </div>
          )}

          <main className="flex-1">
            {!isDashboardHome && !isMarketingRole && (
              <div className="hidden lg:flex items-center px-5 pt-1">
                <BackButton />
              </div>
            )}
            <div className="px-4 pb-4 pt-2 lg:px-5 lg:pb-5 lg:pt-2 w-full">
              {/* Peringatan FU Seller — hanya di dashboard utama, hanya untuk PIC */}
              {isDashboardHome && !isSilentAdmin && (
                <div className="mb-4">
                  <SellerFollowupBanner />
                </div>
              )}
              {children}
            </div>
          </main>
        </div>
      </div>

      <ConfirmDialog />
    </HTCallProvider>
  );
}
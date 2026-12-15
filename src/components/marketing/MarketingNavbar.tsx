"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import MarketingStartMenu from "@/components/marketing/MarketingStartMenu";
import BackButton from "@/components/ui/BackButton";
import { useAuthUser } from "@/hooks/useAuthUser";
import { UserRole } from "@/lib/auth";
import SolitBorder from "@/components/solit-coins/SolitBorder";
import type { BorderStyle } from "@/lib/solit-coins/types";

const ROLE_LABELS: Partial<Record<UserRole, string>> = {
  MARKETING: "Marketing",
  KEPALA_MARKETING: "Kepala Marketing",
  PKL_MARKETING: "PKL Marketing",
};

function getInitials(name: string): string {
  return name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

export default function MarketingNavbar({ userRoles }: { userRoles: string[] }) {
  const pathname = usePathname();
  const { user } = useAuthUser();
  const isHome = pathname === "/dashboard" || pathname === "/dashboard/marketing";
  const isFotoProdukDetail = /^\/dashboard\/foto-produk\/[^/]+$/.test(pathname);

  const displayName = user?.name?.split(" ")[0] || "";
  const roleLabel = userRoles
    .map((r) => ROLE_LABELS[r as UserRole])
    .find(Boolean) || "Marketing";
  const photoUrl = user?.profile_photo_url;
  const initials = user?.name ? getInitials(user.name) : "?";

  return (
    <div
      className={[
        "sticky top-0 z-30 h-14 sm:h-16",
        "bg-surface/85 backdrop-blur-xl",
        "border-b border-line",
        "shadow-[0_1px_0_rgba(15,23,42,.03),0_8px_24px_-20px_rgba(15,23,42,.18)]",
        "dark:shadow-[0_1px_0_rgba(255,255,255,.04),0_8px_24px_-20px_rgba(0,0,0,.6)]",
        "flex items-center justify-between px-4 sm:px-8 lg:px-10 shrink-0",
      ].join(" ")}
    >
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <MarketingStartMenu userRoles={userRoles} />
        {!isHome && !isFotoProdukDetail && <BackButton />}
      </div>

      {/* Profile button */}
      <Link
        href="/dashboard/profile"
        className={[
          "group flex items-center gap-2 sm:gap-2.5 rounded-xl pl-1.5 pr-2 sm:pr-2.5 py-1 -mr-1",
          "border border-transparent hover:border-line",
          "transition-all duration-150 hover:bg-surface-2",
        ].join(" ")}
      >
        {/* Avatar */}
        {(() => {
          const avatar = (
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-primary flex items-center justify-center text-white text-xs font-bold overflow-hidden shrink-0 ring-2 ring-primary/20 group-hover:ring-primary/45 transition-all duration-150 shadow-[0_4px_12px_-4px_rgb(var(--primary-glow)/0.55)]">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={user?.name || ""}
                  className="w-full h-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
          );
          return user?.equipped_border
            ? <span className="shrink-0 relative flex items-center justify-center"><SolitBorder style={user.equipped_border.style as BorderStyle} thickness={2} ornament={false}>{avatar}</SolitBorder></span>
            : avatar;
        })()}

        {/* Name + role — hidden on small screens */}
        <div className="hidden sm:flex flex-col items-end min-w-0">
          <span className="text-xs font-bold text-fg truncate max-w-[140px] leading-tight group-hover:text-primary transition-colors duration-150">
            {displayName}
          </span>
          <span className="text-[10px] font-bold leading-tight text-primary bg-primary/10 px-1.5 py-[1px] rounded-full mt-0.5">
            {roleLabel}
          </span>
        </div>
      </Link>
    </div>
  );
}

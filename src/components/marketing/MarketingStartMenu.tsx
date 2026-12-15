"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { Menu, X, Home, Moon, Sun, LogOut, Search } from "lucide-react";
import { invalidateAuthCache } from "@/hooks/useAuthUser";
import { getMenuGroupsForRole, type MenuGroup } from "@/components/layout/Sidebar";

export default function MarketingStartMenu({
  userRoles,
}: {
  userRoles: string[];
}) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  const isDark = mounted && resolvedTheme === "dark";

  const groups = useMemo<MenuGroup[]>(
    () => (userRoles.length > 0 ? getMenuGroupsForRole(userRoles) : []),
    [userRoles],
  );

  const totalItems = useMemo(
    () => groups.reduce((sum, g) => sum + g.items.length, 0),
    [groups],
  );

  const query = searchQuery.trim().toLowerCase();
  const filteredGroups = useMemo<MenuGroup[]>(() => {
    if (!query) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => it.name.toLowerCase().includes(query)),
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  useEffect(() => {
    if (open) {
      setSearchQuery("");
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleClick = (e: MouseEvent) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("mousedown", handleClick);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("mousedown", handleClick);
    };
  }, [open]);

  const handleLogout = async () => {
    invalidateAuthCache();
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  };

  return (
    <div className="relative">
      {/* Tombol Menu */}
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        className={[
          "group flex items-center gap-2 sm:gap-2.5 pr-1.5 sm:pr-2 py-1 rounded-xl",
          "transition-all duration-150",
          open ? "text-primary" : "text-fg hover:text-primary",
        ].join(" ")}
        aria-label="Buka menu"
        aria-expanded={open}
      >
        <div
          className={[
            "w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center border transition-all duration-150",
            open
              ? "bg-primary text-primary-fg border-primary shadow-[0_6px_16px_-8px_rgb(var(--primary-glow)/0.7)]"
              : "bg-primary/10 border-primary/20 hover:bg-primary/15 group-hover:border-primary/40",
          ].join(" ")}
        >
          {open ? (
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          ) : (
            <Menu className="w-4 h-4 sm:w-5 sm:h-5 text-primary" />
          )}
        </div>
        <span className="text-base sm:text-lg font-bold tracking-tight">
          Menu
        </span>
      </button>

      {/* Popup Panel */}
      {open && (
        <div
          ref={panelRef}
          className={[
            "absolute left-0 top-full mt-3 z-50",
            "w-[min(640px,calc(100vw-2rem))] sm:w-[640px]",
            "max-h-[min(80vh,720px)]",
            "rounded-2xl bg-surface border border-line",
            "shadow-[0_24px_60px_-20px_rgba(15,23,42,.28),0_4px_16px_-6px_rgba(15,23,42,.08)]",
            "dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,.75),0_4px_16px_-6px_rgba(0,0,0,.4)]",
            "overflow-hidden flex flex-col",
          ].join(" ")}
          style={{
            animation: "startMenuIn 200ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          <style>{`
            @keyframes startMenuIn {
              from { opacity: 0; transform: translateY(-8px) scale(0.98); }
              to   { opacity: 1; transform: translateY(0) scale(1); }
            }
          `}</style>

          {/* Header + Search — ada aksen glow halus di atas */}
          <div className="relative px-4 pt-4 pb-3 shrink-0 space-y-3 border-b border-line bg-gradient-to-b from-primary/[0.04] to-transparent">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-primary shadow-[0_0_8px_rgb(var(--primary-glow)/0.8)]" />
                <span className="text-xs font-bold text-fg uppercase tracking-wider">
                  Semua Menu
                </span>
              </div>
              <span className="text-[10px] font-semibold text-fg-muted bg-surface-2 border border-line px-2.5 py-0.5 rounded-full">
                {totalItems} menu
              </span>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-fg-subtle pointer-events-none" />
              <input
                ref={searchRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari menu..."
                className="w-full pl-9 pr-9 py-2.5 text-xs font-medium bg-surface border border-line rounded-xl outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/15 transition-all placeholder:text-fg-subtle"
              />
              {searchQuery && (
                <button
                  onClick={() => {
                    setSearchQuery("");
                    searchRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-2 transition-colors"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Groups */}
          <div className="overflow-y-auto flex-1 min-h-0 px-3 pt-3 pb-3 scroll-smooth">
            {filteredGroups.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-surface-2 border border-line flex items-center justify-center mb-3">
                  <Search className="w-5 h-5 text-fg-subtle" />
                </div>
                <p className="text-xs font-semibold text-fg">
                  Menu tidak ditemukan
                </p>
                <p className="text-[10px] text-fg-muted mt-0.5">
                  Coba kata kunci lain
                </p>
              </div>
            ) : (
              filteredGroups.map((group) => (
                <div key={group.label} className="mb-3.5 last:mb-1">
                  <h4 className="text-[10px] font-bold text-fg-muted uppercase tracking-[0.1em] px-2 mb-1.5">
                    {group.label}
                  </h4>
                  <div className="grid grid-cols-2 gap-1">
                    {group.items.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setOpen(false)}
                        className="group/item flex items-center gap-2.5 rounded-xl px-2 py-2 transition-all duration-150 hover:bg-primary/[0.07] cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 text-primary transition-all duration-150 group-hover/item:bg-primary group-hover/item:text-primary-fg group-hover/item:shadow-[0_6px_14px_-8px_rgb(var(--primary-glow)/0.7)] group-hover/item:scale-[1.04]">
                          {item.icon}
                        </div>
                        <span className="text-[11px] font-semibold text-fg truncate group-hover/item:text-primary transition-colors duration-150">
                          {item.name}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Quick Actions */}
          <div className="px-3 py-2.5 flex flex-col gap-0.5 shrink-0 border-t border-line bg-surface-2/40">
            <Link
              href="/dashboard"
              onClick={() => setOpen(false)}
              className="group/qa flex items-center gap-2.5 rounded-xl px-2 py-2 text-xs font-semibold text-fg hover:bg-primary/[0.07] hover:text-primary transition-colors"
            >
              <div className="w-8 h-8 rounded-lg bg-surface border border-line flex items-center justify-center shrink-0 group-hover/qa:border-primary/30 group-hover/qa:bg-primary/10 transition-colors">
                <Home className="w-3.5 h-3.5 text-fg-muted group-hover/qa:text-primary transition-colors" />
              </div>
              Dashboard Utama
            </Link>

            <button
              onClick={() => setTheme(isDark ? "light" : "dark")}
              className="group/qa flex items-center gap-2.5 rounded-xl px-2 py-2 text-xs font-semibold text-fg hover:bg-primary/[0.07] hover:text-primary transition-colors w-full text-left"
            >
              <div className="w-8 h-8 rounded-lg bg-surface border border-line flex items-center justify-center shrink-0 group-hover/qa:border-primary/30 group-hover/qa:bg-primary/10 transition-colors">
                {isDark ? (
                  <Sun className="w-3.5 h-3.5 text-fg-muted group-hover/qa:text-primary transition-colors" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-fg-muted group-hover/qa:text-primary transition-colors" />
                )}
              </div>
              {isDark ? "Mode Terang" : "Mode Gelap"}
            </button>

            <button
              onClick={handleLogout}
              className="group/qa flex items-center gap-2.5 rounded-xl px-2 py-2 text-xs font-semibold text-fg hover:bg-red-500/10 hover:text-red-500 transition-colors w-full text-left"
            >
              <div className="w-8 h-8 rounded-lg bg-surface border border-line flex items-center justify-center shrink-0 group-hover/qa:border-red-500/30 group-hover/qa:bg-red-500/10 transition-colors">
                <LogOut className="w-3.5 h-3.5 text-fg-muted group-hover/qa:text-red-500 transition-colors" />
              </div>
              Keluar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

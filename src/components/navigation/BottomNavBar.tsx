"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Users, LayoutGrid, MessageCircle, User, Wallet } from "lucide-react";
import { useChatContext } from "@/contexts/ChatContext";
import { useOverlay } from "@/contexts/OverlayContext";

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutGrid },
  { label: "Cashflow", href: "/dashboard/cashflow-pribadi", icon: Wallet },
  { label: "Sosial", href: "/dashboard/social", icon: Users },
  { label: "Group Chat", href: "#", icon: MessageCircle },
  { label: "Profil", href: "/dashboard/profile", icon: User },
];

function isActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

// Deteksi dark mode (html.dark) untuk warna inline/SVG yang tak terjangkau globals.css
function useIsDark() {
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const update = () => setIsDark(el.classList.contains("dark"));
    update();
    const obs = new MutationObserver(update);
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return isDark;
}

export default function BottomNavBar() {
  const pathname = usePathname();
  const { openGroupChat, setOpenGroupChat } = useChatContext();
  const { isOverlayOpen } = useOverlay();
  const isDark = useIsDark();

  const [pressedIdx, setPressedIdx] = useState<number | null>(null);
  const [burst, setBurst] = useState<{ idx: number; id: number } | null>(null);
  const burstIdRef = useRef(0);

  if (isOverlayOpen) return null;

  const activeIndex = NAV_ITEMS.findIndex(({ label, href }) => {
    const isGroupChat = label === "Group Chat";
    return isGroupChat ? openGroupChat : isActive(pathname, href);
  });

  const ActiveIcon = activeIndex >= 0 ? NAV_ITEMS[activeIndex].icon : null;

  return (
    <>
      <style jsx global>{`
        @keyframes tapRippleInner {
          0% { transform: scale(0); opacity: 0.45; }
          100% { transform: scale(2.1); opacity: 0; }
        }
        @keyframes tapRippleOuter {
          0% { transform: scale(0); opacity: 0.25; }
          100% { transform: scale(3.1); opacity: 0; }
        }
        @keyframes bubblePop {
          0% { transform: scale(0.5); opacity: 0; }
          55% { transform: scale(1.22); opacity: 1; }
          78% { transform: scale(0.94); }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes bubbleGlow {
          0%, 100% { box-shadow: 0 8px 20px rgba(91, 75, 245, 0.28), 0 0 0 0 rgba(91, 75, 245, 0.35); }
          50% { box-shadow: 0 8px 26px rgba(91, 75, 245, 0.4), 0 0 0 7px rgba(91, 75, 245, 0.08); }
        }
        @keyframes tapWiggle {
          0% { transform: scale(1) rotate(0deg); }
          35% { transform: scale(0.86) rotate(-8deg); }
          70% { transform: scale(0.92) rotate(5deg); }
          100% { transform: scale(0.9) rotate(0deg); }
        }
      `}</style>

      <nav
        className={`
          md:hidden
          fixed bottom-0 left-0 right-0 z-30
          w-full ${isDark ? "bg-[#101827]/95" : "bg-white/95"}
          backdrop-blur-xl
          rounded-t-[26px]
          shadow-[0_-8px_30px_rgba(0,0,0,0.08)]
          pb-[env(safe-area-inset-bottom)]
          pt-1
        `}
        style={{
          borderTop: isDark ? "1px solid #1e2a40" : "1px solid rgba(240,240,245,0.8)",
        }}
      >
        <div className="relative w-full">
          {activeIndex >= 0 && (
            <div
              className="absolute top-0 left-0 h-full pointer-events-none transition-transform duration-[380ms] ease-[cubic-bezier(0.3,1.5,0.5,1)] z-20"
              style={{
                width: `${100 / NAV_ITEMS.length}%`,
                transform: `translateX(${activeIndex * 100}%)`,
              }}
            >
              <div
                key={activeIndex}
                style={{ animation: "bubblePop 0.42s cubic-bezier(0.34,1.56,0.64,1) both" }}
              >
                <svg
                  viewBox="0 0 100 32"
                  preserveAspectRatio="none"
                  fill={isDark ? "#101827" : "#ffffff"}
                  className="absolute -top-[21px] left-1/2 -translate-x-1/2 w-[86px] h-[22px] pointer-events-none"
                  style={{ filter: "drop-shadow(0 -3px 6px rgba(0,0,0,0.03))" }}
                >
                  <path d="M 0 32 C 22 32 28 3 50 3 C 72 3 78 32 100 32 Z" />
                </svg>

                {/* Elevated Circular Button — className sekarang SATU BARIS, aman dari styled-jsx transform */}
                <div
                  className="absolute -top-[23px] left-1/2 -translate-x-1/2 w-[52px] h-[52px] rounded-full bg-gradient-to-br from-[#6d28d9] via-[#5b4bf5] to-[#4338ca] flex items-center justify-center"
                  style={{ animation: "bubbleGlow 2.2s ease-in-out infinite" }}
                >
                  {ActiveIcon && (
                    <ActiveIcon
                      size={23}
                      strokeWidth={2.4}
                      className="text-white transition-transform duration-200"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="relative flex items-center justify-around h-[58px] px-1">
            {NAV_ITEMS.map(({ label, href, icon: Icon }, idx) => {
              const isGroupChat = label === "Group Chat";
              const active = idx === activeIndex;

              return (
                <Link
                  key={label}
                  href={isGroupChat ? "#" : href}
                  onClick={(e) => {
                    if (isGroupChat) {
                      e.preventDefault();
                      setOpenGroupChat(!openGroupChat);
                    }
                    burstIdRef.current += 1;
                    setBurst({ idx, id: burstIdRef.current });
                  }}
                  onPointerDown={() => setPressedIdx(idx)}
                  onPointerUp={() => setPressedIdx(null)}
                  onPointerLeave={() => setPressedIdx(null)}
                  onPointerCancel={() => setPressedIdx(null)}
                  title={label}
                  className="relative z-10 flex flex-1 h-full flex-col items-center justify-end pb-1.5 pt-1 select-none"
                >
                  <div
                    className={`relative flex items-center justify-center transition-all duration-200 ${
                      active ? "opacity-0 -translate-y-2 pointer-events-none h-3" : "opacity-100 translate-y-0 h-6"
                    }`}
                  >
                    {burst?.idx === idx && (
                      <>
                        <span
                          key={`in-${burst.id}`}
                          className={`absolute w-8 h-8 rounded-full pointer-events-none ${
                            isDark ? "bg-violet-400/30" : "bg-violet-500/25"
                          }`}
                          style={{ animation: "tapRippleInner 0.4s ease-out forwards" }}
                        />
                        <span
                          key={`out-${burst.id}`}
                          onAnimationEnd={() => setBurst(null)}
                          className={`absolute w-8 h-8 rounded-full pointer-events-none ${
                            isDark ? "bg-violet-400/20" : "bg-violet-500/15"
                          }`}
                          style={{ animation: "tapRippleOuter 0.5s ease-out 90ms forwards" }}
                        />
                      </>
                    )}
                    <Icon
                      size={21}
                      strokeWidth={1.8}
                      className="relative text-gray-400 transition-transform duration-150 ease-out"
                      style={
                        pressedIdx === idx
                          ? { animation: "tapWiggle 0.28s ease-out forwards" }
                          : undefined
                      }
                    />
                  </div>

                  <span
                    className={`text-[10px] sm:text-[11px] tracking-tight transition-all duration-300 delay-75 truncate max-w-[76px] ${
                      active
                        ? "font-bold text-gray-900 mt-1 scale-105 translate-y-0 opacity-100"
                        : "font-medium text-gray-400 mt-0.5 translate-y-[2px] opacity-70"
                    }`}
                  >
                    {label}
                  </span>
                </Link>
              );
            })}
          </div>

          <div className="w-28 h-1 bg-gray-300/80 rounded-full mx-auto mb-1.5 mt-0.5" />
        </div>
      </nav>
    </>
  );
}
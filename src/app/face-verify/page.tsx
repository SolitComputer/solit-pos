"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { ReactNode, CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import * as faceapi from "face-api.js";
import { startAuthentication, browserSupportsWebAuthn, platformAuthenticatorIsAvailable } from "@simplewebauthn/browser";
import { resolveBranchByLocation, ATTENDANCE_RADIUS_METERS } from "@/lib/attendanceLocations"; // ✅ NEW — geofence multi-cabang

type Stage =
  | "loading" | "checking" | "location" | "enroll" | "verify"
  | "enrolling" | "verifying" | "success" | "error"
  | "out-of-range" | "out-of-time" | "no-camera" | "day-off" | "gps-denied"
  | "gps-weak"
  | "early-checkout-request"
  | "face-conflict";

const MAX_ATTEMPTS = 5;
const AUTO_CAPTURE_CONFIDENCE = 0.75;
const HOLD_FRAMES = 3;
const DETECTION_INPUT_SIZE = 224;

// ✅ NEW — ambang kualitas gambar sebelum boleh auto-capture.
// Brightness rata-rata 0–255; di bawah MIN = terlalu gelap, di atas MAX = silau/overexposed.
const MIN_BRIGHTNESS = 55;      // di bawah ini → minta cari tempat lebih terang
const MAX_BRIGHTNESS = 235;     // di atas ini → terlalu silau/backlight
// Ketajaman (variance Laplacian). Makin kecil makin blur. Nilai ini empiris
// untuk video 640×480; turunkan kalau device bagus sering kena "blur".
const MIN_SHARPNESS = 12;
// Berapa frame berturut-turut gambar harus "bagus" sebelum auto-capture jalan.
const QUALITY_HOLD_FRAMES = 2;

// ✅ Koordinat per cabang pindah ke src/lib/attendanceLocations.ts (UTAMA/Depok & JOGJA).
// MAX_DISTANCE_METERS di sini dipakai untuk TAMPILAN saja (teks "radius 50m",
// bar jarak di layar out-of-range). Nilainya ikut lib supaya tidak bisa beda.
const MAX_DISTANCE_METERS = ATTENDANCE_RADIUS_METERS;
const GPS_ACCEPT_ACCURACY_METERS = 100;
const GPS_ACCURACY_FALLBACK_METERS = 200;
const GPS_MAX_WAIT_MS = 20000;
// Posisi "di luar radius" baru langsung dipercaya kalau akurasinya sebagus ini.
const GPS_CONFIDENT_ACCURACY_METERS = 30;
const GPS_NETWORK_ONLY_THRESHOLD_METERS = 800;
const GPS_EARLY_BAIL_SAMPLES = 3;
const SHIFT_CONFIG_CLIENT = {
  PAGI: { startH: 7, startM: 30, endH: 12, endM: 0 },
  SORE: { startH: 14, startM: 0, endH: 18, endM: 0 },
} as const;

type ShiftType = keyof typeof SHIFT_CONFIG_CLIENT;

function ts() {
  return new Date().toLocaleTimeString("id-ID", { hour12: false });
}

// ✅ NEW — analisis kualitas frame kamera (brightness + ketajaman) langsung di
// browser, TANPA kirim gambar ke mana pun. Menggambar video ke canvas kecil
// (sampling) lalu menghitung rata-rata luminance & variance Laplacian.
type FrameQuality = { ok: boolean; brightness: number; sharpness: number; reason: "DARK" | "BRIGHT" | "BLUR" | "OK" };
function analyzeFrameQuality(
  video: HTMLVideoElement,
  work: HTMLCanvasElement
): FrameQuality | null {
  const W = 160, H = 120; // kecil = cepat, cukup untuk estimasi kualitas
  if (video.videoWidth === 0) return null;
  work.width = W; work.height = H;
  const ctx = work.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);

  // Luminance grayscale per pixel
  const gray = new Float32Array(W * H);
  let sum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[p] = lum;
    sum += lum;
  }
  const brightness = sum / (W * H);

  // Ketajaman: variance dari Laplacian 4-tetangga (makin besar makin tajam)
  let lapSum = 0, lapSqSum = 0, n = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = y * W + x;
      const lap = 4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - W] - gray[idx + W];
      lapSum += lap; lapSqSum += lap * lap; n++;
    }
  }
  const mean = lapSum / n;
  const sharpness = lapSqSum / n - mean * mean; // variance

  let reason: FrameQuality["reason"] = "OK";
  let ok = true;
  if (brightness < MIN_BRIGHTNESS) { ok = false; reason = "DARK"; }
  else if (brightness > MAX_BRIGHTNESS) { ok = false; reason = "BRIGHT"; }
  else if (sharpness < MIN_SHARPNESS) { ok = false; reason = "BLUR"; }

  return { ok, brightness, sharpness, reason };
}

function detectOS(): "android" | "ios" | "other" {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  return "other";
}

type AttendanceTimeResult =
  | { allowed: true; reason: "OPEN" | "EARLY_OVERTIME"; openAt: string; closeAt: string }
  | { allowed: false; reason: "TOO_LATE"; openAt: string; closeAt: string };

function isAttendanceTimeClient(shift: ShiftType): AttendanceTimeResult {
  const cfg = SHIFT_CONFIG_CLIENT[shift];
  const nowUTC = new Date();
  const wibMs = nowUTC.getTime() + 7 * 60 * 60 * 1000;
  const nowWIB = new Date(wibMs);
  const total = nowWIB.getUTCHours() * 60 + nowWIB.getUTCMinutes();
  const start = cfg.startH * 60 + cfg.startM;
  const end = cfg.endH * 60 + cfg.endM;
  const pad = (n: number) => String(n).padStart(2, "0");
  const openAt = `${pad(cfg.startH)}:${pad(cfg.startM)} WIB`;
  const closeAt = `${pad(cfg.endH)}:${pad(cfg.endM)} WIB`;
  // ✅ FIX (poin 2): absen sebelum jam mulai TIDAK LAGI diblokir — otomatis
  // jadi lemburan (lihat lib/overtimeEngine.ts).
  if (total > end) return { allowed: false, reason: "TOO_LATE", openAt, closeAt };
  if (total < start) return { allowed: true, reason: "EARLY_OVERTIME", openAt, closeAt };
  return { allowed: true, reason: "OPEN", openAt, closeAt };
}

type LogType = "info" | "ok" | "warn" | "err";
interface LogEntry { time: string; msg: string; type: LogType }
interface GpsCoords { latitude: number; longitude: number; accuracy: number }

/* ============================================================================
 * UI PRIMITIVES
 * Komponen kecil & reusable di bawah ini menggantikan JSX yang tadinya
 * di-copy-paste di banyak "stage" (day-off, gps-denied, gps-weak, no-camera,
 * dst). Tidak ada satupun logic/hook di komponen utama yang berubah — ini
 * murni penataan ulang tampilan supaya konsisten & gampang dirawat.
 * ==========================================================================*/

function Spinner({ size = 14 }: { size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        border: "1.5px solid rgba(255,255,255,0.2)",
        borderTop: "1.5px solid var(--accent)",
        borderRadius: "50%",
        animation: "spin 0.7s linear infinite",
      }}
    />
  );
}

function LoadingLabel({ text }: { text: string }) {
  return (
    <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
      <Spinner />
      {text}
    </span>
  );
}

function PrimaryButton({
  onClick, disabled, loading, loadingText, children, style,
}: {
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  loadingText?: string;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <button className="btn-main" onClick={onClick} disabled={disabled} style={style}>
      {loading ? <LoadingLabel text={loadingText ?? "Memproses..."} /> : children}
    </button>
  );
}

function GhostButton({
  onClick, disabled, children, style,
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <button className="btn-ghost" onClick={onClick} disabled={disabled} style={style}>
      {children}
    </button>
  );
}

type Tone = "amber" | "red" | "orange";

const TONE: Record<Tone, { fg: string; iconBg: string; iconBorder: string; cardBg: string; cardBorder: string }> = {
  amber: {
    fg: "#fbbf24",
    iconBg: "rgba(251,191,36,0.1)", iconBorder: "rgba(251,191,36,0.3)",
    cardBg: "rgba(251,191,36,0.06)", cardBorder: "rgba(251,191,36,0.25)",
  },
  red: {
    fg: "var(--err)",
    iconBg: "rgba(248,113,113,0.1)", iconBorder: "rgba(248,113,113,0.3)",
    cardBg: "rgba(248,113,113,0.06)", cardBorder: "rgba(248,113,113,0.25)",
  },
  orange: {
    fg: "#fb923c",
    iconBg: "rgba(251,146,60,0.1)", iconBorder: "rgba(251,146,60,0.3)",
    cardBg: "rgba(251,146,60,0.06)", cardBorder: "rgba(251,146,60,0.25)",
  },
};

function IconBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const t = TONE[tone];
  return (
    <div className="state-icon" style={{ background: t.iconBg, border: `0.5px solid ${t.iconBorder}` }}>
      {children}
    </div>
  );
}

/**
 * Kartu status generik: icon bulat + judul + body text, dipakai di semua
 * "state screen" (day-off, no-camera, gps-denied, gps-weak, out-of-time,
 * early-checkout-request). `children` (kalau ada) dirender SETELAH body,
 * masih di dalam kartu yang sama (mis. schedule-pill atau kotak instruksi),
 * dan otomatis memberi jarak (marginBottom) di bawah body — sama seperti
 * versi asli, tapi sekarang konsisten di semua tempat.
 */
function StatusPanel({
  tone, icon, title, body, children, variant = "card",
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  body?: ReactNode;
  children?: ReactNode;
  variant?: "card" | "time-gate";
}) {
  const t = TONE[tone];
  const className = variant === "time-gate" ? "time-gate-card" : "state-card";
  const cardStyle: CSSProperties | undefined =
    variant === "card" ? { background: t.cardBg, border: `0.5px solid ${t.cardBorder}` } : undefined;

  return (
    <div className={className} style={cardStyle}>
      <IconBadge tone={tone}>{icon}</IconBadge>
      <div className="state-title">{title}</div>
      {body !== undefined && (
        <div className="state-body" style={children ? { marginBottom: 16 } : undefined}>{body}</div>
      )}
      {children}
    </div>
  );
}

function SchedulePill({
  label, shift, openAt, closeAt,
}: { label: string; shift: string; openAt: string; closeAt: string }) {
  return (
    <div className="schedule-pill">
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
        {label} {shift}:{" "}
        <span style={{ color: "rgba(255,255,255,0.8)", fontWeight: 500 }}>{openAt}</span>
        <span className="clock-colon"> – </span>
        <span style={{ color: "rgba(255,255,255,0.8)", fontWeight: 500 }}>{closeAt} WIB</span>
      </div>
    </div>
  );
}

function GpsPing() {
  return (
    <div className="gps-ping">
      <div className="gps-ping-dot" />
      <div className="gps-ping-ring" />
    </div>
  );
}

/* ------------------------------- Icons ------------------------------- */

function IconCalendarCheck() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fb923c" strokeWidth={1.5}>
      <rect x="3" y="5" width="18" height="16" rx="3" strokeLinejoin="round" />
      <path strokeLinecap="round" d="M3 10h18M8 3v4M16 3v4" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 15.5l2 2 4-4.5" />
    </svg>
  );
}

function IconClock() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function IconNoCamera() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round"
        d="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z" />
      <line x1="3" y1="3" x2="21" y2="21" stroke="#fbbf24" strokeWidth={1.5} strokeLinecap="round" />
    </svg>
  );
}

function IconLocationPin({
  size = 26, stroke = "currentColor", strokeWidth = 1.5, slashed = false, style,
}: { size?: number; stroke?: string; strokeWidth?: number; slashed?: boolean; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={strokeWidth} style={style}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a2 2 0 01-2.828 0l-4.244-4.243a8 8 0 1111.314 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
      {slashed && <line x1="4" y1="4" x2="20" y2="20" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" />}
    </svg>
  );
}

function IconAlertCircle({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="var(--err)" strokeWidth={1.5}>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

function IconArrowRight({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
    </svg>
  );
}

function IconExternalLink({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
    </svg>
  );
}

/* --------------------------- Composite blocks --------------------------- */

// ✅ Direvisi lagi — sekarang full flexbox (bukan position:absolute) supaya
// tombol "Ganti akun" otomatis turun ke baris baru kalau ruang sempit
// (flexWrap), bukan menimpa nama/badge. Props & perilaku onClick tetap
// identik dengan versi sebelumnya.
function UserIdentityCard({
  name, role, shift, onLogout,
}: { name: string; role: string; shift: string; onLogout: () => void }) {
  return (
    <div style={{
      background: "linear-gradient(135deg, rgba(30, 58, 138, 0.35) 0%, rgba(15, 23, 42, 0.65) 100%)",
      border: "1px solid rgba(96, 165, 250, 0.35)",
      borderRadius: 14,
      padding: "14px 16px",
      marginBottom: 16,
      boxShadow: "0 8px 24px -6px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.1)",
    }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: "1 1 190px" }}>
          <div style={{
            width: 40, height: 40, borderRadius: "50%", flexShrink: 0,
            background: "rgba(96,165,250,0.15)", border: "1px solid rgba(96,165,250,0.4)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#93c5fd" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
          </div>

          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 10, fontWeight: 600, color: "rgba(147,197,253,0.85)", letterSpacing: 0.5, textTransform: "uppercase", marginBottom: 2 }}>
              Anda akan absen sebagai
            </div>
            <div className="identity-name" style={{
              fontWeight: 700, color: "#ffffff", letterSpacing: 0.1,
              lineHeight: 1.25, marginBottom: 6,
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            }}>
              {name}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, flexWrap: "wrap", rowGap: 6 }}>
              <span style={{ background: "rgba(255,255,255,0.08)", border: "0.5px solid rgba(255,255,255,0.12)", padding: "2px 8px", borderRadius: 6, fontWeight: 500, color: "rgba(255,255,255,0.75)" }}>
                {role}
              </span>
              <span style={{ background: "rgba(45,212,191,0.1)", border: "0.5px solid rgba(45,212,191,0.3)", padding: "2px 8px", borderRadius: 6, fontWeight: 500, color: "var(--accent)" }}>
                Shift {shift}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          style={{
            flexShrink: 0,
            marginLeft: "auto",
            display: "flex", alignItems: "center", gap: 4,
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 7, padding: "4px 8px",
            color: "rgba(255,255,255,0.5)", fontSize: 10, fontWeight: 500,
            cursor: "pointer", transition: "all 0.15s ease",
          }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 15l-3-3m0 0l3-3m-3 3h12M15 5h4a2 2 0 012 2v10a2 2 0 01-2 2h-4" />
          </svg>
          Ganti akun
        </button>
      </div>
    </div>
  );
}

function BiometricButton({
  eligible, supported, busy, enrolled, error, onClick,
}: {
  eligible: boolean;
  supported: boolean | null;
  busy: boolean;
  enrolled: boolean;
  error: string | null;
  onClick: () => void;
}) {
  if (!eligible) return null;
  const isSupported = supported === true;

  return (
    <div style={{ marginTop: 14, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <div style={{ flex: 1, height: 1, background: "var(--line-soft)" }} />
        <span style={{ fontFamily: "var(--mono)", fontSize: 9, color: "var(--text-faint)", letterSpacing: 1 }}>ATAU</span>
        <div style={{ flex: 1, height: 1, background: "var(--line-soft)" }} />
      </div>
      <PrimaryButton
        disabled={!isSupported || busy}
        onClick={onClick}
        loading={busy}
        loadingText="Memproses sidik jari..."
        style={!isSupported ? { opacity: 0.4, cursor: "not-allowed" } : undefined}
      >
        {isSupported ? (enrolled ? "Absen dengan Sidik Jari" : "Daftarkan Sidik Jari Dulu →") : "Sidik Jari (device tidak mendukung)"}
      </PrimaryButton>
      {error && <div style={{ fontSize: 11, color: "var(--err)", textAlign: "center", marginTop: 8 }}>{error}</div>}
    </div>
  );
}

/* ============================================================================
 * MAIN COMPONENT
 * Semua state, refs, useEffect, dan useCallback di bawah ini SAMA PERSIS
 * dengan versi sebelumnya — tidak ada perubahan logic. Yang berubah hanya
 * bagian JSX (return) di paling bawah, yang sekarang pakai komponen-komponen
 * di atas supaya tidak ada lagi markup yang di-copy-paste.
 * ==========================================================================*/

export default function FaceVerifyPage() {
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("from") ?? "/dashboard";
  const isRonda = searchParams.get("mode") === "ronda"; // ✅ NEW — mode Absen Ronda

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const holdCountRef = useRef(0);
  const isCapturingRef = useRef(false);
  const isDetectingRef = useRef(false);
  const qualityOkCountRef = useRef(0); // ✅ NEW — berapa frame berturut gambar "bagus"
  const qualityCanvasRef = useRef<HTMLCanvasElement | null>(null); // ✅ NEW — canvas kerja analisis
  const detectionErrLoggedRef = useRef(false);
  const logEndRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const attemptsRef = useRef(0);

  const [stage, setStage] = useState<Stage>("loading");
  const [message, setMessage] = useState("Memuat sistem...");
  const [attempts, setAttempts] = useState(0);
  const [faceDetected, setFaceDetected] = useState(false);
  const [confidence, setConfidence] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  // ✅ NEW — peringatan kualitas gambar (cahaya/blur) yang tampil di layar
  const [qualityWarning, setQualityWarning] = useState<null | "DARK" | "BRIGHT" | "BLUR">(null);
  const [clockStr, setClockStr] = useState(ts());
  const [logs, setLogs] = useState<LogEntry[]>([
    { time: ts(), msg: "solit biometric engine v3.0 started", type: "ok" },
  ]);
  const [currentDistance, setCurrentDistance] = useState<number | null>(null);
  const [gpsCoords, setGpsCoords] = useState<GpsCoords | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [weakGpsAccuracy, setWeakGpsAccuracy] = useState<number | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [timeInfo, setTimeInfo] = useState<{
    reason: "TOO_EARLY" | "TOO_LATE"; openAt: string; closeAt: string;
  } | null>(null);

  const [earlyCheckoutMsg, setEarlyCheckoutMsg] = useState<string>("");
  const [earlyCheckoutReason, setEarlyCheckoutReason] = useState("");
  const [earlyCheckoutSubmitting, setEarlyCheckoutSubmitting] = useState(false);
  const [earlyCheckoutSubmitted, setEarlyCheckoutSubmitted] = useState(false);
  const [earlyCheckoutError, setEarlyCheckoutError] = useState("");

  const [userShift, setUserShift] = useState<ShiftType>("PAGI");
  const [userName, setUserName] = useState<string>("");
  const [userRole, setUserRole] = useState<string>("");
  const [needEnrollState, setNeedEnrollState] = useState(false);
  const [scheduleInfo, setScheduleInfo] = useState<{
    openAt: string; closeAt: string; lateAt: string;
  } | null>(null);
  const [attendanceDirection, setAttendanceDirection] = useState<"IN" | "OUT">("IN"); // ✅ NEW — poin 1
  const [isHolidayToday, setIsHolidayToday] = useState(false); // ✅ NEW — poin 12

  const [biometricEligible, setBiometricEligible] = useState(false);
  const [biometricEnrolled, setBiometricEnrolled] = useState(false);
  const [biometricDeviceSupported, setBiometricDeviceSupported] = useState<boolean | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioError, setBioError] = useState<string | null>(null);
  const [faceConflict, setFaceConflict] = useState<{ code: string; conflictName: string | null } | null>(null);

  const addLog = useCallback((msg: string, type: LogType = "info") => {
    setLogs(p => [...p.slice(-30), { time: ts(), msg, type }]);
  }, []);

  useEffect(() => {
    clockRef.current = setInterval(() => setClockStr(ts()), 1000);
    return () => { if (clockRef.current) clearInterval(clockRef.current); };
  }, []);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  useEffect(() => { attemptsRef.current = attempts; }, [attempts]);

  // const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  //   const R = 6371000;
  //   const dLat = (lat2 - lat1) * Math.PI / 180;
  //   const dLon = (lon2 - lon1) * Math.PI / 180;
  //   const a = Math.sin(dLat / 2) ** 2
  //     + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  //   return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  // };

  // Dipakai baik untuk percobaan pertama maupun fallback timeout,
  // biar logic sukses tidak duplikat.
  const handleGpsSuccess = useCallback((position: GeolocationPosition) => {
    const { latitude, longitude, accuracy } = position.coords;
    // ✅ NEW — cek ke SEMUA cabang (UTAMA/Depok & JOGJA). Ambil cabang yang
    // user-nya ada di dalam radius; kalau di luar semua → out-of-range dengan
    // jarak ke cabang TERDEKAT. (Mau kunci 1 cabang? tambahkan arg ke-3, mis.
    // resolveBranchByLocation(latitude, longitude, "JOGJA").)
    const geo = resolveBranchByLocation(latitude, longitude);
    const distRound = geo.nearestDistance;
    setCurrentDistance(distRound);
    setGpsCoords({ latitude, longitude, accuracy });
    setGpsLoading(false);
    addLog(
      `GPS: ${latitude.toFixed(5)}, ${longitude.toFixed(5)} | ±${Math.round(accuracy)}m | ${geo.nearest.label} ${distRound}m`,
      geo.branch ? "ok" : "warn"
    );
    // Titik di luar radius, tapi lingkaran akurasinya masih menyentuh radius
    // kantor → belum pasti di luar. Minta perbaiki GPS, jangan vonis "terlalu jauh".
    const isUncertain = !geo.branch && distRound - accuracy <= geo.nearest.radius;
    if (isUncertain) {
      setWeakGpsAccuracy(Math.round(accuracy));
      setStage("gps-weak");
    } else if (!geo.branch) {
      setStage("out-of-range");
      setMessage(`Anda di luar radius semua cabang (terdekat: ${geo.nearest.label}, ${distRound}m)`);
    } else {
      addLog(`Lokasi valid — ${geo.nearest.label} (radius ${geo.nearest.radius}m)`, "ok");
      if (needEnrollState) {
        setStage("enroll");
        setMessage(`Lokasi valid (${geo.nearest.label}). Daftarkan wajah Anda sekarang`);
      } else {
        setStage("verify");
        setMessage(`Lokasi valid (${geo.nearest.label}). Silakan lakukan verifikasi wajah`);
      }
    }
  }, [addLog, needEnrollState, attendanceDirection]);

  const checkLocation = useCallback(async () => {
    setStage("checking");
    setGpsLoading(true);
    addLog("Mengecek lokasi GPS...", "info");

    if (!navigator.geolocation) {
      addLog("Browser tidak mendukung GPS", "err");
      setStage("error");
      setMessage("Browser Anda tidak mendukung GPS");
      setGpsLoading(false);
      return;
    }

    let watchId: number;
    let timeoutId: NodeJS.Timeout;
    let bestAccuracy = Infinity;
    let bestPosition: GeolocationPosition | null = null;
    let poorSampleCount = 0; // ✅ NEW — hitung bacaan berturut-turut yang masih buruk & gak membaik

    const clearGPS = () => {
      if (watchId) navigator.geolocation.clearWatch(watchId);
      if (timeoutId) clearTimeout(timeoutId);
    };

    timeoutId = setTimeout(() => {
      clearGPS();
      setGpsLoading(false);
      if (bestPosition && bestAccuracy <= GPS_ACCURACY_FALLBACK_METERS) {
        addLog(`Timeout — pakai akurasi terbaik: ±${Math.round(bestAccuracy)}m`, "warn");
        handleGpsSuccess(bestPosition);
      } else if (bestPosition) {
        // ✅ FIX: dulu "error" (cuma teks + tombol reload halaman penuh).
        // Sekarang "gps-weak" — layar instruksi khusus + tombol coba lagi
        // cepat (tanpa reload) + fallback sidik jari.
        setWeakGpsAccuracy(Math.round(bestAccuracy));
        setStage("gps-weak");
      } else {
        setStage("error");
        setMessage("Gagal mendapatkan sinyal GPS (Timeout). Pastikan GPS aktif dan Anda berada di area terbuka.");
      }
    }, GPS_MAX_WAIT_MS);

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        const accuracy = position.coords.accuracy;
        const improved = accuracy < bestAccuracy;
        if (improved) {
          bestAccuracy = accuracy;
          bestPosition = position;
        }

        if (accuracy <= GPS_ACCEPT_ACCURACY_METERS) {
          const geo = resolveBranchByLocation(position.coords.latitude, position.coords.longitude);
          if (geo.branch || accuracy <= GPS_CONFIDENT_ACCURACY_METERS) {
            clearGPS();
            handleGpsSuccess(position);
            return;
          }
          // Di luar radius tapi akurasi belum bagus → tunggu bacaan berikutnya.
          addLog(`Terbaca ${geo.nearestDistance}m (±${Math.round(accuracy)}m) — menunggu GPS lebih akurat...`, "warn");
          return;
        }

        addLog(`Akurasi masih lemah: ±${Math.round(accuracy)}m (butuh <= ${GPS_ACCEPT_ACCURACY_METERS}m)...`, "warn");

        if (accuracy > GPS_NETWORK_ONLY_THRESHOLD_METERS && !improved) {
          poorSampleCount += 1;
          if (poorSampleCount >= GPS_EARLY_BAIL_SAMPLES) {
            clearGPS();
            setGpsLoading(false);
            setWeakGpsAccuracy(Math.round(bestAccuracy));
            setStage("gps-weak");
          }
        } else {
          poorSampleCount = 0;
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          clearGPS();
          setGpsLoading(false);
          setStage("gps-denied");
          setMessage("Izin lokasi diblokir. Ikuti panduan di bawah untuk mengaktifkan.");
        } else {
          addLog(`GPS retry [code ${err.code}]: ${err.message}`, "warn");
        }
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 8000 }
    );
  }, [addLog, handleGpsSuccess]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        addLog("loading models...", "info");

        //  FIX: load model dan face-status DULU, baru cek waktu berdasarkan shift dari server
        // Jangan cek waktu di client sebelum tahu shift user
        const [, statusResult] = await Promise.all([
          Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri("/models"),
            faceapi.nets.faceLandmark68Net.loadFromUri("/models"),
            faceapi.nets.faceRecognitionNet.loadFromUri("/models"),
          ]),
          fetch("/api/auth/face-status").then(r => r.json()).catch(() => null),
        ]);

        if (cancelled) return;
        addLog("models loaded ", "ok");

        if (!statusResult?.success) {
          window.location.href = "/login";
          return;
        }

        const shift: ShiftType = (statusResult.shift as ShiftType) ?? "PAGI";
        setUserShift(shift);
        if (statusResult.userName) setUserName(statusResult.userName);
        if (statusResult.userRole) setUserRole(statusResult.userRole);
        setNeedEnrollState(statusResult.needEnroll ?? false);

        if (statusResult.scheduleToday) {
          setScheduleInfo({
            openAt: statusResult.scheduleToday.openAt,
            closeAt: statusResult.scheduleToday.closeAt,
            lateAt: statusResult.scheduleToday.lateAt,
          });
        }

        setBiometricEligible(Boolean(statusResult.biometricEligible));
        setBiometricEnrolled(Boolean(statusResult.biometricEnrolled));
        if (statusResult.biometricEligible && browserSupportsWebAuthn()) {
          platformAuthenticatorIsAvailable().then(setBiometricDeviceSupported).catch(() => setBiometricDeviceSupported(false));
        } else {
          setBiometricDeviceSupported(false);
        }

        // ✅ NEW (Ronda): mode ronda lewati semua gate absen normal (IN/OUT,
        // sudah-absen, out-of-time, hari libur). Arah RONDA_IN/RONDA_OUT & cek
        // jadwal ronda diputuskan server. Wajah tetap wajib terdaftar.
        if (isRonda) {
          setStage("location");
          setMessage("Cek lokasi untuk Absen Ronda");
          return;
        }

        // ✅ FIX (poin 1): "selesai hari ini" sekarang berarti sudah absen
        // MASUK **dan** PULANG. Kalau baru absen masuk, halaman ini tetap
        // dibuka lagi nanti untuk absen pulang.
        const direction: "IN" | "OUT" = statusResult.needsCheckout ? "OUT" : "IN";
        setAttendanceDirection(direction);

        if (statusResult.checkedIn && statusResult.checkedOut) {
          window.location.href = redirectTo;
          return;
        }

        // ✅ FIX (poin 12): hari libur TIDAK LAGI memblokir absen masuk —
        // tetap boleh absen dan seluruh durasinya jadi lemburan penuh.
        if ((statusResult.isDayOff || statusResult.isTodayDayOff) && direction === "IN") {
          addLog("hari libur terdeteksi — absen tidak wajib, tapi tetap bisa (akan dihitung lembur)", "ok");
          setIsHolidayToday(true);
          setStage("day-off");
          return;
        }

        // ✅ FIX (poin 2): batas waktu HANYA berlaku untuk absen MASUK yang
        // kelewat batas jam terakhir. Absen PULANG tidak punya batas waktu.
        if (direction === "IN") {
          // ✅ NEW — gate KERAS: belum jam buka → "Absen Belum Dibuka",
          // kamera tidak usah dibuka. Server (face-status) yang nentuin TOO_EARLY.
          if (statusResult.reason === "TOO_EARLY") {
            addLog(`Server: absen belum dibuka (shift ${shift})`, "warn");
            setTimeInfo({
              reason: "TOO_EARLY",
              openAt: statusResult.openAt ?? "",
              closeAt: statusResult.closeAt ?? "",
            });
            setStage("out-of-time");
            return;
          }

          const clientCheck = isAttendanceTimeClient(shift);
          const isOutOfTime = statusResult.isAttendanceTime === false
            ? statusResult.reason === "TOO_LATE"
            : (statusResult.isAttendanceTime == null && clientCheck.reason === "TOO_LATE");

          if (isOutOfTime) {
            addLog(`Server: waktu absen masuk sudah berakhir (shift ${shift})`, "warn");
            setTimeInfo({
              reason: "TOO_LATE",
              openAt: statusResult.openAt ?? clientCheck.openAt,
              closeAt: statusResult.closeAt ?? clientCheck.closeAt,
            });
            setStage("out-of-time");
            return;
          }
        }

        if (statusResult.needEnroll) {
          setStage("location");
          setMessage("Daftarkan wajah — cek lokasi terlebih dahulu");
        } else {
          setStage("location");
          setMessage(direction === "OUT" ? "Klik tombol di bawah untuk cek lokasi absen pulang" : "Klik tombol di bawah untuk cek lokasi");
        }
      } catch (err) {
        console.error(err);
        setStage("error");
        setMessage("Gagal memuat sistem");
      }
    }
    load();
    return () => { cancelled = true; };
  }, [redirectTo, addLog]);

  const stopCamera = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    holdCountRef.current = 0;
    isCapturingRef.current = false;
    isDetectingRef.current = false;
  }, []);

  const startCamera = useCallback(async () => {
    try {
      addLog("initializing camera...", "info");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch((err: any) => {
          addLog(`video play() gagal: ${err?.name ?? "unknown"}`, "err");
        });
      }
      addLog("camera active ", "ok");
      return "ok";
    } catch (err: any) {
      if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError") {
        addLog("no camera found", "warn");
        return "no-camera";
      }
      addLog(`camera error: ${err?.name ?? "unavailable"}`, "err");
      return "error";
    }
  }, [addLog]);

  const captureEmbedding = useCallback(async (): Promise<number[] | null> => {
    if (!videoRef.current) return null;
    const det = await faceapi
      .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions())
      .withFaceLandmarks().withFaceDescriptor();
    return det ? Array.from(det.descriptor) : null;
  }, []);

  const captureAveragedEmbedding = useCallback(async (samples = 3): Promise<number[] | null> => {
    const collected: number[][] = [];
    for (let i = 0; i < samples; i++) {
      const emb = await captureEmbedding();
      if (emb) collected.push(emb);
      await new Promise(res => setTimeout(res, 60));
    }
    if (collected.length === 0) return null;
    const dims = collected[0].length;
    const avg = new Array(dims).fill(0);
    for (const emb of collected) {
      for (let d = 0; d < dims; d++) avg[d] += emb[d];
    }
    for (let d = 0; d < dims; d++) avg[d] /= collected.length;
    // ⛔ KEAMANAN KETAT: L2-Normalize vektor rata-rata sebelum dikirim
    const norm = Math.sqrt(avg.reduce((s, v) => s + v * v, 0));
    if (norm > 0) {
      for (let d = 0; d < dims; d++) avg[d] /= norm;
    }
    return avg;
  }, [captureEmbedding]);

  const doVerify = useCallback(async (embedding: number[], attempt: number, coords: GpsCoords | null) => {
    const res = await fetch("/api/auth/face-verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embedding, attemptCount: attempt,
        latitude: coords?.latitude ?? null,
        longitude: coords?.longitude ?? null,
        accuracy: coords?.accuracy ?? null,
        mode: isRonda ? "RONDA" : undefined, // ✅ NEW — Absen Ronda
      }),
    });
    return res.json();
  }, [isRonda]);

  const startFaceDetectionLoop = useCallback((mode: "enroll" | "verify", coords: GpsCoords | null) => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    holdCountRef.current = 0;
    isCapturingRef.current = false;
    isDetectingRef.current = false; // ✅ NEW
    detectionErrLoggedRef.current = false; // ✅ reset tiap kali loop baru dimulai

    intervalRef.current = setInterval(async () => {
      if (
        !videoRef.current || !canvasRef.current || isCapturingRef.current || isDetectingRef.current ||
        videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0 // ✅ video belum punya frame — skip, jangan dipaksa deteksi
      ) return;
      isDetectingRef.current = true;
      try {
        const detections = await faceapi
          .detectAllFaces(
            videoRef.current,
            new faceapi.TinyFaceDetectorOptions({ inputSize: DETECTION_INPUT_SIZE, scoreThreshold: 0.4 })
          )
          .withFaceLandmarks();

        const dims = { width: videoRef.current.videoWidth, height: videoRef.current.videoHeight };
        faceapi.matchDimensions(canvasRef.current, dims);
        const resized = faceapi.resizeResults(detections, dims);

        const ctx = canvasRef.current.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, dims.width, dims.height);
          if (detections.length === 1) {
            ctx.strokeStyle = "rgba(255,255,255,0.35)";
            ctx.lineWidth = 0.8;
            faceapi.draw.drawFaceLandmarks(canvasRef.current, resized);
          }
        }

        const detected = detections.length === 1;
        setFaceDetected(detected);
        if (!detected) {
          holdCountRef.current = 0;
          qualityOkCountRef.current = 0; // ✅ NEW
          setConfidence(0);
          setHoldProgress(0);
          return;
        }

        const score = detections[0].detection.score;
        setConfidence(Math.round(score * 100));

        // ✅ NEW — cek kualitas gambar (cahaya/ketajaman) sebelum boleh capture.
        // Kalau gelap/silau/blur: tahan auto-capture, reset hold, tampilkan warning.
        if (!qualityCanvasRef.current) qualityCanvasRef.current = document.createElement("canvas");
        const quality = analyzeFrameQuality(videoRef.current, qualityCanvasRef.current);
        if (quality && !quality.ok) {
          qualityOkCountRef.current = 0;
          holdCountRef.current = 0;
          setHoldProgress(0);
          setQualityWarning(quality.reason as "DARK" | "BRIGHT" | "BLUR");
          return; // jangan lanjut capture di frame jelek ini
        }
        // frame cukup bagus — butuh beberapa frame bagus berturut biar stabil
        if (quality && quality.ok) {
          qualityOkCountRef.current += 1;
          if (qualityOkCountRef.current >= QUALITY_HOLD_FRAMES) setQualityWarning(null);
          else { holdCountRef.current = 0; setHoldProgress(0); return; }
        }

        if (score >= AUTO_CAPTURE_CONFIDENCE) {
          holdCountRef.current += 1;
          setHoldProgress(Math.min(Math.round((holdCountRef.current / HOLD_FRAMES) * 100), 100));

          if (holdCountRef.current >= HOLD_FRAMES) {
            isCapturingRef.current = true;
            holdCountRef.current = 0;
            setHoldProgress(0);

            const embedding = await captureAveragedEmbedding(mode === "enroll" ? 4 : 3);
            if (!embedding) { isCapturingRef.current = false; return; }

            if (mode === "enroll") {
              setStage("enrolling");
              setMessage("Memproses pendaftaran wajah...");
              addLog("auto-capture — enrolling...", "ok");

              const enrollRes = await fetch("/api/auth/face-enroll", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ embedding }),
              });
              const enrollData = await enrollRes.json();

              if (enrollData.success) {
                addLog("enrollment berhasil dikunci ke akun", "ok");
                setNeedEnrollState(false);
                const vd = await doVerify(embedding, 1, coords);
                if (vd.success) {
                  setStage("success");
                  setMessage(
                    vd.overtimeDetected
                      ? "Wajah berhasil didaftarkan, absen tercatat — lemburmu terdeteksi, isi keterangan sebentar lagi"
                      : "Wajah berhasil didaftarkan dan absen tercatat "
                  );
                  const target = vd.overtimeDetected && vd.overtime?.id
                    ? `/dashboard/attendance/overtime?fillDetail=${vd.overtime.id}`
                    : redirectTo;
                  setTimeout(() => (window.location.href = target), 1800);
                } else if (vd.outOfTime) {
                  //  FIX: pakai reason + jadwal dari server
                  setTimeInfo({
                    reason: vd.reason === "TOO_EARLY" ? "TOO_EARLY" : "TOO_LATE",
                    openAt: scheduleInfo?.openAt ?? "",
                    closeAt: scheduleInfo?.closeAt ?? "",
                  });
                  setStage("out-of-time");
                } else {
                  setStage("verify");
                  setMessage("Posisikan wajah lagi untuk absen");
                }
              } else {
                addLog(`enrollment ditolak: ${enrollData.message}`, "err");
                setMessage(enrollData.message || "Pendaftaran wajah gagal");
                if (enrollData.code === "FACE_DUPLICATE" || enrollData.code === "ALREADY_ENROLLED") {
                  // Refresh tidak akan menyelesaikan kasus ini — butuh reset dari Admin.
                  setFaceConflict({ code: enrollData.code, conflictName: enrollData.conflictUserName ?? null });
                  setStage("face-conflict");
                } else {
                  setStage("error");
                }
              }
            } else {
              const currentAttempt = attemptsRef.current + 1;
              setAttempts(currentAttempt);
              addLog(`mencoba verifikasi [${currentAttempt}/${MAX_ATTEMPTS}]...`, "info");
              // ✅ FIX: ambil 1 sample tambahan lalu kirim keduanya berurutan —
              // server memutuskan match jika SALAH SATU lolos. Ini meredam
              // fluktuasi frame-buruk tanpa mengubah data enroll yang tersimpan.
              const embedding2 = await captureAveragedEmbedding(3);
              let vd = await doVerify(embedding, currentAttempt, coords);
              if (!vd.success && !vd.outOfTime && !vd.needEnroll
                && vd.code !== "EARLY_CHECKOUT_NOT_APPROVED"
                && vd.code !== "FACE_BELONGS_TO_OTHER" && embedding2) {
                addLog("sample ke-2 (meredam frame buruk)...", "info");
                const vd2 = await doVerify(embedding2, currentAttempt, coords);
                if (vd2.success) vd = vd2;
              }

              if (vd.success) {
                setStage("success");
                setMessage(
                  vd.ronda
                    ? (vd.direction === "RONDA_OUT"
                      ? "Absen pulang ronda berhasil. Terima kasih!"
                      : vd.late
                        ? "Absen masuk ronda berhasil (telat — kredit ½ hari)"
                        : "Absen masuk ronda berhasil. Selamat ronda!")
                    : vd.direction === "OUT"
                      ? (vd.overtimeDetected ? "Absen pulang berhasil — lemburmu terdeteksi, isi keterangan sebentar lagi" : "Absen pulang berhasil. Sampai jumpa besok!")
                      : (vd.overtimeDetected ? "Absen masuk berhasil — lemburmu terdeteksi, isi keterangan sebentar lagi" : "Absen masuk berhasil  Selamat bekerja")
                );
                const target = (!vd.ronda && vd.overtimeDetected && vd.overtime?.id)
                  ? `/dashboard/attendance/overtime?fillDetail=${vd.overtime.id}`
                  : redirectTo;
                setTimeout(() => (window.location.href = target), 1500);
              } else if (vd.code === "EARLY_CHECKOUT_NOT_APPROVED") {
                setEarlyCheckoutMsg(vd.message ?? "Belum waktunya pulang.");
                setStage("early-checkout-request");
              } else if (vd.code === "FACE_BELONGS_TO_OTHER") {
                // ✅ FIX: dulu kasus ini jatuh ke "wajah tidak cocok" biasa —
                // karyawan retry 5x tanpa tahu sebabnya. Sekarang diarahkan ke
                // layar face-conflict dengan pesan jelas + saran hubungi admin.
                setFaceConflict({ code: "FACE_BELONGS_TO_OTHER", conflictName: vd.conflictName ?? null });
                setMessage(vd.message ?? "Wajah terdeteksi mirip dengan akun lain.");
                setStage("face-conflict");
                addLog("verifikasi ditolak: wajah mirip akun lain", "err");
              } else if (vd.code === "NO_RONDA_SCHEDULE" || vd.code === "RONDA_DONE" || vd.code === "OUT_OF_RANGE") {
                // ✅ NEW (Ronda): bukan wajah gagal — tampilkan pesan jelas, jangan retry.
                setStage("error");
                setMessage(vd.message ?? "Absen ronda tidak bisa diproses.");
                addLog(`ronda ditolak: ${vd.code}`, "warn");
              } else if (vd.code === "TOO_EARLY") {
                // ✅ NEW — belum jam buka: layar "Absen Belum Dibuka", jangan retry wajah.
                setTimeInfo({ reason: "TOO_EARLY", openAt: scheduleInfo?.openAt ?? "", closeAt: scheduleInfo?.closeAt ?? "" });
                setStage("out-of-time");
                addLog("absen ditolak: belum jam buka", "warn");
              } else if (vd.outOfTime) {
                setTimeInfo({
                  reason: vd.reason === "TOO_EARLY" ? "TOO_EARLY" : "TOO_LATE",
                  openAt: scheduleInfo?.openAt ?? "", closeAt: scheduleInfo?.closeAt ?? "",
                });
                setStage("out-of-time");
              } else if (vd.needEnroll) {
                // ✅ FIX: konsisten dgn perubahan di atas — arahkan ke enroll
                // walau OUT (kasus wajah baru di-reset admin).
                addLog("wajah belum terdaftar → enroll", "warn");
                setStage("enroll");
                setMessage("Wajah belum terdaftar. Daftarkan sekarang.");
              } else {
                addLog(`match gagal [${currentAttempt}/${MAX_ATTEMPTS}] — dist: ${vd.distance?.toFixed(3) ?? "?"}`, "warn");
                if (currentAttempt >= MAX_ATTEMPTS) {
                  setAttempts(MAX_ATTEMPTS);
                  attemptsRef.current = MAX_ATTEMPTS;
                  setStage("verify");
                  setMessage("Wajah tidak cocok dengan akun ini. Hubungi Admin jika ada kendala.");
                  addLog("verifikasi terkunci: wajah tidak cocok", "err");
                } else {
                  setStage("verify");
                  setMessage(`Wajah tidak cocok (${currentAttempt}/${MAX_ATTEMPTS}) — Coba lagi`);
                }
              }
            }
            isCapturingRef.current = false;
          }
        } else {
          holdCountRef.current = Math.max(0, holdCountRef.current - 1);
          setHoldProgress(p => Math.max(0, p - 5));
        }
      } catch (err: any) {
        if (!detectionErrLoggedRef.current) {
          detectionErrLoggedRef.current = true;
          addLog(`face detection error: ${err?.name ?? ""} ${err?.message ?? "unknown"}`, "err");
        }
        console.error("Detection loop error:", err);
      } finally {
        isDetectingRef.current = false; // ✅ NEW
      }
    }, 150);
  }, [addLog, captureEmbedding, captureAveragedEmbedding, doVerify, redirectTo, userShift]);

  useEffect(() => {
    if (stage === "enroll" || stage === "verify") {
      startCamera().then(result => {
        if (result === "ok") {
          startFaceDetectionLoop(stage as "enroll" | "verify", gpsCoords);
        } else if (result === "no-camera") {
          setStage("no-camera");
          setMessage("Tidak ada kamera yang terdeteksi");
        } else {
          setStage("error");
          setMessage("Kamera tidak dapat diakses. Izinkan akses kamera di browser.");
        }
      });
    }
    if (["loading", "checking", "success", "error", "location", "out-of-range", "out-of-time", "no-camera", "day-off", "gps-denied", "gps-weak", "face-conflict"].includes(stage)) {
      stopCamera();
    }
  }, [stage]);

  const handleRejectAttendance = useCallback(async () => {
    if (!confirm("Yakin ingin melewati absen? Kehadiran Anda tidak akan tercatat hari ini.")) return;
    setSkipping(true);
    try {
      await fetch("/api/auth/face-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          latitude: gpsCoords?.latitude ?? null,
          longitude: gpsCoords?.longitude ?? null,
          accuracy: gpsCoords?.accuracy ?? null,
        }),
      });
    } catch { /* tetap lanjut */ }
    window.location.href = redirectTo;
  }, [redirectTo, gpsCoords]);

  const handleSkipToRedirect = useCallback(async () => {
    setSkipping(true);
    try {
      await fetch("/api/auth/face-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          latitude: gpsCoords?.latitude ?? null,
          longitude: gpsCoords?.longitude ?? null,
          accuracy: gpsCoords?.accuracy ?? null,
        }),
      });
    } catch { /* tetap lanjut */ }
    window.location.href = redirectTo;
  }, [redirectTo, gpsCoords]);

  // ✅ NEW (poin 1) — kirim pengajuan izin pulang cepat ke admin/kepala divisi
  const submitEarlyCheckoutRequest = useCallback(async () => {
    if (!earlyCheckoutReason.trim()) {
      setEarlyCheckoutError("Alasan wajib diisi");
      return;
    }
    setEarlyCheckoutSubmitting(true);
    setEarlyCheckoutError("");
    try {
      const res = await fetch("/api/attendance/early-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: earlyCheckoutReason.trim() }),
      });
      const d = await res.json();
      if (!d.success) {
        setEarlyCheckoutError(d.message || "Gagal mengirim pengajuan");
        return;
      }
      setEarlyCheckoutSubmitted(true);
    } catch {
      setEarlyCheckoutError("Gagal mengirim pengajuan");
    } finally {
      setEarlyCheckoutSubmitting(false);
    }
  }, [earlyCheckoutReason]);

  const handleBiometricAttendance = useCallback(async () => {
    // ✅ NEW (Absen Ronda): blokir lama dihapus — sidik jari kini boleh untuk ronda.
    if (!biometricEnrolled) {
      // ✅ FIX: dulu di sini langsung register-options → startRegistration →
      // register-verify → lanjut auth-options → startAuthentication →
      // auth-verify dalam 1 klik. Itu 2 ceremony WebAuthn numpuk — kalau
      // ceremony pertama (daftar) makan waktu agak lama, challenge buat
      // ceremony kedua (absen) keburu kedaluwarsa. Pendaftaran sukses tapi
      // absennya gagal. Sekarang daftar dipisah ke halaman sendiri.
      window.location.href = isRonda
        ? "/biometric-enroll?from=" + encodeURIComponent("/face-verify?mode=ronda")
        : "/biometric-enroll?from=/face-verify";
      return;
    }
    setBioBusy(true); setBioError(null);
    try {
      const optRes2 = await fetch("/api/auth/webauthn/auth-options", { method: "POST" });
      const optData2 = await optRes2.json();
      if (!optData2.success) {
        if (optData2.needEnroll) {
          setBiometricEnrolled(false);
          setBioError("Sidik jari belum terdaftar di device ini. Silakan daftar dulu.");
        } else {
          setBioError(optData2.message ?? "Gagal memulai autentikasi");
        }
        return;
      }

      const assertion = await startAuthentication({ optionsJSON: optData2.options });
      const verifyRes2 = await fetch("/api/auth/webauthn/auth-verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credential: assertion,
          latitude: gpsCoords?.latitude ?? null,
          longitude: gpsCoords?.longitude ?? null,
          accuracy: gpsCoords?.accuracy ?? null,
          mode: isRonda ? "RONDA" : undefined, // ✅ NEW — Absen Ronda via sidik jari
        }),
      });
      const verifyData2 = await verifyRes2.json();
      if (verifyData2.success) {
        setStage("success");
        setMessage(
          verifyData2.ronda
            ? (verifyData2.direction === "RONDA_OUT"
              ? "Absen pulang ronda berhasil. Terima kasih!"
              : verifyData2.late
                ? "Absen masuk ronda berhasil (telat — kredit ½ hari)"
                : "Absen masuk ronda berhasil. Selamat ronda!")
            : verifyData2.overtimeDetected
              ? "Absen sidik jari berhasil — lemburmu terdeteksi, isi keterangan sebentar lagi"
              : "Absen sidik jari berhasil"
        );
        const target = (!verifyData2.ronda && verifyData2.overtimeDetected && verifyData2.overtime?.id)
          ? `/dashboard/attendance/overtime?fillDetail=${verifyData2.overtime.id}`
          : redirectTo;
        setTimeout(() => (window.location.href = target), 1500);
      } else if (verifyData2.code === "EARLY_CHECKOUT_NOT_APPROVED") {
        setEarlyCheckoutMsg(verifyData2.message ?? "Belum waktunya pulang.");
        setStage("early-checkout-request");
      } else if (verifyData2.outOfTime) {
        setTimeInfo({
          reason: verifyData2.reason === "TOO_EARLY" ? "TOO_EARLY" : "TOO_LATE",
          openAt: scheduleInfo?.openAt ?? "", closeAt: scheduleInfo?.closeAt ?? "",
        });
        setStage("out-of-time");
      } else {
        setBioError(verifyData2.message ?? "Autentikasi sidik jari gagal");
      }
    } catch (err: any) {
      const name = err?.name;
      if (name === "NotAllowedError") {
        setBioError("Dibatalkan, ditolak, atau waktu habis. Coba lagi.");
      } else if (name === "InvalidStateError") {
        setBioError("Sidik jari sudah pernah didaftarkan di device ini.");
      } else if (name === "SecurityError") {
        setBioError("Domain tidak cocok dengan yang terdaftar. Hubungi programmer.");
      } else if (name === "NotSupportedError") {
        setBioError("Device/browser ini tidak mendukung sidik jari platform.");
      } else if (name === "AbortError") {
        setBioError("Proses dibatalkan. Coba lagi.");
      } else {
        setBioError("Gagal memproses sidik jari. Pastikan sidik jari sudah diatur di Pengaturan HP.");
      }
      console.error("[biometric attendance] webauthn error:", name, err);
    } finally {
      setBioBusy(false);
    }
  }, [biometricEnrolled, gpsCoords, scheduleInfo, redirectTo, isRonda]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  };

  const showCamera = ["enroll", "verify", "enrolling", "verifying"].includes(stage);
  const isProcessing = ["enrolling", "verifying"].includes(stage);

  const confColor =
    confidence > 75 ? "#2dd4bf"
      : confidence > 50 ? "#f59e0b" : "#f87171";

  const logColor: Record<LogType, string> = {
    info: "rgba(255,255,255,0.32)", ok: "#2dd4bf", warn: "#f59e0b", err: "#f87171",
  };

  const shiftCfg = SHIFT_CONFIG_CLIENT[userShift];
  const fallbackOpen = `${String(shiftCfg.startH).padStart(2, "0")}:${String(shiftCfg.startM).padStart(2, "0")}`;
  const fallbackClose = `${String(shiftCfg.endH).padStart(2, "0")}:${String(shiftCfg.endM).padStart(2, "0")}`;
  const openAtStr = scheduleInfo?.openAt ?? fallbackOpen;
  const closeAtStr = scheduleInfo?.closeAt ?? fallbackClose;

  return (
    <main className="fv-shell" style={{ background: "#0a0a0f", display: "flex", alignItems: "center", justifyContent: "center", padding: "12px", fontFamily: "'Inter', -apple-system, sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap');

        :root {
          --ink: #0a0a0f;
          --panel: #111118;
          --panel-2: #0d0d14;
          --line: rgba(255,255,255,0.08);
          --line-soft: rgba(255,255,255,0.05);
          --text: rgba(255,255,255,0.88);
          --text-dim: rgba(255,255,255,0.42);
          --text-faint: rgba(255,255,255,0.24);
          --mono: 'JetBrains Mono','SF Mono','Fira Code',monospace;
          --accent: #2dd4bf;
          --accent-dim: rgba(45,212,191,0.4);
          --accent-glow: rgba(45,212,191,0.2);
          --ok: #4ade80;
          --warn: #f59e0b;
          --err: #f87171;
        }

        @keyframes scanY { 0% { top: -1px; } 100% { top: 100%; } }
        @keyframes scanFace { 0%, 100% { top: 8%; } 50% { top: 90%; } }
        @keyframes rot { to { transform: rotate(360deg); } }
        @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
        @keyframes pulse-green { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
        @keyframes pulse-amber { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        @keyframes pulse-accent { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        @keyframes fadeSlide { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes successRing { 0%, 100% { box-shadow: 0 0 0 0 var(--accent-glow); } 50% { box-shadow: 0 0 0 14px rgba(45,212,191,0); } }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes gps-ping { 0% { transform: scale(1); opacity: 1; } 100% { transform: scale(2.5); opacity: 0; } }
        @keyframes clock-tick { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0.4; } }

        /* ✅ NEW — pakai dvh kalau browser support (fix viewport goyang di
           mobile Safari/Chrome saat address bar collapse/expand), fallback
           ke vh untuk browser lama. */
        .fv-shell { min-height: 100vh; }
        @supports (height: 100dvh) {
          .fv-shell { min-height: 100dvh; }
        }

        .fv-card { width: 100%; max-width: 400px; background: var(--panel); border: 0.5px solid var(--line); border-radius: 18px; padding: 24px; position: relative; overflow: hidden; box-shadow: 0 24px 60px -24px rgba(0,0,0,0.65); }
        .fv-card::after { content: ''; position: absolute; top: -0.5px; left: 15%; right: 15%; height: 0.5px; background: rgba(255,255,255,0.12); }
        .fv-card::before { content: ''; position: absolute; top: -0.5px; left: 0; right: 0; height: 0.5px; background: linear-gradient(90deg, transparent, var(--accent-dim), transparent); animation: scanY 4s linear infinite; }

        .cam-box { position: relative; background: #08080e; border-radius: 12px; border: 0.5px solid var(--line-soft); aspect-ratio: 4/3; overflow: hidden; margin-bottom: 12px; }
        .cam-box video, .cam-box canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
        .cam-grid { position: absolute; inset: 0; pointer-events: none; background-image: linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px); background-size: 36px 36px; }
        .cam-scanline { position: absolute; left: 0; right: 0; height: 1px; background: rgba(255,255,255,0.06); animation: scanFace 3s ease-in-out infinite; pointer-events: none; }

        .face-oval { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 116px; height: 142px; pointer-events: none; }
        @media (max-width: 360px) { .face-oval { width: 86px; height: 106px; } }
        .face-target { position: absolute; inset: 0; border-radius: 18px; transition: box-shadow 0.4s ease; }
        .face-target.off { box-shadow: inset 0 0 0 1px rgba(255,255,255,0.14); }
        .face-target.on { box-shadow: inset 0 0 0 1px var(--accent-dim), 0 0 26px var(--accent-glow); }
        .fc { position: absolute; width: 20px; height: 20px; border-color: rgba(255,255,255,0.22); transition: border-color 0.4s ease, filter 0.4s ease; }
        .face-target.on .fc { border-color: var(--accent); filter: drop-shadow(0 0 3px var(--accent-glow)); }
        .fc-tl { top: -2px; left: -2px; border-top: 1.5px solid; border-left: 1.5px solid; border-radius: 8px 0 0 0; }
        .fc-tr { top: -2px; right: -2px; border-top: 1.5px solid; border-right: 1.5px solid; border-radius: 0 8px 0 0; }
        .fc-bl { bottom: -2px; left: -2px; border-bottom: 1.5px solid; border-left: 1.5px solid; border-radius: 0 0 0 8px; }
        .fc-br { bottom: -2px; right: -2px; border-bottom: 1.5px solid; border-right: 1.5px solid; border-radius: 0 0 8px 0; }
        .face-oval-spin1 { position: absolute; inset: -8px; border-radius: 22px; border: 0.5px dashed rgba(255,255,255,0.1); animation: rot 8s linear infinite; }
        .face-oval-spin2 { position: absolute; inset: -16px; border-radius: 28px; border: 0.5px dashed rgba(255,255,255,0.05); animation: rot 12s linear infinite reverse; }

        .hud { position: absolute; font-family: var(--mono); font-size: 9px; line-height: 1.65; letter-spacing: 0.3px; }
        .hud-tl { top: 8px; left: 10px; color: var(--text-faint); }
        .hud-tr { top: 8px; right: 10px; text-align: right; color: var(--text-faint); }
        .hud-bl { bottom: 8px; left: 10px; }
        .hud-br { bottom: 8px; right: 10px; text-align: right; color: rgba(255,255,255,0.22); }
        .blink { animation: blink 1.2s step-end infinite; }
        .hold-bar-wrap { position: absolute; bottom: 0; left: 0; right: 0; height: 2px; background: rgba(255,255,255,0.05); }
        .hold-bar-fill { height: 100%; transition: width 0.18s ease, background 0.3s ease; }
        .proc-overlay { position: absolute; inset: 0; background: rgba(8,8,14,0.78); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; }
        .spinner { width: 28px; height: 28px; border: 1px solid rgba(255,255,255,0.1); border-top: 1px solid var(--accent); border-radius: 50%; animation: spin 0.7s linear infinite; }
        .status-chip { display: flex; align-items: center; gap: 8px; background: var(--panel-2); border: 0.5px solid var(--line); border-radius: 10px; padding: 9px 12px; margin-bottom: 10px; }
        .s-dot { width: 5px; height: 5px; border-radius: 50%; flex-shrink: 0; }
        .s-dot-green { background: var(--accent); box-shadow: 0 0 6px var(--accent-glow); animation: pulse-accent 1.8s ease infinite; }
        .s-dot-amber { background: var(--warn); animation: pulse-amber 0.5s ease infinite; }
        .s-dot-gray  { background: rgba(255,255,255,0.3); }
        .pbar-wrap { height: 2px; background: rgba(255,255,255,0.06); overflow: hidden; border-radius: 2px; }
        .pbar-fill { height: 100%; transition: width 0.2s ease, background 0.3s ease; border-radius: 2px; }
        .t-log { background: var(--ink); border: 0.5px solid var(--line-soft); border-radius: 10px; padding: 9px 11px; height: 74px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.1) transparent; }
        .t-log-entry { display: flex; gap: 8px; font-size: 10px; line-height: 1.75; font-family: var(--mono); animation: fadeSlide 0.15s ease; }
        .t-time { color: var(--text-faint); flex-shrink: 0; white-space: nowrap; }
        .btn-main { width: 100%; background: linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.025)); border: 0.5px solid var(--line); color: var(--text); font-family: 'Inter',sans-serif; font-size: 13px; font-weight: 500; padding: 12px; border-radius: 11px; cursor: pointer; letter-spacing: 0.2px; transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease; }
        .btn-main:hover { background: linear-gradient(180deg, rgba(255,255,255,0.1), rgba(255,255,255,0.04)); border-color: rgba(255,255,255,0.24); box-shadow: 0 0 0 1px var(--accent-glow); }
        .btn-main:active { transform: scale(0.98); }
        .btn-main:disabled { cursor: not-allowed; }
        .btn-main:focus-visible { outline: 2px solid var(--accent-dim); outline-offset: 2px; }
        .btn-ghost { background: none; border: none; color: var(--text-faint); font-family: inherit; font-size: 11px; cursor: pointer; padding: 5px; transition: color 0.15s ease; letter-spacing: 0.2px; }
        .btn-ghost:hover { color: rgba(255,255,255,0.65); }
        .btn-ghost:focus-visible { outline: 2px solid var(--accent-dim); outline-offset: 2px; border-radius: 4px; }
        .success-circle { width: 58px; height: 58px; border-radius: 50%; background: var(--accent-glow); border: 0.5px solid var(--accent-dim); display: flex; align-items: center; justify-content: center; animation: successRing 2s ease-in-out infinite; }
        .fail-badge { display: flex; align-items: center; gap: 8px; background: rgba(248,113,113,0.08); border: 0.5px solid rgba(248,113,113,0.3); border-radius: 10px; padding: 10px 14px; margin-bottom: 12px; animation: fadeSlide 0.2s ease; }
        .fail-badge-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--err); flex-shrink: 0; }
        .fail-badge-text { font-size: 12px; color: var(--err); flex: 1; letter-spacing: 0.2px; }
        .fail-badge-count { font-size: 11px; color: rgba(248,113,113,0.6); font-family: var(--mono); }
        .gps-info-box { background: rgba(74,222,128,0.06); border: 0.5px solid rgba(74,222,128,0.2); border-radius: 11px; padding: 10px 14px; margin-bottom: 12px; animation: fadeSlide 0.2s ease; }
        .gps-ping { position: relative; width: 8px; height: 8px; flex-shrink: 0; }
        .gps-ping-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); position: absolute; }
        .gps-ping-ring { width: 8px; height: 8px; border-radius: 50%; background: rgba(74,222,128,0.4); position: absolute; animation: gps-ping 1.5s ease-out infinite; }
        .time-gate-card { width: 100%; background: rgba(251,191,36,0.06); border: 0.5px solid rgba(251,191,36,0.25); border-radius: 16px; padding: 22px 20px; text-align: center; animation: fadeSlide 0.25s ease; }
        .clock-colon { animation: clock-tick 1s step-end infinite; }
        .tip-box { background: rgba(255,255,255,0.03); border: 0.5px solid var(--line); border-radius: 10px; padding: 9px 12px; margin-bottom: 10px; }
        .state-card { width: 100%; border-radius: 16px; padding: 22px 20px; text-align: center; margin-bottom: 16px; animation: fadeSlide 0.25s ease; }
        .state-icon { width: 56px; height: 56px; border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; }
        .state-title { font-size: 15px; font-weight: 600; color: var(--text); margin-bottom: 6px; letter-spacing: 0.1px; }
        .state-body { font-size: 12px; color: var(--text-dim); line-height: 1.7; }
        .fv-textarea { width: 100%; background: var(--panel-2); border: 0.5px solid var(--line); border-radius: 11px; padding: 10px 12px; color: rgba(255,255,255,0.85); font-size: 12px; font-family: inherit; resize: none; margin-bottom: 10px; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
        .fv-textarea:focus { outline: none; border-color: var(--accent-dim); box-shadow: 0 0 0 3px var(--accent-glow); }
        .schedule-pill { background: rgba(255,255,255,0.04); border: 0.5px solid var(--line); border-radius: 10px; padding: 10px 16px; display: inline-flex; align-items: center; gap: 10px; }

        /* ✅ NEW — kelas responsif (font-size/visibility yang menyesuaikan
           layar sempit; tidak bisa lewat inline style karena media query
           butuh CSS class). Semua ukuran dasar sama seperti sebelumnya. */
        .fv-title { font-size: 17px; }
        .identity-name { font-size: 17px; }
        .range-number { font-size: 32px; }
        .sys-label, .footer-tag { display: inline; }

        @media (max-width: 380px) {
          .fv-card { padding: 18px; }
          .state-card, .time-gate-card { padding: 16px 14px; }
          .state-icon { width: 48px; height: 48px; margin-bottom: 12px; }
          .schedule-pill { padding: 8px 12px; }
          .fv-title { font-size: 16px; }
        }
        @media (max-width: 360px) {
          .range-number { font-size: 26px; }
        }
        @media (max-width: 340px) {
          .fv-card { padding: 14px; }
          .identity-name { font-size: 15px; }
          .sys-label { display: none; }
        }
        @media (max-width: 360px) {
          .footer-tag { display: none; }
        }

        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.01ms !important;
          }
        }
      `}</style>

      <div className="fv-card">

        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 27, height: 27, borderRadius: 7, background: "#1a1a24", border: "0.5px solid var(--line)", overflow: "hidden" }}>
              <img src="/assets/solit03.jpeg" alt="Solit" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </div>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)", letterSpacing: 0.2 }}>Solit POS</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--accent)", boxShadow: "0 0 6px var(--accent-glow)", animation: "pulse-accent 2s ease infinite" }} />
            <span className="sys-label" style={{ fontFamily: "var(--mono)", fontSize: 9.5, color: "var(--text-faint)", letterSpacing: 0.5 }}>sys online</span>
          </div>
        </div>

        {/* Title */} 
        <div style={{ textAlign: "center", marginBottom: 16 }}>
          <div className="fv-title" style={{ fontWeight: 600, color: "var(--text)", letterSpacing: 0.1, marginBottom: 4 }}>
            {stage === "enroll" || stage === "enrolling"
              ? "Daftarkan Wajah"
              : isRonda ? "Absen Ronda"
                : attendanceDirection === "OUT" ? "Absen Pulang" : "Absen Masuk"}
          </div>
          <div style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--text-faint)", letterSpacing: 0.4 }}>
            Solit POS · Absensi Biometrik · Shift {userShift}
            {isHolidayToday && <span style={{ color: "rgba(251,146,60,0.75)" }}> · Hari Libur (Lembur)</span>}
          </div>
        </div>

        {/* User Identity Confirmation Card */}
        {userName && !["loading", "checking", "success", "out-of-time", "day-off", "early-checkout-request"].includes(stage) && (
          <UserIdentityCard name={userName} role={userRole} shift={userShift} onLogout={handleLogout} />
        )}

        {/* Loading / Checking */}
        {(stage === "loading" || stage === "checking") && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, padding: "38px 0" }}>
            <div className="spinner" />
            <div style={{ fontSize: 12, color: "var(--text-dim)", letterSpacing: 0.3 }}>
              {gpsLoading ? "Mendeteksi lokasi GPS..." : message}
            </div>
          </div>
        )}

        {/* Day Off */}
        {stage === "day-off" && (
          <div style={{ padding: "8px 0 0" }}>
            <StatusPanel
              tone="orange"
              icon={<IconCalendarCheck />}
              title="Hari Ini Kamu Libur"
              body={
                <>
                  Absen tidak wajib di hari libur.<br />
                  {/* ✅ FIX (poin 12): kalau tetap absen, sekarang dihitung lembur penuh */}
                  Tapi kalau tetap masuk, jam kerjamu{" "}
                  <span style={{ color: "rgba(251,146,60,0.85)", fontWeight: 600 }}>akan dihitung lembur penuh</span>.
                </>
              }
            />
            <PrimaryButton onClick={() => { setStage("location"); setMessage("Cek lokasi untuk absen lembur hari libur"); }}>
              Tetap Absen (Lembur) →
            </PrimaryButton>
            <GhostButton style={{ marginTop: 10, width: "100%", textAlign: "center" }} disabled={skipping} onClick={handleSkipToRedirect}>
              {skipping ? "Mengalihkan..." : "Lewati, tidak usah absen →"}
            </GhostButton>
          </div>
        )}

        {/* Out of time */}
        {stage === "out-of-time" && (
          <div style={{ padding: "8px 0 0" }}>
            <StatusPanel
              tone="amber"
              variant="time-gate"
              icon={<IconClock />}
              title={timeInfo?.reason === "TOO_EARLY" ? "Absen Belum Dibuka" : "Waktu Absen Berakhir"}
              body={
                timeInfo?.reason === "TOO_EARLY"
                  ? <span>Absen dibuka pukul <span style={{ color: "#fbbf24", fontWeight: 600 }}>{openAtStr} WIB</span></span>
                  : <span>Batas absen pukul <span style={{ color: "#fbbf24", fontWeight: 600 }}>{closeAtStr} WIB</span></span>
              }
            >
              <SchedulePill label="Jam absen shift" shift={userShift} openAt={openAtStr} closeAt={closeAtStr} />
              <div style={{ marginTop: 10, fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)" }}>
                Waktu sekarang: <span>{clockStr} WIB</span>
              </div>
            </StatusPanel>
            <PrimaryButton style={{ marginTop: 16 }} disabled={skipping} loading={skipping} loadingText="Mengalihkan..." onClick={handleSkipToRedirect}>
              Lanjut ke Dashboard →
            </PrimaryButton>
          </div>
        )}

        {/* Early checkout — belum waktunya pulang, minta izin admin */}
        {stage === "early-checkout-request" && (
          <div style={{ padding: "8px 0 0" }}>
            <StatusPanel tone="amber" variant="time-gate" icon={<IconClock />} title="Belum Waktunya Pulang" body={earlyCheckoutMsg} />

            {earlyCheckoutSubmitted ? (
              <div style={{ marginTop: 16, textAlign: "center" }}>
                <div style={{ fontSize: 13, color: "rgba(74,222,128,0.85)", marginBottom: 12 }}>
                  Pengajuan izin terkirim. Tunggu persetujuan admin/atasan, lalu coba absen pulang lagi.
                </div>
                <PrimaryButton onClick={() => window.location.reload()}>Coba Absen Lagi</PrimaryButton>
              </div>
            ) : (
              <div style={{ marginTop: 16 }}>
                <label style={{ fontSize: 11, color: "var(--text-dim)", display: "block", marginBottom: 6 }}>
                  Alasan pulang cepat *
                </label>
                <textarea
                  className="fv-textarea"
                  value={earlyCheckoutReason}
                  onChange={e => setEarlyCheckoutReason(e.target.value)}
                  placeholder="Contoh: keperluan keluarga mendadak..."
                  rows={3}
                />
                {earlyCheckoutError && (
                  <div style={{ fontSize: 11, color: "var(--err)", marginBottom: 10 }}>{earlyCheckoutError}</div>
                )}
                <PrimaryButton disabled={earlyCheckoutSubmitting} onClick={submitEarlyCheckoutRequest}>
                  {earlyCheckoutSubmitting ? "Mengirim..." : "Ajukan Izin Pulang Cepat"}
                </PrimaryButton>
              </div>
            )}

            <GhostButton style={{ marginTop: 12, width: "100%", textAlign: "center" }} disabled={skipping} onClick={handleSkipToRedirect}>
              {skipping ? "Mengalihkan..." : "Kembali ke Dashboard →"}
            </GhostButton>
          </div>
        )}

        {/* Success */}
        {stage === "success" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "32px 0" }}>
            <div className="success-circle"><IconCheck /></div>
            <div style={{ fontSize: 14, fontWeight: 500, color: "var(--text)", textAlign: "center" }}>{message}</div>
            {gpsCoords && currentDistance !== null && (
              <div style={{ fontSize: 11, color: "rgba(74,222,128,0.75)", display: "flex", alignItems: "center", gap: 5 }}>
                <GpsPing />
                {currentDistance}m dari kantor · ±{Math.round(gpsCoords.accuracy)}m
              </div>
            )}
            <div style={{ fontSize: 11, color: "var(--text-faint)" }}>Mengalihkan ke dashboard...</div>
          </div>
        )}

        {/* Error */}
        {stage === "error" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "30px 0" }}>
            <IconBadge tone="red"><IconAlertCircle /></IconBadge>
            <div style={{ fontSize: 13, color: "var(--err)", textAlign: "center" }}>{message}</div>
            <PrimaryButton onClick={() => window.location.reload()} style={{ maxWidth: 180 }}>Refresh halaman</PrimaryButton>
            <BiometricButton
              eligible={biometricEligible} supported={biometricDeviceSupported}
              busy={bioBusy} enrolled={biometricEnrolled} error={bioError}
              onClick={handleBiometricAttendance}
            />
          </div>
        )}

        {/* Face conflict — wajah bentrok dengan akun lain / sudah terdaftar */}
        {stage === "face-conflict" && (
          <div style={{ padding: "8px 0 0" }}>
            <StatusPanel
              tone="red"
              icon={<IconAlertCircle />}
              title={faceConflict?.code === "ALREADY_ENROLLED" ? "Wajah Sudah Terdaftar" : "Wajah Terdeteksi di Akun Lain"}
              body={message}
            >
              <div style={{ textAlign: "left", background: "rgba(255,255,255,0.03)", border: "0.5px solid var(--line)", borderRadius: 11, padding: "14px 16px" }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.6)", marginBottom: 6 }}>
                  Yang perlu dilakukan
                </div>
                <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.7 }}>
                  Hubungi <b>Admin</b>. Admin cek di <b>Management User</b>
                  {faceConflict?.conflictName && <> apakah data wajah akun <b>{faceConflict.conflictName}</b> benar milik orangnya</>}
                  , lalu tekan <b>Reset Wajah</b> pada akun yang datanya salah. Setelah itu kamu bisa daftar ulang.
                </div>
              </div>
            </StatusPanel>

            <BiometricButton
              eligible={biometricEligible} supported={biometricDeviceSupported}
              busy={bioBusy} enrolled={biometricEnrolled} error={bioError}
              onClick={handleBiometricAttendance}
            />

            <GhostButton
              style={{ marginTop: 10, width: "100%", textAlign: "center", color: "rgba(248,113,113,0.55)" }}
              onClick={handleRejectAttendance}
              disabled={skipping}
            >
              {skipping ? "Mengalihkan..." : "Lewati absen →"}
            </GhostButton>
          </div>
        )}

        {/* No Camera */}
        {stage === "no-camera" && (
          <div style={{ padding: "8px 0 0" }}>
            <StatusPanel
              tone="amber"
              icon={<IconNoCamera />}
              title="Kamera Tidak Tersedia"
              body={<>Perangkat ini tidak memiliki kamera.<br />Absensi wajah tidak dapat dilakukan.</>}
            >
              <SchedulePill label="Shift" shift={userShift} openAt={openAtStr} closeAt={closeAtStr} />
            </StatusPanel>

            <PrimaryButton
              disabled={skipping}
              loading={skipping}
              loadingText="Mengalihkan..."
              onClick={async () => {
                setSkipping(true);
                try {
                  await fetch("/api/auth/face-verify", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      latitude: gpsCoords?.latitude ?? null,
                      longitude: gpsCoords?.longitude ?? null,
                      accuracy: gpsCoords?.accuracy ?? null,
                    }),
                  });
                } catch { /* tetap lanjut */ }
                window.location.href = redirectTo;
              }}
            >
              <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <IconArrowRight />
                Lanjut ke Dashboard Tanpa Absen
              </span>
            </PrimaryButton>

            <BiometricButton
              eligible={biometricEligible} supported={biometricDeviceSupported}
              busy={bioBusy} enrolled={biometricEnrolled} error={bioError}
              onClick={handleBiometricAttendance}
            />
            <div style={{ marginTop: 10, textAlign: "center", fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)" }}>
              Kehadiran akan tercatat sebagai <span style={{ color: "rgba(251,191,36,0.65)" }}>SKIPPED</span>
            </div>
          </div>
        )}

        {/* GPS Permission Denied */}
        {stage === "gps-denied" && (
          <div style={{ padding: "8px 0 0" }}>
            <StatusPanel
              tone="red"
              icon={<IconLocationPin slashed stroke="var(--err)" />}
              title="Izin Lokasi Diblokir"
              body={<>Browser atau HP kamu menolak akses lokasi.<br />Ikuti salah satu langkah di bawah ini:</>}
            >
              <div style={{ textAlign: "left", background: "rgba(255,255,255,0.03)", border: "0.5px solid var(--line)", borderRadius: 11, padding: "14px 16px" }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.6)", marginBottom: 6 }}>
                  1. Cek Location Services HP
                </div>
                <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.7, marginBottom: 12 }}>
                  Buka <b>Setelan HP → Lokasi</b>, pastikan tombol lokasi dalam keadaan <b>ON/Aktif</b>.
                </div>
                <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.6)", marginBottom: 6 }}>
                  2. Cek izin lokasi di browser
                </div>
                <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.7 }}>
                  Tap ikon di sebelah kiri alamat website (address bar) → <b>Site settings/Permissions</b> → <b>Location</b> → ubah ke <b>Allow/Izinkan</b>.
                </div>
              </div>
            </StatusPanel>

            <PrimaryButton onClick={checkLocation} disabled={gpsLoading} loading={gpsLoading} loadingText="Mengecek ulang...">
              Sudah Diaktifkan — Coba Lagi
            </PrimaryButton>
            <GhostButton style={{ marginTop: 10, color: "rgba(248,113,113,0.55)" }} onClick={handleRejectAttendance} disabled={skipping}>
              {skipping ? "Mengalihkan..." : "Lewati absen →"}
            </GhostButton>
          </div>
        )}

        {/* GPS akurasi terlalu buruk (device kemungkinan pakai lokasi jaringan, bukan GPS chip) */}
        {stage === "gps-weak" && (
          <div style={{ padding: "8px 0 0" }}>
            <StatusPanel
              tone="amber"
              icon={<IconLocationPin stroke="#fbbf24" />}
              title="Akurasi GPS Terlalu Rendah"
              body={
                <>
                  {weakGpsAccuracy != null && (
                    <>Akurasi saat ini <span style={{ color: "#fbbf24", fontWeight: 600 }}>±{weakGpsAccuracy}m</span> — jauh di atas batas wajar.<br /></>
                  )}
                  Ini biasanya berarti HP memakai lokasi jaringan (WiFi/seluler), bukan chip GPS asli.
                </>
              }
            >
              <div style={{ textAlign: "left", background: "rgba(255,255,255,0.03)", border: "0.5px solid var(--line)", borderRadius: 11, padding: "14px 16px" }}>
                {detectOS() === "android" ? (
                  <>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.6)", marginBottom: 6 }}>
                      Android — aktifkan Lokasi Akurat
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.7 }}>
                      Buka <b>Setelan → Lokasi</b>, pastikan <b>Google Location Accuracy / Lokasi Akurat</b> aktif. Cek juga mode lokasi bukan <b>"Hemat Baterai"</b> — pilih <b>"Akurasi Tinggi"</b>.
                    </div>
                  </>
                ) : detectOS() === "ios" ? (
                  <>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.6)", marginBottom: 6 }}>
                      iPhone — aktifkan Precise Location
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.7 }}>
                      Buka <b>Settings → Privacy & Security → Location Services</b> → cari browser yang dipakai (Chrome/Safari) → aktifkan <b>Precise Location</b>.
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.7 }}>
                    Aktifkan mode lokasi <b>"Akurasi Tinggi / Precise Location"</b> di Setelan HP → Lokasi, lalu coba lagi.
                  </div>
                )}
              </div>
            </StatusPanel>

            <PrimaryButton onClick={checkLocation} disabled={gpsLoading} loading={gpsLoading} loadingText="Mengecek ulang...">
              Sudah Diaktifkan — Coba Lagi
            </PrimaryButton>

            <BiometricButton
              eligible={biometricEligible} supported={biometricDeviceSupported}
              busy={bioBusy} enrolled={biometricEnrolled} error={bioError}
              onClick={handleBiometricAttendance}
            />

            <GhostButton style={{ marginTop: 10, color: "rgba(248,113,113,0.55)" }} onClick={handleRejectAttendance} disabled={skipping}>
              {skipping ? "Mengalihkan..." : "Lewati absen →"}
            </GhostButton>
          </div>
        )}

        {/* Location stage */}
        {stage === "location" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "30px 0" }}>
            <div style={{ position: "relative", width: 64, height: 64, marginBottom: 22, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div style={{ position: "absolute", width: 64, height: 64, borderRadius: "50%", background: "rgba(74,222,128,0.08)", border: "0.5px solid rgba(74,222,128,0.2)" }} />
              <div style={{ position: "absolute", width: 48, height: 48, borderRadius: "50%", background: "rgba(74,222,128,0.06)", animation: "gps-ping 2s ease-out infinite" }} />
              <IconLocationPin size={28} stroke="var(--ok)" style={{ position: "relative", zIndex: 1 }} />
            </div>
            <div style={{ fontSize: 16, fontWeight: 600, color: "var(--text)", marginBottom: 8 }}>
              {needEnrollState ? "Cek Lokasi Sebelum Daftar" : "Cek Lokasi Absen"}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 30, lineHeight: 1.6 }}>
              {needEnrollState
                ? <span>Wajib cek lokasi sebelum mendaftarkan wajah.<br />Pastikan dalam radius <span style={{ color: "rgba(255,255,255,0.68)", fontWeight: 600 }}>{MAX_DISTANCE_METERS}m</span> dari kantor</span>
                : <span>Pastikan berada dalam radius <span style={{ color: "rgba(255,255,255,0.68)", fontWeight: 600 }}>{MAX_DISTANCE_METERS}m</span> dari kantor</span>
              }
            </div>
            <PrimaryButton style={{ maxWidth: 220 }} onClick={checkLocation}>
              <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <IconLocationPin size={14} stroke="currentColor" strokeWidth={2} />
                Cek Lokasi Saya
              </span>
            </PrimaryButton>
            <GhostButton style={{ marginTop: 12, color: "rgba(248,113,113,0.55)" }} onClick={handleRejectAttendance} disabled={skipping}>
              {skipping ? "Mengalihkan..." : "Lewati absen →"}
            </GhostButton>
          </div>
        )}

        {/* Out of range */}
        {stage === "out-of-range" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "26px 0" }}>
            <div style={{ width: "100%", background: "rgba(248,113,113,0.07)", border: "0.5px solid rgba(248,113,113,0.2)", borderRadius: 14, padding: "18px 20px", marginBottom: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 12 }}>
                <div>
                  <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)", letterSpacing: 0.5, marginBottom: 4 }}>JARAK KAMU</div>
                  <div className="range-number" style={{ fontWeight: 700, color: "var(--err)", lineHeight: 1 }}>{currentDistance}<span style={{ fontSize: 14, color: "rgba(248,113,113,0.6)", marginLeft: 4 }}>m</span></div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)", letterSpacing: 0.5, marginBottom: 4 }}>BATAS MAKS</div>
                  <div className="range-number" style={{ fontWeight: 700, color: "rgba(255,255,255,0.3)", lineHeight: 1 }}>{MAX_DISTANCE_METERS}<span style={{ fontSize: 14, color: "rgba(255,255,255,0.2)", marginLeft: 4 }}>m</span></div>
                </div>
              </div>
              <div style={{ height: 4, background: "rgba(255,255,255,0.06)", borderRadius: 2, overflow: "hidden" }}>
                <div style={{ height: "100%", borderRadius: 2, width: `${Math.min(((currentDistance ?? 0) / (MAX_DISTANCE_METERS * 2)) * 100, 100)}%`, background: "linear-gradient(90deg,#f87171,#ef4444)", transition: "width 0.5s ease" }} />
              </div>
              <div style={{ fontSize: 10, color: "rgba(248,113,113,0.55)", marginTop: 8 }}>
                Terlalu jauh {currentDistance != null ? `+${currentDistance - MAX_DISTANCE_METERS}m` : ""} dari batas
              </div>
            </div>
            {gpsCoords && (
              <a href={`https://maps.google.com/?q=${gpsCoords.latitude},${gpsCoords.longitude}`} target="_blank" rel="noopener noreferrer"
                style={{ fontSize: 11, color: "rgba(96,165,250,0.75)", marginBottom: 20, display: "flex", alignItems: "center", gap: 5, textDecoration: "none" }}>
                <IconExternalLink />
                {gpsCoords.latitude.toFixed(5)}, {gpsCoords.longitude.toFixed(5)}
                <span style={{ color: "var(--text-faint)" }}>±{Math.round(gpsCoords.accuracy)}m</span>
              </a>
            )}
            <GhostButton style={{ marginTop: 4 }} onClick={checkLocation}>Coba cek ulang →</GhostButton>
            <GhostButton style={{ marginTop: 6, color: "rgba(248,113,113,0.55)" }} onClick={handleRejectAttendance} disabled={skipping}>
              {skipping ? "Mengalihkan..." : "Lewati absen →"}
            </GhostButton>
          </div>
        )}

        {/* Camera view */}
        {showCamera && (
          <>
            {gpsCoords && currentDistance !== null && (
              <div className="gps-info-box">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <GpsPing />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 11, color: "rgba(74,222,128,0.9)", fontWeight: 500 }}>{currentDistance}m dari kantor · ±{Math.round(gpsCoords.accuracy)}m</div>
                    <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)", marginTop: 1 }}>{gpsCoords.latitude.toFixed(5)}, {gpsCoords.longitude.toFixed(5)}</div>
                  </div>
                  <a href={`https://maps.google.com/?q=${gpsCoords.latitude},${gpsCoords.longitude}`} target="_blank" rel="noopener noreferrer" style={{ color: "rgba(96,165,250,0.65)", fontSize: 10 }}>maps ↗</a>
                </div>
              </div>
            )}

            {!isProcessing && (
              <div className="tip-box">
                <div style={{ fontSize: 10, color: "rgba(255,255,255,0.38)", lineHeight: 1.7 }}>
                  Tips: Pastikan <span style={{ color: "rgba(255,255,255,0.62)" }}>cahaya cukup</span>, wajah <span style={{ color: "rgba(255,255,255,0.62)" }}>menghadap kamera</span>, dan tidak tertutup masker
                </div>
              </div>
            )}

            {!isProcessing && (
              <BiometricButton
                eligible={biometricEligible} supported={biometricDeviceSupported}
                busy={bioBusy} enrolled={biometricEnrolled} error={bioError}
                onClick={handleBiometricAttendance}
              />
            )}

            {attempts > 0 && !isProcessing && (
              <div className="fail-badge">
                <div className="fail-badge-dot" />
                <div className="fail-badge-text">Wajah tidak dikenali — coba lagi</div>
                <div className="fail-badge-count">{attempts}/{MAX_ATTEMPTS}</div>
              </div>
            )}

            {/* ✅ NEW — peringatan kualitas gambar (cahaya/blur) */}
            {qualityWarning && !isProcessing && (
              <div
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  background: "rgba(251,191,36,0.1)", border: "0.5px solid rgba(251,191,36,0.3)",
                  borderRadius: 10, padding: "9px 12px", marginBottom: 10,
                  animation: "fadeSlide 0.2s ease",
                }}
              >
                <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#fbbf24", flexShrink: 0, animation: "pulse-amber 0.8s ease infinite" }} />
                <div style={{ flex: 1, fontSize: 11, color: "#fbbf24", letterSpacing: 0.2, lineHeight: 1.5 }}>
                  {qualityWarning === "DARK"
                    ? "Ruangan terlalu gelap — cari tempat lebih terang atau hadap ke sumber cahaya."
                    : qualityWarning === "BRIGHT"
                      ? "Cahaya terlalu silau/backlight — hindari lampu/jendela tepat di belakangmu."
                      : "Wajah kurang tajam — pegang HP lebih stabil & jaga jarak wajah."}
                </div>
              </div>
            )}

            <div className="status-chip">
              <div className={`s-dot ${isProcessing ? "s-dot-amber" : faceDetected ? "s-dot-green" : "s-dot-gray"}`} />
              <div style={{ flex: 1, fontSize: 11, color: isProcessing ? "var(--warn)" : faceDetected ? "rgba(255,255,255,0.72)" : "var(--text-dim)", letterSpacing: 0.2 }}>
                {isProcessing ? message : faceDetected ? `Wajah terdeteksi — tahan untuk ${userName || "absen"}` : `Posisikan wajah ${userName ? `(${userName})` : ""}`}
              </div>
              <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)" }}>{attempts}/{MAX_ATTEMPTS}</div>
            </div>

            <div className="cam-box">
              <video ref={videoRef} playsInline muted autoPlay />
              <canvas ref={canvasRef} />
              <div className="cam-grid" /><div className="cam-scanline" />
              <div className="face-oval">
                <div className="face-oval-spin1" />
                <div className="face-oval-spin2" />
                <div className={`face-target ${faceDetected ? "on" : "off"}`}>
                  <span className="fc fc-tl" /><span className="fc fc-tr" />
                  <span className="fc fc-bl" /><span className="fc fc-br" />
                </div>
              </div>
              <div className="hud hud-tl"><div>cam·0</div><div className="blink" style={{ color: "rgba(255,255,255,0.45)" }}>● rec</div>{userName && <div style={{ color: "#93c5fd", fontWeight: 600, marginTop: 2 }}>{userName}</div>}</div>
              <div className="hud hud-tr"><div>640×480</div><div style={{ color: confColor }}>{confidence}%</div></div>
              <div className="hud hud-bl" style={{ color: confColor, fontSize: 9 }}>{confidence >= AUTO_CAPTURE_CONFIDENCE * 100 ? "conf: lock " : "conf: scan"}</div>
              <div className="hud hud-br">{currentDistance != null ? ` ${currentDistance}m` : clockStr}</div>
              <div className="hold-bar-wrap"><div className="hold-bar-fill" style={{ width: `${holdProgress}%`, background: holdProgress > 80 ? "var(--accent)" : "rgba(255,255,255,0.3)" }} /></div>
              {isProcessing && (<div className="proc-overlay"><div className="spinner" /><div style={{ fontSize: 11, color: "rgba(255,255,255,0.55)", letterSpacing: 0.3 }}>{message}</div></div>)}
            </div>

            <div style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)", marginBottom: 4, letterSpacing: 0.3 }}>
                <span>confidence</span>
                <span style={{ color: confColor }}>{confidence}%{confidence >= AUTO_CAPTURE_CONFIDENCE * 100 ? " — ready " : ""}</span>
              </div>
              <div className="pbar-wrap"><div className="pbar-fill" style={{ width: `${confidence}%`, background: confColor }} /></div>
            </div>

            {holdProgress > 0 && (
              <div style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-faint)", marginBottom: 4, letterSpacing: 0.3 }}>
                  <span>auto-capture</span><span style={{ color: "var(--accent)" }}>{holdProgress}%</span>
                </div>
                <div className="pbar-wrap"><div className="pbar-fill" style={{ width: `${holdProgress}%`, background: "var(--accent)" }} /></div>
              </div>
            )}

            {attempts >= MAX_ATTEMPTS && !isProcessing && (
              <div
                style={{
                  background: "rgba(239, 68, 68, 0.12)",
                  border: "1px solid rgba(239, 68, 68, 0.3)",
                  borderRadius: 8,
                  padding: "10px 14px",
                  marginTop: 10,
                  textAlign: "center",
                  fontSize: 11,
                  color: "#f87171",
                  lineHeight: 1.5,
                }}
              >
                ⚠️ <b>Wajah Tidak Cocok</b><br />
                Wajah di kamera tidak sesuai dengan akun <b>{userName || "ini"}</b>.<br />
                Pendaftaran ulang atau reset data wajah hanya dapat dilakukan oleh <b>Admin</b>.
              </div>
            )}
          </>
        )}

        {/* Terminal log */}
        {!["loading", "checking", "out-of-time", "day-off", "early-checkout-request"].includes(stage) && (
          <div style={{ marginTop: 14, marginBottom: 14 }}>
            <div style={{ fontFamily: "var(--mono)", fontSize: 9, color: "var(--text-faint)", letterSpacing: 0.5, marginBottom: 5 }}>system log</div>
            <div className="t-log">
              {logs.map((l, i) => (
                <div key={i} className="t-log-entry">
                  <span className="t-time">[{l.time}]</span>
                  <span style={{ color: logColor[l.type] }}>{l.msg}</span>
                </div>
              ))}
              <div ref={logEndRef} />
            </div>
          </div>
        )}

        {/* Footer */}
        {!["loading", "checking", "success", "out-of-time", "early-checkout-request"].includes(stage) && (
          <div style={{ borderTop: "0.5px solid var(--line-soft)", paddingTop: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <GhostButton onClick={handleLogout}>Bukan Anda? Ganti akun</GhostButton>
            <div className="footer-tag" style={{ fontFamily: "var(--mono)", fontSize: 9, color: "rgba(255,255,255,0.16)", letterSpacing: 0.4 }}>biometric only · wib</div>
          </div>
        )}
      </div>
    </main>
  );
}
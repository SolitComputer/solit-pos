"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { DoorOpen, AlarmClock, Info } from "lucide-react";
import {
  LoginLabel,
  LoginNotice,
  PasswordField,
  PosLoginShell,
  PosLoginSplash,
  SubmitButton,
} from "./PosLoginBrand";

type LoginStage = "login" | "set-password";

// ── Komponen inner yang pakai useSearchParams ─────────────────────────────────
// Dipisah karena useSearchParams harus dibungkus Suspense di Next.js App Router
function LoginInner() {
  const searchParams = useSearchParams();
  const loginReason = searchParams.get("reason");

  const [stage, setStage] = useState<LoginStage>("login");

  // Login form
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Set password form
  const [setupToken, setSetupToken] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");

  //  Kalau ada ?reason=force_logout atau session_expired,
  // clear error state supaya tidak bentrok dengan banner
  useEffect(() => {
    if (loginReason) setError("");
  }, [loginReason]);

  const handleLogin = async () => {
    setError("");
    if (!phone || !password) {
      setError("Nomor WA dan password wajib diisi");
      return;
    }
    if (phone.length < 8) {
      setError("Nomor WA terlalu pendek");
      return;
    }
    try {
      setLoading(true);
      const fullPhone = "0" + phone;
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: fullPhone, password }),
      });
      const result = await res.json();

      if (result.needSetPassword) {
        setSetupToken(result.setupToken ?? "");
        setStage("set-password");
        return;
      }

      if (!result.success) {
        setError(result.message || "Login gagal");
        return;
      }

      setTimeout(() => {
        const target = result.redirect ?? "/dashboard";
        window.location.replace(target + "?_cb=" + Date.now());
      }, 300);
    } catch {
      setError("Terjadi kesalahan koneksi");
    } finally {
      setLoading(false);
    }
  };

  const handleSetPassword = async () => {
    setPwError("");
    setPwSuccess("");
    if (!newPw || !confirmPw) {
      setPwError("Semua field wajib");
      return;
    }
    if (newPw !== confirmPw) {
      setPwError("Password tidak cocok");
      return;
    }
    if (newPw.length < 6) {
      setPwError("Minimal 6 karakter");
      return;
    }

    try {
      setPwLoading(true);
      const res = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          setupToken,
          password: newPw,
          confirmPassword: confirmPw,
        }),
      });
      const result = await res.json();
      if (!result.success) {
        setPwError(result.message);
        return;
      }
      setPwSuccess("Password berhasil dibuat! Silakan login.");
      setTimeout(() => {
        setStage("login");
        setNewPw("");
        setConfirmPw("");
      }, 1800);
    } catch {
      setPwError("Terjadi kesalahan");
    } finally {
      setPwLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      if (stage === "login") handleLogin();
      else handleSetPassword();
    }
  };

  return (
    <PosLoginShell
      title={stage === "login" ? "Selamat datang" : "Buat password"}
      subtitle={stage === "login" ? "Masuk pakai akun Solit POS kamu" : "Untuk login pertama kali"}
    >
      {/* ── LOGIN STAGE ── */}
      {stage === "login" && (
        <div>
          {/* Banner force logout — muncul ketika di-redirect dari middleware */}
          {loginReason === "force_logout" && (
            <LoginNotice tone="amber" icon={<DoorOpen size={18} />}>
              Sesi kamu telah diakhiri oleh admin. Silakan login kembali untuk melanjutkan.
            </LoginNotice>
          )}

          {/* Banner session expired — auto logout jam 03:00 WIB */}
          {loginReason === "session_expired" && (
            <LoginNotice tone="blue" icon={<AlarmClock size={18} />}>
              Sesi kamu telah berakhir otomatis. Silakan login kembali.
            </LoginNotice>
          )}

          {/* Error login — tampil di bawah banner kalau ada reason */}
          {error && (
            <LoginNotice tone="red" icon={<Info size={18} />} shake>
              {error}
            </LoginNotice>
          )}

          <div className="space-y-5">
            {/* Nomor WA */}
            <div>
              <LoginLabel htmlFor="pos-phone">Nomor WhatsApp</LoginLabel>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 grid w-12 select-none place-items-center text-base font-medium"
                  style={{ color: "var(--pl-muted)", borderRight: "1px solid var(--pl-line)" }}
                >
                  0
                </span>
                <input
                  id="pos-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="8xxxxxxxxxx"
                  className="pl-input tabular-nums"
                  style={{ paddingLeft: 64, paddingRight: 16 }}
                  value={phone}
                  onChange={(e) => {
                    let digits = e.target.value.replace(/\D/g, "");
                    if (digits.startsWith("628"))
                      digits = digits.slice(2);
                    else if (digits.startsWith("62"))
                      digits = digits.slice(2);
                    else if (digits.startsWith("08"))
                      digits = digits.slice(1);
                    else if (digits.startsWith("0"))
                      digits = digits.slice(1);
                    setPhone(digits.slice(0, 13));
                  }}
                  onKeyDown={handleKeyDown}
                />
              </div>
              
            </div>

            <PasswordField
              id="pos-password"
              label="Password"
              placeholder="••••••••"
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
              onKeyDown={handleKeyDown}
              visible={showPw}
              onToggle={() => setShowPw((p) => !p)}
            />

            <SubmitButton onClick={handleLogin} loading={loading} loadingText="Memproses...">
              Masuk ke Dashboard
            </SubmitButton>
          </div>
        </div>
      )}

      {/* ── SET PASSWORD STAGE ── */}
      {stage === "set-password" && (
        <div>
          <LoginNotice tone="blue">
            Selamat datang! Akun Anda sudah dibuat oleh admin. Silakan buat password untuk pertama kali.
          </LoginNotice>
          {pwError && (
            <LoginNotice tone="red" shake>
              {pwError}
            </LoginNotice>
          )}
          {pwSuccess && <LoginNotice tone="green">{pwSuccess}</LoginNotice>}

          <div className="space-y-5">
            <PasswordField
              id="pos-new-password"
              label="Password Baru"
              placeholder="Minimal 6 karakter"
              autoComplete="new-password"
              value={newPw}
              onChange={setNewPw}
              onKeyDown={handleKeyDown}
              visible={showNewPw}
              onToggle={() => setShowNewPw((p) => !p)}
            />
            <PasswordField
              id="pos-confirm-password"
              label="Konfirmasi Password"
              placeholder="Ulangi password"
              autoComplete="new-password"
              value={confirmPw}
              onChange={setConfirmPw}
              onKeyDown={handleKeyDown}
            />
            <SubmitButton onClick={handleSetPassword} loading={pwLoading} loadingText="Menyimpan...">
              Simpan Password
            </SubmitButton>
            <button
              type="button"
              onClick={() => setStage("login")}
              className="min-h-[44px] w-full rounded-lg text-sm font-semibold"
              style={{ color: "var(--pl-accent)" }}
            >
              Kembali ke halaman login
            </button>
          </div>
        </div>
      )}
    </PosLoginShell>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<PosLoginSplash />}>
      <LoginInner />
    </Suspense>
  );
}
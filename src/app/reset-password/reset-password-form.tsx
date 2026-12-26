"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { buttonClasses } from "@/components/ui/button";

interface ResetPasswordFormProps {
  initialAuthenticated: boolean;
  initialUserId: string | null;
  initialMustChangePassword: boolean;
  supabaseUrl?: string | null;
  supabaseAnonKey?: string | null;
}

type SessionMode = "checking" | "recovery" | "authenticated" | "invalid";

const MIN_PASSWORD_LENGTH = 8;

function parseHashParams(hash: string): URLSearchParams {
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
  return new URLSearchParams(clean);
}

const SENSITIVE_URL_PARAMS = [
  "code",
  "token_hash",
  "access_token",
  "refresh_token",
  "type",
  "error",
  "error_code",
  "error_description",
];

/**
 * R-03: hapus parameter token pemulihan dari URL segera sesudah dibaca,
 * supaya tidak tertinggal di riwayat browser, bookmark, atau tangkapan layar.
 * Parameter non-sensitif dipertahankan.
 */
function scrubSensitiveUrlParams(): void {
  const url = new URL(window.location.href);
  let changed = url.hash !== "";
  for (const key of SENSITIVE_URL_PARAMS) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  if (!changed) return;
  url.hash = "";
  window.history.replaceState(null, "", url.pathname + url.search);
}

export function ResetPasswordForm({
  initialAuthenticated,
  initialMustChangePassword,
  supabaseUrl,
  supabaseAnonKey,
}: ResetPasswordFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<SessionMode>(
    initialAuthenticated ? "authenticated" : "checking"
  );
  const [mustChangePassword, setMustChangePassword] = useState(
    initialMustChangePassword
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    async function initSession() {
      let supabase: ReturnType<typeof createSupabaseBrowserClient>;
      try {
        supabase = createSupabaseBrowserClient(supabaseUrl, supabaseAnonKey);
      } catch {
        if (active) {
          setError("Konfigurasi server belum lengkap. Hubungi Owner.");
          setMode("invalid");
        }
        return;
      }

      const { data: authListener } = supabase.auth.onAuthStateChange(
        (event, session) => {
          if (!active) return;
          if (event === "PASSWORD_RECOVERY" && session?.user) {
            setMode("recovery");
          } else if (event === "SIGNED_IN" && session?.user) {
            setMode((prev) =>
              prev === "recovery" ? "recovery" : "authenticated"
            );
          }
        }
      );
      unsubscribe = () => authListener.subscription.unsubscribe();

      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = parseHashParams(window.location.hash);

      const code = searchParams.get("code");
      const tokenHash = searchParams.get("token_hash");
      const typeParam = searchParams.get("type");
      const hashAccessToken = hashParams.get("access_token");
      const hashRefreshToken = hashParams.get("refresh_token");
      const hashType = hashParams.get("type");
      const errorDescription =
        searchParams.get("error_description") ??
        hashParams.get("error_description");

      // Token sudah terbaca ke variabel lokal: bersihkan URL sekarang,
      // sebelum pertukaran sesi apa pun berjalan.
      scrubSensitiveUrlParams();

      if (errorDescription) {
        if (active) {
          setError(
            "Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk."
          );
          setMode("invalid");
        }
        return;
      }

      // 1. Alur PKCE: ?code=...
      if (code) {
        const { data, error: exchangeError } =
          await supabase.auth.exchangeCodeForSession(code);
        if (!active) return;
        if (exchangeError || !data.user) {
          setError(
            "Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk."
          );
          setMode("invalid");
          return;
        }
        setMode("recovery");
        return;
      }

      // 2. Alur token_hash: ?token_hash=...&type=recovery
      if (tokenHash && typeParam === "recovery") {
        const { data, error: otpError } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: "recovery",
        });
        if (!active) return;
        if (otpError || !data.user) {
          setError(
            "Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk."
          );
          setMode("invalid");
          return;
        }
        setMode("recovery");
        return;
      }

      // 3. Alur implicit hash: #access_token=...&refresh_token=...&type=recovery
      if (hashAccessToken && hashRefreshToken) {
        const { data, error: setSessionError } = await supabase.auth.setSession({
          access_token: hashAccessToken,
          refresh_token: hashRefreshToken,
        });
        if (!active) return;
        if (setSessionError || !data.user) {
          setError(
            "Tautan pemulihan tidak valid atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk."
          );
          setMode("invalid");
          return;
        }
        setMode(hashType === "recovery" ? "recovery" : "authenticated");
        return;
      }

      // 4. Cek sesi aktif (pengguna sudah login atau sesi pemulihan sudah terpasang)
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!active) return;

      if (user) {
        setMode((prev) => (prev === "recovery" ? "recovery" : "authenticated"));
      } else {
        setMode("invalid");
      }
    }

    void initSession();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [supabaseUrl, supabaseAnonKey]);

  const handleSignOut = async () => {
    try {
      const supabase = createSupabaseBrowserClient(supabaseUrl, supabaseAnonKey);
      await supabase.auth.signOut();
    } catch {
      // Tetap arahkan ke /login bila signOut gagal.
    }
    router.push("/login");
    router.refresh();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`);
      return;
    }

    if (password !== confirmPassword) {
      setError("Konfirmasi kata sandi tidak sama dengan kata sandi baru.");
      return;
    }

    let supabase: ReturnType<typeof createSupabaseBrowserClient>;
    try {
      supabase = createSupabaseBrowserClient(supabaseUrl, supabaseAnonKey);
    } catch {
      setError("Konfigurasi server belum lengkap. Hubungi Owner.");
      return;
    }

    setSubmitting(true);
    try {
      // Penggantian kata sandi dan penghapusan flag must_change_password
      // dilakukan server dalam satu endpoint: flag dikunci trigger DB untuk
      // non-Owner, dan server hanya menghapusnya setelah kata sandi terbukti
      // berubah, jadi flag tidak bisa dimatikan tanpa mengganti kata sandi.
      const response = await fetch("/api/auth/complete-password-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = (await response.json().catch(() => null)) as {
        error?: string;
        code?: string;
      } | null;

      if (!response.ok) {
        if (result?.code === "same_password") {
          setError("Kata sandi baru harus berbeda dari kata sandi sebelumnya.");
        } else if (result?.code === "weak_password") {
          setError(
            `Kata sandi terlalu lemah. Gunakan minimal ${MIN_PASSWORD_LENGTH} karakter dengan kombinasi huruf dan angka.`
          );
        } else if (result?.error) {
          setError(result.error);
        } else {
          setError(
            "Gagal menyimpan kata sandi baru. Pastikan sesi masih aktif lalu coba lagi."
          );
        }
        return;
      }

      setMustChangePassword(false);

      if (mode === "recovery") {
        // Akhiri sesi pemulihan agar pengguna masuk ulang bersih di /login.
        await supabase.auth.signOut();
        setSuccessMessage(
          "Kata sandi berhasil diperbarui. Anda akan diarahkan ke halaman masuk."
        );
        redirectTimerRef.current = setTimeout(() => {
          router.push("/login?reset=1");
          router.refresh();
        }, 1400);
      } else {
        setSuccessMessage(
          "Kata sandi berhasil diperbarui. Anda akan diarahkan ke workspace."
        );
        redirectTimerRef.current = setTimeout(() => {
          router.push("/");
          router.refresh();
        }, 1200);
      }
    } catch {
      setError("Terjadi gangguan koneksi. Coba lagi beberapa saat.");
    } finally {
      setSubmitting(false);
    }
  };

  const heading = mustChangePassword
    ? "Ganti Kata Sandi Sementara"
    : mode === "authenticated"
      ? "Ganti Kata Sandi"
      : "Atur Ulang Kata Sandi";

  const subtitle = mustChangePassword
    ? "Untuk keamanan akun, ganti kata sandi sementara yang dibuatkan Owner sebelum masuk ke workspace."
    : mode === "authenticated"
      ? "Masukkan kata sandi baru untuk akun MuseOS Anda."
      : "Masukkan kata sandi baru untuk akun MuseOS Anda.";

  return (
    <div data-testid="reset-password-card">
      <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
        {heading}
      </h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        {subtitle}
      </p>

      {mode === "checking" ? (
        <div
          data-testid="reset-password-loading"
          className="mt-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
        >
          Memeriksa sesi pemulihan...
        </div>
      ) : null}

      {mode === "invalid" ? (
        <div className="mt-6 space-y-4" data-testid="reset-password-invalid">
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
          >
            {error ??
              "Tautan pemulihan tidak ditemukan atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk."}
          </p>
          <Link
            href="/login"
            className={buttonClasses("outline", "base", "base", "w-full")}
          >
            Kembali ke Halaman Masuk
          </Link>
        </div>
      ) : null}

      {successMessage ? (
        <div className="mt-6 space-y-4" data-testid="reset-password-success">
          <p
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            {successMessage}
          </p>
          <Link
            href={mode === "recovery" ? "/login?reset=1" : "/"}
            className={buttonClasses("primary", "base", "base", "w-full")}
          >
            {mode === "recovery" ? "Masuk Sekarang" : "Buka Workspace"}
          </Link>
        </div>
      ) : null}

      {(mode === "recovery" || mode === "authenticated") && !successMessage ? (
        <form
          onSubmit={handleSubmit}
          className="mt-6 space-y-4"
          noValidate
          data-testid="reset-password-form"
        >
          <div>
            <label
              htmlFor="new-password"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Kata sandi baru
            </label>
            <input
              id="new-password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="reset-password-input"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Minimal {MIN_PASSWORD_LENGTH} karakter.
            </p>
          </div>

          <div>
            <label
              htmlFor="confirm-password"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Konfirmasi kata sandi baru
            </label>
            <input
              id="confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              data-testid="reset-password-confirm-input"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
            />
          </div>

          {error ? (
            <p
              role="alert"
              data-testid="reset-password-error"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            data-testid="reset-password-submit"
            className={buttonClasses("primary", "base", "base", "w-full")}
          >
            {submitting ? "Menyimpan..." : "Simpan Kata Sandi Baru"}
          </button>

          <div className="flex items-center justify-between pt-2 text-xs text-slate-500 dark:text-slate-400">
            {mode === "authenticated" && !mustChangePassword ? (
              <Link
                href="/"
                className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-300"
              >
                Kembali ke workspace
              </Link>
            ) : mode === "recovery" ? (
              <Link
                href="/login"
                className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-300"
              >
                Kembali ke halaman masuk
              </Link>
            ) : (
              <span />
            )}

            {mode === "authenticated" ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="font-medium text-rose-600 underline-offset-4 hover:underline dark:text-rose-400"
              >
                Keluar
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}

"use client";

import { useActionState, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { signIn, type LoginState } from "./actions";
import { buttonClasses } from "@/components/ui/button";

const initialState: LoginState = { error: null };

const FORGOT_PASSWORD_GENERIC_MESSAGE =
  "Bila email tersebut terdaftar di MuseOS, tautan untuk mengatur ulang kata sandi telah dikirim. Periksa kotak masuk atau folder spam Anda.";

export function LoginForm({ resetSuccess = false, supabaseUrl, supabaseAnonKey }: { resetSuccess?: boolean; supabaseUrl?: string | null; supabaseAnonKey?: string | null }) {
  const [state, formAction, pending] = useActionState(signIn, initialState);
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetPending, setResetPending] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const handleForgotSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (resetPending) return;

    const trimmed = resetEmail.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setResetError("Masukkan alamat email yang valid.");
      return;
    }

    setResetError(null);
    setResetPending(true);
    try {
      const supabase = createSupabaseBrowserClient(supabaseUrl, supabaseAnonKey);
      const redirectTo = `${window.location.origin}/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo,
      });
      if (error) {
        const message = error.message.toLowerCase();
        if (
          error.status === 429 ||
          message.includes("rate limit") ||
          message.includes("too many")
        ) {
          setResetError(
            "Batas kirim email pemulihan sedang tercapai. Tunggu sekitar satu jam, lalu coba lagi."
          );
          return;
        }
        // Error lain tetap generik agar tidak membocorkan status pendaftaran email.
      }
      setResetSent(true);
    } catch {
      setResetError(
        "Permintaan belum terkirim karena gangguan jaringan. Periksa koneksi Anda, lalu coba lagi."
      );
    } finally {
      setResetPending(false);
    }
  };

  if (forgotMode) {
    return (
      <div className="mt-6 space-y-4" data-testid="forgot-password-panel">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Lupa kata sandi
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Masukkan email akun Anda. Kami akan mengirim tautan untuk mengatur
            ulang kata sandi.
          </p>
        </div>

        {resetSent ? (
          <p
            role="status"
            data-testid="forgot-password-status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            {FORGOT_PASSWORD_GENERIC_MESSAGE}
          </p>
        ) : (
          <form onSubmit={handleForgotSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="forgot-email"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Email
              </label>
              <input
                id="forgot-email"
                name="resetEmail"
                type="email"
                autoComplete="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                data-testid="forgot-password-email-input"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
              />
            </div>

            {resetError ? (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {resetError}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={resetPending}
              data-testid="forgot-password-submit"
              className={buttonClasses("primary", "base", "base", "w-full")}
            >
              {resetPending ? "Mengirim..." : "Kirim Tautan Atur Ulang"}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={() => {
            setForgotMode(false);
            setResetSent(false);
            setResetError(null);
          }}
          data-testid="forgot-password-back"
          className="text-xs font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
        >
          Kembali ke halaman masuk
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="mt-6 space-y-4" noValidate>
      {resetSuccess ? (
        <p
          role="status"
          data-testid="login-reset-success"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru
          Anda.
        </p>
      ) : null}

      <div>
        <label
          htmlFor="email"
          className="block text-sm font-medium text-slate-700 dark:text-slate-300"
        >
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
        />
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="password"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Kata sandi
          </label>
          <button
            type="button"
            onClick={() => setForgotMode(true)}
            data-testid="login-forgot-password-link"
            className="text-xs font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
          >
            Lupa kata sandi?
          </button>
        </div>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-400"
        />
      </div>

      {state.error ? (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {state.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className={buttonClasses("primary", "base", "base", "w-full")}
      >
        {pending ? "Memproses..." : "Masuk"}
      </button>
    </form>
  );
}

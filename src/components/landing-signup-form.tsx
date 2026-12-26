"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  LANDING_CONTENT,
  LANDING_SELECT_INTEREST_EVENT,
} from "@/lib/landing/content";
import {
  isValidLandingInterest,
  validateLandingSignupPayload,
  type LandingSignupFieldErrors,
  type LandingSignupInterest,
} from "@/lib/landing/signups";
import { LANDING_UI } from "@/lib/landing/ui";

const FORM_COPY = LANDING_CONTENT.signupForm;

// Tombol kirim Signup_Popup: satu dari dua CTA hijau yang diizinkan
// (Requirement 5.3). Ukuran besar min-h-12 px-8 menggantikan min-h-11 px-6
// bawaan btnPrimary supaya tidak ada dua kelas bertabrakan (Requirement 9.5).
const SUBMIT_BUTTON_CLASS = `${LANDING_UI.btnPrimary
  .replace("min-h-11", "min-h-12")
  .replace("px-6", "px-8")} w-full cursor-pointer sm:w-auto disabled:pointer-events-none disabled:opacity-60`;

// Border fokus field dark:focus-visible:border-slate-300 (terukur #D4D4D4) di
// panel popup #0F1410 berkontras sekitar 12,6:1, di atas batas 3:1
// (Requirement 5.8).
// Fokus memakai focus-visible. Placeholder gelap #7A7A7A di latar field
// dark:bg-slate-950 (#0A0A0A, slate dipetakan ke neutral di globals.css)
// berkontras 4,61:1; slate-500 lama (#737373) hanya 4,17:1
// (Requirement 12.6, checkpoint 19).

// Site key publik Turnstile diteruskan server sebagai prop dari variable
// runtime. Membaca NEXT_PUBLIC_ langsung di komponen klien tidak bekerja
// untuk variable yang dipasang sesudah build, karena nilainya tertanam
// saat build dan kosong di bundle browser. Bila site key belum dipasang,
// widget tidak dirender dan formulir berjalan seperti sebelumnya; server
// baru mewajibkan verifikasi sesudah secret-nya terpasang.

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      // Landing hanya dark mode selama launching (keputusan Owner
      // 17 Des 2026), widget mengikuti gelap, bukan tema sistem.
      theme: "dark";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    }
  ) => string;
  reset: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function LandingSignupForm({
  turnstileSiteKey,
  initialInterest,
}: {
  turnstileSiteKey?: string | null;
  // Nilai awal minat dari popup; event minat tetap bisa mengubahnya sesudah mount.
  initialInterest?: LandingSignupInterest;
}) {
  const TURNSTILE_SITE_KEY = turnstileSiteKey?.trim() || undefined;
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [agentCount, setAgentCount] = useState("4");
  const [mainProblem, setMainProblem] = useState("");
  // Minat awal `starter_pack` bila popup dibuka tanpa minat, misalnya lewat `/#daftar`.
  // Label dan petunjuk tiga pilihan jalur dibaca dari `signupForm.interestOptions`.
  const [interest, setInterest] = useState<LandingSignupInterest>(
    initialInterest ?? "starter_pack"
  );
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");

  const [fieldErrors, setFieldErrors] = useState<LandingSignupFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  // Render widget Turnstile eksplisit bila site key terpasang saat build.
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let cancelled = false;

    const renderWidget = () => {
      if (cancelled || !window.turnstile || !turnstileContainerRef.current) {
        return;
      }
      if (turnstileWidgetIdRef.current) return;
      turnstileWidgetIdRef.current = window.turnstile.render(
        turnstileContainerRef.current,
        {
          sitekey: TURNSTILE_SITE_KEY,
          theme: "dark",
          callback: (token) => setTurnstileToken(token),
          "expired-callback": () => setTurnstileToken(null),
          "error-callback": () => setTurnstileToken(null),
        }
      );
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.onload = renderWidget;
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
    };
  }, [TURNSTILE_SITE_KEY]);

  const resetTurnstile = () => {
    setTurnstileToken(null);
    if (window.turnstile && turnstileWidgetIdRef.current) {
      window.turnstile.reset(turnstileWidgetIdRef.current);
    }
  };

  useEffect(() => {
    const handleSelectInterest = (event: Event) => {
      const custom = event as CustomEvent<{ interest?: unknown }>;
      if (isValidLandingInterest(custom.detail?.interest)) {
        setInterest(custom.detail.interest);
        setSubmitted(false);
      }
    };

    window.addEventListener(LANDING_SELECT_INTEREST_EVENT, handleSelectInterest);
    return () => {
      window.removeEventListener(
        LANDING_SELECT_INTEREST_EVENT,
        handleSelectInterest
      );
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    setFieldErrors({});

    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setFormError(
        "Verifikasi keamanan belum selesai. Tunggu sebentar lalu coba lagi."
      );
      return;
    }

    const payload = {
      name,
      whatsapp,
      agent_count: agentCount.trim() === "" ? NaN : Number(agentCount),
      main_problem: mainProblem,
      interest,
      consent,
      website,
      turnstile_token: turnstileToken ?? undefined,
    };

    const clientCheck = validateLandingSignupPayload(payload);
    if (!clientCheck.ok) {
      setFieldErrors(clientCheck.fieldErrors);
      setFormError(clientCheck.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/landing-signups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        fieldErrors?: LandingSignupFieldErrors;
      };

      if (!res.ok) {
        // Token Turnstile sekali pakai; minta token baru untuk percobaan berikut.
        resetTurnstile();
        if (data.fieldErrors) {
          setFieldErrors(data.fieldErrors);
        }
        setFormError(
          data.error ?? "Pendaftaran gagal dikirim. Periksa isianmu lalu coba lagi."
        );
        return;
      }

      setSubmitted(true);
    } catch {
      setFormError("Koneksi terputus saat mengirim formulir. Silakan coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div
        data-testid="landing-signup-success"
        role="status"
        className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-6 text-center dark:border-emerald-800/70 dark:bg-emerald-950/40 sm:p-8"
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950">
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            className="h-6 w-6"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
              clipRule="evenodd"
            />
          </svg>
        </div>
        <h3 className="mt-4 text-lg font-bold text-emerald-950 dark:text-emerald-100">
          {FORM_COPY.successHeading}
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-emerald-900/90 dark:text-emerald-200/90">
          {FORM_COPY.successMessage}
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      data-testid="landing-signup-form"
      className="relative space-y-5"
    >
      {/* Field honeypot anti spam: tidak terlihat untuk manusia dan tidak memengaruhi tata letak */}
      <div className="sr-only" aria-hidden="true">
        <label htmlFor="landing-website-hp">Website</label>
        <input
          id="landing-website-hp"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>

      {formError ? (
        <div
          role="alert"
          data-testid="landing-signup-error"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {formError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="landing-signup-name"
            className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            {FORM_COPY.fields.nameLabel}
          </label>
          <input
            id="landing-signup-name"
            name="name"
            type="text"
            required
            maxLength={100}
            autoComplete="name"
            placeholder={FORM_COPY.fields.namePlaceholder}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
            data-testid="landing-signup-name"
            aria-invalid={Boolean(fieldErrors.name)}
            className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus-visible:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-[#7A7A7A] dark:focus-visible:border-slate-300 dark:focus-visible:ring-slate-300/15"
          />
          {fieldErrors.name ? (
            <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">
              {fieldErrors.name}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="landing-signup-whatsapp"
            className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            {FORM_COPY.fields.whatsappLabel}
          </label>
          <input
            id="landing-signup-whatsapp"
            name="whatsapp"
            type="tel"
            required
            maxLength={25}
            autoComplete="tel"
            placeholder={FORM_COPY.fields.whatsappPlaceholder}
            value={whatsapp}
            onChange={(e) => {
              setWhatsapp(e.target.value);
              if (fieldErrors.whatsapp) {
                setFieldErrors((prev) => ({ ...prev, whatsapp: undefined }));
              }
            }}
            data-testid="landing-signup-whatsapp"
            aria-invalid={Boolean(fieldErrors.whatsapp)}
            className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus-visible:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-[#7A7A7A] dark:focus-visible:border-slate-300 dark:focus-visible:ring-slate-300/15"
          />
          {fieldErrors.whatsapp ? (
            <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">
              {fieldErrors.whatsapp}
            </p>
          ) : null}
        </div>
      </div>

      <div>
        <label
          htmlFor="landing-signup-agents"
          className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
        >
          {FORM_COPY.fields.agentsLabel}
        </label>
        <input
          id="landing-signup-agents"
          name="agent_count"
          type="number"
          inputMode="numeric"
          min={1}
          max={999}
          required
          placeholder={FORM_COPY.fields.agentsPlaceholder}
          value={agentCount}
          onChange={(e) => {
            setAgentCount(e.target.value);
            if (fieldErrors.agent_count) {
              setFieldErrors((prev) => ({ ...prev, agent_count: undefined }));
            }
          }}
          data-testid="landing-signup-agents"
          aria-invalid={Boolean(fieldErrors.agent_count)}
          className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus-visible:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-[#7A7A7A] dark:focus-visible:border-slate-300 dark:focus-visible:ring-slate-300/15 sm:max-w-xs"
        />
        {fieldErrors.agent_count ? (
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">
            {fieldErrors.agent_count}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor="landing-signup-problem"
          className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
        >
          {FORM_COPY.fields.problemLabel}
        </label>
        <textarea
          id="landing-signup-problem"
          name="main_problem"
          rows={4}
          required
          maxLength={1000}
          placeholder={FORM_COPY.fields.problemPlaceholder}
          value={mainProblem}
          onChange={(e) => {
            setMainProblem(e.target.value);
            if (fieldErrors.main_problem) {
              setFieldErrors((prev) => ({ ...prev, main_problem: undefined }));
            }
          }}
          data-testid="landing-signup-problem"
          aria-invalid={Boolean(fieldErrors.main_problem)}
          className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus-visible:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-[#7A7A7A] dark:focus-visible:border-slate-300 dark:focus-visible:ring-slate-300/15"
        />
        {fieldErrors.main_problem ? (
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">
            {fieldErrors.main_problem}
          </p>
        ) : null}
      </div>

      <fieldset>
        <legend className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          {FORM_COPY.fields.interestLabel}
        </legend>
        <div className="mt-2 grid grid-cols-1 gap-2.5">
          {FORM_COPY.interestOptions.map((option) => {
            const checked = interest === option.value;
            return (
              <label
                key={option.value}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition-colors ${
                  checked
                    ? "border-slate-900 bg-slate-900/5 dark:border-slate-200 dark:bg-slate-100/10"
                    : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-700"
                }`}
              >
                <input
                  type="radio"
                  name="interest"
                  value={option.value}
                  checked={checked}
                  onChange={() => {
                    setInterest(option.value);
                    if (fieldErrors.interest) {
                      setFieldErrors((prev) => ({ ...prev, interest: undefined }));
                    }
                  }}
                  data-testid={`landing-signup-interest-${option.value}`}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-slate-900 dark:accent-slate-100"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-950 dark:text-slate-50">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-slate-500 dark:text-slate-400">
                    {option.hint}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        {fieldErrors.interest ? (
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">
            {fieldErrors.interest}
          </p>
        ) : null}
      </fieldset>

      <div className="space-y-1.5">
        <label
          htmlFor="landing-signup-consent"
          className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
        >
          <input
            id="landing-signup-consent"
            name="consent"
            type="checkbox"
            checked={consent}
            onChange={(e) => {
              setConsent(e.target.checked);
              if (fieldErrors.consent) {
                setFieldErrors((prev) => ({ ...prev, consent: undefined }));
              }
            }}
            data-testid="landing-signup-consent"
            aria-invalid={Boolean(fieldErrors.consent)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-slate-900 dark:border-slate-700 dark:accent-slate-100"
          />
          <span>
            Saya setuju data ini dipakai pemilik MuseOS untuk menghubungi saya
            soal jalur yang saya pilih dan penawaran terkait MuseOS. Saya tahu
            data ini bisa diminta dihapus kapan saja sesuai{" "}
            <Link
              href="/privasi"
              className="font-medium text-slate-900 underline underline-offset-4 dark:text-slate-100"
            >
              Kebijakan Privasi
            </Link>
            .
          </span>
        </label>
        {fieldErrors.consent ? (
          <p
            data-testid="landing-signup-consent-error"
            className="text-xs text-rose-700 dark:text-rose-300"
          >
            {fieldErrors.consent}
          </p>
        ) : null}
      </div>

      {TURNSTILE_SITE_KEY ? (
        <div
          ref={turnstileContainerRef}
          data-testid="landing-signup-turnstile"
          className="min-h-[65px]"
        />
      ) : null}

      <div className="flex justify-end pt-1">
        <button
          type="submit"
          disabled={submitting}
          data-testid="landing-signup-submit"
          className={SUBMIT_BUTTON_CLASS}
        >
          {submitting ? FORM_COPY.submittingLabel : FORM_COPY.submitLabel}
        </button>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Dengan mengirim formulir ini, Anda juga menyatakan telah membaca{" "}
        <Link
          href="/syarat"
          className="font-medium text-slate-700 underline underline-offset-4 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
        >
          Syarat Layanan
        </Link>{" "}
        dan{" "}
        <Link
          href="/privasi"
          className="font-medium text-slate-700 underline underline-offset-4 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
        >
          Kebijakan Privasi
        </Link>
        .
      </p>
    </form>
  );
}

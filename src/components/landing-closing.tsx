import type { CSSProperties } from "react";
import Link from "next/link";
import { LandingHeadline, LandingMicroLabel } from "@/components/landing-headline";
import { MuseOSLockup } from "@/components/museos-logo";
import { LANDING_CONTENT, type LandingPricingPlan } from "@/lib/landing/content";
import {
  CLOSING_STATUS_PILLS,
  HERO_COPY,
  MOCKUP_DASHBOARD_DATA,
  type ClosingStatusPill,
} from "@/lib/landing/hero-mockup-data";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";

/**
 * Tiga blok penutup landing: Closing_CTA, ringkasan agent, dan footer.
 *
 * `LandingClosingCta` (Requirement 13.3, 19.1, 19.5, 24, 29.2, 29.3, 29.10): section 10,
 * Dark_Alt_Section #131A14 dengan tepat satu Raised_Panel #1C241D selebar kontainer.
 * Panel menggemakan Hero: kata "MuseOS" raksasa bergaris tepi di belakang heading
 * (`aria-hidden`, `translate="no"`), lalu rata tengah Micro_Label 10, Two_Tone_Headline,
 * dan deskripsi dari Draft_Copy `closing` (Draft G, ACC Owner). Lanjutan redup
 * headline #838C85 di #1C241D 4,59:1, jadi warna itu tidak boleh diredupkan lagi.
 *
 * Baris CTA (tanpa hijau, Requirement 5.3):
 * - Download: tautan putih `btnLight` ke Repo_Link (`HERO_COPY.primaryCtaHref`) di tab
 *   baru dengan `rel="noopener noreferrer"`. Bukan Signup_Trigger.
 * - Tester Pro: tautan garis tepi `btnOutline` `href="#daftar"` dengan
 *   `data-signup-interest` dari kartu Versi Pro. Listener klik di Signup_Popup
 *   menangkapnya dan membuka jalur Pro, jadi komponen ini tetap server component.
 * Di bawahnya Micro_Label "Kontak bantuan" dan mailto ask@pahamai.com.
 *
 * Status_Pill (Requirement 24.1 sampai 24.4) dari `CLOSING_STATUS_PILLS`. Hijau hanya
 * di titik status 8 piksel (Requirement 5.7). Di bawah xl pil `static` membungkus di
 * bawah CTA bersama label "Pratinjau, data contoh". Mulai xl pil dan label `absolute`
 * di pojok panel. Padding vertikal panel mulai xl (128 piksel) lebih tinggi daripada
 * pil terbawah di pojok atas (`top-16` ditambah tinggi pil 32 piksel = 96 piksel), dan
 * pojok bawah memakai jarak yang sama, jadi pil tidak pernah sebaris dengan heading,
 * CTA, maupun kontak di lebar berapa pun. Diukur ulang di task 18.3 sesudah baris CTA
 * dan kontak menambah tinggi isi panel.
 *
 * `LandingAgentSummary` dan `LandingFooter` (Requirement 14.1, 16.3, 19.2): satu ekor
 * Dark_Section #0B0F0C sesudah Closing_CTA, masing-masing dibuka hairline `lineDark`.
 * Isi footer sama dengan footer lama di `landing-page.tsx` (lockup `adaptive` dengan
 * prop yang sama, atribusi, lisensi, mailto, `/syarat`, `/privasi`, penafian Meta).
 * Kalimat penutup ringkasan agent (Draft G, Requirement 14.1) menyebut Repo_Link dan
 * formulir jalur. `brandAttribution` di footer memakai `translate="no"`.
 */
const CLOSING_HEADING_ID = "landing-closing-heading";
const AGENT_SUMMARY_HEADING_ID = "landing-agent-summary-heading";

/** Garis tepi putih opasitas 0,06 dengan isi transparan, ditulis di sini tanpa mengimpor Hero. */
const OUTLINE_WORD_STYLE: CSSProperties = {
  color: "transparent",
  WebkitTextFillColor: "transparent",
  WebkitTextStroke: "2px rgba(255, 255, 255, 0.06)",
};

const PILL_DOT_CLASS: Record<ClosingStatusPill["tone"], string> = {
  approved: "bg-[#16A34A]",
  report: "bg-[#16A34A]",
  idle: "bg-[#8E9690]",
};

/** Posisi mengambang mulai xl, dengan rotasi 1 sampai 2 derajat. Di bawah xl pil `static`. */
const PILL_FLOAT_CLASS: Record<ClosingStatusPill["id"], string> = {
  approval: "xl:absolute xl:left-12 xl:top-10 xl:-rotate-2",
  report: "xl:absolute xl:right-14 xl:top-16 xl:rotate-1",
  agents: "xl:absolute xl:right-12 xl:bottom-12 xl:-rotate-1",
};

const VERSI_PRO: LandingPricingPlan = (() => {
  const plan = LANDING_CONTENT.pricing.plans.find((item) => item.id === "versi-pro");
  if (!plan) throw new Error('Paket "versi-pro" tidak ada di LANDING_CONTENT.pricing.plans.');
  return plan;
})();

const CONTACT_LINK_CLASS =
  "rounded-sm text-sm font-medium text-white underline underline-offset-4 hover:text-[#E8ECE9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

const FOOTER_LINK_CLASS =
  "rounded-sm font-medium text-[#E8ECE9] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

export function LandingClosingCta() {
  const { closing } = LANDING_REDESIGN_COPY;
  const { contactEmail, signupPopup } = LANDING_CONTENT;

  return (
    <section
      data-testid="landing-closing"
      data-tone="dark-alt"
      aria-labelledby={CLOSING_HEADING_ID}
      className={LANDING_UI.sectionDarkAlt}
    >
      <div className={`${LANDING_UI.container} ${LANDING_UI.frameDark} ${LANDING_UI.sectionY}`}>
        <div
          data-panel="raised"
          className={`relative overflow-hidden px-6 py-12 sm:px-10 sm:py-16 lg:px-12 xl:py-32 ${LANDING_UI.raisedPanel}`}
        >
          <span
            aria-hidden="true"
            translate="no"
            style={OUTLINE_WORD_STYLE}
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 select-none whitespace-nowrap text-[96px] font-extrabold leading-none tracking-[-0.03em] sm:text-[160px] lg:text-[220px] xl:text-[260px]"
          >
            {HERO_COPY.title}
          </span>

          <div className="relative mx-auto flex max-w-[720px] flex-col items-center text-center">
            <LandingMicroLabel number="10" label={closing.label} tone="dark" />
            <LandingHeadline
              id={CLOSING_HEADING_ID}
              copy={closing.headline}
              tone="dark"
              className="mt-6"
            />
            <p className={`mt-6 max-w-[520px] ${LANDING_UI.body}`}>{closing.description}</p>
            <div
              data-testid="landing-closing-cta-row"
              className="mt-8 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row sm:justify-center"
            >
              <a
                href={HERO_COPY.primaryCtaHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="landing-closing-cta"
                className={`w-full sm:w-auto sm:whitespace-nowrap sm:px-8 ${LANDING_UI.btnLight}`}
              >
                {HERO_COPY.primaryCtaLabel}
              </a>
              <a
                href="#daftar"
                data-signup-interest={VERSI_PRO.interest}
                data-testid="landing-closing-pro-cta"
                className={`w-full sm:w-auto sm:whitespace-nowrap sm:px-8 ${LANDING_UI.btnOutline}`}
              >
                {VERSI_PRO.ctaLabel}
              </a>
            </div>
            <div data-testid="landing-closing-contact" className="mt-8 flex flex-col items-center gap-2">
              <LandingMicroLabel label={signupPopup.contactLabel} tone="dark" />
              <a href={`mailto:${contactEmail}`} className={CONTACT_LINK_CLASS}>
                {contactEmail}
              </a>
            </div>
          </div>

          <div className="relative mt-10 flex flex-col items-center gap-3 xl:static xl:mt-0">
            <p
              className={`${LANDING_UI.micro} ${LANDING_UI.microDark} xl:absolute xl:bottom-12 xl:left-12`}
            >
              {MOCKUP_DASHBOARD_DATA.previewBadge}
            </p>
            <ul
              data-testid="landing-status-pills"
              className="flex max-w-full flex-wrap justify-center gap-2"
            >
              {CLOSING_STATUS_PILLS.map((pill) => (
                <li
                  key={pill.id}
                  data-status-pill={pill.id}
                  className={`max-w-full ${LANDING_UI.statusPill} ${PILL_FLOAT_CLASS[pill.id]}`}
                >
                  <span
                    aria-hidden="true"
                    className={`size-2 shrink-0 rounded-full ${PILL_DOT_CLASS[pill.tone]}`}
                  />
                  <span className="min-w-0">{pill.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LandingAgentSummary() {
  const { howItWorks, pricing } = LANDING_CONTENT;

  return (
    <section
      aria-labelledby={AGENT_SUMMARY_HEADING_ID}
      data-testid="landing-agent-summary"
      data-tone="dark"
      className={LANDING_UI.sectionDark}
    >
      <div className={`${LANDING_UI.container} ${LANDING_UI.frameDark}`}>
        <div className={`border-t py-10 ${LANDING_UI.lineDark} ${LANDING_UI.small}`}>
          <h2
            id={AGENT_SUMMARY_HEADING_ID}
            className={`${LANDING_UI.micro} text-[#B5BCB7]`}
          >
            {LANDING_CONTENT.agentSummary.heading}
          </h2>
          <p className="mt-3">
            {LANDING_CONTENT.productName}: {LANDING_CONTENT.description}
          </p>
          <p className="mt-1.5">Untuk siapa: {LANDING_CONTENT.audience}</p>
          <p className="mt-1.5">
            Lisensi: {LANDING_CONTENT.licenseName}. {LANDING_CONTENT.licenseSummary}
          </p>
          <p className="mt-1.5">
            Cara mulai: {howItWorks.steps.map((s) => `${s.number} ${s.title}`).join(", ")}.
          </p>
          <p className="mt-1.5">
            Jalur tersedia:{" "}
            {pricing.plans.map((p) => `${p.name} (${p.price}, ${p.badge})`).join("; ")}.
          </p>
          <p className="mt-1.5">
            Kode sumber ada di repo publik {LANDING_CONTENT.repoUrl}. Starter Pack, tester
            Versi Pro, dan Jasa Pasang diajukan lewat formulir di halaman ini.
          </p>
        </div>
      </div>
    </section>
  );
}

export function LandingFooter() {
  return (
    <footer data-testid="landing-footer" data-tone="dark" className={LANDING_UI.sectionDark}>
      <div className={`${LANDING_UI.container} ${LANDING_UI.frameDark}`}>
        <div className={`space-y-4 border-t py-8 text-xs text-[#8E9690] ${LANDING_UI.lineDark}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <MuseOSLockup
                variant="adaptive"
                className="inline-flex items-center gap-2.5"
                markClassName="h-7 w-7 shrink-0"
                textClassName="text-lg font-extrabold tracking-tight"
                subLabel="by Pahamai"
                dividerClassName="h-4 w-[1.5px] shrink-0 bg-[#16A34A]"
                subLabelClassName="font-mono text-xs font-medium text-[#16A34A]"
              />
              <p translate="no" className="font-semibold text-white">
                {LANDING_CONTENT.brandAttribution}
              </p>
              <p>
                Lisensi {LANDING_CONTENT.licenseName}. {LANDING_CONTENT.creatorAttribution}.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <a href={`mailto:${LANDING_CONTENT.contactEmail}`} className={FOOTER_LINK_CLASS}>
                {LANDING_CONTENT.contactEmail}
              </a>
              <Link href="/syarat" className={FOOTER_LINK_CLASS}>
                Syarat Layanan
              </Link>
              <Link href="/privasi" className={FOOTER_LINK_CLASS}>
                Kebijakan Privasi
              </Link>
            </div>
          </div>

          <p className={`border-t pt-4 text-[11px] leading-relaxed ${LANDING_UI.lineDark}`}>
            {LANDING_CONTENT.metaDisclaimer}
          </p>
        </div>
      </div>
    </footer>
  );
}

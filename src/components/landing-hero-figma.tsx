import type { CSSProperties } from "react";
import Link from "next/link";
import { LandingHeroVideo } from "@/components/landing-hero-video";
import { MuseOSLockup } from "@/components/museos-logo";
import { HERO_COPY } from "@/lib/landing/hero-mockup-data";

const OUTLINE_WORD_STYLE: CSSProperties = {
  color: "#0A0A0A",
  WebkitTextFillColor: "#0A0A0A",
  WebkitTextStroke: "2px rgba(255, 255, 255, 0.095)",
  paintOrder: "stroke fill",
};

const OUTLINE_ROW_CLASS =
  "flex w-max items-center justify-center whitespace-nowrap font-extrabold leading-[0.9] tracking-[-0.03em] text-[72px] sm:text-[112px] md:text-[138px] lg:text-[158px] xl:text-[172px]";

export function LandingHeroFigma() {
  return (
    <div id="atas" className="relative bg-[#0A0A0A]">
      {/* 1. HERO STICKY (Desktop sticky top-0 z-10; Mobile alur normal agar nyaman dibaca) */}
      <section
        data-testid="landing-hero"
        className="relative overflow-hidden bg-[#0A0A0A] text-white md:sticky md:top-0 md:z-10 md:flex md:h-[min(100svh,900px)] md:flex-col md:justify-between"
      >
        {/* Teks Outline Raksasa di Belakang Judul (full-bleed, terpotong tepi layar & nav) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-0 overflow-hidden select-none"
        >
          <div className="relative left-1/2 flex w-max -translate-x-1/2 flex-col items-center pt-[18px] sm:pt-0 md:-mt-[26px] lg:-mt-[34px] xl:-mt-[40px]">
            {/* Baris 1: sebagian terpotong area nav atas & tepi kiri/kanan */}
            <div className={`${OUTLINE_ROW_CLASS} gap-6 sm:gap-10 md:gap-14 lg:gap-16`}>
              <span style={OUTLINE_WORD_STYLE}>Platform</span>
              <span style={OUTLINE_WORD_STYLE}>Workspace</span>
              <span style={OUTLINE_WORD_STYLE}>AI-Work</span>
            </div>

            {/* Baris 2: Team (kiri) & Agent (kanan) raksasa terpotong tepi, sejajar judul MuseOS */}
            <div className={`${OUTLINE_ROW_CLASS} mt-2 sm:mt-3 md:mt-4`}>
              <span style={OUTLINE_WORD_STYLE}>Team</span>
              <span
                className="inline-block w-[215px] sm:w-[300px] md:w-[380px] lg:w-[440px] xl:w-[470px]"
                aria-hidden="true"
              />
              <span style={OUTLINE_WORD_STYLE}>Agent</span>
            </div>
          </div>

          {/* Gradien halus dari area nav atas agar baris pertama menyatu lembut di bawah nav */}
          <div
            className="absolute inset-x-0 top-0 h-[76px] sm:h-[88px] md:h-[96px]"
            style={{
              background:
                "linear-gradient(to bottom, #0A0A0A 0%, rgba(10, 10, 10, 0.92) 55%, rgba(10, 10, 10, 0) 100%)",
            }}
          />
        </div>
        {/* Bar Navigasi Hero: nav pill (Hero_Nav_Exception, keputusan Owner 25 Des 2026).
            Di bawah 768: satu pill ringkas berisi lockup, "Masuk", dan CTA. Mulai 768:
            lockup kiri, pill bersegmen empat tautan di tengah, "Masuk" dan CTA di kanan.
            Tinggi header tetap 68 piksel di bawah 640 dan 80 piksel mulai 640, jadi isi
            Hero lain tidak bergeser. Nav tetap di alur dokumen, tanpa fixed maupun sticky. */}
        <header
          data-testid="landing-nav"
          className="relative z-20 mx-auto w-full max-w-[1152px] px-4 py-[9px] sm:px-6 sm:py-[13px] md:py-5"
        >
          <div className="flex items-center justify-between gap-1.5 rounded-full border border-white/[0.12] bg-[#0B0F0C]/80 py-1.5 pr-1.5 pl-2.5 shadow-[0_10px_30px_-14px_rgba(0,0,0,0.7)] backdrop-blur-md sm:gap-2 sm:pl-4 md:gap-2 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none lg:grid lg:grid-cols-[1fr_auto_1fr] lg:justify-items-start lg:gap-6">
            <a
              href="#atas"
              aria-label={`${HERO_COPY.brandName} by Pahamai`}
              className="flex shrink-0 items-center"
            >
              <MuseOSLockup
                variant="cream-on-dark"
                className="inline-flex items-center gap-1.5 sm:gap-2.5"
                markClassName="h-6 w-6 shrink-0 sm:h-7 sm:w-7"
                textClassName="text-sm font-extrabold tracking-tight sm:text-[17px]"
                subLabel="by Pahamai"
                dividerClassName="h-3.5 w-[1.5px] shrink-0 bg-[#16A34A] sm:h-4"
                subLabelClassName="font-mono text-[10px] font-medium tracking-tight text-[#16A34A] sm:text-xs"
              />
            </a>

            <nav
              aria-label="Navigasi utama"
              className="hidden h-10 items-center rounded-full border border-white/[0.12] bg-white/[0.06] px-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-md md:flex lg:justify-self-center"
            >
              {HERO_COPY.navLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="relative inline-flex h-8 items-center rounded-full px-3 text-sm font-medium text-[#C7C7C7] transition-colors not-first:before:absolute not-first:before:top-1/2 not-first:before:left-0 not-first:before:h-3.5 not-first:before:w-px not-first:before:-translate-y-1/2 not-first:before:bg-white/[0.12] hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 lg:px-4"
                >
                  {item.label}
                </a>
              ))}
            </nav>

            <div className="flex shrink-0 items-center gap-0.5 sm:gap-2 lg:justify-self-end">
              <Link
                href={HERO_COPY.navLoginHref}
                className="inline-flex h-9 items-center justify-center rounded-full px-1.5 text-xs font-medium text-[#C7C7C7] transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 sm:h-10 sm:px-3.5 sm:text-sm"
              >
                {HERO_COPY.navLoginLabel}
              </Link>
              <a
                href={HERO_COPY.navCtaHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={HERO_COPY.navCtaLabel}
                className="inline-flex h-9 items-center justify-center rounded-full bg-white px-2 text-xs font-semibold text-[#0A0A0A] transition-colors hover:bg-[#E5E5E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0A0A] sm:h-10 sm:px-5 sm:text-sm"
              >
                <span className="xl:hidden">{HERO_COPY.navCtaLabel.split(" ")[0]}</span>
                <span className="hidden xl:inline">{HERO_COPY.navCtaLabel}</span>
              </a>
            </div>
          </div>
        </header>

        {/* Area Judul, Subtitle, CTA, dan Video (di depan teks outline raksasa) */}
        <div className="relative z-10 mx-auto flex w-full max-w-[1152px] flex-1 flex-col items-center justify-between px-4 pt-8 pb-4 sm:px-6 sm:pt-12 md:min-h-0 md:pt-14 md:pb-0">
          {/* Konten Utama Tengah */}
          <div className="relative z-10 mx-auto flex max-w-[660px] flex-col items-center text-center">
            <h1 className="text-[52px] font-bold leading-[0.98] tracking-[-0.04em] text-white sm:text-[76px] md:text-[92px] lg:text-[106px]">
              {HERO_COPY.title}
            </h1>

            <p className="mt-4 max-w-[620px] text-sm leading-relaxed text-[#C2C2C2] sm:mt-5 sm:text-base md:text-[16px] md:leading-[1.55]">
              {HERO_COPY.subtitle}
            </p>

            <div
              data-testid="landing-hero-cta-row"
              className="mt-5 flex flex-col items-center justify-center gap-3 sm:mt-6 sm:flex-row"
            >
              <a
                href={HERO_COPY.primaryCtaHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="landing-hero-primary-cta"
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-white px-7 py-2.5 text-sm font-semibold text-[#0A0A0A] transition-colors hover:bg-[#E5E5E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0A0A] sm:text-[15px]"
              >
                {HERO_COPY.primaryCtaLabel}
              </a>
              <a
                href={HERO_COPY.secondaryCtaHref}
                data-signup-interest="kabari_versi_pro"
                data-testid="landing-hero-secondary-cta"
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/[0.12] px-7 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0A0A] sm:text-[15px]"
              >
                {HERO_COPY.secondaryCtaLabel}
              </a>
            </div>
          </div>

          {/* Slot Video Karakter menyatu flat #0A0A0A */}
          <div className="relative z-10 mt-6 w-full sm:mt-6 md:mt-2 md:flex md:min-h-0 md:flex-1 md:items-end md:justify-center">
            <LandingHeroVideo />
          </div>
        </div>
      </section>
    </div>
  );
}

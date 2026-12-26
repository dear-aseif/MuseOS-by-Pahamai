import { LandingClosingCta, LandingAgentSummary, LandingFooter } from "@/components/landing-closing";
import { LandingComparison } from "@/components/landing-comparison";
import { LandingHeroFigma } from "@/components/landing-hero-figma";
import { LandingPricing } from "@/components/landing-pricing";
import { LandingProofBand } from "@/components/landing-proof-band";
import {
  LandingFaq,
  LandingHowItWorks,
  LandingProof,
  LandingSecurity,
} from "@/components/landing-sections";
import { LandingSectionTwo } from "@/components/landing-section-two";
import { LandingSignupPopup } from "@/components/landing-signup-popup";
import { buildLandingJsonLd } from "@/lib/landing/content";
import { LANDING_FONT_VARIABLES } from "@/lib/landing/fonts";

// Hero `md:sticky` hanya menempel selama induknya (`#atas`) masih terlihat.
// Dulu Section_Two berada di dalam `#atas`, jadi hero menempel sepanjang
// tinggi Section_Two. Sesudah Section_Two dipindah keluar, grid ini
// mempertahankan geometri yang sama di md ke atas tanpa mengubah markup hero:
// `#atas` membentang dua baris (tinggi hero + Section_Two), dan Section_Two
// duduk di baris kedua di atas hero (z-20). Baris pertama sama dengan tinggi
// hero `md:h-[min(100svh,900px)]`. Di bawah md, alur blok biasa seperti dulu.
const HERO_STACK_CLASS =
  "md:grid md:grid-cols-1 md:grid-rows-[min(100svh,900px)_auto] md:*:col-start-1 md:[&>#atas]:row-start-1 md:[&>#atas]:row-end-3 md:[&>section]:row-start-2";

/**
 * Landing_Page: 12 section mode gelap (design bagian "Urutan section, latar, dan nomor").
 *
 * 1 Hero, 2 Section_Two (Preview_Slot dan Feature_Bento `#fitur`, Dark_Alt), 3 Proof_Band
 * (Dark), 4 Comparison_Section (Dark_Alt), 5 Cara Kerja `#cara-kerja` (Dark), 6 Contoh
 * Nyata (Dark_Alt), 7 Harga `#harga` (Dark), 8 Keamanan (Dark_Alt), 9 FAQ `#faq` (Dark),
 * 10 Closing_CTA (Dark_Alt), lalu ringkasan agent dan footer sebagai satu ekor Dark.
 *
 * CTA Download (nav, CTA utama Hero, Closing_CTA, kartu Mandiri) membuka Repo_Link di tab
 * baru. Formulir jalur (Starter Pack, tester Versi Pro, Jasa Pasang) hanya ada di dalam
 * `LandingSignupPopup` (`<dialog>`), yang terbuka lewat hash `#daftar`, tautan
 * `data-signup-interest` (CTA sekunder Hero, CTA Pro Closing_CTA), atau event minat dari
 * kartu harga. Tidak ada elemen `id="daftar"` di halaman, jadi anchor `#daftar` tidak
 * menggulir.
 */
export function LandingPage({
  turnstileSiteKey,
}: {
  turnstileSiteKey?: string | null;
} = {}) {
  const jsonLd = buildLandingJsonLd();

  return (
    // Keputusan Owner 17 Des 2026: landing hanya dark mode selama masa
    // launching, pilihan terang/sistem disembunyikan. Kelas "dark" dipasang
    // di root landing saja, preferensi tema pengguna dan dashboard aktif
    // tidak diubah. Buka lagi (kembalikan ThemeToggle di nav) sesudah
    // layanan web hosted dibuka.
    <div className={`${LANDING_FONT_VARIABLES} dark min-h-screen overflow-x-clip bg-[#0B0F0C] text-[#E8ECE9]`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* 1 & 2. Hero sticky + Section_Two (pratinjau dan Feature_Bento) */}
      <div className={HERO_STACK_CLASS}>
        <LandingHeroFigma />
        <LandingSectionTwo />
      </div>

      <div className="relative z-20">
        <main>
          <LandingProofBand />
          <LandingComparison />
          <LandingHowItWorks />
          <LandingProof />
          <LandingPricing />
          <LandingSecurity />
          <LandingFaq />
          <LandingClosingCta />
          <LandingAgentSummary />
        </main>
        <LandingFooter />
      </div>

      <LandingSignupPopup turnstileSiteKey={turnstileSiteKey} />
    </div>
  );
}

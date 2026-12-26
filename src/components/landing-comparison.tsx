import type { CSSProperties } from "react";
import { LandingHeadline, LandingMicroLabel } from "@/components/landing-headline";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";

/**
 * Comparison_Section (Requirement 4.1, 19.1, 19.5, 19.7, 23): Dark_Alt_Section
 * #131A14, section 4 dari 12 di urutan design, berpola "perbandingan dua kolom".
 *
 * Urutan DOM: Micro_Label 04 dan Two_Tone_Headline dulu, lalu dua kolom (Requirement
 * 19.7). Kolom kiri "Agent tersebar di banyak aplikasi" tanpa permukaan, judul
 * #B5BCB7 (9,14:1 di #131A14) dan butir #8E9690 (5,83:1 di #131A14), penanda silang
 * #8E9690. Kolom kanan "Satu workspace MuseOS" adalah satu-satunya Raised_Panel
 * section ini (`raisedPanel` #1C241D, ring white/[0.12], `data-panel="raised"`)
 * ditambah tepi penekanan #16A34A/35, judul putih (15,92:1 di #1C241D), butir
 * #E8ECE9 (13,34:1 di #1C241D), penanda centang #16A34A. Jadi kolom kiri terbaca
 * lebih tenang tanpa turun di bawah 4,5:1. Penanda `aria-hidden` (Requirement 23.5),
 * makna kolom datang dari judulnya.
 *
 * Tiap kolom adalah `<ol>` bernama judul kolomnya (`aria-labelledby`), jadi screen
 * reader membaca satu kolom utuh lalu kolom berikutnya, dan butir ke-n kedua daftar
 * berpasangan lewat posisinya ("1 dari 5"). `role="list"` menjaga semantik daftar di
 * Safari karena `list-style: none`.
 *
 * Mulai lg kedua kolom berdampingan 6/6. Baris ke-n kiri dan kanan sejajar lewat
 * subgrid: grid luar punya `--rows` baris (judul plus butir), tiap kolom dan
 * `<ol>`-nya memakai `grid-rows-subgrid`, jadi tinggi baris mengikuti butir terpanjang
 * di pasangan itu. Padding vertikal dan tebal tepi kedua kolom sama (kolom kiri
 * bertepi transparan) supaya baris tetap sejajar. Di bawah lg kolom bertumpuk sesuai
 * urutan DOM: kolom kiri utuh di atas kolom kanan (Requirement 23.4).
 *
 * Jumlah butir kedua kolom wajib sama (Requirement 23.2). Komponen melempar galat saat
 * render bila tidak, supaya ketidakcocokan copy muncul di build dan uji.
 */
const HEADING_ID = "landing-comparison-heading";
const WITHOUT_TITLE_ID = "landing-comparison-without-title";
const WITH_TITLE_ID = "landing-comparison-with-title";

const ITEM_TEXT = "min-w-0 wrap-break-word text-sm leading-relaxed sm:text-[15px]";
const TITLE_TEXT = "pb-4 text-base font-semibold leading-snug sm:text-[17px]";

function CrossMarker() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 16 16"
      fill="none"
      className="mt-[3px] size-4 shrink-0 text-[#8E9690] sm:mt-1"
    >
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function CheckMarker() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 16 16"
      fill="none"
      className="mt-[3px] size-4 shrink-0 text-[#16A34A] sm:mt-1"
    >
      <path
        d="M3.5 8.5l3 3 6-7"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LandingComparison() {
  const copy = LANDING_REDESIGN_COPY;
  const { heading, without, with: withMuseOs } = copy.comparison;

  if (without.items.length !== withMuseOs.items.length) {
    throw new Error(
      `Comparison_Section butuh jumlah butir yang sama di kedua kolom, ditemukan ${without.items.length} dan ${withMuseOs.items.length}.`
    );
  }
  const itemCount = without.items.length;
  const gridVars = { "--rows": itemCount + 1, "--items": itemCount } as CSSProperties;

  return (
    <section
      data-testid="landing-comparison"
      data-tone="dark-alt"
      aria-labelledby={HEADING_ID}
      className={LANDING_UI.sectionDarkAlt}
    >
      <div className={`${LANDING_UI.container} ${LANDING_UI.frameDark} ${LANDING_UI.sectionY}`}>
        <LandingMicroLabel number="04" label={copy.sectionLabels.items.comparison} tone="dark" />
        <div className="mt-6 grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-8">
            <LandingHeadline id={HEADING_ID} copy={heading} tone="dark" />
          </div>
        </div>

        <div
          style={gridVars}
          className="mt-12 grid grid-cols-1 gap-y-6 lg:mt-16 lg:grid-cols-2 lg:gap-x-6 lg:gap-y-0"
        >
          <section
            data-testid="landing-comparison-without"
            className="border-y border-transparent py-6 lg:row-span-(--rows) lg:grid lg:grid-rows-subgrid lg:py-8 lg:pr-8"
          >
            <h3 id={WITHOUT_TITLE_ID} className={`${TITLE_TEXT} text-[#B5BCB7]`}>
              {without.title}
            </h3>
            <ol
              role="list"
              aria-labelledby={WITHOUT_TITLE_ID}
              className="lg:row-span-(--items) lg:grid lg:grid-rows-subgrid"
            >
              {without.items.map((item) => (
                <li
                  key={item}
                  className={`flex gap-3 border-t py-4 ${LANDING_UI.lineDark}`}
                >
                  <CrossMarker />
                  <span className={`${ITEM_TEXT} text-[#8E9690]`}>{item}</span>
                </li>
              ))}
            </ol>
          </section>

          <section
            data-testid="landing-comparison-with"
            data-panel="raised"
            className={`${LANDING_UI.raisedPanel} border border-[#16A34A]/35 px-5 py-6 sm:px-6 lg:row-span-(--rows) lg:grid lg:grid-rows-subgrid lg:px-8 lg:py-8`}
          >
            <h3 id={WITH_TITLE_ID} className={`${TITLE_TEXT} text-white`}>
              {withMuseOs.title}
            </h3>
            <ol
              role="list"
              aria-labelledby={WITH_TITLE_ID}
              className="lg:row-span-(--items) lg:grid lg:grid-rows-subgrid"
            >
              {withMuseOs.items.map((item) => (
                <li
                  key={item}
                  className={`flex gap-3 border-t py-4 ${LANDING_UI.lineDark}`}
                >
                  <CheckMarker />
                  <span className={`${ITEM_TEXT} text-[#E8ECE9]`}>{item}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </section>
  );
}

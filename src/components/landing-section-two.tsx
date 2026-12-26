import type { ReactNode } from "react";
import {
  BentoApiVisual,
  BentoApprovalCenterVisual,
  BentoBoardVisual,
  BentoChannelVisual,
  BentoDivisionVisual,
  BentoDmVisual,
  BentoSharedBrainVisual,
  BentoSkillVisual,
} from "@/components/landing-bento-visuals";
import { LandingHeadline, LandingMicroLabel } from "@/components/landing-headline";
import { LandingPreviewIframe } from "@/components/landing-preview-iframe";
import { LANDING_CONTENT } from "@/lib/landing/content";
import { SECTION_TWO_COPY } from "@/lib/landing/hero-mockup-data";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";
/**
 * Section kedua landing (Requirement 2, 3, 19, 20, 21, 25, 26): Dark_Alt_Section
 * #131A14 pertama sesudah Hero.
 *
 * Ritme "pernyataan lapang, lalu artefak bukti padat" (Requirement 19.7): Micro_Label 02,
 * Two_Tone_Headline (7 kolom) dan deskripsi (5 kolom), lalu Preview_Slot sebagai
 * satu-satunya Raised_Panel di section ini (Requirement 19.5), lalu Feature_Bento dan
 * catatan uji Hermes.
 *
 * `relative z-20` dan bayangan atas dipertahankan supaya section ini tetap naik menutupi
 * Hero yang sticky (Requirement 1.3). Di atas Hero #0A0A0A, tepi atas #131A14, bayangan
 * itu, dan Hairline_Frame (mulai xl) memisahkan kedua section. Geometri tumpukannya
 * diatur `HERO_STACK_CLASS` di `landing-page.tsx`. `data-testid="landing-section-two"`
 * juga dibaca `landing-hero-video.tsx` untuk menjeda video saat Hero tertutup.
 *
 * Lebar kontainer mengikuti kontrak Preview_Slot: 1104 piksel di 1440 (1152 dikurangi
 * padding 2 x 24), viewport dikurangi 48 di 640 sampai 1151, dan dikurangi 32 di bawah
 * 640. Jangan menambah padding horizontal di sekitar `LandingPreviewSlot`.
 *
 * Feature_Bento (Requirement 3) memegang `id="fitur"` supaya tautan nav "Fitur" mendarat
 * di kartu fitur (`scroll-mt-6` memberi jarak 24 piksel). Tepinya sejajar dengan
 * Preview_Slot (tanpa margin negatif).
 * - Satu tabel (keputusan Owner, task 18.4): `<ul>` adalah satu kontainer berradius
 *   `radiusFeature` (20 piksel, 28 piksel mulai lg) dengan `overflow-hidden`, border
 *   white/[0.08], latar white/[0.08] `bg-clip-padding`, dan `gap-px`. Garis luar dan
 *   garis antarsel sama-sama white/[0.08]; tidak ada kotak berjarak yang dicampur garis
 *   pemisah (design-taste-frontend SHAPE CONSISTENCY LOCK, frontend-design "Borders over
 *   shadows").
 * - Sel `<li>`: `cellDark` #0B0F0C yang sama di kedelapan sel, tanpa border, radius,
 *   maupun bayangan. Isi potongan UI berbeda per sel, permukaannya sama (frontend-design
 *   "Card Layouts Vary, Surface Treatment Stays Consistent"). Bento_Card bukan Raised_Panel.
 * - Delapan fitur, delapan sel, tanpa sel kosong di setiap lebar (design-taste-frontend
 *   BENTO CELL COUNT RULE).
 * - Mulai lg: 12 kolom, baris `repeat(4,minmax(232px,1fr))_minmax(232px,auto)`. Empat
 *   baris pertama `1fr` dengan tinggi kontainer otomatis mendapat tinggi yang sama, jadi
 *   kartu 01 (baris 1 dan 2) dan kartu 05 (baris 3 dan 4) sama tinggi (Requirement 3.12).
 *   Tiap kartu ditempatkan eksplisit lewat `PLACEMENT`; sambungan kolom 7|5, 5|7, 7|5.
 * - md: dua kolom, kartu 01 dan 05 selebar grid. Di bawah md satu kolom. Urutan DOM
 *   01, 05, 02, 03, 04, 06, 07, 08 sekaligus urutan baca mobile (Requirement 3.8).
 * - Judul `h3` dan satu kalimat dari `LANDING_REDESIGN_COPY.showcase` sebelum potongan UI
 *   `VISUAL` (Requirement 3.5). Di lg potongan UI menempel ke bawah sel. Sel besar
 *   (`data-bento-size="large"`) memberi sisa tinggi kepada potongan UI: wadah
 *   `data-ui-artifact` mengisi sisa sel dan panel potongan UI meregang sampai bawah.
 * - Hijau hanya penanda di potongan UI, kecuali tombol tiruan "Setujui" (Requirement 3.11).
 */
const HEADING_ID = "landing-section-two-heading";

type ShowcaseNumber = (typeof LANDING_REDESIGN_COPY.showcase.items)[number]["number"];
type BentoSize = "large" | "wide" | "small";

/** Urutan DOM dan urutan baca mobile (Requirement 3.8). */
const ORDER: ReadonlyArray<ShowcaseNumber> = ["01", "05", "02", "03", "04", "06", "07", "08"];

const SIZE: Readonly<Record<ShowcaseNumber, BentoSize>> = {
  "01": "large",
  "02": "small",
  "03": "small",
  "04": "small",
  "05": "large",
  "06": "small",
  "07": "wide",
  "08": "small",
};

/** Tabel grid design: kolom dan baris lg, serta rentang md. */
const PLACEMENT: Readonly<Record<ShowcaseNumber, string>> = {
  "01": "md:col-span-2 lg:col-span-7 lg:col-start-1 lg:row-span-2 lg:row-start-1",
  "02": "lg:col-span-5 lg:col-start-8 lg:row-start-1",
  "03": "lg:col-span-5 lg:col-start-8 lg:row-start-2",
  "04": "lg:col-span-5 lg:col-start-1 lg:row-start-3",
  "05": "md:col-span-2 lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-3",
  "06": "lg:col-span-5 lg:col-start-1 lg:row-start-4",
  "07": "lg:col-span-7 lg:col-start-1 lg:row-start-5",
  "08": "lg:col-span-5 lg:col-start-8 lg:row-start-5",
};

const VISUAL: Readonly<Record<ShowcaseNumber, ReactNode>> = {
  "01": <BentoChannelVisual fill />,
  "02": <BentoDivisionVisual />,
  "03": <BentoDmVisual />,
  "04": <BentoBoardVisual />,
  "05": <BentoApprovalCenterVisual fill />,
  "06": <BentoApiVisual />,
  "07": <BentoSkillVisual />,
  "08": <BentoSharedBrainVisual />,
};

/**
 * Wadah potongan UI. Sel kecil dan lebar di lg: potongan UI menempel ke bawah sel
 * (`lg:mt-auto`). Sel besar di lg: wadah mengisi sisa tinggi sel tepat di bawah
 * kalimat, dan potongan UI `fill` meregang setinggi wadah.
 */
const ARTIFACT_CLASS: Readonly<Record<BentoSize, string>> = {
  large: "mt-5 flex min-w-0 flex-col lg:mt-6 lg:flex-1",
  wide: "mt-5 min-w-0 lg:mt-auto lg:pt-6",
  small: "mt-5 min-w-0 lg:mt-auto lg:pt-6",
};

const ITEMS_BY_NUMBER = new Map(
  LANDING_REDESIGN_COPY.showcase.items.map((item) => [item.number, item]),
);

function getShowcaseItem(number: ShowcaseNumber) {
  const item = ITEMS_BY_NUMBER.get(number);
  if (!item) {
    throw new Error(`Butir showcase tidak ditemukan: ${number}`);
  }
  return item;
}

export function LandingSectionTwo() {
  const copy = LANDING_REDESIGN_COPY;
  const { hermesNote } = copy.showcase;
  return (
    <section
      data-testid="landing-section-two"
      data-tone="dark-alt"
      aria-labelledby={HEADING_ID}
      className={`relative z-20 ${LANDING_UI.sectionDarkAlt} shadow-[0_-24px_64px_rgba(0,0,0,0.65)]`}
    >
      <div className={`${LANDING_UI.container} ${LANDING_UI.frameDark} ${LANDING_UI.sectionY}`}>
        <LandingMicroLabel number="02" label={copy.sectionLabels.items.sectionTwo} tone="dark" />
        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-12 md:items-end md:gap-8">
          <div className="md:col-span-7">
            <LandingHeadline id={HEADING_ID} copy={copy.headlines.items.sectionTwo} tone="dark" />
          </div>
          <p className={`md:col-span-5 ${LANDING_UI.body}`}>{SECTION_TWO_COPY.description}</p>
        </div>
        <div className="mt-10 lg:mt-14">
          <LandingPreviewIframe />
        </div>
        <ul
          id="fitur"
          data-testid="landing-feature-bento"
          aria-label={LANDING_CONTENT.features.eyebrow}
          className={`mt-12 grid scroll-mt-6 grid-cols-1 gap-px overflow-hidden border border-white/[0.08] bg-white/[0.08] bg-clip-padding md:grid-cols-2 lg:mt-16 lg:grid-cols-12 lg:grid-rows-[repeat(4,minmax(232px,1fr))_minmax(232px,auto)] ${LANDING_UI.radiusFeature}`}
        >
          {ORDER.map((number) => {
            const item = getShowcaseItem(number);
            const size = SIZE[number];
            return (
              <li
                key={number}
                data-testid={`landing-feature-bento-card-${number}`}
                data-bento-size={size}
                className={`flex min-w-0 flex-col break-words ${LANDING_UI.cellDark} p-5 sm:p-6 lg:p-7 ${PLACEMENT[number]}`}
              >
                <h3 className={LANDING_UI.h3}>{item.title}</h3>
                <p className={`mt-2 max-w-[46ch] ${LANDING_UI.body}`}>{item.description}</p>
                <div data-ui-artifact className={ARTIFACT_CLASS[size]}>
                  {VISUAL[number]}
                </div>
              </li>
            );
          })}
        </ul>
        <p data-testid="landing-hermes-note" className={`mt-5 max-w-2xl ${LANDING_UI.small}`}>
          {hermesNote}
        </p>
      </div>
    </section>
  );
}

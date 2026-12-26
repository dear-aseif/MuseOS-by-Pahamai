/**
 * Tipografi section landing sesudah Hero (Requirement 21).
 *
 * `LandingHeadline` merender Two_Tone_Headline: frasa depan (`lead`) bernada terang,
 * lanjutan (`trail`) bernada redup di baris kedua yang menjorok mulai 640 piksel.
 * Mulai 640 piksel jorokan 1.25em mengikuti ukuran font. Di bawahnya jorokan nol,
 * jadi baris kedua rata kiri dan tidak menambah lebar di layar 390 piksel.
 *
 * Satu keluarga sans untuk semua headline, tanpa serif dan tanpa huruf miring. Nada
 * hanya lewat warna terang dan redup, tanpa kata yang ditekankan dengan font lain
 * (Requirement 21.4, keputusan Owner task 18.2). `text-balance` meratakan panjang
 * baris headline, dan `wrap-break-word` mencegah kata panjang mendorong lebar halaman.
 *
 * Heading tetap satu elemen semantik (`h2` atau `h3`). `textContent`-nya sama dengan
 * `${lead} ${trail}` (Requirement 2.5, 21.3): satu spasi teks di antara dua span, dan
 * tidak ada teks tambahan maupun teks tersembunyi, jadi screen reader membaca satu
 * kalimat utuh.
 *
 * `LandingMicroLabel` merender Micro_Label "02 / Label" berfont Geist Mono kapital
 * (Requirement 21.5). Huruf kapital lewat CSS `uppercase`, teks sumber tidak diubah.
 * Font berasal dari variabel `--font-landing-mono` yang dipasang di elemen akar
 * LandingPage, lewat token `LANDING_UI.micro`.
 *
 * Nada: headline hanya `dark`, Micro_Label `dark` dan `accent`. Satu set warna
 * teks ini lulus kontras di Dark_Section, Dark_Alt_Section, dan Signup_Popup
 * (tabel kontras di `src/lib/landing/ui.ts`).
 */
import type { Ref } from "react";
import type { SplitHeadline } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";

export type LandingHeadlineTone = "dark";
export type LandingHeadlineSize = "display" | "popup";
export type LandingMicroLabelTone = "dark" | "accent";

const TONE_CLASS: Record<LandingHeadlineTone, { lead: string; trail: string }> = {
  dark: { lead: LANDING_UI.displayLeadDark, trail: LANDING_UI.displayTrailDark },
};

/**
 * Ukuran `popup` untuk judul Offer_Column Signup_Popup (kolom sekitar 386 piksel di
 * desktop, layar penuh di HP): 28, 32, dan 40 piksel, ACC Owner di checkpoint
 * task 7. Ditulis literal di sini karena `LANDING_UI` tidak punya token ukuran popup.
 */
const SIZE_CLASS: Record<LandingHeadlineSize, string> = {
  display: LANDING_UI.display,
  popup: "text-[28px] font-semibold leading-[1.08] tracking-[-0.03em] sm:text-[32px] lg:text-[40px]",
};

/** Panjang baris seimbang dan kata panjang tidak mendorong lebar halaman di layar sempit. */
const HEADING_WRAP = "text-balance wrap-break-word";

const MICRO_TONE_CLASS: Record<LandingMicroLabelTone, string> = {
  dark: LANDING_UI.microDark,
  accent: LANDING_UI.microAccentDark,
};

export function LandingHeadline({
  id,
  as: Heading = "h2",
  copy,
  tone,
  size = "display",
  className,
  tabIndex,
  ref,
}: {
  id?: string;
  as?: "h2" | "h3";
  copy: SplitHeadline;
  tone: LandingHeadlineTone;
  size?: LandingHeadlineSize;
  className?: string;
  /** Untuk judul popup yang difokus lewat skrip (Signup_Popup memakai -1). */
  tabIndex?: -1;
  ref?: Ref<HTMLHeadingElement>;
}) {
  const { lead, trail } = copy;
  const toneClass = TONE_CLASS[tone];
  const headingClass = [SIZE_CLASS[size], HEADING_WRAP, className].filter(Boolean).join(" ");

  return (
    <Heading ref={ref} id={id} tabIndex={tabIndex} className={headingClass}>
      <span data-headline-part="lead" className={toneClass.lead}>
        {lead}
      </span>{" "}
      <span data-headline-part="trail" className={`${LANDING_UI.displayIndent} ${toneClass.trail}`}>
        {trail}
      </span>
    </Heading>
  );
}

export function LandingMicroLabel({
  number,
  label,
  tone,
  className,
}: {
  /** Nomor section "02" sampai "11". */
  number?: string;
  label: string;
  tone: LandingMicroLabelTone;
  className?: string;
}) {
  const microClass = [LANDING_UI.micro, MICRO_TONE_CLASS[tone], className].filter(Boolean).join(" ");

  return (
    <p className={microClass}>
      {number ? (
        <>
          <span data-micro-number="">{number}</span> / {label}
        </>
      ) : (
        label
      )}
    </p>
  );
}

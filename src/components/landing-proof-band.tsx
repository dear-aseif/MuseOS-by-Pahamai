import { LandingMicroLabel } from "@/components/landing-headline";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";

/**
 * Proof_Band (Requirement 22): Dark_Section #0B0F0C tepat sesudah Section_Two
 * (Requirement 19.1, 22.1). Tanpa heading (Requirement 21.1), jadi nama region
 * diambil dari label Micro_Label 03 lewat `aria-label`.
 *
 * Isinya hanya empat angka terkunci dari Draft_Copy `proofBand` (Requirement 22.2,
 * 22.3, 22.4) dalam `<dl>`. Tiap butir: `<dt>` label lalu `<dd>` angka di DOM, angka
 * tampil di atas lewat `flex-col-reverse`. Angka rata atas dan label rata bawah di
 * satu baris grid.
 *
 * Aturan satu baris (Requirement 22.6, 22.7): `dd` memakai `sm:whitespace-nowrap`,
 * jadi mulai 640 piksel angka tidak pernah pecah, termasuk "21.00 WITA". Di bawah
 * 640 piksel angka boleh pecah, dan satu-satunya titik pecah di keempat angka adalah
 * spasi di "21.00 WITA". Ukuran angka (`proofNumber`): 40 piksel di bawah 640,
 * 52 piksel dari 640 sampai 1279, 60 piksel mulai 1280.
 *
 * Grid hairline mengikuti pola Feature_Showcase di Section_Two: margin negatif sebesar
 * padding kontainer, jadi garis grid membentang sampai tepi kolom 1152 piksel dan
 * menyambung dengan Hairline_Frame mulai xl. Padding sel sama dengan padding kontainer,
 * jadi angka kolom pertama sejajar dengan Micro_Label. Butir dipisah hairline tanpa
 * latar kartu (Requirement 20.5): sel memakai `cellDark`, sama dengan latar section.
 *
 * Empat kolom di lg (Requirement 22.5) berbobot 1 : 1,5 : 1,25 : 1 sesuai urutan butir
 * (10, 21.00 WITA, Rp149rb, 20); grid 2x2 sama lebar di bawahnya (Requirement 22.6).
 * Tiap kolom memakai batas bawah `min-content`, jadi kolom melebar seperlunya alih-alih
 * angka meluber ke sel tetangga, walau metrik font sistem berbeda. Tanpa overflow
 * horizontal di semua lebar.
 */
export function LandingProofBand() {
  const copy = LANDING_REDESIGN_COPY;
  const label = copy.sectionLabels.items.proofBand;

  return (
    <section
      data-testid="landing-proof-band"
      data-tone="dark"
      aria-label={label}
      className={LANDING_UI.sectionDark}
    >
      <div className={`${LANDING_UI.container} ${LANDING_UI.frameDark} py-16 lg:py-20`}>
        <LandingMicroLabel number="03" label={label} tone="accent" />
        <dl
          className={`-mx-4 mt-8 grid grid-cols-[repeat(2,minmax(min-content,1fr))] border-y sm:-mx-6 lg:mt-10 lg:grid-cols-[minmax(min-content,1fr)_minmax(min-content,1.5fr)_minmax(min-content,1.25fr)_minmax(min-content,1fr)] ${LANDING_UI.lineDark} ${LANDING_UI.gridLineDark}`}
        >
          {copy.proofBand.items.map((item) => (
            <div
              key={item.value}
              data-testid="landing-proof-band-item"
              className={`flex flex-col-reverse justify-between gap-6 px-4 py-7 sm:px-6 sm:py-8 lg:gap-8 lg:py-10 ${LANDING_UI.cellDark}`}
            >
              <dt className={`max-w-[28ch] ${LANDING_UI.small}`}>{item.label}</dt>
              <dd className={`${LANDING_UI.proofNumber} sm:whitespace-nowrap`}>{item.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

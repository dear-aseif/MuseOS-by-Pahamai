import { LandingHeadline, LandingMicroLabel } from "@/components/landing-headline";
import { LANDING_CONTENT } from "@/lib/landing/content";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";

/**
 * Section teks landing sesudah Comparison_Section: Cara Kerja (05, Dark_Section) dan
 * Contoh Nyata (06, Dark_Alt_Section), lalu sesudah Pricing_Section: Keamanan (08,
 * Dark_Alt_Section) dan FAQ (09, Dark_Section).
 *
 * Aturan bersama, sama dengan Section_Two (`landing-section-two.tsx`):
 * - Kontainer `container`, `frameDark`, dan `sectionY`, lalu Micro_Label dan
 *   Two_Tone_Headline sebelum artefak bukti di urutan DOM (Requirement 19.7, 21.1).
 * - Hanya permukaan gelap, hairline white/[0.08] dan white/[0.12] (Requirement 19.4).
 * - Setiap Dark_Alt_Section memuat tepat satu Raised_Panel ber-`data-panel="raised"`
 *   dan Dark_Section tidak memuatnya; kartu di Dark_Section memakai `card` #111611
 *   (Requirement 19.5).
 * - Teks dibaca dari `LANDING_CONTENT` dan `LANDING_REDESIGN_COPY`, tidak disalin.
 * - Isi Prinsip (`LANDING_CONTENT.principles`) tidak punya section sendiri: butir 0 dan 1
 *   tampil di Keamanan sesudah Raised_Panel, butir 2 di kolom kiri FAQ sebelum kartu
 *   kontak. Tanpa Micro_Label tampak dan tanpa kalimat baru (Requirement 30).
 * - Target anchor `#cara-kerja` dan `#faq` memakai `scroll-mt-6` supaya mendarat dengan
 *   jarak 24 piksel (web-design-guidelines, `scroll-margin-top`).
 */

const SECTION_FRAME = `${LANDING_UI.container} ${LANDING_UI.frameDark} ${LANDING_UI.sectionY}`;

/**
 * Teks isi besar untuk panel pernyataan Contoh Nyata. `LANDING_UI` belum punya token
 * isi berukuran `text-lg`; warnanya memakai teks isi #B5BCB7 dan teks dasar #E8ECE9
 * dari tabel kontras (9,14:1 dan 14,85:1 di #131A14).
 */
const PROOF_PARAGRAPH = "text-lg leading-relaxed sm:text-xl";
const PROOF_PARAGRAPH_LEAD = "text-[#E8ECE9]";
const PROOF_PARAGRAPH_REST = "text-[#B5BCB7]";

/** Inisial dari nama peran, misalnya "Agent Divisi" menjadi "AD". Tanpa foto (Requirement 15.3). */
function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const HOW_HEADING_ID = "landing-how-heading";

/**
 * Cara Kerja (Requirement 4.4, 14.2, 14.3): Dark_Section dengan pola langkah
 * bernomor dua kolom. Kiri 5 kolom berisi Micro_Label 05, Two_Tone_Headline, dan
 * deskripsi, menempel `lg:sticky lg:top-24` selama daftar langkah digulir. Kanan
 * 7 kolom `<ol>` 01 sampai 04 dipisah hairline `lineDark`. Langkah 04 tampil
 * sebagai kartu `card` (#111611) tanpa `data-panel`, karena Dark_Section tidak
 * memuat Raised_Panel.
 *
 * Offset sticky: Hero hanya menempel di dalam `HERO_STACK_CLASS` (`landing-page.tsx`)
 * dan nav Hero ada di alur dokumen tanpa fixed maupun sticky, jadi saat section ini
 * tampil tidak ada elemen yang menempel di atas layar. `top-24` memberi jarak 96
 * piksel dari tepi atas. `self-start` membuat kolom kiri setinggi isinya, syarat
 * supaya sticky bekerja di dalam grid.
 */
export function LandingHowItWorks() {
  const { howItWorks } = LANDING_CONTENT;
  const copy = LANDING_REDESIGN_COPY;
  const lastIndex = howItWorks.steps.length - 1;
  return (
    <section
      id="cara-kerja"
      data-testid="landing-how"
      data-tone="dark"
      aria-labelledby={HOW_HEADING_ID}
      className={`scroll-mt-6 ${LANDING_UI.sectionDark}`}
    >
      <div className={SECTION_FRAME}>
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          <div className="lg:sticky lg:top-24 lg:col-span-5 lg:self-start">
            <LandingMicroLabel number="05" label={copy.sectionLabels.items.howItWorks} tone="dark" />
            <LandingHeadline
              id={HOW_HEADING_ID}
              copy={copy.headlines.items.howItWorks}
              tone="dark"
              className="mt-6"
            />
            <p className={`mt-6 max-w-md ${LANDING_UI.body}`}>{howItWorks.description}</p>
          </div>
          <ol className="lg:col-span-7">
            {howItWorks.steps.map((step, index) => {
              const isLast = index === lastIndex;
              const itemClass = isLast
                ? `mt-4 p-6 sm:p-8 ${LANDING_UI.card}`
                : `border-t py-7 sm:py-9 ${LANDING_UI.lineDark}`;
              return (
                <li
                  key={step.number}
                  data-testid={`landing-how-step-${step.number}`}
                  className={`grid grid-cols-1 gap-3 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-6 ${itemClass}`}
                >
                  <LandingMicroLabel label={step.number} tone="dark" className="sm:pt-1" />
                  <div>
                    <h3 className={LANDING_UI.h3}>{step.title}</h3>
                    <p className={`mt-2 max-w-xl ${LANDING_UI.body}`}>{step.description}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

const PROOF_HEADING_ID = "landing-proof-heading";

/**
 * Contoh Nyata (Requirement 4.1, 15.3, 19.5): Dark_Alt_Section dengan pola panel
 * pernyataan. Micro_Label 06 dan Two_Tone_Headline dari `proof.heading`, lalu tiga
 * paragraf `proof.paragraphs` berukuran besar di 7 kolom dan di 5 kolom satu
 * Raised_Panel (`data-panel="raised"`, satu-satunya di section ini) berisi dua peran
 * `proof.roles` dipisah `divide-y divide-white/[0.08]`. Tiap peran memakai avatar
 * inisial, tanpa foto dan tanpa bingkai testimoni: isinya contoh pemakaian produk,
 * bukan kutipan pengguna. Teks isi #B5BCB7 di #1C241D 8,22:1.
 */
export function LandingProof() {
  const { proof } = LANDING_CONTENT;
  const copy = LANDING_REDESIGN_COPY;
  return (
    <section
      data-testid="landing-proof"
      data-tone="dark-alt"
      aria-labelledby={PROOF_HEADING_ID}
      className={LANDING_UI.sectionDarkAlt}
    >
      <div className={SECTION_FRAME}>
        <LandingMicroLabel number="06" label={copy.sectionLabels.items.proof} tone="dark" />
        <LandingHeadline
          id={PROOF_HEADING_ID}
          copy={copy.headlines.items.proof}
          tone="dark"
          className="mt-6 max-w-4xl"
        />
        <div className="mt-10 grid grid-cols-1 gap-10 lg:mt-14 lg:grid-cols-12 lg:items-start lg:gap-8">
          <div className="space-y-5 lg:col-span-7">
            {proof.paragraphs.map((paragraph, index) => (
              <p
                key={paragraph}
                className={`${PROOF_PARAGRAPH} ${index === 0 ? PROOF_PARAGRAPH_LEAD : PROOF_PARAGRAPH_REST}`}
              >
                {paragraph}
              </p>
            ))}
          </div>
          <ul
            data-panel="raised"
            className={`divide-y divide-white/[0.08] px-5 sm:px-6 lg:col-span-5 ${LANDING_UI.raisedPanel}`}
          >
            {proof.roles.map((item) => (
              <li
                key={item.name}
                data-testid="landing-proof-role"
                className="flex items-start gap-4 py-5 sm:py-6"
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#0B0F0C] pl-[0.14em] text-[#E8ECE9] ${LANDING_UI.micro}`}
                >
                  {initialsOf(item.name)}
                </span>
                <div className="min-w-0">
                  <h3 className={LANDING_UI.h3}>{item.name}</h3>
                  <p className={`mt-1.5 ${LANDING_UI.body}`}>{item.role}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

const SECURITY_HEADING_ID = "landing-security-heading";

/**
 * Keamanan (Requirement 19.5, 20.5): Dark_Alt_Section dengan pola grid hairline.
 * Micro_Label 08, Two_Tone_Headline dari `security.heading`, dan `security.description`
 * di latar section, lalu satu Raised_Panel (`overflow-hidden`) berisi grid 2x2
 * `gridLineDark` bernomor 01 sampai 04. Sel memakai `cellRaised` (sama dengan isi
 * panel), jadi celah 1 piksel tampil sebagai hairline tanpa latar kartu per butir.
 * Di bawah `sm` grid menjadi satu kolom.
 *
 * Sesudah panel (Requirement 30.1): `<dl>` berisi `principles.items[0]` dan `[1]` di
 * latar section, dipisah dari panel oleh hairline `lineDark` di atasnya. Bukan
 * Raised_Panel kedua dan tanpa Micro_Label tampak; `principles.eyebrow` hanya menjadi
 * `aria-label`. Judul `h3` dan deskripsi `small` (#8E9690 di #131A14 5,83:1).
 */
export function LandingSecurity() {
  const { security, principles } = LANDING_CONTENT;
  const securityPrinciples = principles.items.slice(0, 2);
  const copy = LANDING_REDESIGN_COPY;
  return (
    <section
      data-testid="landing-security"
      data-tone="dark-alt"
      aria-labelledby={SECURITY_HEADING_ID}
      className={LANDING_UI.sectionDarkAlt}
    >
      <div className={SECTION_FRAME}>
        <LandingMicroLabel number="08" label={copy.sectionLabels.items.security} tone="dark" />
        <LandingHeadline
          id={SECURITY_HEADING_ID}
          copy={copy.headlines.items.security}
          tone="dark"
          className="mt-6 max-w-4xl"
        />
        <p className={`mt-6 max-w-xl ${LANDING_UI.body}`}>{security.description}</p>
        <div data-panel="raised" className={`mt-10 overflow-hidden lg:mt-14 ${LANDING_UI.raisedPanel}`}>
          <ol className={`grid grid-cols-1 sm:grid-cols-2 ${LANDING_UI.gridLineDark}`}>
            {security.items.map((item, index) => (
              <li
                key={item.title}
                data-testid="landing-security-item"
                className={`p-6 sm:p-8 lg:p-10 ${LANDING_UI.cellRaised}`}
              >
                <LandingMicroLabel label={String(index + 1).padStart(2, "0")} tone="dark" />
                <h3 className={`mt-4 ${LANDING_UI.h3}`}>{item.title}</h3>
                <p className={`mt-2 max-w-md ${LANDING_UI.body}`}>{item.description}</p>
              </li>
            ))}
          </ol>
        </div>
        <dl
          data-testid="landing-security-principles"
          aria-label={principles.eyebrow}
          className={`mt-8 grid grid-cols-1 gap-6 border-t pt-6 sm:grid-cols-2 ${LANDING_UI.lineDark}`}
        >
          {securityPrinciples.map((item) => (
            <div key={item.title}>
              <dt className={LANDING_UI.h3}>{item.title}</dt>
              <dd className={`mt-2 max-w-md ${LANDING_UI.small}`}>{item.description}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const FAQ_HEADING_ID = "landing-faq-heading";

/** Tautan kontak di kartu FAQ; cincin fokus white/80 (12,36:1 di #111611 setelah dicampur). */
const FAQ_CONTACT_LINK =
  "rounded-sm text-sm font-medium text-white underline underline-offset-4 hover:text-[#16A34A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

/** Ringkasan accordion: target sentuh minimal 44 piksel, penanda bawaan disembunyikan. */
const FAQ_SUMMARY =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 rounded-sm py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 [&::-webkit-details-marker]:hidden";

/**
 * FAQ (Requirement 4.5, 19.5, 20.5, 30.2): Dark_Section `id="faq"` dengan pola accordion
 * dua kolom. Kiri 4 kolom: Micro_Label 09, Two_Tone_Headline dari `faq.heading`, butir
 * Prinsip `principles.items[2]` di bawah hairline `lineDark` (tanpa kartu), lalu kartu
 * `card` (#111611, bukan Raised_Panel) berisi Micro_Label "Kontak bantuan" dan mailto.
 * Kanan 8 kolom: `<details>` per pertanyaan dipisah hairline `lineDark`, tanda plus
 * berputar 45 derajat saat terbuka. Hijau hanya muncul saat hover.
 */
export function LandingFaq() {
  const { faq, signupPopup, contactEmail, principles } = LANDING_CONTENT;
  const faqPrinciple = principles.items[2];
  const copy = LANDING_REDESIGN_COPY;
  return (
    <section
      id="faq"
      data-testid="landing-faq"
      data-tone="dark"
      aria-labelledby={FAQ_HEADING_ID}
      className={`scroll-mt-6 ${LANDING_UI.sectionDark}`}
    >
      <div className={SECTION_FRAME}>
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4">
            <LandingMicroLabel number="09" label={copy.sectionLabels.items.faq} tone="dark" />
            <LandingHeadline
              id={FAQ_HEADING_ID}
              copy={copy.headlines.items.faq}
              tone="dark"
              className="mt-6"
            />
            <div
              data-testid="landing-faq-principle"
              className={`mt-8 border-t pt-6 ${LANDING_UI.lineDark}`}
            >
              <h3 className={LANDING_UI.h3}>{faqPrinciple.title}</h3>
              <p className={`mt-2 ${LANDING_UI.small}`}>{faqPrinciple.description}</p>
            </div>
            <div data-testid="landing-faq-contact" className={`mt-6 p-5 sm:p-6 ${LANDING_UI.card}`}>
              <LandingMicroLabel label={signupPopup.contactLabel} tone="dark" />
              <a href={`mailto:${contactEmail}`} className={`mt-2 inline-block ${FAQ_CONTACT_LINK}`}>
                {contactEmail}
              </a>
            </div>
          </div>
          <div className={`border-t lg:col-span-8 ${LANDING_UI.lineDark}`}>
            {faq.items.map((item) => (
              <details
                key={item.question}
                data-testid="landing-faq-item"
                className={`group border-b ${LANDING_UI.lineDark}`}
              >
                <summary className={FAQ_SUMMARY}>
                  <span className={LANDING_UI.h3}>{item.question}</span>
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-xl leading-none text-[#8E9690] transition-transform group-open:rotate-45 group-hover:text-[#16A34A]"
                  >
                    +
                  </span>
                </summary>
                <p className={`pb-6 pr-10 ${LANDING_UI.body}`}>{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

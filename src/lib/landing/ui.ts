/**
 * Token tampilan landing MuseOS untuk semua section sesudah Hero (Section_Two
 * sampai footer). Seluruh landing bermode gelap: section bergantian Dark_Section
 * #0B0F0C dan Dark_Alt_Section #131A14 (Requirement 19.1).
 *
 * Setiap nilai di bawah ditulis sebagai string literal utuh, supaya pemindai kelas
 * Tailwind 4 menemukan setiap kelas apa adanya. Jangan menyusun kelas saat runtime.
 *
 * Font: semua headline memakai satu keluarga sans dari `globals.css`, tanpa serif
 * dan tanpa huruf miring. Nada Two_Tone_Headline hanya lewat warna, frasa depan
 * terang (`displayLeadDark`) dan lanjutan redup (`displayTrailDark`) (Requirement
 * 21.4, keputusan Owner task 18.2). Micro_Label memakai `var(--font-landing-mono)`
 * (Geist Mono), variabel khusus landing yang dipasang di elemen akar LandingPage.
 * Kelas `font-mono` bawaan Tailwind tidak ditimpa karena Hero memakainya.
 *
 * Palet permukaan gelap:
 * - Dasar #0B0F0C (`sectionDark`, `cellDark`): Dark_Section dan Offer_Column popup.
 * - Alternatif #131A14 (`sectionDarkAlt`, `cellDarkAlt`): Dark_Alt_Section.
 * - Raised_Panel #1C241D dengan ring white/[0.12] (`raisedPanel`, sel `cellRaised`):
 *   tepat satu panel menonjol per Dark_Alt_Section.
 * - Kartu #111611 (`card`, `statusPill`): kartu dan pil di Dark_Section.
 * - Popup #0F1410: panel Signup_Popup, ditulis di `landing-signup-popup.tsx`.
 * Kartu garis (`featureCardDark`, `cardOutline`) tanpa isi, dan artefak UI
 * (`uiArtifact`, `inset`) memakai #0B0F0C dengan ring atau border white/[0.08].
 * Satu set teks berlaku di semua permukaan itu: `h3`, `body`, `small`, `microDark`,
 * `displayLeadDark`, dan `displayTrailDark`.
 *
 * Set radius:
 * - 28 piksel (lg ke atas) dan 20 piksel (di bawah lg): Feature_Card, Raised_Panel,
 *   Preview_Slot (`radiusFeature`, `featureCardDark`, `raisedPanel`).
 * - 16 piksel (`rounded-2xl`): kartu biasa dan bingkai artefak UI (`card`,
 *   `cardOutline`, `uiArtifact`).
 * - 12 piksel (`rounded-xl`): elemen di dalam kartu (`inset`).
 * - `rounded-full`: chip, pil, dan tombol.
 *
 * Set border, sama di Dark_Section, Dark_Alt_Section, Raised_Panel, dan popup
 * (Requirement 19.4, 20.2):
 * - white/[0.08]: biasa, frame, grid, kartu garis.
 * - white/[0.12]: chip, pil, header, tombol garis, ring Raised_Panel.
 * - #16A34A dengan opasitas: penekanan (Starter_Pack_Card, Pro_Card, kolom kanan
 *   Comparison_Section).
 * Hairline_Frame (`frameDark`) hanya tampil mulai `xl` (1280 piksel).
 *
 * Aturan warna CTA (Requirement 5.3, 5.7, 3.11):
 * - `btnPrimary` hijau #16A34A, teks #0B0F0C, hanya untuk "Beli Starter Pack" di
 *   Starter_Pack_Card dan tombol kirim Signup_Popup.
 * - CTA Download memakai `btnLight` (putih, teks #0B0F0C).
 * - CTA tester Pro dan Jasa Pasang memakai `btnOutline` (garis white/[0.12], teks
 *   putih), begitu juga tombol sekunder lain.
 * - CTA Hero memakai kelas Hero_Baseline sendiri (putih untuk Download, garis tepi
 *   untuk tester Pro).
 * - Di luar dua CTA hijau, #16A34A hanya untuk aksen hover, centang, titik status,
 *   aksen Micro_Label, teks badge Starter_Pack_Card, dan border penekanan.
 * Amber #E0A13E khusus makna peringatan di artefak UI gelap dan tidak dipakai token
 * mana pun di sini.
 *
 * Rasio kontras teks WCAG 2.x (minimal 4,5:1, Requirement 5.6), urutan permukaan
 * #0B0F0C / #131A14 / #1C241D / #111611 / #0F1410:
 * - #FFFFFF  19,30 / 17,71 / 15,92 / 18,31 / 18,62 (frasa depan headline, h3, angka)
 * - #E8ECE9  16,18 / 14,85 / 13,34 / 15,35 / 15,61 (teks dasar, Status_Pill)
 * - #B5BCB7   9,97 /  9,14 /  8,22 /  9,45 /  9,61 (teks isi)
 * - #8E9690   6,36 /  5,83 /  5,24 /  6,03 /  6,13 (teks kecil, Micro_Label)
 * - #838C85   5,57 /  5,11 /  4,59 /  5,28 /  5,37 (lanjutan redup headline)
 * - #16A34A   5,86 /  5,37 /  4,83 /  5,56 /  5,65 (Micro_Label aksen, badge)
 * - #E0A13E   8,58 /  7,88 /  7,08 /  8,14 /  8,28 (label peringatan amber)
 * Pasangan terendah #838C85 di Raised_Panel (4,59:1) tidak boleh diredupkan lagi;
 * satu-satunya Two_Tone_Headline di dalam Raised_Panel adalah headline Closing_CTA.
 * Teks tombol: #0B0F0C di #16A34A 5,86:1 (hover #1DB954 7,46:1); #0B0F0C di #FFFFFF
 * 19,30:1 (hover #E5E5E5 15,32:1).
 *
 * Cincin fokus (minimal 3:1, Requirement 5.8), urutan permukaan sama:
 * - #16A34A   5,86 /  5,37 /  4,83 /  5,56 /  5,65 (`btnPrimary`)
 * - white/80 12,36 / 11,57 / 10,60 / 11,84 / 12,04 (`btnLight`)
 * - white/60  7,25 /  6,97 /  6,56 /  7,13 /  7,16 (`btnOutline`)
 * Warna beropasitas dihitung sesudah dicampur dengan permukaan di bawahnya.
 * `btnPrimary` dan `btnLight` memakai `ring-offset-[#0B0F0C]`.
 *
 * Tidak ada token permukaan terang. Uji `tests/landing-audit.test.mjs` menolak
 * kunci dan nilai token terang di objek ini (Requirement 19.3).
 */
export const LANDING_UI = {
  // Token lama, tetap dipakai section gelap dan landing-bento-visuals.tsx.
  page: "bg-[#0B0F0C] text-[#E8ECE9]",
  container: "mx-auto w-full max-w-[1152px] px-4 sm:px-6",
  sectionY: "py-20 sm:py-24 lg:py-28",
  eyebrow:
    "font-[family-name:var(--font-landing-mono)] text-[11px] font-medium uppercase tracking-[0.14em] text-[#16A34A]",
  h2: "text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-white sm:text-4xl lg:text-[44px]",
  h3: "text-base font-semibold leading-snug text-white sm:text-[17px]",
  body: "text-sm leading-relaxed text-[#B5BCB7] sm:text-[15px]",
  small: "text-xs leading-relaxed text-[#8E9690]",
  card: "rounded-2xl border border-white/[0.08] bg-[#111611]",
  inset: "rounded-xl border border-white/[0.08] bg-[#0B0F0C]",
  chip: "rounded-full border border-white/[0.12] px-2.5 py-0.5 text-[11px] font-medium",
  btnPrimary:
    "inline-flex min-h-11 items-center justify-center rounded-full bg-[#16A34A] px-6 text-sm font-semibold text-[#0B0F0C] hover:bg-[#1DB954] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0F0C]",
  btnOutline:
    "inline-flex min-h-11 items-center justify-center rounded-full border border-white/[0.12] px-6 text-sm font-semibold text-white hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60",

  // Latar section
  sectionDark: "bg-[#0B0F0C] text-[#E8ECE9]",
  sectionDarkAlt: "bg-[#131A14] text-[#E8ECE9]",
  // Latar sel grid hairline, sama dengan latar section tempat grid berada.
  cellDark: "bg-[#0B0F0C]",
  cellDarkAlt: "bg-[#131A14]",
  // Sel grid hairline di dalam Raised_Panel (grid 2x2 Keamanan), sama dengan isi raisedPanel.
  cellRaised: "bg-[#1C241D]",

  // Hairline, berlaku di kedua nada gelap (Requirement 19.4, 20.2)
  lineDark: "border-white/[0.08]",
  lineDarkStrong: "border-white/[0.12]",
  // Grid hairline: sel memakai cellDark atau cellDarkAlt, celah 1 piksel memperlihatkan garis.
  gridLineDark: "gap-px bg-white/[0.08]",
  // Hairline_Frame: pseudo-element 1 piksel di tepi kolom, tampil mulai xl (Requirement 20).
  frameDark:
    "relative before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:hidden before:w-px after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:hidden after:w-px xl:before:block xl:after:block before:bg-white/[0.08] after:bg-white/[0.08]",

  // Tipografi (Requirement 21), satu set untuk semua permukaan gelap
  display: "text-[34px] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-5xl lg:text-[64px]",
  displayLeadDark: "text-white",
  displayTrailDark: "text-[#838C85]",
  displayIndent: "block sm:pl-[1.25em]",
  micro: "font-[family-name:var(--font-landing-mono)] text-[11px] font-medium uppercase tracking-[0.14em]",
  microDark: "text-[#8E9690]",
  microAccentDark: "text-[#16A34A]",
  proofNumber:
    "text-[40px] font-semibold leading-none tracking-[-0.04em] text-white sm:text-[52px] xl:text-[60px]",

  // Permukaan dan radius (Requirement 3.10, 5.2, 19.5)
  radiusFeature: "rounded-[20px] lg:rounded-[28px]",
  raisedPanel: "rounded-[20px] lg:rounded-[28px] bg-[#1C241D] text-[#E8ECE9] ring-1 ring-white/[0.12]",
  featureCardDark: "rounded-[20px] lg:rounded-[28px] border border-white/[0.08]",
  cardOutline: "rounded-2xl border border-white/[0.08]",
  uiArtifact: "rounded-2xl bg-[#0B0F0C] p-3 ring-1 ring-white/[0.08] sm:p-4",

  // Pil dan tombol (Requirement 5.3, 5.7, 5.8). btnPrimary (hijau, token lama) hanya
  // untuk CTA Starter_Pack_Card dan tombol kirim Signup_Popup.
  btnLight:
    "inline-flex min-h-11 items-center justify-center rounded-full bg-white px-6 text-sm font-semibold text-[#0B0F0C] hover:bg-[#E5E5E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0F0C]",
  statusPill:
    "font-[family-name:var(--font-landing-mono)] inline-flex min-h-8 items-center gap-2 rounded-full border border-white/[0.12] bg-[#111611] px-3.5 text-xs text-[#E8ECE9]",
} as const;

export type LandingUiToken = keyof typeof LANDING_UI;

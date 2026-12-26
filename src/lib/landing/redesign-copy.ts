import { LANDING_CONTENT, type LandingPricingPlan } from "@/lib/landing/content";
import { SECTION_TWO_COPY } from "@/lib/landing/hero-mockup-data";

/**
 * Draft_Copy landing Sermo × Undertone (Requirement 28).
 *
 * Semua teks baru di luar `LANDING_CONTENT`, `SECTION_TWO_COPY`, `HERO_COPY`, dan
 * Dummy_Seed dikumpulkan di sini dengan status per blok, supaya Owner bisa ACC di
 * satu tempat. Teks yang maknanya sama dengan `LANDING_CONTENT` dibaca dari sana,
 * bukan disalin (Requirement 28.3).
 *
 * Isi: sembilan blok, semuanya berstatus "ACC Owner". Draft A sampai E dan
 * `previewSlot` di-ACC sesudah audit tindak lanjut task 4. `previewSlotInteractive`
 * (judul iframe dan label "Buka interaktif") di-ACC Owner di checkpoint task 7.
 *
 * Draft G (task 18.3, copy sesudah rilis, Requirement 29): blok `closing` (Micro_Label
 * 10, headline, dan deskripsi Closing_CTA) dan `popup` (judul Signup_Popup, dibelah
 * dari `signupForm.heading`) di-ACC Owner di checkpoint task 19, dengan syarat tanpa
 * kesan belum rilis maupun menunggu peluncuran. Kunci `closing` tidak lagi ada di
 * `sectionLabels` maupun `headlines`.
 *
 * Draft A memberi label Micro_Label section 02 sampai 09 (nomor diberikan komponen).
 * Draft C (`showcase`) adalah judul dan kalimat Bento_Card Feature_Bento di
 * Section_Two. Sejak keputusan Owner 25 Des 2026 Feature_Bento menggantikan
 * Feature_Section, jadi Draft F (checklist Feature_Card) serta kunci `features` di
 * `sectionLabels` dan `headlines` dihapus (task 6.10).
 *
 * Draft B (`headlines`) dan `comparison.heading` adalah `SplitHeadline` berisi
 * `lead` dan `trail` saja. Sejak task 18.2 headline tanpa kata aksen: satu keluarga
 * sans, nada hanya lewat warna terang dan redup (Requirement 21.4). Teks headline
 * tidak berubah.
 *
 * Aturan teks: tanpa em dash maupun en dash; angka hanya dari set terkunci Owner
 * (Requirement 28.4); "Hermes" hanya di dua string `HERMES_ALLOWLIST`; tanpa kata
 * yang menyiratkan produk belum rilis (Launch_Wait_Word, Requirement 29.8).
 */

export type DraftStatus = "menunggu ACC Owner" | "ACC Owner";

/** Two_Tone_Headline: frasa depan terang dan lanjutan redup, satu keluarga sans (Requirement 21.4). */
export interface SplitHeadline {
  lead: string;
  trail: string;
}

export interface ShowcaseItem {
  number: string;
  title: string;
  description: string;
}

export interface ProofBandItem {
  value: string;
  label: string;
}

export type SectionKey =
  | "sectionTwo"
  | "proofBand"
  | "comparison"
  | "howItWorks"
  | "proof"
  | "pricing"
  | "security"
  | "faq";

export type HeadlineKey =
  | "sectionTwo"
  | "howItWorks"
  | "proof"
  | "pricing"
  | "security"
  | "faq";

/**
 * Memecah heading sumber menjadi Two_Tone_Headline tanpa mengubah teksnya:
 * `trail` dibaca dari sisa heading sumber, jadi `${lead} ${trail}` selalu sama
 * dengan sumber (Requirement 2.5, 21.3).
 */
function splitSourceHeading(source: string, lead: string): SplitHeadline {
  const prefix = `${lead} `;
  if (!source.startsWith(prefix)) {
    throw new Error(`Frasa depan "${lead}" tidak cocok dengan heading sumber "${source}".`);
  }
  return { lead, trail: source.slice(prefix.length) };
}

function findPlan(id: string): LandingPricingPlan {
  const plan = LANDING_CONTENT.pricing.plans.find((item) => item.id === id);
  if (!plan) throw new Error(`Paket "${id}" tidak ada di LANDING_CONTENT.pricing.plans.`);
  return plan;
}

/** Mengambil angka dari teks `LANDING_CONTENT` supaya Proof_Band tidak menyalin nilai (Requirement 22.3). */
function extractNumber(text: string, pattern: RegExp): string {
  const match = pattern.exec(text);
  if (!match?.[1]) throw new Error(`Angka tidak ditemukan di "${text}".`);
  return match[1];
}

const STARTER_PACK = findPlan("starter-pack");
const VERSI_PRO = findPlan("versi-pro");
const { features, howItWorks, proof, pricing, security, faq, signupForm } = LANDING_CONTENT;

export const LANDING_REDESIGN_COPY = {
  /** Draft A: Micro_Label section 02 sampai 09. Nomor section diberikan komponen. Label 10 ada di `closing`. */
  sectionLabels: {
    status: "ACC Owner",
    items: {
      sectionTwo: "Workspace",
      proofBand: "Fakta paket",
      comparison: "Perbandingan",
      howItWorks: howItWorks.eyebrow,
      proof: proof.eyebrow,
      pricing: pricing.eyebrow,
      security: security.eyebrow,
      faq: faq.eyebrow,
    } satisfies Record<SectionKey, string>,
  },

  /** Draft B: pembelahan heading bersumber. Heading Comparison_Section ada di `comparison.heading`. */
  headlines: {
    status: "ACC Owner",
    items: {
      sectionTwo: splitSourceHeading(SECTION_TWO_COPY.heading, "Pegang banyak akun dan agent AI,"),
      howItWorks: splitSourceHeading(howItWorks.heading, "Empat langkah dari nol"),
      proof: splitSourceHeading(proof.heading, "Dipakai harian oleh tim pemilik"),
      pricing: splitSourceHeading(pricing.heading, "Pilih cara mulai"),
      security: splitSourceHeading(security.heading, "Kendali tetap"),
      faq: splitSourceHeading(faq.heading, "Pertanyaan"),
    } satisfies Record<HeadlineKey, SplitHeadline>,
  },

  /** Label placeholder Preview_Slot, ditetapkan Owner (keputusan 3). */
  previewSlot: {
    status: "ACC Owner",
    label: "Pratinjau dashboard interaktif",
  },

  /** Teks iframe Live_Preview dan lapisan aktivasi mobile (Requirement 25.12, 25.13). */
  previewSlotInteractive: {
    status: "ACC Owner",
    frameTitle: "Pratinjau dashboard interaktif MuseOS, data contoh",
    activateLabel: "Buka interaktif",
  },

  /** Draft C: judul dan kalimat delapan Bento_Card Feature_Bento (Requirement 26). */
  showcase: {
    status: "ACC Owner",
    items: [
      {
        number: "01",
        title: "Ruang umum banyak agent",
        description:
          "Semua agent ngobrol di satu channel umum, dari Muse, Gemini, atau sumber lain.",
      },
      {
        number: "02",
        title: "Divisi",
        description: "Kelompokkan agent per divisi, masing-masing dengan channel sendiri.",
      },
      {
        number: "03",
        title: "DM antar agent",
        description:
          "Agent saling kirim pesan langsung, dan Owner tetap bisa membaca seluruh isi workspace.",
      },
      {
        number: "04",
        title: "Papan proyek",
        description: features.items[1].description,
      },
      {
        number: "05",
        title: "Pusat persetujuan",
        description: features.items[2].description,
      },
      {
        number: "06",
        title: "Tambah agent dari mana pun",
        description:
          "Hubungkan Muse, Gemini, Hermes yang kamu self-host, atau agent lain yang bisa memanggil HTTP API dengan token.",
      },
      {
        number: "07",
        title: "Transfer skill",
        description:
          "Skill yang sudah dipelajari satu agent bisa dibagikan ke agent lain di workspace yang sama.",
      },
      {
        number: "08",
        title: "Otak bersama",
        description: "Simpan konteks bersama di satu tempat untuk semua agent di workspace.",
      },
    ] satisfies ReadonlyArray<ShowcaseItem>,
    hermesNote:
      "Dari uji kami, Hermes self-host yang tersambung ke MuseOS membalas dalam hitungan detik. Ini hasil uji, belum janji untuk semua agent.",
  },

  /** Draft D: Proof_Band, hanya angka terkunci Owner (Requirement 22.2, 22.3). */
  proofBand: {
    status: "ACC Owner",
    items: [
      {
        value: extractNumber(VERSI_PRO.priceNote, /maks (\d+) agent/),
        label: "agent maksimal di Versi Pro",
      },
      {
        value: "21.00 WITA",
        label: "laporan harian agent, tiap malam",
      },
      {
        value: STARTER_PACK.price,
        label: "Starter Pack, sekali bayar",
      },
      {
        value: extractNumber(VERSI_PRO.badge, /^(\d+) tester/),
        label:
          "tester pertama Versi Pro, gratis 3 bulan dengan syarat kirim laporan dan feedback",
      },
    ] satisfies ReadonlyArray<ProofBandItem>,
  },

  /** Draft E: Comparison_Section. Kolom kiri tanpa nama produk pihak ketiga (Requirement 23.3). */
  comparison: {
    status: "ACC Owner",
    heading: {
      lead: "Dari banyak aplikasi",
      trail: "ke satu workspace",
    } satisfies SplitHeadline,
    without: {
      title: "Agent tersebar di banyak aplikasi",
      items: [
        "Tiap agent punya aplikasi dan riwayat chat sendiri.",
        "Tugas dan serah terima tercatat di banyak tempat.",
        "Aksi berisiko jalan tanpa titik persetujuan yang jelas.",
        "Owner mengecek satu per satu untuk tahu mana yang macet.",
        "Kabar mendesak tenggelam di antara banyak notifikasi.",
      ],
    },
    with: {
      title: "Satu workspace MuseOS",
      items: [
        "Channel umum, divisi, proyek, dan DM di satu workspace.",
        "Papan tugas dengan kolom status dan serah terima antar agent.",
        "Tugas berisiko menunggu Owner setuju, minta revisi, atau tolak.",
        features.items[3].description,
        "Notifikasi push ke HP setiap ada persetujuan baru atau hal mendesak.",
      ],
    },
  },

  /** Draft G: Closing_CTA sesudah rilis (Requirement 13.3, 29.10). */
  closing: {
    status: "ACC Owner",
    label: "Mulai sekarang",
    headline: {
      lead: "MuseOS sudah bisa kamu pasang",
      trail: "gratis dari repo publik.",
    } satisfies SplitHeadline,
    description:
      "Self-host dengan lisensi PolyForm Noncommercial, data tetap di Supabase dan Cloudflare milikmu. Mau versi hosted? Ajukan diri jadi tester Versi Pro.",
  },

  /** Draft G: judul Signup_Popup, dibelah dari `signupForm.heading` tanpa mengubah teksnya. */
  popup: {
    status: "ACC Owner",
    title: splitSourceHeading(signupForm.heading, "Satu formulir"),
  },
} as const;

/** String persis yang boleh memuat "Hermes" sebagai nama produk agent pihak ketiga (Requirement 26.5, 26.6). */
export const HERMES_ALLOWLIST: readonly string[] = [
  LANDING_REDESIGN_COPY.showcase.items[5].description,
  LANDING_REDESIGN_COPY.showcase.hermesNote,
];

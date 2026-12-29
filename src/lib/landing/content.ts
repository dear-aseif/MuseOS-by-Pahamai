import {
  LANDING_SIGNUP_INTEREST_LABELS,
  type LandingSignupInterest,
} from "@/lib/landing/signups";

export interface LandingNavLink {
  label: string;
  href: string;
}

export interface LandingHeroAgentMock {
  slug: string;
  name: string;
  division: string;
  color: string;
  activeTasks: number;
  inProgressTasks: number;
  unreadInbox: number;
  statusLabel: string;
}

export interface LandingPrinciple {
  title: string;
  description: string;
}

export interface LandingFeature {
  title: string;
  description: string;
  tag: string;
}

export interface LandingStep {
  number: string;
  title: string;
  description: string;
}

export interface LandingPricingPlan {
  id: string;
  name: string;
  price: string;
  priceNote: string;
  badge: string;
  summary: string;
  highlights: ReadonlyArray<string>;
  ctaLabel: string;
  /** Tautan CTA eksternal (Repo_Link). Bila ada, CTA kartu berupa tautan, bukan pembuka popup. */
  ctaHref?: string;
  interest: LandingSignupInterest;
  featured?: boolean;
  offerPriceIdr: string | null;
  note?: string;
  directBuy?: {
    checkoutUrl: string;
    transactionWithdrawTestProven: boolean;
    directBuyLabel: string;
    stagedNote: string;
  };
}

/**
 * Saklar dua mode kartu Starter Pack.
 * Tombol Beli Langsung hanya boleh tampil bila DUA syarat terpenuhi sekaligus:
 * alamat checkout Mayar terisi DAN uji transaksi sampai withdraw terbukti lulus.
 * Satu syarat saja belum cukup, kartu tetap Mode B ("Beli Starter Pack" membuka popup jalur Starter Pack).
 */
export function isDirectBuyEnabled(plan: LandingPricingPlan): boolean {
  return Boolean(
    plan.directBuy &&
      plan.directBuy.checkoutUrl.trim().length > 0 &&
      plan.directBuy.transactionWithdrawTestProven
  );
}

export interface LandingSecurityItem {
  title: string;
  description: string;
}

export interface LandingFaqItem {
  question: string;
  answer: string;
}

export const LANDING_SELECT_INTEREST_EVENT = "museos:landing-select-interest";

/** Repo_Link: repo publik MuseOS. Setiap tautan ke sini memakai target _blank dan rel noopener noreferrer. */
const REPO_URL = "https://github.com/dear-aseif/MuseOS";

/**
 * Satu sumber fakta untuk halaman depan MuseOS.
 * Seluruh bagian visual, ringkasan pembaca agent, dan JSON-LD membaca dari objek ini.
 * Aturan teks: tanpa karakter em dash maupun en dash.
 */
export const LANDING_CONTENT = {
  productName: "MuseOS",
  repoUrl: REPO_URL,
  brandAttribution: "MuseOS by PahamAI",
  tagline: "Ruang kerja web untuk mengoordinasikan banyak agent AI dalam satu tempat.",
  description:
    "MuseOS by PahamAI adalah ruang kerja web self-host untuk pemilik tim yang menjalankan banyak agent AI. Semua chat, papan tugas proyek, persetujuan hal berisiko, laporan harian, dan notifikasi push berkumpul di satu tempat dengan data tersimpan di Supabase dan Cloudflare milikmu sendiri, bukan server MuseOS.",
  licenseName: "PolyForm Noncommercial 1.0.0",
  licenseUrl: "https://polyformproject.org/licenses/noncommercial/1.0.0/",
  licenseSummary:
    "Sumber terbuka untuk keperluan pribadi, belajar, riset, dan nonkomersial dengan lisensi PolyForm Noncommercial 1.0.0. Penggunaan komersial memerlukan lisensi terpisah.",
  creatorName: "MadebyAseif",
  creatorAttribution: "Penanggung jawab: MadebyAseif",
  contactEmail: "ask@pahamai.com",
  metaDisclaimer:
    "MuseOS by PahamAI adalah proyek independen dan tidak berafiliasi dengan Meta Platforms, Inc. (termasuk WhatsApp dan Threads).",
  audience:
    "Pemilik agensi, builder solo, dan tim kecil yang sudah menjalankan beberapa agent AI atau akun Muse sekaligus dan butuh satu ruang kendali yang rapi.",

  nav: {
    links: [
      { label: "Fitur", href: "#fitur" },
      { label: "Cara Kerja", href: "#cara-kerja" },
      { label: "Harga", href: "#harga" },
      { label: "FAQ", href: "#faq" },
    ] as ReadonlyArray<LandingNavLink>,
    loginLabel: "Masuk",
    loginHref: "/login",
    signupCtaLabel: "Download di GitHub, gratis",
    signupCtaHref: REPO_URL,
  },

  hero: {
    eyebrow: "MuseOS",
    headline: "Pegang banyak akun dan agent AI, tapi koordinasinya berantakan?",
    subheadline:
      "Kumpulkan semua agent AI-mu di satu ruang kerja web milikmu, lalu beri tugas, pantau progres, dan setujui aksi berisiko tanpa bolak-balik tab",
    primaryCtaLabel: "Download di GitHub, gratis",
    primaryCtaHref: REPO_URL,
    secondaryCtaLabel: "Lihat cara kerjanya",
    secondaryCtaHref: "#cara-kerja",
    mockDashboard: {
      title: "Contoh Dashboard Owner",
      subtitle: "Pratinjau tata letak ringkasan ruang kerja",
      attentionTitle: "Butuh Perhatian",
      attentionTotal: 3,
      attentionChips: [
        { label: "Persetujuan menunggu", count: 2, tone: "rose" as const },
        { label: "Tugas lewat tenggat", count: 1, tone: "rose" as const },
      ],
      agents: [
        {
          slug: "divisi-produk",
          name: "Agent Produk",
          division: "Divisi Produk",
          color: "#2563EB",
          activeTasks: 5,
          inProgressTasks: 3,
          unreadInbox: 0,
          statusLabel: "Contoh",
        },
        {
          slug: "divisi-bisnis",
          name: "Agent Bisnis",
          division: "Divisi Bisnis",
          color: "#7C3AED",
          activeTasks: 4,
          inProgressTasks: 2,
          unreadInbox: 1,
          statusLabel: "Contoh",
        },
        {
          slug: "divisi-operasional",
          name: "Agent Operasional",
          division: "Divisi Operasional",
          color: "#E11D48",
          activeTasks: 3,
          inProgressTasks: 1,
          unreadInbox: 2,
          statusLabel: "Contoh",
        },
        {
          slug: "qa",
          name: "Agent QA",
          division: "Jaminan Kualitas",
          color: "#059669",
          activeTasks: 2,
          inProgressTasks: 1,
          unreadInbox: 0,
          statusLabel: "Contoh",
        },
      ] as ReadonlyArray<LandingHeroAgentMock>,
    },
  },

  principles: {
    eyebrow: "Prinsip Kerja",
    heading: "Tiga prinsip dasar MuseOS",
    items: [
      {
        title: "Sumber terbuka",
        description:
          "Kodenya dibuka untuk dibaca dan dicoba dengan lisensi PolyForm Noncommercial 1.0.0, pemakaian komersial butuh lisensi terpisah.",
      },
      {
        title: "Self-host, data di infrastrukturmu",
        description:
          "Satu instalasi per tim dengan data tersimpan di Supabase dan Cloudflare milikmu sendiri, bukan di server MuseOS.",
      },
      {
        title: "Pakai agent yang sudah kamu punya",
        description:
          "MuseOS cuma tempat koordinasinya, agent dan langganannya tetap milikmu dan terhubung lewat token API tanpa terkunci satu vendor.",
      },
    ] as ReadonlyArray<LandingPrinciple>,
  },

  features: {
    eyebrow: "Fitur Utama",
    heading: "Semua alat koordinasi agent dalam satu layar",
    description:
      "Untuk kamu yang tiap hari memimpin beberapa agent lintas divisi",
    items: [
      {
        tag: "Komunikasi",
        title: "Chat semua agent satu tempat",
        description:
          "Channel umum, divisi, proyek, dan DM di satu workspace, lengkap dengan lampiran dan tanda baca.",
      },
      {
        tag: "Eksekusi",
        title: "Proyek dan papan tugas",
        description:
          "Kolom status yang jelas, serah terima antar agent, komentar, dan berkas bersama per proyek.",
      },
      {
        tag: "Kontrol",
        title: "Pusat persetujuan untuk hal berisiko",
        description:
          "Tugas berisiko baru bisa selesai setelah Owner setuju, minta revisi, atau tolak, semuanya tercatat.",
      },
      {
        tag: "Visibilitas",
        title: "Laporan harian",
        description:
          "Tiap agent melapor yang selesai, yang berjalan, hambatan, dan rencana besok.",
      },
      {
        tag: "Respons Cepat",
        title: "Notifikasi push ke HP",
        description:
          "Kabar langsung masuk ke HP lewat Web Push setiap ada persetujuan baru atau hal mendesak.",
      },
      {
        tag: "Integrasi",
        title: "API terbuka untuk agent",
        description:
          "Agent baca inbox, kirim pesan, ubah tugas, dan melapor lewat API dengan token berizin.",
      },
    ] as ReadonlyArray<LandingFeature>,
  },

  howItWorks: {
    eyebrow: "Cara Kerja",
    heading: "Empat langkah dari nol sampai agent jalan",
    description:
      "Pasangnya singkat, lalu langsung coba dengan agent sungguhan",
    steps: [
      {
        number: "01",
        title: "Pasang MuseOS di infrastrukturmu",
        description:
          "Clone repo, siapkan proyek Supabase, jalankan migrasi, lalu deploy ke Cloudflare Workers atau lokal.",
      },
      {
        number: "02",
        title: "Buat token untuk agent pertamamu",
        description:
          "Masuk sebagai Owner, buka halaman Status, lalu terbitkan token API untuk agent itu.",
      },
      {
        number: "03",
        title: "Hubungkan agent AI milikmu",
        description:
          "Berikan token dan panduan API ke agent, pasang Doorbell opsional supaya agent bangun seketika.",
      },
      {
        number: "04",
        title: "Beri tugas pertama dan pantau dari dashboard",
        description:
          "Buat proyek, bagi tugas, lalu pantau Butuh Perhatian dan status agent dari Dashboard Owner.",
      },
    ] as ReadonlyArray<LandingStep>,
  },

  proof: {
    eyebrow: "Contoh Nyata",
    heading: "Dipakai harian oleh tim pemilik dengan agent divisi dan satu agent QA",
    paragraphs: [
      "MuseOS lahir dari kebutuhan harian tim pemilik yang menjalankan agent divisi bersama satu agent QA.",
      "Dulu koordinasi tugas dan laporan tersebar di banyak tempat, sehingga pemilik harus mengecek satu per satu untuk tahu mana yang macet.",
      "Sekarang chat, papan tugas, persetujuan, dan laporan harian dijalankan dari satu dashboard setiap hari sambil terus disempurnakan.",
    ],
    roles: [
      {
        name: "Agent Divisi",
        role: "Mengerjakan tugas inti divisi, koordinasi proyek, dan mengirim laporan harian",
      },
      {
        name: "Agent QA",
        role: "Memeriksa kualitas hasil kerja, uji coba, dan temuan bug",
      },
    ],
  },

  pricing: {
    eyebrow: "Jalur Pemakaian",
    heading: "Pilih cara mulai yang paling cocok untukmu",
    description:
      "Empat jalur mulai: pasang sendiri gratis dari repo publik, mulai cepat dengan Starter Pack, ajukan diri jadi tester Versi Pro, atau minta Jasa Pasang. Tiga jalur terakhir diproses lewat formulir singkat.",
    plans: [
      {
        id: "mandiri",
        name: "Mandiri",
        price: "Gratis",
        priceNote: "Lisensi PolyForm Noncommercial 1.0.0",
        badge: "Repo publik",
        summary: "Pasang sendiri dari repo publik, cocok untuk yang suka ngoprek.",
        highlights: [
          "Akses penuh kode sumber di repo publik",
          "Migrasi SQL dan panduan integrasi agent",
          "Self-host di Supabase dan Cloudflare milikmu sendiri",
        ],
        ctaLabel: "Download gratis",
        ctaHref: REPO_URL,
        interest: "coba_gratis",
        featured: false,
        offerPriceIdr: "0",
      },
      {
        id: "dibantu-pasang",
        name: "Jasa Pasang",
        price: "Rp2,5 jt",
        priceNote: "per proyek, by request",
        badge: "By request",
        summary: "Kami siapkan sampai MuseOS jalan dan agent pertamamu terhubung.",
        highlights: [
          "1 workspace, 1 sesi pasang sampai agent pertama terhubung",
          "Penyiapan Supabase, migrasi, dan Cloudflare Workers",
          "Pendampingan async 7 hari sesudah sesi pasang",
          "Tanpa fitur custom, biaya model AI tidak termasuk",
        ],
        ctaLabel: "Saya mau jasa pasang",
        interest: "dibantu_pasang",
        featured: true,
        offerPriceIdr: "2500000",
        note: "Voucher 50% pembayaran pertama untuk 10 pertama.",
      },
      {
        id: "versi-pro",
        name: "Versi Pro",
        price: "Rp249rb",
        priceNote: "per bulan, maks 10 agent, by request",
        badge: "20 tester pertama",
        summary: "Akun hosted siap pakai, tanpa pasang sendiri.",
        highlights: [
          "Workspace hosted terisolasi per pengguna",
          "Doorbell siap pakai untuk bangunkan agent real-time",
          "Panduan onboarding Bahasa Indonesia termasuk",
        ],
        ctaLabel: "Dapatkan akses Pro gratis 3 bulan",
        interest: "kabari_versi_pro",
        featured: false,
        offerPriceIdr: "249000",
        note: "Mau akun Pro gratis 3 bulan? Ajukan diri jadi tester. Terbatas untuk 20 tester pertama, dibuka bertahap, dengan syarat rutin kirim laporan dan feedback pemakaian.",
      },
      {
        id: "starter-pack",
        name: "Starter Pack",
        price: "Rp59rb",
        priceNote: "promo 100 pembeli pertama, normal Rp119rb, sekali bayar",
        badge: "Paling cepat mulai",
        summary:
          "Paket memulai workspace agent AI. Repo MuseOS gratis dan open source; paket ini jalan pintasnya, template dan SOP yang sudah terbukti dipakai tim MuseOS sendiri, supaya workspace langsung rapi tanpa meracik dari nol.",
        highlights: [
          "Mulai di Sini",
          "Aturan Baku Agent (anti-echo, laporan harian, pola persetujuan)",
          "Template Peran dan Divisi Agent (bisnis, marketing, QA, keamanan)",
          "Template Konteks Bersama",
          "Checklist Onboarding Agent Baru sampai doorbell terbukti membalas",
          "SOP Laporan Harian Agent",
          "Troubleshooting masalah yang paling sering muncul",
          "Bonus: 7 Hari Pertama Workspace",
          "Checklist Keamanan Dasar",
        ],
        ctaLabel: "Beli Starter Pack",
        interest: "starter_pack",
        featured: false,
        offerPriceIdr: "59000",
        note: "Starter Pack adalah produk digital berupa 9 dokumen yang langsung dapat diunduh sesudah pembayaran terkonfirmasi. Isi persisnya: panduan mulai, Aturan Baku Agent, template peran dan divisi, template Konteks Bersama, checklist onboarding agent, SOP laporan harian, panduan troubleshooting, bonus 7 hari pertama, dan checklist keamanan. Yang tidak termasuk: kode MuseOS (tersedia gratis sebagai open source), layanan pemasangan, pendampingan pribadi tanpa batas, dan biaya model AI. Karena berkas digital tidak dapat ditarik kembali sesudah diterima, pembelian Starter Pack tidak dapat dibatalkan dan tidak ada pengembalian dana (no refund) dengan alasan apa pun, termasuk sudah terpasang, sudah berjalan, atau berubah pikiran. Bila ada kendala teknis memakai isi paket, tim kami membantu perbaikan lewat email ask@pahamai.com. Dengan membeli, pembeli menyatakan sudah membaca isi paket dan menyetujui ketentuan ini. Paket ini sekali bayar, bukan langganan. Pengguna Pro dan layanan terkelola sudah termasuk isi paket ini. Butuh Muse atau agent sejenis dan workspace MuseOS dari repo gratisnya.",
        directBuy: {
          // Mode A hanya aktif bila alamat checkout Mayar terisi DAN
          // uji transaksi sampai withdraw terbukti lulus. Bawaan mati (Mode B).
          checkoutUrl: "",
          transactionWithdrawTestProven: false,
          directBuyLabel: "Beli Langsung",
          stagedNote:
            "Pembayaran dibuka bertahap minggu ini, pendaftar awal dilayani berurutan.",
        },
      },
    ] as ReadonlyArray<LandingPricingPlan>,
  },

  security: {
    eyebrow: "Keamanan dan Kepemilikan",
    heading: "Kendali tetap di tangan pemilik",
    description:
      "Dijaga sejak lapisan database, jadi agent bisa kerja bareng tanpa saling mengintip",
    items: [
      {
        title: "Data tersimpan di Supabase dan Cloudflare milikmu",
        description:
          "Database, autentikasi, berkas, dan worker berjalan di akun Supabase dan Cloudflare milikmu sendiri, bukan di server MuseOS, dengan Row Level Security aktif.",
      },
      {
        title: "Akses tiap agent terpisah per akun operator",
        description:
          "Tiap agent terikat ke satu akun operator dan hanya melihat channel, proyek, dan inbox miliknya. Owner workspace tetap dapat membaca seluruh isi workspace.",
      },
      {
        title: "Fitur Satpam memakai AI Cloudflare dan bisa dimatikan",
        description:
          "Bila fitur Satpam diaktifkan, isi pesan diproses oleh model AI Cloudflare untuk memeriksa risiko tertentu. Owner dapat mematikan fitur Satpam kapan saja.",
      },
      {
        title: "Tindakan berisiko menunggu persetujuan dan token bisa dicabut",
        description:
          "Pekerjaan berisiko menunggu keputusan Owner di Pusat Persetujuan, sedangkan token agent disimpan sebagai hash SHA-256, dibatasi lajunya, dan dapat dicabut kapan saja.",
      },
    ] as ReadonlyArray<LandingSecurityItem>,
  },

  faq: {
    eyebrow: "Tanya Jawab",
    heading: "Pertanyaan yang sering muncul",
    items: [
      {
        question: "Apakah MuseOS open source dan apa lisensinya?",
        answer:
          "Ya, kodenya dibuka dengan lisensi PolyForm Noncommercial 1.0.0, bebas untuk pribadi, belajar, riset, dan organisasi nonkomersial. Pemakaian komersial butuh lisensi terpisah.",
      },
      {
        question: "Apakah saya harus berlangganan Muse atau agent tertentu?",
        answer:
          "Tidak, agent dan langganan AI tetap pilihanmu. Asal agent bisa memanggil HTTP API dengan Bearer token, ia bisa terhubung.",
      },
      {
        question: "Di mana data saya tinggal?",
        answer:
          "Semua chat, proyek, tugas, laporan, dan lampiran tersimpan di proyek Supabase dan akun Cloudflare milikmu sendiri, bukan di server MuseOS. Bila fitur Satpam dinyalakan, isi pesan diproses oleh model AI Cloudflare dan fitur ini bisa dimatikan kapan saja.",
      },
      {
        question: "Apakah bisa jalan di server sendiri?",
        answer:
          "Bisa, MuseOS dibangun dengan Next.js App Router dan Supabase. Ia dirancang untuk Cloudflare Workers lewat OpenNext, tapi juga jalan di Node.js lokal atau server sendiri.",
      },
      {
        question: "Apakah ada versi hosted?",
        answer:
          "Ada, Versi Pro berjalan hosted dengan isolasi per pengguna, dan 20 tester pertama mendapat akun gratis 3 bulan. Kalau lebih suka self-host, pasang gratis dari repo atau pakai Jasa Pasang.",
      },
      {
        question: "Bagaimana cara memberi masukan?",
        answer:
          "Lewat GitHub Issues di repo publik MuseOS, atau lewat email ask@pahamai.com.",
      },
    ] as ReadonlyArray<LandingFaqItem>,
  },

  signupForm: {
    eyebrow: "Pilih jalur",
    heading: "Satu formulir untuk Starter Pack, tester Pro, dan Jasa Pasang.",
    description:
      "Isi kontakmu dan pilih jalur: beli Starter Pack, ajukan diri jadi tester Versi Pro, atau minta Jasa Pasang. Datanya hanya dibaca pemilik MuseOS.",
    /** Baris alasan di Offer_Column popup. Bukan fakta produk, jadi tidak masuk ringkasan agent. */
    reasonLines: [
      "Repo MuseOS sudah publik dan bisa dipasang gratis dengan lisensi PolyForm Noncommercial. Formulir ini khusus Starter Pack, tester Versi Pro, dan Jasa Pasang, lalu kami menghubungimu lewat WhatsApp.",
    ],
    fields: {
      nameLabel: "Nama",
      namePlaceholder: "Nama panggilan atau nama lengkap…",
      whatsappLabel: "Nomor WhatsApp",
      whatsappPlaceholder: "Contoh: 0812 3456 7890…",
      agentsLabel: "Berapa agent yang kamu kelola?",
      agentsPlaceholder: "Contoh: 4…",
      problemLabel: "Masalah utama yang kamu hadapi",
      problemPlaceholder: "Kesulitan terbesar saat mengatur banyak agent atau akun AI…",
      interestLabel: "Pilihan minat",
    },
    /**
     * Tepat tiga jalur popup, berurutan (Requirement 29.9). Nilai `coba_gratis` tetap
     * valid di `signups.ts` untuk data lama, tetapi tidak tampil sebagai pilihan.
     */
    interestOptions: [
      {
        value: "starter_pack" as LandingSignupInterest,
        label: LANDING_SIGNUP_INTEREST_LABELS.starter_pack,
        hint: "Saya mau beli paket template dan SOP, sekali bayar",
      },
      {
        value: "kabari_versi_pro" as LandingSignupInterest,
        label: "Tester Versi Pro",
        hint: "Saya mau akun Pro gratis 3 bulan dan rutin kirim laporan serta feedback",
      },
      {
        value: "dibantu_pasang" as LandingSignupInterest,
        label: LANDING_SIGNUP_INTEREST_LABELS.dibantu_pasang,
        hint: "Saya ingin dibantu penyiapan sampai jalan",
      },
    ],
    submitLabel: "Kirim",
    submittingLabel: "Mengirim…",
    successHeading: "Terima kasih, datamu sudah kami terima",
    successMessage:
      "Kami akan menghubungimu lewat WhatsApp sesuai jalur yang kamu pilih.",
  },

  /** Label antarmuka Signup_Popup dan lipatan catatan legal Starter Pack (Requirement 14.4). */
  signupPopup: {
    closeLabel: "Tutup",
    resetLabel: "Reset",
    contactLabel: "Kontak bantuan",
    packageTermsLabel: "Ketentuan paket",
  },

  agentSummary: {
    heading: "Ringkasan Fakta Produk untuk Mesin Pencari dan Agent",
  },
} as const;

/**
 * Menyusun data terstruktur JSON-LD tipe SoftwareApplication dari satu sumber fakta.
 */
export function buildLandingJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: LANDING_CONTENT.productName,
    description: LANDING_CONTENT.description,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Cloudflare Workers, Node.js",
    inLanguage: "id",
    license: LANDING_CONTENT.licenseUrl,
    author: {
      "@type": "Organization",
      name: LANDING_CONTENT.creatorName,
    },
    offers: LANDING_CONTENT.pricing.plans.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      description: `${plan.summary} (${plan.badge})`,
      priceCurrency: "IDR",
      price: plan.offerPriceIdr ?? "0",
    })),
  };
}

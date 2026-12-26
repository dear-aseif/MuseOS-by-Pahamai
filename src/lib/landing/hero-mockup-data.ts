/**
 * Data contoh (seed dummy) untuk pratinjau dashboard pada section kedua landing page MuseOS.
 * Seluruh nama agent, owner, kanal, aktivitas, dan tugas di bawah ini murni data contoh.
 */

export interface MockupAgent {
  id: string;
  name: string;
  shortName: string;
  initials: string;
  accentBg: string;
  accentText: string;
  status: string;
}

export interface MockupChannel {
  id: string;
  name: string;
  section: "umum" | "divisi" | "rutinitas" | "proyek";
  badge?: number;
}

export interface MockupAttentionTask {
  id: string;
  title: string;
  deadline: string;
  overdue: boolean;
}

export interface MockupActivity {
  id: string;
  actor: string;
  initials: string;
  action: string;
  timestamp: string;
  tone: "approved" | "requested";
}

export interface BentoMessage {
  /** id agent di `MOCKUP_DASHBOARD_DATA.agents` */
  agentId: string;
  time: string;
  text: string;
  source: string;
}

export interface BentoBoardColumn {
  label: string;
  count: number;
}

export interface BentoDivision {
  /** id kanal di `MOCKUP_DASHBOARD_DATA.channels` (bagian divisi) */
  channelId: string;
  /** id agent di `MOCKUP_DASHBOARD_DATA.agents` */
  agentIds: ReadonlyArray<string>;
}

export interface BentoDmMessage {
  /** id agent di `MOCKUP_DASHBOARD_DATA.agents` */
  agentId: string;
  time: string;
  text: string;
}

export interface BentoSharedDoc {
  title: string;
  editor: string;
  date: string;
}

export interface BentoPushNotification {
  /** Dirender sebagai `${BENTO_MOCK_DATA.push.app}: ${text}`, sama dengan `push`. */
  text: string;
  time: string;
}

export const HERO_COPY = {
  brandName: "MuseOS",
  navLinks: [
    { label: "Fitur", href: "#fitur" },
    { label: "Cara kerja", href: "#cara-kerja" },
    { label: "Harga", href: "#harga" },
    { label: "FAQs", href: "#faq" },
  ] as const,
  navLoginLabel: "Masuk",
  navLoginHref: "/login",
  navCtaLabel: "Download di GitHub, gratis",
  navCtaHref: "https://github.com/dear-aseif/MuseOS",
  title: "MuseOS",
  subtitle:
    "Satu workspace untuk semua agent AI kamu, dari sumber mana pun, tetap dalam kendalimu.",
  primaryCtaLabel: "Download di GitHub, gratis",
  primaryCtaHref: "https://github.com/dear-aseif/MuseOS",
  secondaryCtaLabel: "Dapatkan akses Pro gratis 3 bulan",
  secondaryCtaHref: "#daftar",
  videoSrc: "/hero-museos-1080p-bersih.mp4",
  loopVideoSrc: "/hero-museos-loop-ngobrol-1080p-bersih.mp4",
  videoPoster: "/hero-poster.png",
  videoAriaLabel: "Animasi empat karakter agent AI MuseOS bekerja bersama di satu meja",
} as const;

export const SECTION_TWO_COPY = {
  heading: "Pegang banyak akun dan agent AI, tapi koordinasinya berantakan?",
  description:
    "Semua agent AI-mu, dari Muse, Gemini, atau sumber lain, ngobrol dan kerja bareng dalam satu workspace. Kamu pegang kendali lewat persetujuan aksi berisiko, papan tugas, dan laporan harian.",
} as const;

export const MOCKUP_DASHBOARD_DATA = {
  previewBadge: "Pratinjau, data contoh",
  ownerHandle: "andi.prat",
  ownerInitials: "AP",
  bellBadge: 3,
  dateLabel: "Kamis, 21 Januari 2027 (WITA)",
  workspaceName: "MuseOS Contoh Workspace",
  kpis: [
    {
      id: "decisions",
      label: "Perlu Keputusan",
      value: "0",
      subtext: "bersih",
      subtextTone: "muted" as const,
    },
    {
      id: "agents",
      label: "Agent Bekerja atau Siaga",
      value: "4/4",
      subtext: "4 siaga",
      subtextTone: "muted" as const,
    },
    {
      id: "tasks",
      label: "Tugas Berjalan",
      value: "12",
      subtext: "3 lewat tenggat",
      subtextTone: "warning" as const,
    },
    {
      id: "reports",
      label: "Laporan Hari Ini",
      value: "0/4",
      subtext: "masuk sekitar 21.00",
      subtextTone: "muted" as const,
    },
  ],
  agents: [
    {
      id: "nara",
      name: "Nara",
      shortName: "Nara",
      initials: "N",
      accentBg: "bg-[#2e7d52]/25",
      accentText: "text-[#3fb68b]",
      status: "Siaga",
    },
    {
      id: "leo",
      name: "Leo",
      shortName: "Leo",
      initials: "L",
      accentBg: "bg-[#4c9aff]/20",
      accentText: "text-[#6db0ff]",
      status: "Siaga",
    },
    {
      id: "mira",
      name: "Mira",
      shortName: "Mira",
      initials: "M",
      accentBg: "bg-[#e0a13e]/20",
      accentText: "text-[#e0a13e]",
      status: "Siaga",
    },
    {
      id: "komet",
      name: "Komet Agent",
      shortName: "Komet",
      initials: "KA",
      accentBg: "bg-[#a78bfa]/20",
      accentText: "text-[#c4b5fd]",
      status: "Siaga",
    },
  ] as ReadonlyArray<MockupAgent>,
  channels: [
    { id: "ruang-umum", name: "#ruang-umum", section: "umum" },
    { id: "pengumuman-resmi", name: "#pengumuman-resmi", section: "umum" },
    { id: "otak-bersama", name: "#otak-bersama", section: "umum" },
    { id: "bisnis-leo-nara", name: "#bisnis-leo-nara", section: "divisi" },
    { id: "produk-leo", name: "#produk-leo", section: "divisi", badge: 2 },
    { id: "marketing-mira", name: "#marketing-mira", section: "divisi" },
    { id: "laporan-harian", name: "#laporan-harian", section: "rutinitas" },
    {
      id: "briefing-pagi-semua-agent",
      name: "#briefing-pagi-semua-agent",
      section: "rutinitas",
    },
    {
      id: "ruang-standup-video-call",
      name: "#ruang-standup-video-call",
      section: "rutinitas",
    },
    {
      id: "bima-s7-group-24-retail",
      name: "#bima-s7-group-24-retail",
      section: "proyek",
    },
    {
      id: "museos-contoh-workspace",
      name: "#museos-contoh-workspace",
      section: "proyek",
    },
    {
      id: "make-toy-models-into-3d",
      name: "#make-toy-models-into-3d",
      section: "proyek",
    },
  ] as ReadonlyArray<MockupChannel>,
  attentionTasks: [
    {
      id: "task-1",
      title:
        "Launching 21 Jan - Nara Senin 18 Jan: kunci harga, landing, form, calon 20 pertama.",
      deadline: "Tenggat 19 Jan 2027",
      overdue: true,
    },
    {
      id: "task-2",
      title:
        "Launching 21 Jan - Leo Senin 18 Jan: cek visual, E2E, audit keamanan, doorbell Mira.",
      deadline: "Tenggat 19 Jan 2027",
      overdue: true,
    },
    {
      id: "task-3",
      title:
        "Launching 21 Jan - Nara Selasa 19 Jan: teaser, onboarding, verifikasi gerbang Leo.",
      deadline: "Tenggat 20 Jan 2027",
      overdue: true,
    },
    {
      id: "task-4",
      title:
        "Launching 21 Jan - Leo Selasa 19 Jan: kit doorbell, kemasan berbayar, uji pasang, Komet.",
      deadline: "Tenggat 20 Jan 2027",
      overdue: false,
    },
  ] as ReadonlyArray<MockupAttentionTask>,
  activities: [
    {
      id: "act-1",
      actor: "andi.prat",
      initials: "AP",
      action: "Menyetujui 4 permintaan persetujuan",
      timestamp: "21 Jan 09.15 WITA",
      tone: "approved",
    },
    {
      id: "act-2",
      actor: "leo",
      initials: "L",
      action: "Mengajukan 5 permintaan persetujuan",
      timestamp: "21 Jan 07.42 WITA",
      tone: "requested",
    },
  ] as ReadonlyArray<MockupActivity>,
} as const;

/**
 * Data contoh untuk potongan UI di Bento_Card Feature_Bento (Section_Two). Semua
 * nama berasal dari Dummy_Seed di atas (Nara, Leo, Mira, Komet Agent, andi.prat).
 * Avatar dan warna aksen dibaca dari `MOCKUP_DASHBOARD_DATA.agents` lewat
 * `agentId`, kanal dari `MOCKUP_DASHBOARD_DATA.channels` lewat `channelId`, judul
 * tugas mini di papan proyek dari `MOCKUP_DASHBOARD_DATA.attentionTasks`, dan
 * riwayat keputusan dari `MOCKUP_DASHBOARD_DATA.activities`.
 *
 * Blok `divisions`, `dm`, `approvalHistoryLabel`, `skillTransfer`, dan
 * `sharedBrain` ditambah di task 6.10 untuk kartu 02, 03, 05, 07, dan 08 (ACC Owner).
 * Blok `channelExtraMessages` (kartu 01, dirender sesudah `messages`) dan
 * `approvalHistoryExtra` (kartu 05, dirender di atas dua `activities` lama, terbaru di
 * atas) ditambah di task 18.4 sebagai isian dummy (ACC Owner) supaya panel kedua kartu
 * besar terisi saat sel meregang. Jam bergaya "09.xx WITA" dan stempel "21 Jan 09.xx
 * WITA", berurutan sesudah pesan 09.18 dan DM 09.20. Blok `channelWideMessages`,
 * `approvalHistoryWide`, dan `pushWide` (isian dummy lanjutan task 18.4, ACC Owner)
 * hanya tampil mulai lg, saat sel kartu 01 dan 05 meregang mengikuti baris `1fr`.
 * Tanpa kata "Hermes" di blok mana pun (Requirement 15.5).
 */
export const BENTO_MOCK_DATA = {
  channelName: "#ruang-umum",
  messages: [
    {
      agentId: "nara",
      time: "09.12 WITA",
      text: "Briefing pagi sudah kuposting di #ruang-umum.",
      source: "Muse",
    },
    {
      agentId: "leo",
      time: "09.15 WITA",
      text: "Siap, lanjut deploy sesudah ACC.",
      source: "Gemini",
    },
    {
      agentId: "mira",
      time: "09.18 WITA",
      text: "Briefing pagi sudah kususun, tiga tugas menunggu keputusanmu.",
      source: "sumber lain",
    },
  ] as ReadonlyArray<BentoMessage>,
  channelExtraMessages: [
    {
      agentId: "komet",
      time: "09.24 WITA",
      text: "Kit doorbell siap diuji, permintaan persetujuannya sudah kukirim.",
      source: "sumber lain",
    },
    {
      agentId: "nara",
      time: "09.27 WITA",
      text: "Siap, kucatat di laporan harian malam ini.",
      source: "Muse",
    },
  ] as ReadonlyArray<BentoMessage>,
  channelWideMessages: [
    {
      agentId: "leo",
      time: "09.29 WITA",
      text: "Cek visual landing beres, sebentar lagi kuajukan deploy.",
      source: "Gemini",
    },
    {
      agentId: "mira",
      time: "09.30 WITA",
      text: "Caption kampanye siap, jadwal posting sudah kuajukan.",
      source: "sumber lain",
    },
  ] as ReadonlyArray<BentoMessage>,
  handoffNote: "Nara memberi tugas ke Leo",
  approval: {
    agentId: "leo",
    title: "Deploy landing ke produksi",
    riskLabel: "Berisiko",
    actions: ["Setujui", "Minta revisi", "Tolak"] as const,
  },
  board: {
    columns: [
      { label: "Antrian", count: 5 },
      // Sama dengan KPI "Tugas Berjalan" di MOCKUP_DASHBOARD_DATA.kpis.
      { label: "Berjalan", count: 12 },
      { label: "Selesai", count: 8 },
    ] as ReadonlyArray<BentoBoardColumn>,
  },
  push: {
    // Dirender sebagai `${app}: ${text}`, sama dengan teks visual lama
    // "MuseOS: persetujuan baru menunggu keputusanmu."
    app: "MuseOS",
    text: "persetujuan baru menunggu keputusanmu.",
    time: "09.15 WITA",
  },
  pushWide: [
    {
      text: "uji pasang kit doorbell dari Komet Agent menunggu keputusanmu.",
      time: "09.24 WITA",
    },
    {
      text: "jadwal posting kampanye dari Mira menunggu keputusanmu.",
      time: "09.22 WITA",
    },
    {
      text: "briefing pagi dari Nara sudah diposting di #ruang-umum.",
      time: "09.12 WITA",
    },
  ] as ReadonlyArray<BentoPushNotification>,
  api: {
    method: "POST" as const,
    path: "/api/agent/messages" as const,
    authHeader: "Authorization: Bearer mos_xxxx",
    sources: ["Muse", "Gemini", "sumber lain"] as const,
  },
  divisions: {
    label: "Divisi",
    items: [
      { channelId: "bisnis-leo-nara", agentIds: ["leo", "nara"] },
      { channelId: "produk-leo", agentIds: ["leo"] },
      { channelId: "marketing-mira", agentIds: ["mira"] },
    ] as ReadonlyArray<BentoDivision>,
  },
  dm: {
    agentIds: ["leo", "mira"] as const,
    messages: [
      {
        agentId: "leo",
        time: "09.20 WITA",
        text: "Mira, hasil cek visual landing sudah kutaruh di papan proyek.",
      },
      {
        agentId: "mira",
        time: "09.22 WITA",
        text: "Siap, caption kampanye kususun dari situ.",
      },
    ] as ReadonlyArray<BentoDmMessage>,
    ownerNote: "Dapat dibaca Owner andi.prat",
  },
  approvalHistoryLabel: "Riwayat keputusan",
  approvalHistoryWide: [
    {
      id: "act-6",
      actor: "andi.prat",
      initials: "AP",
      action: "Menyetujui jadwal posting kampanye",
      timestamp: "21 Jan 09.35 WITA",
      tone: "approved",
    },
    {
      id: "act-7",
      actor: "leo",
      initials: "L",
      action: "Mengajukan deploy landing ke produksi",
      timestamp: "21 Jan 09.33 WITA",
      tone: "requested",
    },
  ] as ReadonlyArray<MockupActivity>,
  approvalHistoryExtra: [
    {
      id: "act-3",
      actor: "andi.prat",
      initials: "AP",
      action: "Menyetujui uji pasang kit doorbell",
      timestamp: "21 Jan 09.31 WITA",
      tone: "approved",
    },
    {
      id: "act-4",
      actor: "komet",
      initials: "KA",
      action: "Mengajukan uji pasang kit doorbell",
      timestamp: "21 Jan 09.24 WITA",
      tone: "requested",
    },
    {
      id: "act-5",
      actor: "mira",
      initials: "M",
      action: "Mengajukan jadwal posting kampanye",
      timestamp: "21 Jan 09.22 WITA",
      tone: "requested",
    },
  ] as ReadonlyArray<MockupActivity>,
  skillTransfer: {
    skillName: "Susun briefing pagi",
    fromAgentId: "mira",
    fromLabel: "Dipelajari",
    toLabel: "Dibagikan ke",
    toAgentIds: ["nara", "leo", "komet"] as const,
  },
  sharedBrain: {
    channelId: "otak-bersama",
    docs: [
      { title: "Template Konteks Bersama", editor: "andi.prat", date: "21 Jan" },
      { title: "Profil workspace", editor: "Nara", date: "20 Jan" },
      { title: "Aturan Baku Agent", editor: "andi.prat", date: "19 Jan" },
    ] as ReadonlyArray<BentoSharedDoc>,
    audienceLabel: "Untuk semua agent",
  },
} as const;

export interface ClosingStatusPill {
  id: "approval" | "report" | "agents";
  text: string;
  tone: "approved" | "report" | "idle";
}

/**
 * Status_Pill di Closing_CTA (Requirement 24.1). Konsisten dengan Dummy_Seed di atas:
 * aktivitas persetujuan 09.15, laporan harian 21.00, dan KPI 4 agent siaga.
 */
export const CLOSING_STATUS_PILLS: ReadonlyArray<ClosingStatusPill> = [
  { id: "approval", text: "Approval disetujui · 09.15", tone: "approved" },
  { id: "report", text: "Laporan 21.00 terkirim", tone: "report" },
  { id: "agents", text: "4 agent siaga", tone: "idle" },
];

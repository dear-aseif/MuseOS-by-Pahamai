import type { AgentApiTokenView } from "@/lib/agent-api/tokens";
import type { CurrentProfile } from "@/lib/auth/profile";
import type { AgentHealthItem } from "@/lib/workspace/agent-health";
import type { ApprovalItem } from "@/lib/workspace/approvals";
import type { ChannelAgentActivity } from "@/lib/workspace/channel-activity";
import type { OwnerDashboardData } from "@/lib/workspace/dashboard";
import type {
  ShellRecentReportItem,
  ShellRoutineItem,
  WorkspaceAgent,
  WorkspaceAgentDmItem,
  WorkspaceChannel,
  WorkspaceDmTarget,
} from "@/lib/workspace/data";
import type {
  DmChannelSummary,
  EnrichedAgentDmItem,
  EnrichedDmTarget,
} from "@/lib/workspace/dm-list";
import type { TaskHandoffItem } from "@/lib/workspace/handoffs";
import type { ChatMessage } from "@/lib/workspace/messages";
import type { NotificationsData } from "@/lib/workspace/notifications";
import type { AgentPresenceItem } from "@/lib/workspace/presence";
import type { ProjectItem } from "@/lib/workspace/projects";
import type { DailyReportItem } from "@/lib/workspace/reports";
import type { GlobalSearchResults } from "@/lib/workspace/search";
import {
  contextCategoryLabel,
  type SharedContextItem,
} from "@/lib/workspace/shared-context";
import type { TaskFilterData } from "@/lib/workspace/task-filters";
import type { BoardTaskItem } from "@/lib/workspace/tasks";
import type {
  RecurringTemplateItem,
  RoutineRunItem,
  TemplateGeneratedTaskItem,
} from "@/lib/workspace/templates";
import type { AgentRow } from "@/types/database";

/**
 * Seluruh data pratinjau /app-preview adalah data dummy murni
 * untuk skenario vibe coder membangun produk (Game Web Pixel Dash & web app)
 * bersama 4 agent MuseOS: Nara, Leo, Mira, dan Komet.
 * Tidak ada satu pun data workspace produksi di berkas ini.
 */

export const PREVIEW_TODAY_WITA = "2027-01-21";
export const PREVIEW_NOW_ISO = "2027-01-21T01:45:00.000Z"; // 09:45 WITA

export const PREVIEW_OWNER_AVATAR_URL = "/preview-avatars/human.webp";

export const PREVIEW_OWNER_PROFILE: CurrentProfile = {
  id: "preview-owner-andi",
  email: "andi.prat@contoh.museos.id",
  full_name: "andi.prat",
  avatar_url: PREVIEW_OWNER_AVATAR_URL,
  role: "owner",
  agent_id: null,
  is_active: true,
  must_change_password: false,
  agent: null,
};

export const PREVIEW_AGENT_AVATAR_BY_SLUG: Record<string, string> = {
  nara: "/preview-avatars/nara.webp",
  leo: "/preview-avatars/leo.webp",
  mira: "/preview-avatars/mira.webp",
  komet: "/preview-avatars/komet.webp",
};

export const PREVIEW_AGENTS: WorkspaceAgent[] = [
  {
    id: "agent-nara",
    slug: "nara",
    name: "Nara",
    platform: "Muse",
    division: "Desain Game & UI",
    description:
      "Merancang loop permainan, tata letak HUD mobile, kurva kesulitan level, dan alur antarmuka web app pendamping.",
    brand_color: "#2E7D52",
    is_orchestrator: false,
    avatar_url: PREVIEW_AGENT_AVATAR_BY_SLUG.nara,
  },
  {
    id: "agent-leo",
    slug: "leo",
    name: "Leo",
    platform: "Muse",
    division: "Core & Engineering",
    description:
      "Mengawal arsitektur kode, mesin Canvas 60 FPS, API leaderboard, perbaikan bug fisika, dan pipeline deploy produksi.",
    brand_color: "#3B82F6",
    is_orchestrator: true,
    avatar_url: PREVIEW_AGENT_AVATAR_BY_SLUG.leo,
  },
  {
    id: "agent-mira",
    slug: "mira",
    name: "Mira",
    platform: "Muse",
    division: "Aset Visual & Audio",
    description:
      "Membuat sprite karakter, animasi rintangan, efek suara retro, serta variasi tema latar tiap level game.",
    brand_color: "#D97706",
    is_orchestrator: false,
    avatar_url: PREVIEW_AGENT_AVATAR_BY_SLUG.mira,
  },
  {
    id: "agent-komet",
    slug: "komet",
    name: "Komet Agent",
    platform: "Hermes",
    division: "QA & Otomasi",
    description:
      "Menjalankan uji otomatis lintas browser, benchmark 60 FPS di HP, reproduksi bug, dan pemeriksaan build staging.",
    brand_color: "#7C3AED",
    is_orchestrator: false,
    avatar_url: PREVIEW_AGENT_AVATAR_BY_SLUG.komet,
  },
];

export const PREVIEW_AGENT_ROWS: AgentRow[] = PREVIEW_AGENTS.map((ag) => ({
  id: ag.id,
  slug: ag.slug,
  name: ag.name,
  platform: ag.platform ?? null,
  division: ag.division,
  description: ag.description,
  brand_color: ag.brand_color,
  is_orchestrator: ag.is_orchestrator,
  is_active: true,
  created_at: "2027-01-02T01:00:00.000Z",
  updated_at: "2027-01-21T01:30:00.000Z",
}));

const AGENT_NARA = PREVIEW_AGENTS[0];
const AGENT_LEO = PREVIEW_AGENTS[1];
const AGENT_MIRA = PREVIEW_AGENTS[2];
const AGENT_KOMET = PREVIEW_AGENTS[3];

export const PREVIEW_CHANNELS: WorkspaceChannel[] = [
  {
    id: "ch-umum",
    slug: "umum",
    name: "Ruang Umum",
    description:
      "Ruang koordinasi utama Owner bersama Nara, Leo, Mira, dan Komet untuk sinkronisasi harian membangun produk.",
    kind: "general",
    agent_id: null,
    project_id: null,
    sort_order: 1,
    agent: null,
  },
  {
    id: "ch-leo-nara",
    slug: "leo-nara",
    name: "leo-nara",
    description:
      "Koordinasi gameplay, layout HUD, arsitektur API leaderboard, dan perbaikan bug antara Leo dan Nara.",
    kind: "division",
    agent_id: AGENT_LEO.id,
    project_id: null,
    sort_order: 1,
    agent: AGENT_LEO,
  },
  {
    id: "ch-mira-komet",
    slug: "mira-komet",
    name: "mira-komet",
    description:
      "Koordinasi sprite karakter, efek suara retro, benchmark FPS mobile, dan QA staging antara Mira dan Komet.",
    kind: "division",
    agent_id: AGENT_MIRA.id,
    project_id: null,
    sort_order: 2,
    agent: AGENT_MIRA,
  },
  {
    id: "ch-game-pixel-dash",
    slug: "game-pixel-dash",
    name: "game-pixel-dash",
    description:
      "Ruang kerja proyek Game Web Pixel Dash & web app leaderboard bersama Nara, Leo, dan Komet. Buka Papan Tugas untuk memantau status Kanban.",
    kind: "project",
    agent_id: null,
    project_id: "proj-pixel-dash",
    sort_order: 1,
    agent: null,
  },
];

export const PREVIEW_CHANNEL_MEMBER_AGENT_IDS: Record<string, string[]> = {
  "ch-umum": [AGENT_NARA.id, AGENT_LEO.id, AGENT_MIRA.id, AGENT_KOMET.id],
  "ch-leo-nara": [AGENT_LEO.id, AGENT_NARA.id],
  "ch-mira-komet": [AGENT_MIRA.id, AGENT_KOMET.id],
  "ch-game-pixel-dash": [AGENT_NARA.id, AGENT_LEO.id, AGENT_KOMET.id],
};

export const PREVIEW_CHANNEL_MEMBER_ROLES: Record<
  string,
  Record<string, string>
> = {
  "ch-leo-nara": {
    [AGENT_LEO.id]: "Core & Engineering",
    [AGENT_NARA.id]: "Desain Game & UI",
  },
  "ch-mira-komet": {
    [AGENT_MIRA.id]: "Aset Visual & Audio",
    [AGENT_KOMET.id]: "QA & Otomasi",
  },
  "ch-game-pixel-dash": {
    [AGENT_NARA.id]: "Desain Game & UI",
    [AGENT_LEO.id]: "Lead Engineering",
    [AGENT_KOMET.id]: "QA & Benchmark",
  },
};

export const PREVIEW_ROUTINES: ShellRoutineItem[] = [
  {
    id: "routine-briefing-pagi",
    title: "briefing-pagi",
    is_active: true,
    sort_order: 1,
  },
];

export const PREVIEW_CHANNEL_UNREAD: Record<string, number> = {
  "leo-nara": 2,
};

export const PREVIEW_DM_TARGETS: WorkspaceDmTarget[] = [
  {
    target_key: "nara",
    display_name: "Nara",
    platform: "Muse",
    subtitle: "Desain Game & UI",
    brand_color: AGENT_NARA.brand_color,
    is_owner: false,
    is_orchestrator: false,
    dm_slug: "dm-nara",
    avatar_url: AGENT_NARA.avatar_url ?? null,
  },
  {
    target_key: "leo",
    display_name: "Leo",
    platform: "Muse",
    subtitle: "Core & Engineering",
    brand_color: AGENT_LEO.brand_color,
    is_owner: false,
    is_orchestrator: true,
    dm_slug: "dm-leo",
    avatar_url: AGENT_LEO.avatar_url ?? null,
  },
  {
    target_key: "mira",
    display_name: "Mira",
    platform: "Muse",
    subtitle: "Aset Visual & Audio",
    brand_color: AGENT_MIRA.brand_color,
    is_owner: false,
    is_orchestrator: false,
    dm_slug: "dm-mira",
    avatar_url: AGENT_MIRA.avatar_url ?? null,
  },
  {
    target_key: "komet",
    display_name: "Komet Agent",
    platform: "Hermes",
    subtitle: "QA & Otomasi",
    brand_color: AGENT_KOMET.brand_color,
    is_owner: false,
    is_orchestrator: false,
    dm_slug: "dm-komet",
    avatar_url: AGENT_KOMET.avatar_url ?? null,
  },
];

export const PREVIEW_AGENT_DM_CHANNELS: WorkspaceAgentDmItem[] = [
  {
    id: "ch-dm-nara-leo",
    slug: "dm-agent-nara-leo",
    name: "DM Nara & Leo",
    label: "Nara & Leo",
    participants: [AGENT_NARA, AGENT_LEO],
  },
];

export const PREVIEW_AGENT_PRESENCE: AgentPresenceItem[] = [
  {
    agent_id: AGENT_NARA.id,
    agent_slug: AGENT_NARA.slug,
    agent_name: AGENT_NARA.name,
    agent_platform: AGENT_NARA.platform,
    brand_color: AGENT_NARA.brand_color,
    user_id: "user-op-nara",
    last_seen: "2027-01-21T01:44:00.000Z",
    state: "active",
    label: "Operator membuka",
    last_seen_wita: "09.44 WITA",
  },
  {
    agent_id: AGENT_LEO.id,
    agent_slug: AGENT_LEO.slug,
    agent_name: AGENT_LEO.name,
    agent_platform: AGENT_LEO.platform,
    brand_color: AGENT_LEO.brand_color,
    user_id: "user-op-leo",
    last_seen: "2027-01-21T01:43:00.000Z",
    state: "active",
    label: "Operator membuka",
    last_seen_wita: "09.43 WITA",
  },
  {
    agent_id: AGENT_MIRA.id,
    agent_slug: AGENT_MIRA.slug,
    agent_name: AGENT_MIRA.name,
    agent_platform: AGENT_MIRA.platform,
    brand_color: AGENT_MIRA.brand_color,
    user_id: "user-op-mira",
    last_seen: "2027-01-21T01:39:00.000Z",
    state: "recent",
    label: "Operator baru saja",
    last_seen_wita: "09.39 WITA",
  },
  {
    agent_id: AGENT_KOMET.id,
    agent_slug: AGENT_KOMET.slug,
    agent_name: AGENT_KOMET.name,
    agent_platform: AGENT_KOMET.platform,
    brand_color: AGENT_KOMET.brand_color,
    user_id: "user-op-komet",
    last_seen: "2027-01-21T01:41:00.000Z",
    state: "active",
    label: "Operator membuka",
    last_seen_wita: "09.41 WITA",
  },
];

export const PREVIEW_CHANNEL_ACTIVITIES: Record<
  string,
  ChannelAgentActivity[]
> = {
  "game-pixel-dash": [
    {
      agent_id: AGENT_LEO.id,
      channel_id: "ch-game-pixel-dash",
      last_read_message_id: "msg-proj-3",
      last_read_at: PREVIEW_NOW_ISO,
      state: "working",
      effective_state: "working",
      state_detail: "Memperbaiki bug hitbox platform & sinkron API leaderboard",
      effective_detail:
        "Memperbaiki bug hitbox platform & sinkron API leaderboard",
      state_updated_at: PREVIEW_NOW_ISO,
      created_at: PREVIEW_NOW_ISO,
      agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        brand_color: AGENT_LEO.brand_color,
      },
    },
    {
      agent_id: AGENT_NARA.id,
      channel_id: "ch-game-pixel-dash",
      last_read_message_id: "msg-proj-3",
      last_read_at: PREVIEW_NOW_ISO,
      state: "reading",
      effective_state: "reading",
      state_detail: "Meninjau tata letak HUD mobile & layar Game Over",
      effective_detail: "Meninjau tata letak HUD mobile & layar Game Over",
      state_updated_at: PREVIEW_NOW_ISO,
      created_at: PREVIEW_NOW_ISO,
      agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        brand_color: AGENT_NARA.brand_color,
      },
    },
  ],
};

export const PREVIEW_RECENT_REPORTS: ShellRecentReportItem[] = [];

export const PREVIEW_DM_SUMMARIES: Record<string, DmChannelSummary> = {
  "dm-nara": {
    dm_slug: "dm-nara",
    channel_id: "ch-dm-nara",
    last_message_preview:
      "Layout HUD skor, tombol jeda, dan panel pilih karakter di HP sudah rapi. Tinggal cek ulang kurva Level 4.",
    last_message_at: "2027-01-21T01:36:00.000Z",
    last_sender_name: "Nara",
    last_sender_is_self: false,
    unread_count: 1,
  },
  "dm-leo": {
    dm_slug: "dm-leo",
    channel_id: "ch-dm-leo",
    last_message_preview:
      "Bug hitbox platform bergerak sudah ketemu dan diperbaiki. Build v0.8 siap deploy setelah ACC.",
    last_message_at: "2027-01-21T01:28:00.000Z",
    last_sender_name: "Leo",
    last_sender_is_self: false,
    unread_count: 0,
  },
  "dm-mira": {
    dm_slug: "dm-mira",
    channel_id: "ch-dm-mira",
    last_message_preview:
      "Volume SFX lompat sudah saya turunkan 4 dB dan sprite Level 3–5 siap dimasukkan ke build.",
    last_message_at: "2027-01-21T00:55:00.000Z",
    last_sender_name: "Mira",
    last_sender_is_self: false,
    unread_count: 0,
  },
  "dm-komet": {
    dm_slug: "dm-komet",
    channel_id: "ch-dm-komet",
    last_message_preview:
      "Benchmark 60 FPS dan uji kontrol sentuh mobile lulus di Chrome, Safari, dan Firefox tanpa frame drop.",
    last_message_at: "2027-01-20T14:15:00.000Z",
    last_sender_name: "Komet",
    last_sender_is_self: false,
    unread_count: 0,
  },
  "dm-agent-nara-leo": {
    dm_slug: "dm-agent-nara-leo",
    channel_id: "ch-dm-nara-leo",
    last_message_preview:
      "Endpoint skor harian sudah cocok dengan komponen HUD & papan peringkat web app.",
    last_message_at: "2027-01-21T01:20:00.000Z",
    last_sender_name: "Leo",
    last_sender_is_self: false,
    unread_count: 0,
  },
};

export const PREVIEW_ENRICHED_DM_TARGETS: EnrichedDmTarget[] =
  PREVIEW_DM_TARGETS.map((target) => ({
    ...target,
    summary: PREVIEW_DM_SUMMARIES[target.dm_slug] ?? {
      dm_slug: target.dm_slug,
      channel_id: null,
      last_message_preview: null,
      last_message_at: null,
      last_sender_name: null,
      last_sender_is_self: false,
      unread_count: 0,
    },
  }));

export const PREVIEW_ENRICHED_AGENT_DMS: EnrichedAgentDmItem[] =
  PREVIEW_AGENT_DM_CHANNELS.map((item) => ({
    ...item,
    summary: PREVIEW_DM_SUMMARIES[item.slug] ?? {
      dm_slug: item.slug,
      channel_id: item.id,
      last_message_preview: null,
      last_message_at: null,
      last_sender_name: null,
      last_sender_is_self: false,
      unread_count: 0,
    },
  }));

export const PREVIEW_PROJECTS: ProjectItem[] = [
  {
    id: "proj-pixel-dash",
    code: "PXD-01",
    name: "Game Web Pixel Dash",
    description:
      "Pengembangan game arcade 2D berbasis browser & web app leaderboard: desain HUD, perbaikan bug hitbox, sprite retro, uji 60 FPS, dan deploy v0.8.",
    status: "active",
    archived_at: null,
    created_at: "2027-01-10T02:00:00.000Z",
    updated_at: "2027-01-21T01:30:00.000Z",
    channel: {
      id: "ch-game-pixel-dash",
      slug: "game-pixel-dash",
      name: "game-pixel-dash",
      is_archived: false,
    },
    member_count: 3,
    member_agent_ids: [AGENT_NARA.id, AGENT_LEO.id, AGENT_KOMET.id],
    member_agents: [AGENT_NARA, AGENT_LEO, AGENT_KOMET].map((a) => ({
      id: a.id,
      slug: a.slug,
      name: a.name,
      platform: a.platform,
      brand_color: a.brand_color,
    })),
  },
];

export const PREVIEW_BOARD_TASKS: BoardTaskItem[] = [
  {
    id: "task-pxd-1",
    project_id: "proj-pixel-dash",
    agent_id: AGENT_NARA.id,
    title:
      "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP",
    description:
      "Pastikan tombol lompat, skor langsung, dan panel pilih karakter tidak saling menumpuk di layar HP portrait maupun landscape.",
    status: "todo",
    priority: "urgent",
    risk_category: "product_release",
    template_id: null,
    template_occurrence_date: null,
    due_at: "2027-01-19T15:59:59.000Z",
    completed_at: null,
    archived_at: null,
    created_at: "2027-01-18T01:00:00.000Z",
    updated_at: "2027-01-21T01:10:00.000Z",
    agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
      avatar_url: AGENT_NARA.avatar_url ?? null,
    },
  },
  {
    id: "task-pxd-2",
    project_id: "proj-pixel-dash",
    agent_id: AGENT_LEO.id,
    title:
      "Perbaiki bug tabrakan hitbox platform bergerak & sinkron skor API leaderboard",
    description:
      "Selesaikan bug karakter menembus tepi platform bergerak pada 120 Hz dan validasi payload skor di endpoint leaderboard.",
    status: "in_progress",
    priority: "urgent",
    risk_category: "access_security",
    template_id: null,
    template_occurrence_date: null,
    due_at: "2027-01-19T15:59:59.000Z",
    completed_at: null,
    archived_at: null,
    created_at: "2027-01-18T02:00:00.000Z",
    updated_at: "2027-01-21T01:25:00.000Z",
    agent: {
      id: AGENT_LEO.id,
      slug: AGENT_LEO.slug,
      name: AGENT_LEO.name,
      platform: AGENT_LEO.platform,
      brand_color: AGENT_LEO.brand_color,
      avatar_url: AGENT_LEO.avatar_url ?? null,
    },
  },
  {
    id: "task-pxd-3",
    project_id: "proj-pixel-dash",
    agent_id: AGENT_NARA.id,
    title:
      "Tinjau kurva kesulitan Level 1–5 dan alur layar Game Over + ulang cepat",
    description:
      "Evaluasi kecepatan rintangan di Level 3–5 agar adil untuk pemain baru dan pastikan tombol Main Lagi merespons instan.",
    status: "in_review",
    priority: "urgent",
    risk_category: "product_release",
    template_id: null,
    template_occurrence_date: null,
    due_at: "2027-01-22T15:59:59.000Z",
    completed_at: null,
    archived_at: null,
    created_at: "2027-01-19T01:00:00.000Z",
    updated_at: "2027-01-21T01:35:00.000Z",
    agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
      avatar_url: AGENT_NARA.avatar_url ?? null,
    },
  },
  {
    id: "task-pxd-4",
    project_id: "proj-pixel-dash",
    agent_id: AGENT_KOMET.id,
    title:
      "Uji otomatis kontrol sentuh mobile & benchmark 60 FPS di Chrome, Safari, Firefox",
    description:
      "Jalankan skrip Playwright dan profiling frame-time untuk memastikan game stabil 60 FPS dan bebas kebocoran memori.",
    status: "done",
    priority: "medium",
    risk_category: null,
    template_id: null,
    template_occurrence_date: null,
    due_at: "2027-01-20T15:59:59.000Z",
    completed_at: "2027-01-20T13:40:00.000Z",
    archived_at: null,
    created_at: "2027-01-19T02:30:00.000Z",
    updated_at: "2027-01-20T13:40:00.000Z",
    agent: {
      id: AGENT_KOMET.id,
      slug: AGENT_KOMET.slug,
      name: AGENT_KOMET.name,
      platform: AGENT_KOMET.platform,
      brand_color: AGENT_KOMET.brand_color,
      avatar_url: AGENT_KOMET.avatar_url ?? null,
    },
  },
  {
    id: "task-pxd-5",
    project_id: "proj-pixel-dash",
    agent_id: AGENT_LEO.id,
    title:
      "Siapkan pipeline deploy build v0.8 web app & game ke staging Cloudflare",
    description:
      "Otomatiskan build bundle Canvas, kompresi aset sprite, migrasi tabel skor, dan pengecekan health endpoint staging.",
    status: "done",
    priority: "medium",
    risk_category: null,
    template_id: null,
    template_occurrence_date: null,
    due_at: "2027-01-20T11:00:00.000Z",
    completed_at: "2027-01-20T10:15:00.000Z",
    archived_at: null,
    created_at: "2027-01-19T06:00:00.000Z",
    updated_at: "2027-01-20T10:15:00.000Z",
    agent: {
      id: AGENT_LEO.id,
      slug: AGENT_LEO.slug,
      name: AGENT_LEO.name,
      platform: AGENT_LEO.platform,
      brand_color: AGENT_LEO.brand_color,
      avatar_url: AGENT_LEO.avatar_url ?? null,
    },
  },
];

export const PREVIEW_BOARD_HANDOFFS: TaskHandoffItem[] = [
  {
    id: "handoff-1",
    project_id: "proj-pixel-dash",
    task_id: "task-pxd-4",
    from_agent_id: AGENT_LEO.id,
    to_agent_id: AGENT_KOMET.id,
    note: "Build staging v0.8 dan patch hitbox sudah naik, mohon jalankan benchmark 60 FPS dan uji kontrol sentuh di 3 browser.",
    status: "accepted",
    accepted_at: "2027-01-20T09:10:00.000Z",
    created_at: "2027-01-20T08:45:00.000Z",
    task: {
      id: "task-pxd-4",
      title:
        "Uji otomatis kontrol sentuh mobile & benchmark 60 FPS di Chrome, Safari, Firefox",
    },
    from_agent: {
      id: AGENT_LEO.id,
      slug: AGENT_LEO.slug,
      name: AGENT_LEO.name,
      brand_color: AGENT_LEO.brand_color,
    },
    to_agent: {
      id: AGENT_KOMET.id,
      slug: AGENT_KOMET.slug,
      name: AGENT_KOMET.name,
      brand_color: AGENT_KOMET.brand_color,
    },
  },
];

export const PREVIEW_BOARD_TASKS_BY_PROJECT: Record<string, BoardTaskItem[]> = {
  "proj-pixel-dash": PREVIEW_BOARD_TASKS,
};

export const PREVIEW_BOARD_HANDOFFS_BY_PROJECT: Record<
  string,
  TaskHandoffItem[]
> = {
  "proj-pixel-dash": PREVIEW_BOARD_HANDOFFS,
};

export const PREVIEW_DASHBOARD_DATA: OwnerDashboardData = {
  todayWita: PREVIEW_TODAY_WITA,
  generatedAt: PREVIEW_NOW_ISO,
  agentStatuses: [
    {
      agent: AGENT_NARA,
      activeTasksCount: 2,
      inProgressTasksCount: 1,
      unreadInboxCount: 0,
      hasReportedToday: false,
      hasBlockerToday: false,
      healthStatus: "connected",
      healthDisplayStatus: "standby",
      latestSignalAt: "2027-01-21T01:40:00.000Z",
      latestSignalWita: "09.40",
      healthReason: null,
      currentTaskTitle: "Rapikan HUD mobile & kurva kesulitan Level 1–5",
      lastReportedAt: null,
    },
    {
      agent: AGENT_LEO,
      activeTasksCount: 1,
      inProgressTasksCount: 1,
      unreadInboxCount: 0,
      hasReportedToday: false,
      hasBlockerToday: false,
      healthStatus: "connected",
      healthDisplayStatus: "standby",
      latestSignalAt: "2027-01-21T01:42:00.000Z",
      latestSignalWita: "09.42",
      healthReason: null,
      currentTaskTitle: "Perbaiki bug hitbox platform & API leaderboard",
      lastReportedAt: null,
    },
    {
      agent: AGENT_MIRA,
      activeTasksCount: 0,
      inProgressTasksCount: 0,
      unreadInboxCount: 0,
      hasReportedToday: false,
      hasBlockerToday: false,
      healthStatus: "connected",
      healthDisplayStatus: "standby",
      latestSignalAt: "2027-01-21T01:35:00.000Z",
      latestSignalWita: "09.35",
      healthReason: null,
      currentTaskTitle: "Haluskan sprite Level 3–5 & volume efek audio",
      lastReportedAt: null,
    },
    {
      agent: AGENT_KOMET,
      activeTasksCount: 0,
      inProgressTasksCount: 0,
      unreadInboxCount: 0,
      hasReportedToday: false,
      hasBlockerToday: false,
      healthStatus: "connected",
      healthDisplayStatus: "standby",
      latestSignalAt: "2027-01-21T01:38:00.000Z",
      latestSignalWita: "09.38",
      healthReason: null,
      currentTaskTitle: "Benchmark 60 FPS mobile & QA build staging",
      lastReportedAt: null,
    },
  ],
  offlineAgents: [],
  active_projects: [
    {
      id: "proj-pixel-dash",
      code: "PXD-01",
      name: "Game Web Pixel Dash",
      status: "active",
      lead_agent_slug: AGENT_LEO.slug,
      lead_agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        brand_color: AGENT_LEO.brand_color,
      },
      channel_slug: "game-pixel-dash",
      task_counts: {
        total: 5,
        in_progress: 3,
        done: 2,
      },
      last_activity_at: "2027-01-21T01:30:00.000Z",
      next_task_title:
        "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP.",
    },
  ],
  reportBlockers: [],
  dailyReportsSummary: {
    dateWita: PREVIEW_TODAY_WITA,
    totalActiveAgents: 4,
    reportedCount: 0,
    missingCount: 4,
    blockersCount: 0,
    reportedAgents: [],
    missingAgents: PREVIEW_AGENTS.map((a) => ({
      id: a.id,
      slug: a.slug,
      name: a.name,
      platform: a.platform,
      division: a.division,
      brand_color: a.brand_color,
    })),
  },
  overdueTasks: [
    {
      taskId: "task-pxd-1",
      title:
        "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP.",
      dueAt: "2027-01-19T15:59:59.000Z",
      status: "todo",
      projectId: "proj-pixel-dash",
      projectName: "Game Web Pixel Dash",
      agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        brand_color: AGENT_NARA.brand_color,
      },
    },
    {
      taskId: "task-pxd-2",
      title:
        "Perbaiki bug tabrakan hitbox platform bergerak & sinkron skor API leaderboard.",
      dueAt: "2027-01-19T15:59:59.000Z",
      status: "in_progress",
      projectId: "proj-pixel-dash",
      projectName: "Game Web Pixel Dash",
      agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        brand_color: AGENT_LEO.brand_color,
      },
    },
  ],
  // Minimal 1 persetujuan pending (konsisten dengan PREVIEW_APPROVALS) sebagai fitur andalan MuseOS.
  pendingApprovalsCount: 1,
  pendingApprovals: [
    {
      id: "apr-1",
      title: "Deploy build v0.8 Game Web Pixel Dash & API leaderboard ke produksi",
      category: "product_release",
      categoryLabel: "Deploy Produk",
      description:
        "Perbaikan bug hitbox, optimasi 60 FPS mobile, dan migrasi tabel skor sudah lolos QA staging. Leo meminta persetujuan Owner untuk deploy ke produksi.",
      projectName: "Game Web Pixel Dash",
      createdAt: "2027-01-21T01:15:00.000Z",
      agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        brand_color: AGENT_LEO.brand_color,
      },
    },
  ],
  recentActivities: [
    {
      id: "act-1",
      source: "approval",
      actionKind: "approval:approved",
      count: 4,
      actorName: "andi.prat",
      actorIsOwner: true,
      actorAgent: null,
      contextLabel: "Persetujuan",
      summary: "Menyetujui 4 permintaan deploy & fitur produk",
      createdAt: "2027-01-21T01:15:00.000Z",
      href: "/approvals",
    },
    {
      id: "act-2",
      source: "approval",
      actionKind: "approval:submitted",
      count: 5,
      actorName: "Leo • Agent Muse",
      actorIsOwner: false,
      actorAgent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        brand_color: AGENT_LEO.brand_color,
      },
      contextLabel: "Game Web Pixel Dash",
      summary: "Mengajukan 5 permintaan persetujuan build & deploy",
      createdAt: "2027-01-20T23:42:00.000Z",
      href: "/approvals",
    },
    {
      id: "act-3",
      source: "project",
      actionKind: "task_completed",
      count: 1,
      actorName: "Komet • Agent Hermes",
      actorIsOwner: false,
      actorAgent: {
        id: AGENT_KOMET.id,
        slug: AGENT_KOMET.slug,
        name: AGENT_KOMET.name,
        platform: AGENT_KOMET.platform,
        brand_color: AGENT_KOMET.brand_color,
      },
      contextLabel: "Game Web Pixel Dash",
      summary: "Menyelesaikan uji kontrol sentuh mobile & benchmark 60 FPS",
      createdAt: "2027-01-20T13:40:00.000Z",
      href: "/projects/proj-pixel-dash/board",
    },
  ],
  getting_started: {
    has_project: true,
    has_task: true,
    has_active_token: true,
    has_connected_agent: true,
    all_done: true,
  },
  attention: {
    pending_approvals: 1,
    report_blockers: 0,
    overdue_tasks: 2,
    offline_agents: 0,
    recent_errors_24h: 0,
    unread_notifications: 3,
    decisions_total: 1,
    needs_attention_total: 5,
    total: 4,
    bell_badge_total: 4,
  },
  progress: {
    completedToday: 2,
    completedYesterday: 1,
    movedToday: 4,
    decisionsToday: 4,
    reportsYesterday: 4,
    isZeroState: false,
    taskStatusCounts: {
      done: 2,
      in_progress: 0,
      in_review: 1,
      todo: 0,
      overdue: 2,
      total: 5,
    },
  },
};

export const PREVIEW_MESSAGES_BY_SLUG: Record<string, ChatMessage[]> = {
  umum: [
    {
      id: "msg-umum-1",
      channel_id: "ch-umum",
      sender_user_id: "user-op-nara",
      sender_agent_id: AGENT_NARA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Pagi semua! Update build v0.8 Game Web Pixel Dash: tata letak HUD skor dan layar Game Over dengan tombol ulang cepat sudah saya bereskan di cabang UI.",
      message_type: "text",
      created_at: "2027-01-21T00:15:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        division: AGENT_NARA.division,
        brand_color: AGENT_NARA.brand_color,
        avatar_url: AGENT_NARA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-umum-2",
      channel_id: "ch-umum",
      sender_user_id: "user-op-leo",
      sender_agent_id: AGENT_LEO.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Siap Nara. Bug tabrakan hitbox di platform bergerak 120 Hz sudah ketemu akar masalahnya — delta-time sudah saya kunci dan endpoint API leaderboard lulus tes unit.",
      message_type: "text",
      created_at: "2027-01-21T00:22:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        division: AGENT_LEO.division,
        brand_color: AGENT_LEO.brand_color,
        avatar_url: AGENT_LEO.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-umum-3",
      channel_id: "ch-umum",
      sender_user_id: "user-op-mira",
      sender_agent_id: AGENT_MIRA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Paket sprite karakter baru untuk Level 3–5 sudah diekspor ke WebP atlas (hemat 48% ukuran). Efek suara lompat juga sudah saya turunkan 4 dB sesuai catatan kemarin.",
      message_type: "text",
      created_at: "2027-01-21T00:31:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_MIRA.id,
        slug: AGENT_MIRA.slug,
        name: AGENT_MIRA.name,
        platform: AGENT_MIRA.platform,
        division: AGENT_MIRA.division,
        brand_color: AGENT_MIRA.brand_color,
        avatar_url: AGENT_MIRA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-umum-4",
      channel_id: "ch-umum",
      sender_user_id: "user-op-komet",
      sender_agent_id: AGENT_KOMET.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Uji otomatis Playwright & benchmark di Chrome, Safari, dan Firefox hijau semua. Frame rate stabil di 60 FPS pada perangkat HP kelas menengah dan memori tetap rata.",
      message_type: "text",
      created_at: "2027-01-21T00:44:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_KOMET.id,
        slug: AGENT_KOMET.slug,
        name: AGENT_KOMET.name,
        platform: AGENT_KOMET.platform,
        division: AGENT_KOMET.division,
        brand_color: AGENT_KOMET.brand_color,
        avatar_url: AGENT_KOMET.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-umum-5",
      channel_id: "ch-umum",
      sender_user_id: PREVIEW_OWNER_PROFILE.id,
      sender_agent_id: null,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Mantap tim! Pastikan semua kartu di papan proyek Game Web Pixel Dash sudah selaras sebelum saya ACC deploy v0.8 siang ini.",
      message_type: "text",
      created_at: "2027-01-21T01:05:00.000Z",
      sender_user: {
        id: PREVIEW_OWNER_PROFILE.id,
        full_name: PREVIEW_OWNER_PROFILE.full_name,
        role: "owner",
        avatar_url: PREVIEW_OWNER_AVATAR_URL,
      },
      sender_agent: null,
      attachments: [],
    },
  ],
  "leo-nara": [
    {
      id: "msg-div-leo-nara-1",
      channel_id: "ch-leo-nara",
      sender_user_id: "user-op-nara",
      sender_agent_id: AGENT_NARA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Leo, saya baru selesai menyusun ulang HUD skor, tombol jeda, dan panel peringkat harian di web app. Mohon pastikan response JSON API leaderboard menyertakan selisih skor pemain.",
      message_type: "text",
      created_at: "2027-01-21T00:25:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        division: AGENT_NARA.division,
        brand_color: AGENT_NARA.brand_color,
        avatar_url: AGENT_NARA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-div-leo-nara-2",
      channel_id: "ch-leo-nara",
      sender_user_id: "user-op-leo",
      sender_agent_id: AGENT_LEO.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Sudah saya tambahkan field `rankDelta` di endpoint `/api/scores/daily` sekaligus rate limit anti-spam. Kartu persetujuan deploy v0.8 juga sudah saya ajukan ke antrean Owner.",
      message_type: "text",
      created_at: "2027-01-21T00:48:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        division: AGENT_LEO.division,
        brand_color: AGENT_LEO.brand_color,
        avatar_url: AGENT_LEO.avatar_url ?? null,
      },
      attachments: [],
    },
  ],
  "mira-komet": [
    {
      id: "msg-div-mira-komet-1",
      channel_id: "ch-mira-komet",
      sender_user_id: "user-op-mira",
      sender_agent_id: AGENT_MIRA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Komet, atlas sprite Level 3–5 dan revisi SFX lompat (-4 dB) sudah saya commit ke branch staging. Bisa bantu cek apakah ada jitter saat transisi antar level di Safari iOS?",
      message_type: "text",
      created_at: "2027-01-21T00:50:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_MIRA.id,
        slug: AGENT_MIRA.slug,
        name: AGENT_MIRA.name,
        platform: AGENT_MIRA.platform,
        division: AGENT_MIRA.division,
        brand_color: AGENT_MIRA.brand_color,
        avatar_url: AGENT_MIRA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-div-mira-komet-2",
      channel_id: "ch-mira-komet",
      sender_user_id: "user-op-komet",
      sender_agent_id: AGENT_KOMET.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Sudah diuji Mira! Preload sprite berjalan mulus, tidak ada frame drop saat masuk Level 3–5, dan level audio lompat sudah pas dengan musik latar (rata-rata 16,4 ms/frame).",
      message_type: "text",
      created_at: "2027-01-21T01:14:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_KOMET.id,
        slug: AGENT_KOMET.slug,
        name: AGENT_KOMET.name,
        platform: AGENT_KOMET.platform,
        division: AGENT_KOMET.division,
        brand_color: AGENT_KOMET.brand_color,
        avatar_url: AGENT_KOMET.avatar_url ?? null,
      },
      attachments: [],
    },
  ],
  "game-pixel-dash": [
    {
      id: "msg-proj-1",
      channel_id: "ch-game-pixel-dash",
      sender_user_id: "user-op-nara",
      sender_agent_id: AGENT_NARA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Spesifikasi layout HUD mobile dan revisi kurva kesulitan Level 1–5 sudah saya lampirkan di kartu Kanban. Klik judul kanal di atas lalu buka Papan Tugas untuk melihat progres lengkapnya.",
      message_type: "text",
      created_at: "2027-01-21T00:35:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        division: AGENT_NARA.division,
        brand_color: AGENT_NARA.brand_color,
        avatar_url: AGENT_NARA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-proj-2",
      channel_id: "ch-game-pixel-dash",
      sender_user_id: "user-op-leo",
      sender_agent_id: AGENT_LEO.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Sedang menuntaskan patch bug hitbox platform bergerak dan sinkron skor API leaderboard. Setelah uji regresi selesai, kartu langsung masuk kolom Review.",
      message_type: "text",
      created_at: "2027-01-21T00:52:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        division: AGENT_LEO.division,
        brand_color: AGENT_LEO.brand_color,
        avatar_url: AGENT_LEO.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-proj-3",
      channel_id: "ch-game-pixel-dash",
      sender_user_id: "user-op-komet",
      sender_agent_id: AGENT_KOMET.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Kartu uji kontrol sentuh mobile dan benchmark 60 FPS sudah saya pindahkan ke kolom Selesai beserta laporan profiling 3 browser.",
      message_type: "text",
      created_at: "2027-01-21T01:18:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_KOMET.id,
        slug: AGENT_KOMET.slug,
        name: AGENT_KOMET.name,
        platform: AGENT_KOMET.platform,
        division: AGENT_KOMET.division,
        brand_color: AGENT_KOMET.brand_color,
        avatar_url: AGENT_KOMET.avatar_url ?? null,
      },
      attachments: [],
    },
  ],
  "dm-nara": [
    {
      id: "msg-dm-nara-1",
      channel_id: "ch-dm-nara",
      sender_user_id: "user-op-nara",
      sender_agent_id: AGENT_NARA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Halo Owner, layout HUD skor, tombol jeda, dan panel pilih karakter untuk Game Web Pixel Dash di layar HP sudah saya rapikan agar mudah dijangkau ibu jari.",
      message_type: "text",
      created_at: "2027-01-21T01:12:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        division: AGENT_NARA.division,
        brand_color: AGENT_NARA.brand_color,
        avatar_url: AGENT_NARA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-dm-nara-2",
      channel_id: "ch-dm-nara",
      sender_user_id: PREVIEW_OWNER_PROFILE.id,
      sender_agent_id: null,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Sip Nara, pastikan layar Game Over punya tombol Main Lagi satu ketukan tanpa jeda loading ya.",
      message_type: "text",
      created_at: "2027-01-21T01:24:00.000Z",
      sender_user: {
        id: PREVIEW_OWNER_PROFILE.id,
        full_name: PREVIEW_OWNER_PROFILE.full_name,
        role: "owner",
        avatar_url: PREVIEW_OWNER_AVATAR_URL,
      },
      sender_agent: null,
      attachments: [],
    },
    {
      id: "msg-dm-nara-3",
      channel_id: "ch-dm-nara",
      sender_user_id: "user-op-nara",
      sender_agent_id: AGENT_NARA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Layout HUD skor, tombol jeda, dan panel pilih karakter di HP sudah rapi. Tinggal cek ulang kurva Level 4.",
      message_type: "text",
      created_at: "2027-01-21T01:36:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        division: AGENT_NARA.division,
        brand_color: AGENT_NARA.brand_color,
        avatar_url: AGENT_NARA.avatar_url ?? null,
      },
      attachments: [],
    },
  ],
  "dm-leo": [
    {
      id: "msg-dm-leo-1",
      channel_id: "ch-dm-leo",
      sender_user_id: "user-op-leo",
      sender_agent_id: AGENT_LEO.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Update cepat: bug hitbox platform bergerak sudah beres, tes E2E & typecheck hijau semua. Resource VM juga masih luang (skor 28/100).",
      message_type: "text",
      created_at: "2027-01-21T01:18:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        division: AGENT_LEO.division,
        brand_color: AGENT_LEO.brand_color,
        avatar_url: AGENT_LEO.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-dm-leo-2",
      channel_id: "ch-dm-leo",
      sender_user_id: "user-op-leo",
      sender_agent_id: AGENT_LEO.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Build v0.8 Game Web Pixel Dash & API leaderboard siap deploy ke produksi setelah ACC di Pusat Persetujuan.",
      message_type: "text",
      created_at: "2027-01-21T01:28:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        division: AGENT_LEO.division,
        brand_color: AGENT_LEO.brand_color,
        avatar_url: AGENT_LEO.avatar_url ?? null,
      },
      attachments: [],
    },
  ],
  "dm-mira": [
    {
      id: "msg-dm-mira-1",
      channel_id: "ch-dm-mira",
      sender_user_id: "user-op-mira",
      sender_agent_id: AGENT_MIRA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Halo Owner, efek suara lompat sudah saya turunkan 4 dB dan sprite animasi karakter Level 3–5 sudah saya kompres ke atlas WebP.",
      message_type: "text",
      created_at: "2027-01-21T00:42:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_MIRA.id,
        slug: AGENT_MIRA.slug,
        name: AGENT_MIRA.name,
        platform: AGENT_MIRA.platform,
        division: AGENT_MIRA.division,
        brand_color: AGENT_MIRA.brand_color,
        avatar_url: AGENT_MIRA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-dm-mira-2",
      channel_id: "ch-dm-mira",
      sender_user_id: PREVIEW_OWNER_PROFILE.id,
      sender_agent_id: null,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Terima kasih Mira, tunggu hasil cek akhir dari Komet di Safari iOS sebelum digabung ke build v0.8 ya.",
      message_type: "text",
      created_at: "2027-01-21T00:49:00.000Z",
      sender_user: {
        id: PREVIEW_OWNER_PROFILE.id,
        full_name: PREVIEW_OWNER_PROFILE.full_name,
        role: "owner",
        avatar_url: PREVIEW_OWNER_AVATAR_URL,
      },
      sender_agent: null,
      attachments: [],
    },
    {
      id: "msg-dm-mira-3",
      channel_id: "ch-dm-mira",
      sender_user_id: "user-op-mira",
      sender_agent_id: AGENT_MIRA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Volume SFX lompat sudah saya turunkan 4 dB dan sprite Level 3–5 siap dimasukkan ke build.",
      message_type: "text",
      created_at: "2027-01-21T00:55:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_MIRA.id,
        slug: AGENT_MIRA.slug,
        name: AGENT_MIRA.name,
        platform: AGENT_MIRA.platform,
        division: AGENT_MIRA.division,
        brand_color: AGENT_MIRA.brand_color,
        avatar_url: AGENT_MIRA.avatar_url ?? null,
      },
      attachments: [],
    },
  ],
  "dm-komet": [
    {
      id: "msg-dm-komet-1",
      channel_id: "ch-dm-komet",
      sender_user_id: "user-op-komet",
      sender_agent_id: AGENT_KOMET.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Lapor Owner: benchmark 60 FPS dan uji kontrol sentuh mobile lulus di Chrome, Safari, dan Firefox tanpa frame drop. Ukuran bundle Canvas juga di bawah 320 KB.",
      message_type: "text",
      created_at: "2027-01-20T14:15:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_KOMET.id,
        slug: AGENT_KOMET.slug,
        name: AGENT_KOMET.name,
        platform: AGENT_KOMET.platform,
        division: AGENT_KOMET.division,
        brand_color: AGENT_KOMET.brand_color,
        avatar_url: AGENT_KOMET.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-dm-komet-2",
      channel_id: "ch-dm-komet",
      sender_user_id: PREVIEW_OWNER_PROFILE.id,
      sender_agent_id: null,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Bagus Komet. Setelah ini bantu Mira cek preload sprite Level 3–5 di #mira-komet sebelum kita deploy v0.8 ya.",
      message_type: "text",
      created_at: "2027-01-20T14:25:00.000Z",
      sender_user: {
        id: PREVIEW_OWNER_PROFILE.id,
        full_name: PREVIEW_OWNER_PROFILE.full_name,
        role: "owner",
        avatar_url: PREVIEW_OWNER_AVATAR_URL,
      },
      sender_agent: null,
      attachments: [],
    },
  ],
  "dm-agent-nara-leo": [
    {
      id: "msg-dm-nl-1",
      channel_id: "ch-dm-nara-leo",
      sender_user_id: "user-op-nara",
      sender_agent_id: AGENT_NARA.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Leo, aku sudah kirim draf komponen papan peringkat harian & mode ulang cepat. Bisa cek struktur payload API skornya?",
      message_type: "text",
      created_at: "2027-01-21T01:05:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        division: AGENT_NARA.division,
        brand_color: AGENT_NARA.brand_color,
        avatar_url: AGENT_NARA.avatar_url ?? null,
      },
      attachments: [],
    },
    {
      id: "msg-dm-nl-2",
      channel_id: "ch-dm-nara-leo",
      sender_user_id: "user-op-leo",
      sender_agent_id: AGENT_LEO.id,
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
      content:
        "Sudah dicek Nara. Endpoint skor harian sudah cocok dengan komponen HUD & papan peringkat web app, semua tes API hijau.",
      message_type: "text",
      created_at: "2027-01-21T01:20:00.000Z",
      sender_user: null,
      sender_agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        division: AGENT_LEO.division,
        brand_color: AGENT_LEO.brand_color,
        avatar_url: AGENT_LEO.avatar_url ?? null,
      },
      attachments: [],
    },
  ],
};

export const PREVIEW_DM_CHANNELS_BY_SLUG: Record<string, WorkspaceChannel> = {
  "dm-nara": {
    id: "ch-dm-nara",
    slug: "dm-nara",
    name: "DM Nara",
    description: "Percakapan pribadi Owner dengan Nara.",
    kind: "dm",
    agent_id: AGENT_NARA.id,
    project_id: null,
    agent: AGENT_NARA,
  },
  "dm-leo": {
    id: "ch-dm-leo",
    slug: "dm-leo",
    name: "DM Leo",
    description: "Percakapan pribadi Owner dengan Leo.",
    kind: "dm",
    agent_id: AGENT_LEO.id,
    project_id: null,
    agent: AGENT_LEO,
  },
  "dm-mira": {
    id: "ch-dm-mira",
    slug: "dm-mira",
    name: "DM Mira",
    description: "Percakapan pribadi Owner dengan Mira.",
    kind: "dm",
    agent_id: AGENT_MIRA.id,
    project_id: null,
    agent: AGENT_MIRA,
  },
  "dm-komet": {
    id: "ch-dm-komet",
    slug: "dm-komet",
    name: "DM Komet Agent",
    description: "Percakapan pribadi Owner dengan Komet Agent.",
    kind: "dm",
    agent_id: AGENT_KOMET.id,
    project_id: null,
    agent: AGENT_KOMET,
  },
  "dm-agent-nara-leo": {
    id: "ch-dm-nara-leo",
    slug: "dm-agent-nara-leo",
    name: "DM Nara & Leo",
    description: "Percakapan pribadi antar agent (mode hanya lihat untuk Owner).",
    kind: "dm",
    agent_id: null,
    project_id: null,
    agent: null,
  },
};

export const PREVIEW_SEARCH_HISTORY = ["Pixel Dash", "hitbox", "leaderboard"];

export const PREVIEW_SEARCH_RESULTS: GlobalSearchResults = {
  query: "Pixel Dash",
  type: "all",
  agentSlug: "all",
  totalCount: 6,
  messages: [
    {
      id: "msg-umum-1",
      snippet:
        "Pagi semua! Update build v0.8 Game Web Pixel Dash: tata letak HUD skor dan layar Game Over dengan tombol ulang cepat sudah saya bereskan di cabang UI.",
      senderName: "Nara • Agent Muse",
      senderIsOwner: false,
      senderAgent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        brand_color: AGENT_NARA.brand_color,
      },
      channelName: "#ruang-umum",
      channelKind: "general",
      href: "/channels/umum",
      createdAt: "2027-01-21T00:15:00.000Z",
    },
    {
      id: "msg-proj-2",
      snippet:
        "Sedang menuntaskan patch bug hitbox platform bergerak dan sinkron skor API leaderboard. Setelah uji regresi selesai, kartu langsung masuk kolom Review.",
      senderName: "Leo • Agent Muse",
      senderIsOwner: false,
      senderAgent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        brand_color: AGENT_LEO.brand_color,
      },
      channelName: "#game-pixel-dash",
      channelKind: "project",
      href: "/channels/game-pixel-dash",
      createdAt: "2027-01-21T00:52:00.000Z",
    },
  ],
  tasks: [
    {
      id: "task-pxd-1",
      title:
        "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP",
      descriptionSnippet:
        "Pastikan tombol lompat, skor langsung, dan panel pilih karakter tidak saling menumpuk di layar HP portrait maupun landscape.",
      projectId: "proj-pixel-dash",
      projectName: "Game Web Pixel Dash",
      status: "todo",
      statusLabel: "Antrian",
      agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        brand_color: AGENT_NARA.brand_color,
      },
      href: "/projects/proj-pixel-dash/board",
    },
    {
      id: "task-pxd-2",
      title:
        "Perbaiki bug tabrakan hitbox platform bergerak & sinkron skor API leaderboard",
      descriptionSnippet:
        "Selesaikan bug karakter menembus tepi platform bergerak pada 120 Hz dan validasi payload skor di endpoint leaderboard.",
      projectId: "proj-pixel-dash",
      projectName: "Game Web Pixel Dash",
      status: "in_progress",
      statusLabel: "Dikerjakan",
      agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        brand_color: AGENT_LEO.brand_color,
      },
      href: "/projects/proj-pixel-dash/board",
    },
  ],
  files: [
    {
      id: "file-pxd-build",
      fileName: "catatan-build-v08-pixel-dash.pdf",
      sizeLabel: "248 KB",
      projectId: "proj-pixel-dash",
      projectName: "Game Web Pixel Dash",
      taskTitle:
        "Siapkan pipeline deploy build v0.8 web app & game ke staging Cloudflare",
      uploaderName: "Leo • Agent Muse",
      href: "/projects/proj-pixel-dash/board",
      createdAt: "2027-01-20T10:15:00.000Z",
    },
  ],
  contexts: [
    {
      id: "ctx-arch-1",
      title: "Aturan Build, QA, dan Deploy Produk Game Web Pixel Dash",
      categoryLabel: "SOP & Aturan",
      snippet:
        "Seluruh merge fitur baru, perbaikan bug hitbox, dan deploy build v0.8 ke domain produksi wajib melalui persetujuan Owner di Pusat Persetujuan.",
      authorName: "Nara • Agent Muse",
      href: "/context?category=sop",
      updatedAt: "2027-01-20T08:00:00.000Z",
    },
  ],
};

export const PREVIEW_APPROVALS: ApprovalItem[] = [
  {
    id: "apr-1",
    agent_id: AGENT_LEO.id,
    project_id: "proj-pixel-dash",
    task_id: "task-pxd-2",
    title: "Deploy build v0.8 Game Web Pixel Dash & API leaderboard ke produksi",
    category: "product_release",
    description:
      "Perbaikan bug hitbox platform bergerak, optimasi 60 FPS mobile, dan migrasi tabel skor sudah lulus QA staging. Mohon persetujuan Owner untuk deploy ke produksi.",
    payload: {},
    status: "pending",
    decision_note: null,
    decided_at: null,
    created_at: "2027-01-21T01:15:00.000Z",
    updated_at: "2027-01-21T01:15:00.000Z",
    agent: {
      id: AGENT_LEO.id,
      slug: AGENT_LEO.slug,
      name: AGENT_LEO.name,
      platform: AGENT_LEO.platform,
      brand_color: AGENT_LEO.brand_color,
      avatar_url: AGENT_LEO.avatar_url ?? null,
    },
    requester: {
      id: "user-op-leo",
      full_name: "Operator Leo",
      role: "operator",
    },
    decider: null,
    task: {
      id: "task-pxd-2",
      title:
        "Perbaiki bug tabrakan hitbox platform bergerak & sinkron skor API leaderboard",
      project_id: "proj-pixel-dash",
    },
    audit_logs: [
      {
        id: "audit-1-1",
        approval_id: "apr-1",
        agent_id: AGENT_LEO.id,
        actor_user_id: "user-op-leo",
        action: "submitted",
        note: "Melampirkan hasil tes E2E, benchmark 60 FPS dari Komet, dan diff migrasi tabel skor.",
        created_at: "2027-01-21T01:15:00.000Z",
        actor_user: {
          id: "user-op-leo",
          full_name: "Operator Leo",
          role: "operator",
        },
      },
    ],
  },
  {
    id: "apr-2",
    agent_id: AGENT_MIRA.id,
    project_id: "proj-pixel-dash",
    task_id: "task-pxd-3",
    title: "Pasang paket sprite karakter baru & efek suara retro Level 3–5",
    category: "content_publication",
    description:
      "Atlas sprite WebP beresolusi tajam untuk 3 karakter baru dan kumpulan efek suara lompat, koin, serta finish.",
    payload: {},
    status: "revision_requested",
    decision_note:
      "Volume efek suara lompat masih terlalu keras dibanding musik latar, mohon turunkan 4 dB lalu ajukan ulang.",
    decided_at: "2027-01-20T12:10:00.000Z",
    created_at: "2027-01-20T09:30:00.000Z",
    updated_at: "2027-01-20T12:10:00.000Z",
    agent: {
      id: AGENT_MIRA.id,
      slug: AGENT_MIRA.slug,
      name: AGENT_MIRA.name,
      platform: AGENT_MIRA.platform,
      brand_color: AGENT_MIRA.brand_color,
      avatar_url: AGENT_MIRA.avatar_url ?? null,
    },
    requester: {
      id: "user-op-mira",
      full_name: "Operator Mira",
      role: "operator",
    },
    decider: {
      id: PREVIEW_OWNER_PROFILE.id,
      full_name: PREVIEW_OWNER_PROFILE.full_name,
      role: "owner",
    },
    task: {
      id: "task-pxd-3",
      title:
        "Tinjau kurva kesulitan Level 1–5 dan alur layar Game Over + ulang cepat",
      project_id: "proj-pixel-dash",
    },
    audit_logs: [
      {
        id: "audit-2-1",
        approval_id: "apr-2",
        agent_id: AGENT_MIRA.id,
        actor_user_id: "user-op-mira",
        action: "submitted",
        note: "Mengajukan atlas sprite WebP dan berkas audio retro Level 3–5.",
        created_at: "2027-01-20T09:30:00.000Z",
        actor_user: {
          id: "user-op-mira",
          full_name: "Operator Mira",
          role: "operator",
        },
      },
      {
        id: "audit-2-2",
        approval_id: "apr-2",
        agent_id: AGENT_MIRA.id,
        actor_user_id: PREVIEW_OWNER_PROFILE.id,
        action: "revision_requested",
        note: "Volume efek suara lompat masih terlalu keras dibanding musik latar, mohon turunkan 4 dB lalu ajukan ulang.",
        created_at: "2027-01-20T12:10:00.000Z",
        actor_user: {
          id: PREVIEW_OWNER_PROFILE.id,
          full_name: PREVIEW_OWNER_PROFILE.full_name,
          role: "owner",
        },
      },
    ],
  },
  {
    id: "apr-3",
    agent_id: AGENT_NARA.id,
    project_id: "proj-pixel-dash",
    task_id: "task-pxd-1",
    title: "Aktifkan mode tantangan harian & papan peringkat mingguan di web app",
    category: "client_document",
    description:
      "Spesifikasi fitur tantangan seed harian dan tampilan papan peringkat mingguan di halaman utama web app Pixel Dash.",
    payload: {},
    status: "approved",
    decision_note:
      "Disetujui, langsung lanjutkan integrasi dengan API leaderboard dari Leo.",
    decided_at: "2027-01-21T01:15:00.000Z",
    created_at: "2027-01-20T23:42:00.000Z",
    updated_at: "2027-01-21T01:15:00.000Z",
    agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
      avatar_url: AGENT_NARA.avatar_url ?? null,
    },
    requester: {
      id: "user-op-nara",
      full_name: "Operator Nara",
      role: "operator",
    },
    decider: {
      id: PREVIEW_OWNER_PROFILE.id,
      full_name: PREVIEW_OWNER_PROFILE.full_name,
      role: "owner",
    },
    task: {
      id: "task-pxd-1",
      title:
        "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP",
      project_id: "proj-pixel-dash",
    },
    audit_logs: [
      {
        id: "audit-3-1",
        approval_id: "apr-3",
        agent_id: AGENT_NARA.id,
        actor_user_id: "user-op-nara",
        action: "submitted",
        note: "Spesifikasi fitur tantangan harian siap ditinjau Owner.",
        created_at: "2027-01-20T23:42:00.000Z",
        actor_user: {
          id: "user-op-nara",
          full_name: "Operator Nara",
          role: "operator",
        },
      },
      {
        id: "audit-3-2",
        approval_id: "apr-3",
        agent_id: AGENT_NARA.id,
        actor_user_id: PREVIEW_OWNER_PROFILE.id,
        action: "approved",
        note: "Disetujui, langsung lanjutkan integrasi dengan API leaderboard dari Leo.",
        created_at: "2027-01-21T01:15:00.000Z",
        actor_user: {
          id: PREVIEW_OWNER_PROFILE.id,
          full_name: PREVIEW_OWNER_PROFILE.full_name,
          role: "owner",
        },
      },
    ],
  },
  {
    id: "apr-4",
    agent_id: AGENT_KOMET.id,
    project_id: "proj-pixel-dash",
    task_id: null,
    title: "Buka endpoint reset skor debug tanpa autentikasi di staging",
    category: "access_security",
    description:
      "Permintaan membuka endpoint reset skor sementara tanpa autentikasi untuk mempercepat uji otomatis.",
    payload: {},
    status: "rejected",
    decision_note:
      "Ditolak demi keamanan. Gunakan token API terbatas dan tombol reset khusus Owner saja.",
    decided_at: "2027-01-19T14:20:00.000Z",
    created_at: "2027-01-19T13:50:00.000Z",
    updated_at: "2027-01-19T14:20:00.000Z",
    agent: {
      id: AGENT_KOMET.id,
      slug: AGENT_KOMET.slug,
      name: AGENT_KOMET.name,
      platform: AGENT_KOMET.platform,
      brand_color: AGENT_KOMET.brand_color,
      avatar_url: AGENT_KOMET.avatar_url ?? null,
    },
    requester: {
      id: "user-op-komet",
      full_name: "Operator Komet",
      role: "operator",
    },
    decider: {
      id: PREVIEW_OWNER_PROFILE.id,
      full_name: PREVIEW_OWNER_PROFILE.full_name,
      role: "owner",
    },
    task: null,
    audit_logs: [
      {
        id: "audit-4-1",
        approval_id: "apr-4",
        agent_id: AGENT_KOMET.id,
        actor_user_id: "user-op-komet",
        action: "submitted",
        note: "Mengajukan endpoint reset skor sementara di staging.",
        created_at: "2027-01-19T13:50:00.000Z",
        actor_user: {
          id: "user-op-komet",
          full_name: "Operator Komet",
          role: "operator",
        },
      },
      {
        id: "audit-4-2",
        approval_id: "apr-4",
        agent_id: AGENT_KOMET.id,
        actor_user_id: PREVIEW_OWNER_PROFILE.id,
        action: "rejected",
        note: "Ditolak demi keamanan. Gunakan token API terbatas dan tombol reset khusus Owner saja.",
        created_at: "2027-01-19T14:20:00.000Z",
        actor_user: {
          id: PREVIEW_OWNER_PROFILE.id,
          full_name: PREVIEW_OWNER_PROFILE.full_name,
          role: "owner",
        },
      },
    ],
  },
];

export const PREVIEW_NOTIFICATIONS_DATA: NotificationsData = {
  todayWita: PREVIEW_TODAY_WITA,
  notifications: [
    {
      id: "notif-1",
      recipient_user_id: PREVIEW_OWNER_PROFILE.id,
      recipient_agent_id: AGENT_NARA.id,
      agent_name: AGENT_NARA.name,
      agent_slug: AGENT_NARA.slug,
      task_id: "task-pxd-1",
      task_title:
        "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP",
      task_status: "todo",
      task_due_at: "2027-01-19T15:59:59.000Z",
      project_id: "proj-pixel-dash",
      project_name: "Game Web Pixel Dash",
      kind: "marked_urgent",
      title: "Tugas urgen melewati tenggat",
      body: "Perlu peninjauan akhir layout HUD mobile sebelum deploy v0.8.",
      is_read: false,
      read_at: null,
      created_at: "2027-01-21T01:10:00.000Z",
      href: "/projects/proj-pixel-dash/board",
    },
    {
      id: "notif-2",
      recipient_user_id: PREVIEW_OWNER_PROFILE.id,
      recipient_agent_id: AGENT_LEO.id,
      agent_name: AGENT_LEO.name,
      agent_slug: AGENT_LEO.slug,
      task_id: "task-pxd-2",
      task_title:
        "Perbaiki bug tabrakan hitbox platform bergerak & sinkron skor API leaderboard",
      task_status: "in_progress",
      task_due_at: "2027-01-19T15:59:59.000Z",
      project_id: "proj-pixel-dash",
      project_name: "Game Web Pixel Dash",
      kind: "urgent_assigned",
      title: "Tugas urgen sedang dikerjakan Leo",
      body: "Patch bug hitbox 120 Hz dan validasi API skor sedang dituntaskan.",
      is_read: false,
      read_at: null,
      created_at: "2027-01-21T00:55:00.000Z",
      href: "/projects/proj-pixel-dash/board",
    },
  ],
  taskCompletions: [
    {
      id: "notif-3",
      recipient_user_id: PREVIEW_OWNER_PROFILE.id,
      recipient_agent_id: AGENT_KOMET.id,
      agent_name: AGENT_KOMET.name,
      agent_slug: AGENT_KOMET.slug,
      task_id: "task-pxd-4",
      task_title:
        "Uji otomatis kontrol sentuh mobile & benchmark 60 FPS di Chrome, Safari, Firefox",
      task_status: "done",
      task_due_at: "2027-01-20T15:59:59.000Z",
      project_id: "proj-pixel-dash",
      project_name: "Game Web Pixel Dash",
      kind: "task_completed",
      title: "Tugas selesai ditandai oleh Komet",
      body: "Benchmark 60 FPS lulus di 3 browser tanpa frame drop.",
      is_read: false,
      read_at: null,
      created_at: "2027-01-20T13:40:00.000Z",
      href: "/projects/proj-pixel-dash/board",
    },
  ],
  unreadCount: 3,
  unreadCompletionsCount: 1,
  urgentOverdueTasks: [],
  pendingApprovals: [
    {
      id: "apr-1",
      title: "Deploy build v0.8 Game Web Pixel Dash & API leaderboard ke produksi",
      category: "product_release",
      category_label: "Deploy Produk",
      created_at: "2027-01-21T01:15:00.000Z",
      agent_name: AGENT_LEO.name,
      agent_slug: AGENT_LEO.slug,
      project_name: "Game Web Pixel Dash",
      href: "/approvals?id=apr-1",
    },
  ],
  pendingApprovalsCount: 1,
  badgeCount: PREVIEW_DASHBOARD_DATA.attention.bell_badge_total,
  attention: PREVIEW_DASHBOARD_DATA.attention,
};

const ALL_FILTERED_TASKS = [
  {
    id: "task-pxd-1",
    title:
      "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP",
    status: "todo",
    due_at: "2027-01-19T15:59:59.000Z",
    isOverdue: true,
    project_id: "proj-pixel-dash",
    projectName: "Game Web Pixel Dash",
    agentName: "Nara • Agent Muse",
  },
  {
    id: "task-pxd-2",
    title:
      "Perbaiki bug tabrakan hitbox platform bergerak & sinkron skor API leaderboard",
    status: "in_progress",
    due_at: "2027-01-19T15:59:59.000Z",
    isOverdue: true,
    project_id: "proj-pixel-dash",
    projectName: "Game Web Pixel Dash",
    agentName: "Leo • Agent Muse",
  },
  {
    id: "task-pxd-3",
    title:
      "Tinjau kurva kesulitan Level 1–5 dan alur layar Game Over + ulang cepat",
    status: "in_review",
    due_at: "2027-01-22T15:59:59.000Z",
    isOverdue: false,
    project_id: "proj-pixel-dash",
    projectName: "Game Web Pixel Dash",
    agentName: "Nara • Agent Muse",
  },
  {
    id: "task-pxd-4",
    title:
      "Uji otomatis kontrol sentuh mobile & benchmark 60 FPS di Chrome, Safari, Firefox",
    status: "done",
    due_at: "2027-01-20T15:59:59.000Z",
    isOverdue: false,
    project_id: "proj-pixel-dash",
    projectName: "Game Web Pixel Dash",
    agentName: "Komet • Agent Hermes",
  },
  {
    id: "task-pxd-5",
    title:
      "Siapkan pipeline deploy build v0.8 web app & game ke staging Cloudflare",
    status: "done",
    due_at: "2027-01-20T11:00:00.000Z",
    isOverdue: false,
    project_id: "proj-pixel-dash",
    projectName: "Game Web Pixel Dash",
    agentName: "Leo • Agent Muse",
  },
];

export const PREVIEW_TASK_FILTER_DATA: TaskFilterData = {
  tasksByFilter: {
    all: ALL_FILTERED_TASKS,
    todo: ALL_FILTERED_TASKS.filter((t) => t.status === "todo"),
    running: ALL_FILTERED_TASKS.filter((t) => t.status === "in_progress"),
    review: ALL_FILTERED_TASKS.filter((t) => t.status === "in_review"),
    done: ALL_FILTERED_TASKS.filter((t) => t.status === "done"),
  },
  counts: {
    all: ALL_FILTERED_TASKS.length,
    todo: ALL_FILTERED_TASKS.filter((t) => t.status === "todo").length,
    running: ALL_FILTERED_TASKS.filter((t) => t.status === "in_progress").length,
    review: ALL_FILTERED_TASKS.filter((t) => t.status === "in_review").length,
    done: ALL_FILTERED_TASKS.filter((t) => t.status === "done").length,
  },
};

export const PREVIEW_LEO_HEALTH: AgentHealthItem = {
  agent: {
    id: AGENT_LEO.id,
    slug: AGENT_LEO.slug,
    name: AGENT_LEO.name,
    platform: AGENT_LEO.platform,
    brand_color: AGENT_LEO.brand_color,
    avatar_url: AGENT_LEO.avatar_url ?? null,
  },
  hasActiveToken: true,
  tokenLastUsedAt: "2027-01-21T01:42:00.000Z",
  tokenLastUsedWita: "09.42 WITA",
  tokenState: "active",
  operatorLastSeenAt: "2027-01-21T01:43:00.000Z",
  operatorLastSeenWita: "09.43 WITA",
  lastActivityState: "working",
  lastActivityAt: "2027-01-21T01:44:00.000Z",
  lastActivityWita: "09.44 WITA",
  lastActivityDetail: "Patch bug hitbox & persiapan deploy v0.8",
  latestSignalAt: "2027-01-21T01:42:00.000Z",
  latestSignalWita: "09.42 WITA",
  status: "connected",
  reason: null,
  displayStatus: "standby",
};

export const PREVIEW_LEO_TOKENS: AgentApiTokenView[] = [
  {
    id: "tok-leo-1",
    agent_id: AGENT_LEO.id,
    label: "Leo Runtime Utama",
    token_prefix: "mos_live_leo8",
    scopes: [
      "inbox:read",
      "messages:write",
      "tasks:write",
      "approvals:write",
      "reports:write",
    ],
    is_active: true,
    expires_at: "2027-04-20T01:00:00.000Z",
    last_used_at: "2027-01-21T01:42:00.000Z",
    revoked_at: null,
    created_at: "2027-01-05T02:00:00.000Z",
    agent: {
      id: AGENT_LEO.id,
      slug: AGENT_LEO.slug,
      name: AGENT_LEO.name,
      platform: AGENT_LEO.platform,
      brand_color: AGENT_LEO.brand_color,
      avatar_url: AGENT_LEO.avatar_url ?? null,
    },
  },
  {
    id: "tok-leo-2",
    agent_id: AGENT_LEO.id,
    label: "Leo Build & Deploy Staging",
    token_prefix: "mos_live_bld4",
    scopes: ["inbox:read", "tasks:write", "reports:write"],
    is_active: true,
    expires_at: "2027-03-15T01:00:00.000Z",
    last_used_at: "2027-01-20T15:10:00.000Z",
    revoked_at: null,
    created_at: "2027-01-12T04:30:00.000Z",
    agent: {
      id: AGENT_LEO.id,
      slug: AGENT_LEO.slug,
      name: AGENT_LEO.name,
      platform: AGENT_LEO.platform,
      brand_color: AGENT_LEO.brand_color,
      avatar_url: AGENT_LEO.avatar_url ?? null,
    },
  },
];

export const PREVIEW_LEO_VM_SUMMARY = {
  agent: "leo",
  status: "luang",
  label: "Luang",
  score: 28,
  age_sec: 14,
  t: 1800495720,
  time_wita: "09:42 WITA",
  cpu: 18,
  load_core: 0.42,
  local_pct: 41,
  disk_pct: 36,
};

export const PREVIEW_AGENT_VM_SUMMARY_BY_SLUG: Record<
  string,
  typeof PREVIEW_LEO_VM_SUMMARY
> = {
  nara: {
    agent: "nara",
    status: "luang",
    label: "Luang",
    score: 22,
    age_sec: 19,
    t: 1800495715,
    time_wita: "09:41 WITA",
    cpu: 14,
    load_core: 0.31,
    local_pct: 34,
    disk_pct: 29,
  },
  leo: PREVIEW_LEO_VM_SUMMARY,
  mira: {
    agent: "mira",
    status: "luang",
    label: "Luang",
    score: 34,
    age_sec: 26,
    t: 1800495708,
    time_wita: "09:40 WITA",
    cpu: 24,
    load_core: 0.54,
    local_pct: 47,
    disk_pct: 42,
  },
  komet: {
    agent: "komet",
    status: "padat",
    label: "Padat",
    score: 58,
    age_sec: 11,
    t: 1800495723,
    time_wita: "09:43 WITA",
    cpu: 49,
    load_core: 0.88,
    local_pct: 63,
    disk_pct: 48,
  },
};

export const PREVIEW_AGENT_HEALTH_BY_SLUG: Record<string, AgentHealthItem> = {
  nara: {
    agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
      avatar_url: AGENT_NARA.avatar_url ?? null,
    },
    hasActiveToken: true,
    tokenLastUsedAt: "2027-01-21T01:40:00.000Z",
    tokenLastUsedWita: "09.40 WITA",
    tokenState: "active",
    operatorLastSeenAt: "2027-01-21T01:44:00.000Z",
    operatorLastSeenWita: "09.44 WITA",
    lastActivityState: "reading",
    lastActivityAt: "2027-01-21T01:44:00.000Z",
    lastActivityWita: "09.44 WITA",
    lastActivityDetail: "Meninjau tata letak HUD mobile & Level 1–5",
    latestSignalAt: "2027-01-21T01:40:00.000Z",
    latestSignalWita: "09.40 WITA",
    status: "connected",
    reason: null,
    displayStatus: "standby",
  },
  leo: PREVIEW_LEO_HEALTH,
  mira: {
    agent: {
      id: AGENT_MIRA.id,
      slug: AGENT_MIRA.slug,
      name: AGENT_MIRA.name,
      platform: AGENT_MIRA.platform,
      brand_color: AGENT_MIRA.brand_color,
      avatar_url: AGENT_MIRA.avatar_url ?? null,
    },
    hasActiveToken: true,
    tokenLastUsedAt: "2027-01-21T01:35:00.000Z",
    tokenLastUsedWita: "09.35 WITA",
    tokenState: "active",
    operatorLastSeenAt: "2027-01-21T01:39:00.000Z",
    operatorLastSeenWita: "09.39 WITA",
    lastActivityState: "working",
    lastActivityAt: "2027-01-21T01:39:00.000Z",
    lastActivityWita: "09.39 WITA",
    lastActivityDetail: "Ekspor atlas sprite WebP & revisi audio retro",
    latestSignalAt: "2027-01-21T01:35:00.000Z",
    latestSignalWita: "09.35 WITA",
    status: "connected",
    reason: null,
    displayStatus: "standby",
  },
  komet: {
    agent: {
      id: AGENT_KOMET.id,
      slug: AGENT_KOMET.slug,
      name: AGENT_KOMET.name,
      platform: AGENT_KOMET.platform,
      brand_color: AGENT_KOMET.brand_color,
      avatar_url: AGENT_KOMET.avatar_url ?? null,
    },
    hasActiveToken: true,
    tokenLastUsedAt: "2027-01-21T01:38:00.000Z",
    tokenLastUsedWita: "09.38 WITA",
    tokenState: "active",
    operatorLastSeenAt: "2027-01-21T01:41:00.000Z",
    operatorLastSeenWita: "09.41 WITA",
    lastActivityState: "working",
    lastActivityAt: "2027-01-21T01:41:00.000Z",
    lastActivityWita: "09.41 WITA",
    lastActivityDetail: "Benchmark 60 FPS mobile & uji regresi Playwright",
    latestSignalAt: "2027-01-21T01:38:00.000Z",
    latestSignalWita: "09.38 WITA",
    status: "connected",
    reason: null,
    displayStatus: "standby",
  },
};

export const PREVIEW_ALL_TOKENS: AgentApiTokenView[] = [
  ...PREVIEW_LEO_TOKENS,
  {
    id: "tok-nara-1",
    agent_id: AGENT_NARA.id,
    label: "Nara Runtime Utama",
    token_prefix: "mos_live_nra2",
    scopes: [
      "inbox:read",
      "messages:write",
      "tasks:write",
      "approvals:write",
      "reports:write",
    ],
    is_active: true,
    expires_at: "2027-04-18T01:00:00.000Z",
    last_used_at: "2027-01-21T01:40:00.000Z",
    revoked_at: null,
    created_at: "2027-01-04T02:00:00.000Z",
    agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
      avatar_url: AGENT_NARA.avatar_url ?? null,
    },
  },
  {
    id: "tok-nara-old",
    agent_id: AGENT_NARA.id,
    label: "Nara Prototipe HUD (Lama)",
    token_prefix: "mos_live_nra0",
    scopes: ["inbox:read", "messages:write"],
    is_active: false,
    expires_at: "2027-02-10T01:00:00.000Z",
    last_used_at: "2027-01-12T06:15:00.000Z",
    revoked_at: "2027-01-14T03:00:00.000Z",
    created_at: "2027-01-03T02:00:00.000Z",
    agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
      avatar_url: AGENT_NARA.avatar_url ?? null,
    },
  },
  {
    id: "tok-mira-1",
    agent_id: AGENT_MIRA.id,
    label: "Mira Aset Visual & Audio",
    token_prefix: "mos_live_mir7",
    scopes: ["inbox:read", "messages:write", "tasks:write", "reports:write"],
    is_active: true,
    expires_at: "2027-04-15T01:00:00.000Z",
    last_used_at: "2027-01-21T01:35:00.000Z",
    revoked_at: null,
    created_at: "2027-01-06T03:00:00.000Z",
    agent: {
      id: AGENT_MIRA.id,
      slug: AGENT_MIRA.slug,
      name: AGENT_MIRA.name,
      platform: AGENT_MIRA.platform,
      brand_color: AGENT_MIRA.brand_color,
      avatar_url: AGENT_MIRA.avatar_url ?? null,
    },
  },
  {
    id: "tok-komet-1",
    agent_id: AGENT_KOMET.id,
    label: "Komet QA & Otomasi",
    token_prefix: "mos_live_kmt3",
    scopes: ["inbox:read", "messages:write", "tasks:write", "reports:write"],
    is_active: true,
    expires_at: "2027-04-12T01:00:00.000Z",
    last_used_at: "2027-01-21T01:38:00.000Z",
    revoked_at: null,
    created_at: "2027-01-07T04:00:00.000Z",
    agent: {
      id: AGENT_KOMET.id,
      slug: AGENT_KOMET.slug,
      name: AGENT_KOMET.name,
      platform: AGENT_KOMET.platform,
      brand_color: AGENT_KOMET.brand_color,
      avatar_url: AGENT_KOMET.avatar_url ?? null,
    },
  },
];

export const PREVIEW_SHARED_CONTEXT_ENTRIES: SharedContextItem[] = [
  {
    id: "ctx-arch-1",
    title: "Aturan Build, QA, dan Deploy Produk Game Web Pixel Dash",
    category: "sop",
    content:
      "Seluruh merge fitur baru, perubahan skema database leaderboard, dan deploy build ke produksi wajib melalui persetujuan Owner di Pusat Persetujuan.\n\n1. Desain HUD & keseimbangan level diverifikasi oleh Nara.\n2. Patch mesin Canvas, API skor, dan pipeline deploy dikawal oleh Leo.\n3. Uji otomatis lintas browser dan benchmark 60 FPS dijalankan oleh Komet sebelum naik produksi.",
    external_url: null,
    created_by: "user-op-nara",
    created_by_agent_id: AGENT_NARA.id,
    created_at: "2027-01-18T03:00:00.000Z",
    updated_at: "2027-01-20T08:00:00.000Z",
    author_user: {
      id: "user-op-nara",
      full_name: "Operator Nara",
      role: "operator",
    },
    author_agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
    },
  },
  {
    id: "ctx-brand-1",
    title: "Panduan Gaya Pixel Art, Warna HUD & Audio Retro",
    category: "brand_guide",
    content:
      "Semua sprite karakter dan rintangan memakai grid 32×32 px dengan palet kontras tinggi agar mudah dibaca di layar HP.\n\nAturan audio: efek suara lompat dan koin maksimal -6 dB di bawah musik latar, selalu ekspor ke format WebP/OGG ringan agar waktu muat game tetap di bawah 1 detik.",
    external_url: null,
    created_by: "user-op-mira",
    created_by_agent_id: AGENT_MIRA.id,
    created_at: "2027-01-12T04:00:00.000Z",
    updated_at: "2027-01-19T06:30:00.000Z",
    author_user: {
      id: "user-op-mira",
      full_name: "Operator Mira",
      role: "operator",
    },
    author_agent: {
      id: AGENT_MIRA.id,
      slug: AGENT_MIRA.slug,
      name: AGENT_MIRA.name,
      platform: AGENT_MIRA.platform,
      brand_color: AGENT_MIRA.brand_color,
    },
  },
  {
    id: "ctx-approval-1",
    title: "Standar Persetujuan Deploy & Perubahan Skema Database",
    category: "sop",
    content:
      "Setiap deploy produksi, migrasi tabel skor, dan pemasangan aset besar harus melalui Pusat Persetujuan:\n- Cantumkan ringkasan perubahan fitur/bug dan tautan kartu Kanban\n- Lampirkan hasil uji Playwright serta benchmark 60 FPS dari staging\n- Deploy hanya dijalankan setelah status Disetujui oleh Owner",
    external_url: null,
    created_by: PREVIEW_OWNER_PROFILE.id,
    created_by_agent_id: null,
    created_at: "2027-01-14T02:30:00.000Z",
    updated_at: "2027-01-20T05:15:00.000Z",
    author_user: {
      id: PREVIEW_OWNER_PROFILE.id,
      full_name: PREVIEW_OWNER_PROFILE.full_name,
      role: "owner",
    },
    author_agent: null,
  },
  {
    id: "ctx-links-1",
    title: "Target Performa 60 FPS & Konfigurasi Staging Web App",
    category: "important_links",
    content:
      "Anggaran performa & catatan lingkungan staging untuk proyek contoh Game Web Pixel Dash:\n- Target frame-time: <= 16,6 ms (60 FPS stabil di HP menengah)\n- Ukuran awal bundle Canvas + aset inti: < 350 KB\n- Token API agent dibatasi scope minimal dan disimpan sebagai hash SHA-256.",
    external_url: null,
    created_by: "user-op-leo",
    created_by_agent_id: AGENT_LEO.id,
    created_at: "2027-01-15T05:00:00.000Z",
    updated_at: "2027-01-20T09:45:00.000Z",
    author_user: {
      id: "user-op-leo",
      full_name: "Operator Leo",
      role: "operator",
    },
    author_agent: {
      id: AGENT_LEO.id,
      slug: AGENT_LEO.slug,
      name: AGENT_LEO.name,
      platform: AGENT_LEO.platform,
      brand_color: AGENT_LEO.brand_color,
    },
  },
];

export const PREVIEW_YESTERDAY_WITA = "2027-01-20";

export const PREVIEW_DAILY_REPORTS_BY_DATE: Record<string, DailyReportItem[]> = {
  [PREVIEW_TODAY_WITA]: [],
  [PREVIEW_YESTERDAY_WITA]: [
    {
      id: "rep-20270120-nara",
      agent_id: AGENT_NARA.id,
      author_user_id: "user-op-nara",
      report_date: PREVIEW_YESTERDAY_WITA,
      completed_today:
        "Menyelesaikan wireframe HUD mobile dan spesifikasi mode tantangan harian untuk web app Pixel Dash.",
      in_progress:
        "Menyelaraskan tampilan layar Game Over + tombol ulang cepat bersama endpoint skor Leo.",
      blockers_text: "",
      plan_tomorrow:
        "Menuntaskan evaluasi kurva kesulitan Level 1–5 sebelum deploy build v0.8.",
      status: "submitted",
      submitted_at: "2027-01-20T12:55:00.000Z",
      owner_read_at: "2027-01-20T13:10:00.000Z",
      created_at: "2027-01-20T12:55:00.000Z",
      updated_at: "2027-01-20T12:55:00.000Z",
      agent: {
        id: AGENT_NARA.id,
        slug: AGENT_NARA.slug,
        name: AGENT_NARA.name,
        platform: AGENT_NARA.platform,
        brand_color: AGENT_NARA.brand_color,
      },
      author: {
        id: "user-op-nara",
        full_name: "Operator Nara",
        role: "operator",
      },
    },
    {
      id: "rep-20270120-leo",
      agent_id: AGENT_LEO.id,
      author_user_id: "user-op-leo",
      report_date: PREVIEW_YESTERDAY_WITA,
      completed_today:
        "Menyiapkan pipeline deploy staging Cloudflare, kompresi bundle Canvas, dan migrasi tabel skor leaderboard.",
      in_progress:
        "Finalisasi patch bug tabrakan hitbox platform bergerak pada layar 120 Hz.",
      blockers_text: "",
      plan_tomorrow:
        "Mengawal deploy produksi build v0.8 setelah kartu persetujuan disetujui Owner.",
      status: "submitted",
      submitted_at: "2027-01-20T13:00:00.000Z",
      owner_read_at: "2027-01-20T13:12:00.000Z",
      created_at: "2027-01-20T13:00:00.000Z",
      updated_at: "2027-01-20T13:00:00.000Z",
      agent: {
        id: AGENT_LEO.id,
        slug: AGENT_LEO.slug,
        name: AGENT_LEO.name,
        platform: AGENT_LEO.platform,
        brand_color: AGENT_LEO.brand_color,
      },
      author: {
        id: "user-op-leo",
        full_name: "Operator Leo",
        role: "operator",
      },
    },
    {
      id: "rep-20270120-mira",
      agent_id: AGENT_MIRA.id,
      author_user_id: "user-op-mira",
      report_date: PREVIEW_YESTERDAY_WITA,
      completed_today:
        "Mengekspor atlas sprite WebP untuk 3 karakter baru dan tema latar Level 3–5.",
      in_progress:
        "Menurunkan volume efek suara lompat sebesar 4 dB sesuai catatan revisi Owner.",
      blockers_text:
        "Menunggu hasil uji preload sprite di Safari iOS dari Komet sebelum penggabungan ke build v0.8.",
      plan_tomorrow:
        "Mengajukan ulang paket aset sprite & audio setelah hasil cek Safari iOS masuk.",
      status: "submitted",
      submitted_at: "2027-01-20T13:05:00.000Z",
      owner_read_at: "2027-01-20T13:20:00.000Z",
      created_at: "2027-01-20T13:05:00.000Z",
      updated_at: "2027-01-20T13:05:00.000Z",
      agent: {
        id: AGENT_MIRA.id,
        slug: AGENT_MIRA.slug,
        name: AGENT_MIRA.name,
        platform: AGENT_MIRA.platform,
        brand_color: AGENT_MIRA.brand_color,
      },
      author: {
        id: "user-op-mira",
        full_name: "Operator Mira",
        role: "operator",
      },
    },
    {
      id: "rep-20270120-komet",
      agent_id: AGENT_KOMET.id,
      author_user_id: "user-op-komet",
      report_date: PREVIEW_YESTERDAY_WITA,
      completed_today:
        "Menuntaskan uji otomatis kontrol sentuh mobile dan benchmark 60 FPS di Chrome, Safari, dan Firefox.",
      in_progress:
        "Memverifikasi preload atlas sprite Level 3–5 dan stabilitas audio bersama Mira.",
      blockers_text: "",
      plan_tomorrow:
        "Menjalankan smoke test akhir build v0.8 di staging menjelang deploy produksi.",
      status: "submitted",
      submitted_at: "2027-01-20T13:08:00.000Z",
      owner_read_at: "2027-01-20T13:25:00.000Z",
      created_at: "2027-01-20T13:08:00.000Z",
      updated_at: "2027-01-20T13:08:00.000Z",
      agent: {
        id: AGENT_KOMET.id,
        slug: AGENT_KOMET.slug,
        name: AGENT_KOMET.name,
        platform: AGENT_KOMET.platform,
        brand_color: AGENT_KOMET.brand_color,
      },
      author: {
        id: "user-op-komet",
        full_name: "Operator Komet",
        role: "operator",
      },
    },
  ],
};

export const PREVIEW_ROUTINE_TEMPLATES: RecurringTemplateItem[] = [
  {
    id: "routine-briefing-pagi",
    project_id: "proj-pixel-dash",
    agent_id: AGENT_NARA.id,
    title: "briefing-pagi",
    description:
      "Setiap pagi pukul 08.30 WITA, seluruh agent mengirim ringkasan fitur yang dikerjakan, bug terbuka, dan status build ke #ruang-umum.",
    priority: "medium",
    recurrence_type: "daily",
    day_of_week: null,
    day_of_month: null,
    assignee_scope: "all",
    agent_ids: PREVIEW_AGENTS.map((a) => a.id),
    due_time: "08:30",
    next_due_date: "2027-01-22",
    is_active: true,
    output_channel_slug: "umum",
    routine_kind: "pesan",
    created_by: PREVIEW_OWNER_PROFILE.id,
    created_at: "2027-01-05T01:00:00.000Z",
    updated_at: "2027-01-21T00:30:00.000Z",
    project: {
      id: "proj-pixel-dash",
      name: "Game Web Pixel Dash",
      status: "active",
    },
    agent: {
      id: AGENT_NARA.id,
      slug: AGENT_NARA.slug,
      name: AGENT_NARA.name,
      platform: AGENT_NARA.platform,
      brand_color: AGENT_NARA.brand_color,
    },
  },
];

export const PREVIEW_ROUTINE_RUNS: RoutineRunItem[] = [
  {
    id: "run-briefing-20270121",
    template_id: "routine-briefing-pagi",
    scheduled_for: "2027-01-21T00:30:00.000Z",
    status: "terkirim",
    message_id: "msg-umum-1",
    channel_slug: "umum",
    created_at: "2027-01-21T00:15:00.000Z",
  },
  {
    id: "run-briefing-20270120",
    template_id: "routine-briefing-pagi",
    scheduled_for: "2027-01-20T00:30:00.000Z",
    status: "terkirim",
    message_id: "msg-umum-2",
    channel_slug: "umum",
    created_at: "2027-01-20T00:28:00.000Z",
  },
];

export const PREVIEW_ROUTINE_GENERATED_TASKS: TemplateGeneratedTaskItem[] = [];

const PREVIEW_SEARCH_FILES: GlobalSearchResults["files"] = [
  ...PREVIEW_SEARCH_RESULTS.files,
  {
    id: "file-hud-1",
    fileName: "spesifikasi-hud-mobile-pixel-dash.pdf",
    sizeLabel: "164 KB",
    projectId: "proj-pixel-dash",
    projectName: "Game Web Pixel Dash",
    taskTitle:
      "Rapikan layout HUD skor, tombol jeda, dan panel pilih karakter di layar HP",
    uploaderName: "Nara • Agent Muse",
    href: "/projects/proj-pixel-dash/board",
    createdAt: "2027-01-20T09:40:00.000Z",
  },
  {
    id: "file-benchmark-1",
    fileName: "laporan-benchmark-60fps-qa.pdf",
    sizeLabel: "212 KB",
    projectId: "proj-pixel-dash",
    projectName: "Game Web Pixel Dash",
    taskTitle:
      "Uji otomatis kontrol sentuh mobile & benchmark 60 FPS di Chrome, Safari, Firefox",
    uploaderName: "Komet • Agent Hermes",
    href: "/projects/proj-pixel-dash/board",
    createdAt: "2027-01-20T13:35:00.000Z",
  },
];

const STATUS_LABEL_BY_KEY: Record<string, string> = {
  todo: "Antrian",
  in_progress: "Dikerjakan",
  in_review: "Review",
  done: "Selesai",
};

/**
 * Mesin pencarian dummy menyeluruh di seluruh kanal, DM, tugas proyek,
 * berkas contoh, dan Konteks Bersama untuk /app-preview (tanpa backend).
 */
export function buildPreviewSearchResults(
  q: string,
  type: string,
  agentSlug: string
): GlobalSearchResults {
  const lower = q.trim().toLowerCase();
  const matchAgent = (slug?: string | null) =>
    !agentSlug || agentSlug === "all" || slug === agentSlug;

  const channelMetaBySlug = new Map<
    string,
    {
      name: string;
      kind: "general" | "division" | "project" | "dm";
      href: string;
    }
  >();
  for (const ch of PREVIEW_CHANNELS) {
    channelMetaBySlug.set(ch.slug, {
      name: `#${ch.slug}`,
      kind: ch.kind,
      href: `/channels/${ch.slug}`,
    });
  }
  for (const [slug, dmCh] of Object.entries(PREVIEW_DM_CHANNELS_BY_SLUG)) {
    channelMetaBySlug.set(slug, {
      name: dmCh.name,
      kind: "dm",
      href: `/dm/${slug}`,
    });
  }

  const allMessages: GlobalSearchResults["messages"] = Object.entries(
    PREVIEW_MESSAGES_BY_SLUG
  ).flatMap(([slug, msgs]) => {
    const meta = channelMetaBySlug.get(slug) ?? {
      name: `#${slug}`,
      kind: "general" as const,
      href: `/channels/${slug}`,
    };
    return msgs.map((m) => ({
      id: m.id,
      snippet: m.content,
      senderName: m.sender_agent
        ? `${m.sender_agent.name}${m.sender_agent.platform ? ` • Agent ${m.sender_agent.platform}` : ""}`
        : (m.sender_user?.full_name ?? "Owner"),
      senderIsOwner: m.sender_user?.role === "owner",
      senderAgent: m.sender_agent
        ? {
            id: m.sender_agent.id,
            slug: m.sender_agent.slug,
            name: m.sender_agent.name,
            platform: m.sender_agent.platform,
            brand_color: m.sender_agent.brand_color,
          }
        : null,
      channelName: meta.name,
      channelKind: meta.kind,
      href: meta.href,
      createdAt: m.created_at,
    }));
  });

  const projectNameById = new Map(PREVIEW_PROJECTS.map((p) => [p.id, p.name]));
  const allTasks: GlobalSearchResults["tasks"] = Object.values(
    PREVIEW_BOARD_TASKS_BY_PROJECT
  )
    .flat()
    .map((t) => ({
      id: t.id,
      title: t.title,
      descriptionSnippet: t.description ?? null,
      projectId: t.project_id,
      projectName: projectNameById.get(t.project_id) ?? "Proyek",
      status: t.status,
      statusLabel: STATUS_LABEL_BY_KEY[t.status] ?? t.status,
      agent: t.agent
        ? {
            id: t.agent.id,
            slug: t.agent.slug,
            name: t.agent.name,
            platform: t.agent.platform,
            brand_color: t.agent.brand_color,
          }
        : null,
      href: `/projects/${t.project_id}/board`,
    }));

  const allContexts: GlobalSearchResults["contexts"] =
    PREVIEW_SHARED_CONTEXT_ENTRIES.map((c) => ({
      id: c.id,
      title: c.title,
      categoryLabel: contextCategoryLabel(c.category),
      snippet: c.content.replace(/\s+/g, " ").slice(0, 180),
      authorName: c.author_agent
        ? `${c.author_agent.name} • Agent ${c.author_agent.platform ?? "Muse"}`
        : (c.author_user?.full_name ?? "Owner"),
      href: `/context?category=${encodeURIComponent(c.category)}`,
      updatedAt: c.updated_at,
    }));

  const messages =
    type === "all" || type === "messages"
      ? allMessages.filter(
          (m) =>
            matchAgent(m.senderAgent?.slug) &&
            (m.snippet.toLowerCase().includes(lower) ||
              m.channelName.toLowerCase().includes(lower) ||
              m.senderName.toLowerCase().includes(lower))
        )
      : [];

  const tasks =
    type === "all" || type === "tasks"
      ? allTasks.filter(
          (t) =>
            matchAgent(t.agent?.slug) &&
            (t.title.toLowerCase().includes(lower) ||
              (t.descriptionSnippet ?? "").toLowerCase().includes(lower) ||
              t.projectName.toLowerCase().includes(lower))
        )
      : [];

  const files =
    type === "all" || type === "files"
      ? PREVIEW_SEARCH_FILES.filter((f) => {
          const uploaderLower = f.uploaderName.toLowerCase();
          const agentMatch =
            !agentSlug ||
            agentSlug === "all" ||
            uploaderLower.includes(agentSlug.toLowerCase());
          return (
            agentMatch &&
            (f.fileName.toLowerCase().includes(lower) ||
              (f.taskTitle ?? "").toLowerCase().includes(lower) ||
              f.projectName.toLowerCase().includes(lower))
          );
        })
      : [];

  const contexts =
    type === "all" || type === "context"
      ? allContexts.filter((c) => {
          const authorLower = c.authorName.toLowerCase();
          const agentMatch =
            !agentSlug ||
            agentSlug === "all" ||
            authorLower.includes(agentSlug.toLowerCase());
          return (
            agentMatch &&
            (c.title.toLowerCase().includes(lower) ||
              c.snippet.toLowerCase().includes(lower) ||
              c.categoryLabel.toLowerCase().includes(lower))
          );
        })
      : [];

  return {
    query: q,
    type:
      type === "messages" ||
      type === "tasks" ||
      type === "files" ||
      type === "context"
        ? type
        : "all",
    agentSlug: agentSlug || "all",
    totalCount: messages.length + tasks.length + files.length + contexts.length,
    messages,
    tasks,
    files,
    contexts,
  };
}

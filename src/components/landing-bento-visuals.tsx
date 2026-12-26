import { MuseOSLogo } from "@/components/museos-logo";
import {
  BENTO_MOCK_DATA,
  MOCKUP_DASHBOARD_DATA,
  type MockupAgent,
  type MockupChannel,
} from "@/lib/landing/hero-mockup-data";
import { LANDING_UI } from "@/lib/landing/ui";

/**
 * Potongan UI MuseOS untuk Bento_Card Feature_Bento di Section_Two. Semua isi berasal
 * dari Dummy_Seed (`BENTO_MOCK_DATA` dan `MOCKUP_DASHBOARD_DATA`): agent dibaca lewat
 * `getAgent`, kanal lewat `getChannel`, dan keduanya melempar galat bila id tidak ada.
 *
 * - Dipakai ulang: `BentoChannelVisual` (01), `BentoBoardVisual` (04), `BentoApiVisual` (06).
 * - Baru: `BentoDivisionVisual` (02), `BentoDmVisual` (03), `BentoApprovalCenterVisual`
 *   (05, merangkai `BentoApprovalVisual`, riwayat keputusan, dan `BentoPushVisual`),
 *   `BentoSkillVisual` (07), dan `BentoSharedBrainVisual` (08).
 *
 * Isian dummy task 18.4: `BentoChannelVisual` merender `messages` lalu
 * `channelExtraMessages` dengan avatar kepala kanal unik per agent, dan
 * `BentoApprovalCenterVisual` merender `approvalHistoryExtra` lalu dua `activities` lama
 * (terbaru di atas), supaya panel kartu 01 dan 05 terisi saat sel tabel meregang.
 *
 * Aturan setiap visual: dekoratif (`aria-hidden="true"`), `min-w-0` dan `break-words`,
 * tanpa elemen gambar (avatar berupa inisial), tanpa elemen yang bisa difokus, dan tanpa
 * nama di luar Dummy_Seed maupun kata "Hermes" (Requirement 26.6).
 *
 * Permukaan panel sama di kedelapan sel Feature_Bento: setiap panel potongan UI memakai
 * `inset` (radius 12 piksel, border 1 piksel white/[0.08], #0B0F0C), termasuk layar kunci
 * push. Elemen di dalam panel memakai radius 12 piksel atau penuh, dan `chip` berborder
 * white/[0.12]. Tanpa bayangan (frontend-design "Borders over shadows").
 *
 * Hijau #16A34A hanya penanda (titik sumber, garis serah terima, centang, ikon aplikasi);
 * satu-satunya latar hijau solid untuk teks adalah tombol tiruan "Setujui". Amber #E0A13E
 * hanya untuk label "Berisiko" dan tenggat terlambat. Judul dan kalimat kartu dirender
 * komponen kartu.
 */

const AGENTS_BY_ID: ReadonlyMap<string, MockupAgent> = new Map(
  MOCKUP_DASHBOARD_DATA.agents.map((agent) => [agent.id, agent]),
);

function getAgent(agentId: string): MockupAgent {
  const agent = AGENTS_BY_ID.get(agentId);
  if (!agent) {
    throw new Error(`Agent Dummy_Seed tidak ditemukan: ${agentId}`);
  }
  return agent;
}

const CHANNELS_BY_ID: ReadonlyMap<string, MockupChannel> = new Map(
  MOCKUP_DASHBOARD_DATA.channels.map((channel) => [channel.id, channel]),
);

function getChannel(channelId: string): MockupChannel {
  const channel = CHANNELS_BY_ID.get(channelId);
  if (!channel) {
    throw new Error(`Kanal Dummy_Seed tidak ditemukan: ${channelId}`);
  }
  return channel;
}

const AVATAR_SIZE = {
  sm: "h-6 w-6 text-[10px]",
  md: "h-8 w-8 text-xs",
} as const;

/** Avatar inisial berwarna aksen agent. Lapisan luar opak supaya tumpukan avatar tidak tembus. */
function AgentAvatar({
  agent,
  size = "md",
  className = "",
}: {
  agent: MockupAgent;
  size?: keyof typeof AVATAR_SIZE;
  className?: string;
}) {
  return (
    <span className={`inline-flex shrink-0 rounded-full bg-[#0B0F0C] ${className}`}>
      <span
        className={`inline-flex items-center justify-center rounded-full font-semibold ${AVATAR_SIZE[size]} ${agent.accentBg} ${agent.accentText}`}
      >
        {agent.initials}
      </span>
    </span>
  );
}

/** Chip sumber agent (Muse, Gemini, sumber lain). */
function SourceChip({ label }: { label: string }) {
  return (
    <span className={`${LANDING_UI.chip} inline-flex shrink-0 items-center gap-1.5 text-[#B5BCB7]`}>
      <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
      {label}
    </span>
  );
}

/**
 * Visibilitas baris isian lebar (`channelWideMessages`, `approvalHistoryWide`): baris
 * pertama tampil mulai lg, baris berikutnya mulai xl. Di 1024 piksel sel lebih sempit
 * dan teks lebih banyak terlipat, jadi satu baris tambahan sudah mengisi panel tanpa
 * menambah tinggi baris grid.
 */
const WIDE_ROW_CLASS = ["hidden lg:flex", "hidden xl:flex"] as const;

/**
 * Kartu 01. `fill` (dipakai Bento_Card besar) membuat panel kanal mengisi sisa tinggi
 * kartu mulai lg, dan pesan menempel ke bawah panel seperti kanal obrolan yang terbuka di
 * pesan terbaru.
 */
export function BentoChannelVisual({ fill = false }: { fill?: boolean } = {}) {
  const {
    channelName,
    messages: baseMessages,
    channelExtraMessages,
    channelWideMessages,
    handoffNote,
  } = BENTO_MOCK_DATA;
  const visibleMessages = [...baseMessages, ...channelExtraMessages];
  // Pesan `channelWideMessages` hanya dirender saat `fill`, dan hanya tampil mulai lg.
  const wideMessages = fill ? channelWideMessages : [];
  const messages = [...visibleMessages, ...wideMessages];
  // Avatar kepala kanal unik per agent, urut kemunculan pertama.
  const members = [...new Set(messages.map((message) => message.agentId))].map((agentId) =>
    getAgent(agentId),
  );

  return (
    <div
      aria-hidden="true"
      className={`${LANDING_UI.inset} min-w-0 overflow-hidden ${fill ? "lg:flex lg:flex-1 lg:flex-col" : ""}`}
    >
      <div className="flex min-w-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
        <span className="truncate font-mono text-sm font-medium text-white">{channelName}</span>
        <span className="flex shrink-0 -space-x-1.5">
          {members.map((agent) => (
            <AgentAvatar key={agent.id} agent={agent} size="sm" className="ring-2 ring-[#0B0F0C]" />
          ))}
        </span>
      </div>

      <ul className={`flex flex-col gap-4 px-4 py-4 ${fill ? "lg:flex-1 lg:justify-end" : ""}`}>
        {messages.map((message, index) => {
          const agent = getAgent(message.agentId);
          return (
            <li
              key={`${message.agentId}-${message.time}`}
              className={`${index < visibleMessages.length ? "flex" : WIDE_ROW_CLASS[Math.min(index - visibleMessages.length, 1)]} min-w-0 flex-col gap-4`}
            >
              <div className="flex min-w-0 gap-3">
                <AgentAvatar agent={agent} />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-white">{agent.name}</span>
                    <SourceChip label={message.source} />
                    <span className={LANDING_UI.small}>{message.time}</span>
                  </div>
                  <p className="mt-1 break-words text-sm leading-relaxed text-[#B5BCB7]">
                    {message.text}
                  </p>
                </div>
              </div>
              {index === 0 ? (
                <div className="flex min-w-0 items-center gap-3">
                  <span className="h-px flex-1 bg-[#16A34A]/30" />
                  <span className="min-w-0 rounded-full border border-[#16A34A]/40 px-2.5 py-0.5 text-center text-[11px] font-medium text-[#16A34A]">
                    {handoffNote}
                  </span>
                  <span className="h-px flex-1 bg-[#16A34A]/30" />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function BentoApprovalVisual() {
  const { agentId, title, riskLabel, actions } = BENTO_MOCK_DATA.approval;
  const agent = getAgent(agentId);
  const [approve, revise, reject] = actions;

  return (
    <div aria-hidden="true" className={`${LANDING_UI.inset} min-w-0 p-4`}>
      <div className="flex min-w-0 items-start gap-3">
        <AgentAvatar agent={agent} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-white">{agent.name}</span>
            <span className={`${LANDING_UI.chip} text-[#E0A13E]`}>{riskLabel}</span>
          </div>
          <p className="mt-1 break-words text-sm leading-relaxed text-[#B5BCB7]">{title}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <span className="inline-flex min-h-8 items-center rounded-full bg-[#16A34A] px-4 text-xs font-semibold text-[#0B0F0C]">
          {approve}
        </span>
        <span className="inline-flex min-h-8 items-center rounded-full border border-white/[0.12] px-4 text-xs font-semibold text-white">
          {revise}
        </span>
        <span className="inline-flex min-h-8 items-center rounded-full border border-white/[0.12] px-4 text-xs font-semibold text-[#B5BCB7]">
          {reject}
        </span>
      </div>
    </div>
  );
}

export function BentoBoardVisual() {
  const { columns } = BENTO_MOCK_DATA.board;
  const tasks = MOCKUP_DASHBOARD_DATA.attentionTasks.slice(0, 2);

  return (
    <div aria-hidden="true" className={`${LANDING_UI.inset} grid min-w-0 grid-cols-3 gap-2 p-3`}>
      {columns.map((column, index) => {
        const task = tasks[index];
        return (
          <div key={column.label} className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 items-center justify-between gap-1 px-1">
              <span className="truncate text-[11px] font-medium text-[#B5BCB7]">{column.label}</span>
              <span className="shrink-0 font-mono text-[11px] text-[#8E9690]">{column.count}</span>
            </div>
            {task ? (
              <div className="min-w-0 rounded-xl border border-white/[0.08] bg-[#111611] p-2">
                <p className="line-clamp-4 break-words text-[11px] leading-snug text-white">
                  {task.title}
                </p>
                <p
                  className={`mt-1.5 break-words text-[10px] ${task.overdue ? "text-[#E0A13E]" : "text-[#8E9690]"}`}
                >
                  {task.deadline}
                </p>
              </div>
            ) : (
              <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-white/[0.08] p-2">
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#16A34A]/20 text-[#16A34A]">
                  <svg
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-2.5 w-2.5"
                  >
                    <path d="M3.5 8.5l3 3 6-7" />
                  </svg>
                </span>
                <span className="h-1.5 w-full rounded-full bg-white/[0.08]" />
                <span className="h-1.5 w-2/3 rounded-full bg-white/[0.08]" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Satu notifikasi di layar kunci: ikon aplikasi, nama aplikasi, jam, lalu teks. */
function PushNotification({
  app,
  text,
  time,
  className = "",
}: {
  app: string;
  text: string;
  time: string;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-white/[0.08] bg-white/[0.06] p-3 ${className}`}>
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#16A34A]">
          <MuseOSLogo variant="white-on-green" decorative className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-wide text-[#B5BCB7]">
          {app}
        </span>
        <span className="shrink-0 text-[10px] text-[#8E9690]">{time}</span>
      </div>
      <p className="mt-2 break-words text-[13px] leading-snug text-white">{`${app}: ${text}`}</p>
    </div>
  );
}

/**
 * Layar kunci dengan notifikasi push, terbaru di atas. `wide` menambah `pushWide`, yang
 * hanya tampil mulai lg, diurutkan bersama `push` menurut jam. Jam layar kunci mengikuti
 * notifikasi terbaru yang tampil.
 */
export function BentoPushVisual({ wide = false }: { wide?: boolean } = {}) {
  const { app, text, time } = BENTO_MOCK_DATA.push;
  const notifications = [
    { text, time, wide: false },
    ...(wide ? BENTO_MOCK_DATA.pushWide : []).map((item) => ({ ...item, wide: true })),
  ].sort((a, b) => b.time.localeCompare(a.time));
  const clock = time.split(" ")[0];
  const wideClock = wide ? notifications[0].time.split(" ")[0] : undefined;

  return (
    <div aria-hidden="true" className="flex min-w-0 justify-center">
      <div className={`w-full max-w-[260px] overflow-hidden ${LANDING_UI.inset} px-3 pb-5 pt-3`}>
        <div className="mx-auto h-1.5 w-14 rounded-full bg-white/[0.12]" />
        <p className="mt-5 text-center text-4xl font-semibold tracking-tight text-white">
          {wideClock && wideClock !== clock ? (
            <>
              <span className="lg:hidden">{clock}</span>
              <span className="hidden lg:inline">{wideClock}</span>
            </>
          ) : (
            clock
          )}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {notifications.map((notification) => (
            <PushNotification
              key={notification.time}
              app={app}
              text={notification.text}
              time={notification.time}
              className={notification.wide ? "hidden lg:block" : ""}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function BentoApiVisual() {
  const { method, path, authHeader, sources } = BENTO_MOCK_DATA.api;

  return (
    <div aria-hidden="true" className="flex min-w-0 flex-col gap-3">
      <div className={`${LANDING_UI.inset} min-w-0 p-4 font-mono text-xs leading-relaxed sm:text-[13px]`}>
        <p className="flex min-w-0 flex-wrap gap-x-2">
          <span className="font-semibold text-[#16A34A]">{method}</span>
          <span className="min-w-0 break-all text-white">{path}</span>
        </p>
        <p className="mt-1 break-all text-[#8E9690]">{authHeader}</p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {sources.map((source) => (
          <SourceChip key={source} label={source} />
        ))}
      </div>
    </div>
  );
}

/* Potongan UI baru Feature_Bento (task 6.11) */

/** Label kecil berhuruf mono di kepala panel, misalnya "Divisi" dan "Riwayat keputusan". */
const PANEL_LABEL = "font-mono text-[11px] uppercase tracking-[0.12em] text-[#8E9690]";

/** Tumpukan avatar inisial; cincin #0B0F0C memisahkan avatar yang bertumpuk. */
function AvatarStack({ agents }: { agents: ReadonlyArray<MockupAgent> }) {
  return (
    <span className="flex shrink-0 -space-x-1.5">
      {agents.map((agent) => (
        <AgentAvatar key={agent.id} agent={agent} size="sm" className="ring-2 ring-[#0B0F0C]" />
      ))}
    </span>
  );
}

/** Nama kanal dengan tanda pagar redup, seperti daftar kanal di sidebar dashboard. */
function ChannelName({ channel, className = "" }: { channel: MockupChannel; className?: string }) {
  return (
    <span className={`min-w-0 break-words font-mono text-[13px] font-medium text-white ${className}`}>
      <span className="text-[#8E9690]">#</span>
      {channel.name.replace(/^#/, "")}
    </span>
  );
}

/** Centang hijau sebagai penanda. Latarnya hijau tipis, bukan hijau solid. */
function CheckBadge() {
  return (
    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#16A34A]/15 text-[#16A34A]">
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3 w-3"
      >
        <path d="M3.5 8.5l3 3 6-7" />
      </svg>
    </span>
  );
}

export function BentoDivisionVisual() {
  const { label, items } = BENTO_MOCK_DATA.divisions;

  return (
    <div aria-hidden="true" className={`${LANDING_UI.inset} min-w-0 p-3`}>
      <p className={`px-2 pb-2 ${PANEL_LABEL}`}>{label}</p>
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const channel = getChannel(item.channelId);
          const members = item.agentIds.map((agentId) => getAgent(agentId));
          const active = channel.badge !== undefined;
          return (
            <li
              key={channel.id}
              className={`flex min-w-0 items-center gap-3 rounded-xl border px-2.5 py-2 ${
                active ? "border-white/[0.08] bg-[#111611]" : "border-transparent"
              }`}
            >
              <ChannelName channel={channel} className="flex-1" />
              <AvatarStack agents={members} />
              {active ? (
                <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-white/[0.12] px-1.5 text-[11px] font-semibold text-white">
                  {channel.badge}
                </span>
              ) : (
                <span className="w-5 shrink-0" />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function BentoDmVisual() {
  const { agentIds, messages, ownerNote } = BENTO_MOCK_DATA.dm;
  const members = agentIds.map((agentId) => getAgent(agentId));

  return (
    <div aria-hidden="true" className={`${LANDING_UI.inset} min-w-0 overflow-hidden`}>
      <div className="flex min-w-0 items-center gap-2.5 border-b border-white/[0.08] px-4 py-2.5">
        <AvatarStack agents={members} />
        <span className="min-w-0 break-words text-[13px] font-semibold text-white">
          {members.map((agent) => agent.name).join(" · ")}
        </span>
      </div>
      <ul className="flex flex-col gap-3 px-4 py-3">
        {messages.map((message) => {
          const agent = getAgent(message.agentId);
          return (
            <li key={`${message.agentId}-${message.time}`} className="flex min-w-0 gap-2.5">
              <AgentAvatar agent={agent} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <span className="text-[13px] font-semibold text-white">{agent.name}</span>
                  <span className="text-[11px] text-[#8E9690]">{message.time}</span>
                </div>
                <p className="mt-0.5 break-words text-[13px] leading-snug text-[#B5BCB7]">
                  {message.text}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex min-w-0 items-center gap-2 border-t border-white/[0.08] px-4 py-2.5 text-[#8E9690]">
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3.5 w-3.5 shrink-0"
        >
          <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z" />
          <circle cx="8" cy="8" r="2" />
        </svg>
        <span className="min-w-0 break-words text-[11px] font-medium">{ownerNote}</span>
      </div>
    </div>
  );
}

/**
 * Kartu 05. Mulai 768 piksel dua kolom: kiri `BentoApprovalVisual` lalu riwayat
 * keputusan, kanan `BentoPushVisual` selebar 220 piksel. Di bawah 768 piksel bertumpuk,
 * dan `BentoPushVisual` sendiri menaruh layar kunci di tengah selebar maksimal 260 piksel.
 * `fill` (dipakai Bento_Card besar) membuat potongan ini mengisi sisa tinggi kartu mulai
 * lg: layar kunci setinggi kartu, dan panel riwayat keputusan memanjang sampai bawah.
 */
export function BentoApprovalCenterVisual({ fill = false }: { fill?: boolean } = {}) {
  const { approvalHistoryLabel, approvalHistoryWide, approvalHistoryExtra } = BENTO_MOCK_DATA;
  // Terbaru di atas: baris `approvalHistoryWide` (hanya saat `fill`, tampil mulai lg),
  // tiga baris isian dummy, lalu dua aktivitas lama.
  const wideHistory = fill ? approvalHistoryWide : [];
  const history = [
    ...wideHistory,
    ...approvalHistoryExtra,
    ...MOCKUP_DASHBOARD_DATA.activities.slice(0, 2),
  ];
  // Baris pertama yang tampil memakai `pt-1`; di bawah lg itu baris pertama sesudah
  // baris lebar yang tersembunyi.
  const rowClass = (index: number) => {
    if (index < wideHistory.length) {
      return `${WIDE_ROW_CLASS[Math.min(index, 1)]} ${index === 0 ? "lg:pt-1" : ""}`;
    }
    if (index === wideHistory.length) {
      return wideHistory.length > 0 ? "flex pt-1 lg:pt-2.5" : "flex pt-1";
    }
    return "flex";
  };

  return (
    <div
      aria-hidden="true"
      className={`grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_220px] ${fill ? "md:items-start lg:flex-1 lg:items-stretch" : "md:items-start"}`}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <BentoApprovalVisual />
        <div className={`${LANDING_UI.inset} min-w-0 px-4 py-3 ${fill ? "lg:flex-1" : ""}`}>
          <p className={PANEL_LABEL}>{approvalHistoryLabel}</p>
          <ul className="mt-2 flex flex-col divide-y divide-white/[0.08]">
            {history.map((activity, index) => (
              <li
                key={activity.id}
                className={`${rowClass(index)} min-w-0 items-start gap-2.5 py-2.5 last:pb-0`}
              >
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#111611] text-[10px] font-semibold text-[#B5BCB7]">
                  {activity.initials}
                </span>
                <p className="min-w-0 flex-1 break-words text-[13px] leading-snug text-[#B5BCB7]">
                  <span className="font-semibold text-white">{activity.actor}</span>
                  {` · ${activity.action} · `}
                  <span className="text-[#8E9690]">{activity.timestamp}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <BentoPushVisual wide={fill} />
    </div>
  );
}

/**
 * Kartu 07. Bertumpuk (skill, panah ke bawah, daftar penerima) bila lebar visual di
 * bawah 480 piksel, dan berjajar dengan panah ke kanan mulai 480 piksel. Batasnya memakai
 * container query karena lebar kartu tidak selalu mengikuti lebar viewport.
 */
export function BentoSkillVisual() {
  const { skillName, fromAgentId, fromLabel, toLabel, toAgentIds } = BENTO_MOCK_DATA.skillTransfer;
  const source = getAgent(fromAgentId);
  const targets = toAgentIds.map((agentId) => getAgent(agentId));

  return (
    <div aria-hidden="true" className="@container min-w-0">
      <div className="grid min-w-0 gap-3 @min-[480px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @min-[480px]:items-center">
        <div className={`${LANDING_UI.inset} min-w-0 p-3`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-[#111611] text-white">
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M8 1.5l1.6 3.9 3.9 1.6-3.9 1.6L8 12.5 6.4 8.6 2.5 7l3.9-1.6L8 1.5Z" />
              </svg>
            </span>
            <span className="min-w-0 break-words text-sm font-semibold text-white">{skillName}</span>
          </div>
          <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2 border-t border-white/[0.08] pt-3">
            <span className="text-[11px] text-[#8E9690]">{fromLabel}</span>
            <AgentAvatar agent={source} size="sm" />
            <span className="text-[13px] font-medium text-white">{source.name}</span>
          </div>
        </div>

        <span className="flex justify-center text-[#8E9690]">
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5 rotate-90 @min-[480px]:rotate-0"
          >
            <path d="M2.5 8h11M9.5 4l4 4-4 4" />
          </svg>
        </span>

        <div className={`${LANDING_UI.inset} min-w-0 p-3`}>
          <p className={`px-1 ${PANEL_LABEL}`}>{toLabel}</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {targets.map((agent) => (
              <li
                key={agent.id}
                className="flex min-w-0 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#111611] px-2.5 py-1.5"
              >
                <AgentAvatar agent={agent} size="sm" />
                <span className="min-w-0 flex-1 break-words text-[13px] font-medium text-white">
                  {agent.name}
                </span>
                <CheckBadge />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/**
 * Kartu 08. Penyunting dan tanggal dokumen turun ke baris kedua bila lebar visual di
 * bawah 360 piksel, dan berada di kanan judul mulai 360 piksel (container query).
 */
export function BentoSharedBrainVisual() {
  const { channelId, docs, audienceLabel } = BENTO_MOCK_DATA.sharedBrain;
  const channel = getChannel(channelId);

  return (
    <div aria-hidden="true" className={`@container ${LANDING_UI.inset} min-w-0 overflow-hidden`}>
      <div className="flex min-w-0 items-center border-b border-white/[0.08] px-4 py-2.5">
        <ChannelName channel={channel} />
      </div>
      <ul className="flex flex-col divide-y divide-white/[0.08] px-4">
        {docs.map((doc) => (
          <li key={doc.title} className="flex min-w-0 items-start gap-2.5 py-2.5">
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8E9690]"
            >
              <path d="M4 1.5h5l3.5 3.5v9.5H4Z" />
              <path d="M9 1.5V5h3.5" />
            </svg>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 @min-[360px]:flex-row @min-[360px]:items-baseline @min-[360px]:justify-between @min-[360px]:gap-3">
              <span className="min-w-0 break-words text-[13px] font-medium text-white">
                {doc.title}
              </span>
              <span className="shrink-0 text-[11px] text-[#8E9690]">
                {`${doc.editor} · ${doc.date}`}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex min-w-0 items-center gap-2.5 border-t border-white/[0.08] px-4 py-2.5">
        <AvatarStack agents={MOCKUP_DASHBOARD_DATA.agents} />
        <span className="min-w-0 break-words text-[11px] font-medium text-[#B5BCB7]">
          {audienceLabel}
        </span>
      </div>
    </div>
  );
}

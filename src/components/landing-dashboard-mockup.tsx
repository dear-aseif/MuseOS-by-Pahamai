import { MuseOSLogo } from "@/components/museos-logo";
import { MOCKUP_DASHBOARD_DATA } from "@/lib/landing/hero-mockup-data";

const SECTION_LABELS: ReadonlyArray<{
  key: "umum" | "divisi" | "rutinitas" | "proyek";
  label: string;
}> = [
  { key: "umum", label: "Umum" },
  { key: "divisi", label: "Divisi" },
  { key: "rutinitas", label: "Rutinitas" },
  { key: "proyek", label: "Proyek" },
];

export function LandingDashboardMockup() {
  const {
    previewBadge,
    ownerHandle,
    ownerInitials,
    bellBadge,
    dateLabel,
    workspaceName,
    kpis,
    agents,
    channels,
    attentionTasks,
    activities,
  } = MOCKUP_DASHBOARD_DATA;

  return (
    <div
      data-testid="landing-dashboard-mockup"
      role="region"
      aria-label="Pratinjau antarmuka Dashboard Owner MuseOS dengan data contoh"
      className="mx-auto w-full max-w-[1058px] overflow-hidden rounded-[12px] border border-[#2c2c2e] bg-[#121212] text-left text-[#cccccc] shadow-[0_24px_64px_rgba(0,0,0,0.5)] lg:min-h-[602px]"
    >
      <div className="flex h-full min-h-0 flex-col lg:flex-row">
        {/* 1. Rail Ikon Kiri (Desktop) */}
        <div
          aria-hidden="true"
          className="hidden w-[44px] shrink-0 flex-col items-center justify-between border-r border-[#222225] bg-[#141414] py-3 lg:flex"
        >
          <div className="flex flex-col items-center gap-2.5">
            {/* Logo MuseOS */}
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#16A34A] p-1">
              <MuseOSLogo
                variant="white-on-green"
                className="h-5 w-5"
                decorative
              />
            </span>
            {/* Dashboard aktif */}
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#262628] text-white ring-1 ring-[#3a3a3c]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                className="h-4 w-4"
              >
                <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
                <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
                <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
                <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
              </svg>
            </span>
            {/* Kanal */}
            <span className="flex h-8 w-8 items-center justify-center rounded-lg text-[#7a7a7a]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                className="h-4 w-4"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"
                />
              </svg>
            </span>
            {/* Agent */}
            <span className="flex h-8 w-8 items-center justify-center rounded-lg text-[#7a7a7a]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                className="h-4 w-4"
              >
                <rect x="5" y="7" width="14" height="11" rx="2.5" />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 4v3M9.5 12h.01M14.5 12h.01M9.5 15h5"
                />
              </svg>
            </span>
            {/* Lonceng notifikasi badge 3 */}
            <span className="relative flex h-8 w-8 items-center justify-center rounded-lg text-[#a3a3a3]">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                className="h-4 w-4"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z"
                />
              </svg>
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#e5534b] px-1 text-[9px] font-bold leading-none text-white tabular-nums">
                {bellBadge}
              </span>
            </span>
          </div>

          {/* Avatar inisial Owner */}
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#3a3a3c] bg-[#262628] text-[10px] font-semibold text-white">
            {ownerInitials}
          </span>
        </div>

        {/* 2. Sidebar Berseksi (Desktop) */}
        <aside
          aria-label="Daftar kanal dan pesan pribadi pratinjau"
          className="hidden w-[198px] shrink-0 flex-col border-r border-[#222225] bg-[#161618] px-2.5 py-2.5 lg:flex"
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[12px] font-semibold tracking-tight text-white">
              MuseOS
            </span>
            <span className="truncate text-[10px] text-[#8c8c8c]">
              {ownerHandle}
            </span>
          </div>

          {/* Pencarian statis */}
          <div className="mb-2 flex items-center gap-1.5 rounded-md border border-[#262628] bg-[#1c1c1f] px-2 py-1 text-[10px] text-[#737373]">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              className="h-3 w-3 shrink-0"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="6.5" />
              <path strokeLinecap="round" d="m16 16 4 4" />
            </svg>
            <span className="truncate">Cari kanal atau pesan</span>
          </div>

          {/* Daftar kanal per seksi */}
          <div className="flex-1 space-y-2 overflow-hidden text-[10.5px] leading-[1.35]">
            {SECTION_LABELS.map((sec) => {
              const items = channels.filter((c) => c.section === sec.key);
              return (
                <div key={sec.key}>
                  <p className="mb-0.5 px-1 text-[9.5px] font-medium uppercase tracking-wider text-[#737373]">
                    {sec.label}
                  </p>
                  <ul className="space-y-0.5">
                    {items.map((ch) => (
                      <li
                        key={ch.id}
                        className={`flex items-center justify-between gap-1 rounded px-1.5 py-[2px] ${
                          ch.id === "museos-contoh-workspace"
                            ? "bg-[#262628] text-white"
                            : "text-[#bdbdbd]"
                        }`}
                      >
                        <span className="truncate">{ch.name}</span>
                        {ch.badge ? (
                          <span className="inline-flex h-3.5 min-w-[14px] shrink-0 items-center justify-center rounded-full bg-[#e5534b] px-1 text-[9px] font-bold leading-none text-white tabular-nums">
                            {ch.badge}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}

            {/* Pesan Pribadi (4) */}
            <div className="border-t border-[#222225] pt-1.5">
              <div className="mb-0.5 flex items-center justify-between px-1">
                <span className="text-[9.5px] font-medium uppercase tracking-wider text-[#737373]">
                  Pesan Pribadi
                </span>
                <span className="text-[9.5px] text-[#737373] tabular-nums">
                  {agents.length}
                </span>
              </div>
              <ul className="space-y-0.5">
                {agents.map((agent) => (
                  <li
                    key={agent.id}
                    className="flex items-center gap-1.5 rounded px-1.5 py-[2px] text-[#d4d4d4]"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8px] font-bold ${agent.accentBg} ${agent.accentText}`}
                      aria-hidden="true"
                    >
                      {agent.initials}
                    </span>
                    <span className="truncate">{agent.shortName}</span>
                    <span
                      className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[#3fb68b]"
                      aria-hidden="true"
                    />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </aside>

        {/* 3. Kanvas Utama Dashboard */}
        <div className="flex min-w-0 flex-1 flex-col bg-[#121212] p-3.5 sm:p-4">
          {/* Header Dashboard */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222225] pb-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <p className="text-[14px] font-semibold tracking-tight text-white sm:text-[15px]">
                  Dashboard Owner
                </p>
                <p className="text-[11px] text-[#8c8c8c]">{dateLabel}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="mockup-preview-label"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#2e2e32] bg-[#1a1a1c] px-2.5 py-0.5 text-[10.5px] text-[#c7c7c7]"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#3fb68b]"
                  aria-hidden="true"
                />
                <span>{previewBadge}</span>
              </span>

              {/* Lonceng & Owner pada mobile/tablet (terlihat rapi) */}
              <span className="inline-flex items-center gap-1 rounded-full border border-[#262628] bg-[#171717] px-2 py-0.5 text-[10.5px] text-[#d4d4d4] lg:hidden">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  className="h-3 w-3 text-[#a3a3a3]"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0h6Z"
                  />
                </svg>
                <span className="rounded-full bg-[#e5534b] px-1.5 text-[9.5px] font-bold text-white tabular-nums">
                  {bellBadge}
                </span>
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#262628] bg-[#171717] py-0.5 pr-2 pl-1 text-[10.5px] text-[#d4d4d4]">
                <span
                  className="flex h-4 w-4 items-center justify-center rounded-full bg-[#262628] text-[8.5px] font-semibold text-white"
                  aria-hidden="true"
                >
                  {ownerInitials}
                </span>
                <span>{ownerHandle}</span>
              </span>
            </div>
          </div>

          {/* 4 Kartu KPI */}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-4">
            {kpis.map((kpi) => (
              <div
                key={kpi.id}
                className="flex flex-col justify-between rounded-[10px] border border-[#242427] bg-[#171717] px-3 py-2.5"
              >
                <p className="text-[9.5px] font-medium uppercase tracking-[0.06em] text-[#8c8c8c]">
                  {kpi.label}
                </p>
                <p className="mt-1.5 text-[22px] font-semibold leading-none tracking-tight text-white tabular-nums sm:text-[24px]">
                  {kpi.value}
                </p>
                <p
                  className={`mt-1 text-[10.5px] ${
                    kpi.subtextTone === "warning"
                      ? "text-[#e0a13e]"
                      : "text-[#8c8c8c]"
                  }`}
                >
                  {kpi.subtext}
                </p>
              </div>
            ))}
          </div>

          {/* Grid Bawah: Butuh Perhatian (kiri) + Panel Kanan (Belum lapor & Aktivitas) */}
          <div className="mt-3 grid min-h-0 flex-1 grid-cols-1 gap-2.5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            {/* Butuh Perhatian 4 */}
            <div className="flex min-h-0 flex-col rounded-[10px] border border-[#242427] bg-[#171717] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222225] pb-2">
                <div className="flex items-center gap-2">
                  <p className="text-[12px] font-semibold text-white">
                    Butuh Perhatian
                  </p>
                  <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#e5534b]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f38b81] tabular-nums">
                    {attentionTasks.length}
                  </span>
                </div>
                <span className="rounded-md border border-[#2a2a2d] bg-[#1e1e21] px-2 py-0.5 text-[10px] text-[#bdbdbd]">
                  {workspaceName}
                </span>
              </div>

              <ul className="mt-2 flex-1 space-y-1.5">
                {attentionTasks.map((task) => (
                  <li
                    key={task.id}
                    className="rounded-lg border border-[#232326] bg-[#131315] px-2.5 py-2"
                  >
                    <p className="text-[11px] leading-[1.4] text-[#e5e5e5]">
                      {task.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10px]">
                      <span className="text-[#7c7c7c]">{workspaceName}</span>
                      <span
                        className={
                          task.overdue
                            ? "font-medium text-[#e0a13e]"
                            : "text-[#8c8c8c]"
                        }
                      >
                        {task.deadline}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {/* Panel Kanan: Belum Lapor (4) + Aktivitas */}
            <div className="flex min-h-0 flex-col gap-2.5">
              {/* Belum lapor (4) */}
              <div className="rounded-[10px] border border-[#242427] bg-[#171717] p-3">
                <div className="flex items-center justify-between border-b border-[#222225] pb-2">
                  <p className="text-[12px] font-semibold text-white">
                    Belum lapor ({agents.length})
                  </p>
                  <span className="text-[10px] text-[#8c8c8c]">
                    sekitar 21.00
                  </span>
                </div>

                <ul className="mt-2 grid grid-cols-2 gap-1.5">
                  {agents.map((agent) => (
                    <li
                      key={agent.id}
                      className="flex items-center gap-2 rounded-lg border border-[#232326] bg-[#131315] px-2 py-1.5"
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9.5px] font-bold ${agent.accentBg} ${agent.accentText}`}
                        aria-hidden="true"
                      >
                        {agent.initials}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-medium text-[#e5e5e5]">
                          {agent.name}
                        </p>
                        <p className="text-[9.5px] text-[#8c8c8c]">
                          {agent.status}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Aktivitas */}
              <div className="flex flex-1 flex-col rounded-[10px] border border-[#242427] bg-[#171717] p-3">
                <div className="flex items-center justify-between border-b border-[#222225] pb-2">
                  <p className="text-[12px] font-semibold text-white">
                    Aktivitas
                  </p>
                  <span className="text-[10px] text-[#8c8c8c]">Hari ini</span>
                </div>

                <ul className="mt-2 space-y-2">
                  {activities.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start gap-2 rounded-lg border border-[#232326] bg-[#131315] px-2.5 py-2"
                    >
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
                          item.tone === "approved"
                            ? "bg-[#2e7d52]/25 text-[#3fb68b]"
                            : "bg-[#4c9aff]/20 text-[#6db0ff]"
                        }`}
                        aria-hidden="true"
                      >
                        {item.initials}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] leading-[1.35] text-[#e5e5e5]">
                          <span className="font-semibold text-white">
                            {item.actor}
                          </span>{" "}
                          {item.action}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[#8c8c8c]">
                          {item.timestamp}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Ringkasan Kanal untuk Mobile/Tablet (< lg) */}
          <div className="mt-3 rounded-[10px] border border-[#242427] bg-[#171717] p-3 lg:hidden">
            <p className="text-[11px] font-semibold text-white">
              Kanal Workspace ({channels.length}) &amp; Pesan Pribadi ({agents.length})
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {channels.map((ch) => (
                <span
                  key={ch.id}
                  className="inline-flex items-center gap-1 rounded-md border border-[#28282c] bg-[#121214] px-2 py-0.5 text-[10.5px] text-[#c7c7c7]"
                >
                  <span>{ch.name}</span>
                  {ch.badge ? (
                    <span className="rounded-full bg-[#e5534b] px-1 text-[9px] font-bold text-white tabular-nums">
                      {ch.badge}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

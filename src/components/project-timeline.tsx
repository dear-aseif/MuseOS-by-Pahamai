import Link from "next/link";
import { AgentDisplayName } from "@/components/agent-display-name";
import {
  formatActorDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import type { ProjectActivityItem } from "@/lib/workspace/handoffs";
import type { ProjectItem } from "@/lib/workspace/projects";
import { buttonClasses } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";

interface ProjectTimelineProps {
  project: ProjectItem;
  activities: ProjectActivityItem[];
}

const EVENT_LABELS: Record<string, { label: string; badgeClass: string }> = {
  project_created: {
    label: "Proyek Dibuat",
    badgeClass: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  project_renamed: {
    label: "Nama Proyek Diubah",
    badgeClass: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  project_archived: {
    label: "Proyek Diarsipkan",
    badgeClass: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  },
  member_added: {
    label: "Anggota Ditambah",
    badgeClass: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  member_removed: {
    label: "Anggota Dikeluarkan",
    badgeClass: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
  },
  task_created: {
    label: "Tugas Dibuat",
    badgeClass: "bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
  },
  task_status_changed: {
    label: "Status Tugas Berubah",
    badgeClass: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
  },
  task_moved: {
    label: "Status Tugas Berubah",
    badgeClass: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
  },
  task_updated: {
    label: "Tugas Diubah",
    badgeClass: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  task_deleted: {
    label: "Tugas Dihapus",
    badgeClass: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
  },
  task_archived: {
    label: "Tugas Diarsipkan",
    badgeClass: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  },
  handoff_created: {
    label: "Serah Terima Dibuat",
    badgeClass: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
  },
  handoff_accepted: {
    label: "Serah Terima Diterima",
    badgeClass: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  task_comment_added: {
    label: "Komentar Ditambahkan",
    badgeClass: "bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
  },
  task_attachment_added: {
    label: "Lampiran Ditambahkan",
    badgeClass: "bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300",
  },
};

function formatTimelineDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ProjectTimeline({ project, activities }: ProjectTimelineProps) {
  const isArchived = project.status === "archived";

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="project-timeline">
      {/* Header navigasi proyek */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
            Garis Waktu: {project.name}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Catatan kronologis kejadian penting pada proyek ini, diurutkan dari
            yang paling baru.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href={`/projects/${project.id}/board`}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Buka Papan Tugas
          </Link>
          {project.channel && !isArchived ? (
            <Link
              href={`/channels/${project.channel.slug}`}
              className={buttonClasses("outline", "base", "base", "text-xs!")}
            >
              #{project.channel.name}
            </Link>
          ) : null}
        </div>
      </div>

      {/* Daftar kejadian */}
      {activities.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900"
          data-testid="timeline-empty-state"
        >
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Belum ada kejadian tercatat pada proyek ini.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Aktivitas seperti pembuatan tugas, perpindahan status, dan serah
            terima akan tercatat otomatis di sini.
          </p>
        </div>
      ) : (
        <ol
          className="space-y-3"
          data-testid="timeline-list"
          aria-label="Daftar kejadian proyek"
        >
          {activities.map((activity) => {
            const isOwner = activity.actor_user?.role === "owner";
            const agent = activity.actor_agent;
            const actorName = formatActorDisplayName({
              agent,
              user: activity.actor_user,
              fallback: "Sistem",
            });
            const eventInfo = EVENT_LABELS[activity.event_type] ?? {
              label: activity.event_type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
              badgeClass: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
            };

            return (
              <li
                key={activity.id}
                data-testid="timeline-item"
                data-event-type={activity.event_type}
                className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <Avatar
                  name={
                    agent ? getAgentDisplayParts(agent).baseName : actorName
                  }
                  avatarUrl={activity.actor_user?.avatar_url}
                  brandColor={agent?.brand_color}
                  size="lg"
                  className="mt-0.5"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {isOwner ? (
                      <>
                        <span
                          className="text-sm font-semibold text-slate-950 dark:text-slate-50"
                          data-testid="timeline-actor-name"
                        >
                          {actorName}
                        </span>
                        <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[12px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950">
                          Owner
                        </span>
                      </>
                    ) : agent ? (
                      <span
                        className="text-sm font-semibold text-slate-950 dark:text-slate-50"
                        data-testid="timeline-actor-name"
                      >
                        <AgentDisplayName agent={agent} />
                      </span>
                    ) : (
                      <span
                        className="text-sm font-semibold text-slate-950 dark:text-slate-50"
                        data-testid="timeline-actor-name"
                      >
                        {actorName}
                      </span>
                    )}

                    <span
                      className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${eventInfo.badgeClass}`}
                    >
                      {eventInfo.label}
                    </span>

                    <time
                      dateTime={activity.created_at}
                      className="text-[12px] text-slate-400 sm:ml-auto dark:text-slate-400"
                    >
                      {formatTimelineDate(activity.created_at)} WITA
                    </time>
                  </div>

                  <p
                    className="mt-1.5 text-sm leading-relaxed text-slate-800 dark:text-slate-200"
                    data-testid="timeline-summary"
                  >
                    {activity.summary}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

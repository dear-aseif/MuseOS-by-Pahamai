import Link from "next/link";
import { TaskDetail } from "@/components/task-detail";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  fetchProjectTaskById,
  fetchTaskAttachments,
  fetchTaskComments,
} from "@/lib/workspace/task-details";
import { buttonClasses } from "@/components/ui/button";

export const dynamic = "force-dynamic";

interface TaskDetailPageProps {
  params: Promise<{ id: string; taskId: string }>;
  searchParams: Promise<{ from?: string; routine?: string; filter?: string }>;
}

export default async function TaskDetailPage({ params, searchParams }: TaskDetailPageProps) {
  const { id: projectId, taskId } = await params;
  const { from, routine, filter } = await searchParams;
  const taskFilter = ["all", "unread", "overdue", "todo", "running", "review", "done"].includes(filter ?? "")
    ? filter
    : "all";
  const filterLabel: Record<string, string> = {
    all: "Semua",
    unread: "Belum dibaca",
    overdue: "Lewat Tenggat",
    todo: "Antrian",
    running: "Berjalan",
    review: "Review",
    done: "Selesai",
  };
  const fromRutinitas = from === "rutinitas";
  const fromDashboard = from === "dashboard" || from === "aktivitas";
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return null;
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === projectId) ?? null;

  if (!project) {
    return (
      <div
        className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
        data-testid="task-detail-not-found"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Detail Tugas Tidak Tersedia
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Tugas yang Anda buka tidak ditemukan atau tidak termasuk dalam hak
          akses peran Anda.
        </p>
        <Link
          href="/projects"
          className={buttonClasses("secondary", "base", "base", "mt-5")}
        >
          Kembali ke Daftar Proyek
        </Link>
      </div>
    );
  }

  const { task } = await fetchProjectTaskById(supabase, project.id, taskId);
  if (!task) {
    return (
      <div
        className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
        data-testid="task-detail-not-found"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Detail Tugas Tidak Tersedia
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Tugas yang Anda buka tidak ditemukan atau sudah dihapus.
        </p>
        <Link
          href={`/projects/${project.id}/board`}
          className={buttonClasses("secondary", "base", "base", "mt-5")}
        >
          Kembali ke Papan Tugas
        </Link>
      </div>
    );
  }

  const [{ comments }, { attachments }] = await Promise.all([
    fetchTaskComments(supabase, task.id),
    fetchTaskAttachments(supabase, task.id),
  ]);

  return (
    <TaskDetail
      project={project}
      task={task}
      initialComments={comments}
      initialAttachments={attachments}
      currentUserId={user.id}
      isOwner={profile.role === "owner"}
      backHref={
        fromRutinitas
          ? routine
            ? `/rutinitas?view=template&id=${encodeURIComponent(routine)}`
            : "/rutinitas"
          : fromDashboard
            ? `/notifications?filter=${taskFilter}`
            : undefined
      }
      backLabel={fromRutinitas ? "Kembali ke Rutinitas" : fromDashboard ? `Kembali ke Tugas ${filterLabel[taskFilter as string]}` : undefined}
    />
  );
}

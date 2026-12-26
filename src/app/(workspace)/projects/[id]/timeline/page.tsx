import Link from "next/link";
import { ProjectTimeline } from "@/components/project-timeline";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchProjectActivities } from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { buttonClasses } from "@/components/ui/button";

export const dynamic = "force-dynamic";

interface ProjectTimelinePageProps {
  params: Promise<{ id: string }>;
}

export default async function ProjectTimelinePage({
  params,
}: ProjectTimelinePageProps) {
  const { id } = await params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return null;
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === id) ?? null;

  if (!project) {
    return (
      <div
        className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
        data-testid="timeline-not-found"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Garis Waktu Tidak Tersedia
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Proyek yang Anda buka tidak ditemukan atau tidak termasuk dalam hak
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

  const { activities } = await fetchProjectActivities(supabase, project.id);

  return <ProjectTimeline project={project} activities={activities} />;
}

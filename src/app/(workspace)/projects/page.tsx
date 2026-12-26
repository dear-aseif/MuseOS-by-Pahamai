import { redirect } from "next/navigation";
import { ProjectsManager } from "@/components/projects-manager";
import { getCurrentProfile } from "@/lib/auth/profile";
import { getWorkspaceShellData } from "@/lib/workspace/data";
import { fetchVisibleProjects } from "@/lib/workspace/projects";

export const dynamic = "force-dynamic";

const OLD_FILTERS = ["overdue", "todo", "running", "review", "done"];

/**
 * Kelola Proyek: hanya papan proyek aktif, deskripsi, dan Buat Proyek.
 * Saringan tugas lintas proyek tinggal di Pusat Aktivitas bagian Tugas;
 * tautan lama ?filter= diteruskan ke sana.
 */
export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const params = await searchParams;
  if (params.filter && OLD_FILTERS.includes(params.filter)) {
    redirect(`/notifications?tab=tugas&filter=${params.filter}`);
  }
  const [{ supabase, profile }, { agents }] = await Promise.all([
    getCurrentProfile(),
    getWorkspaceShellData(),
  ]);
  if (!profile) return null;
  const { projects } = await fetchVisibleProjects(supabase);
  return (
    <ProjectsManager
      initialProjects={projects}
      agents={agents}
      isOwner={profile.role === "owner"}
    />
  );
}

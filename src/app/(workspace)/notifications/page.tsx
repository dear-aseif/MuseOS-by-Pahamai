import { redirect } from "next/navigation";
import { NotificationsCenter } from "@/components/notifications-center";
import type { TaskFilter } from "@/components/filtered-task-list";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchNotificationsData } from "@/lib/workspace/notifications";
import { fetchTaskFilterData } from "@/lib/workspace/task-filters";

export const dynamic = "force-dynamic";

const VALID_FILTERS: TaskFilter[] = [
  "all",
  "unread",
  "todo",
  "running",
  "review",
  "done",
];

/**
 * Pusat Tugas di dalam Pusat Aktivitas.
 * Menu Persetujuan berada di /approvals (dalam konteks sidebar Aktivitas yang sama).
 * Tautan lama (?tab=persetujuan, ?tab=belum-dibaca, ?tab=selesai, ?tab=tenggat, ?tab=inbox)
 * diarahkan ke tujuan yang sesuai agar tidak ada tautan putus.
 */
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; filter?: string }>;
}) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) redirect("/login");

  const { tab, filter } = await searchParams;
  if (tab === "inbox") redirect("/inbox");
  if (tab === "persetujuan") redirect("/approvals");
  if (tab === "belum-dibaca") redirect("/notifications?filter=unread");
  if (tab === "selesai") redirect("/notifications?filter=done");
  if (tab === "tenggat") redirect("/notifications?filter=all");

  const initialFilter: TaskFilter = VALID_FILTERS.includes(filter as TaskFilter)
    ? (filter as TaskFilter)
    : "all";

  const [{ data }, taskData] = await Promise.all([
    fetchNotificationsData(supabase, profile),
    fetchTaskFilterData(supabase),
  ]);
  return (
    <NotificationsCenter
      initialData={data}
      initialFilter={initialFilter}
      taskData={taskData}
    />
  );
}

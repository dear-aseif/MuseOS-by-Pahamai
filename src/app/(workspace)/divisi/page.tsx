import { DivisionsManager, type DivisionRow } from "@/components/divisions-manager";
import { getCurrentProfile } from "@/lib/auth/profile";
import { getWorkspaceShellData } from "@/lib/workspace/data";

export const dynamic = "force-dynamic";

export default async function DivisiPage() {
  const [{ supabase, profile }, shell] = await Promise.all([
    getCurrentProfile(),
    getWorkspaceShellData(),
  ]);
  if (!profile) return null;

  const { data } = await supabase
    .from("channels")
    .select("id, slug, name, description, kind, agent_id, project_id, owner_only_write, is_archived")
    .eq("kind", "division")
    .order("name", { ascending: true });

  const divisions: DivisionRow[] = ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    channel: {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      description: (row.description as string | null) ?? null,
      kind: "division",
      agent_id: (row.agent_id as string | null) ?? null,
      project_id: (row.project_id as string | null) ?? null,
      owner_only_write: Boolean(row.owner_only_write),
      agent: null,
    },
    memberAgentIds: shell.channelMemberAgentIds[String(row.id)] ?? [],
    memberRoles: shell.channelMemberRoles[String(row.id)] ?? {},
    archived: Boolean(row.is_archived),
  }));

  return (
    <DivisionsManager
      divisions={divisions}
      agents={shell.agents}
      isOwner={profile.role === "owner"}
    />
  );
}

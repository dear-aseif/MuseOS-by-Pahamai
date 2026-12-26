import { SharedContextBoard } from "@/components/shared-context-board";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchSharedContexts } from "@/lib/workspace/shared-context";

export const dynamic = "force-dynamic";

export default async function ContextPage() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return null;
  }

  const { entries } = await fetchSharedContexts(supabase);

  return (
    <SharedContextBoard
      initialEntries={entries}
      currentUserId={user.id}
      isOwner={profile.role === "owner"}
    />
  );
}

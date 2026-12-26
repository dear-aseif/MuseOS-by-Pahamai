import { ApprovalsCenter } from "@/components/approvals-center";
import { getCurrentProfile } from "@/lib/auth/profile";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";
import {
  fetchApprovalsWithAudit,
  fetchSelectableTasksForApproval,
} from "@/lib/workspace/approvals";
import { fetchSkillTransfers } from "@/lib/workspace/skill-transfers";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return null;
  }

  const isOwner = profile.role === "owner";

  const [{ approvals }, selectableTasks, { transfers: skillTransfers }] =
    await Promise.all([
      fetchApprovalsWithAudit(supabase, isOwner),
      isOwner
        ? Promise.resolve([])
        : fetchSelectableTasksForApproval(supabase),
      fetchSkillTransfers(supabase),
    ]);

  return (
    <ApprovalsCenter
      initialApprovals={approvals}
      initialSkillTransfers={skillTransfers}
      selectableTasks={selectableTasks}
      isOwner={isOwner}
      operatorAgentName={
        profile.agent ? formatAgentDisplayName(profile.agent) : null
      }
    />
  );
}

import { redirect } from "next/navigation";
import { signOut } from "@/app/login/actions";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getWorkspaceShellData } from "@/lib/workspace/data";
import { buttonClasses } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const {
    profile,
    channels,
    agents,
    dmTargets,
    agentDmChannels,
    inboxUnreadCount,
    initialUnreadInboxItems,
    channelMemberAgentIds,
    channelMemberRoles,
    recentReports,
    routines,
    channelUnread,
    pendingApprovalsCount,
    urgentUnreadCount,
    agentPresence,
    channelActivities,
  } = await getWorkspaceShellData();

  if (!profile) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <div className="rounded-2xl border border-amber-200 bg-white p-6 shadow-xs dark:border-amber-800/70 dark:bg-slate-900">
          <h1 className="text-lg font-bold text-slate-950 dark:text-slate-50">
            Akun Belum Terikat
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Akun Anda belum terikat ke peran Owner atau Operator di MuseOS.
            Hubungi Owner untuk menyelesaikan aktivasi akun.
          </p>
          <form action={signOut} className="mt-4">
            <button
              type="submit"
              className={buttonClasses("secondary", "base", "base")}
            >
              Keluar
            </button>
          </form>
        </div>
      </main>
    );
  }

  if (profile.must_change_password === true) {
    redirect("/reset-password?wajib=1");
  }

  return (
    <WorkspaceShell
      profile={profile}
      channels={channels}
      agents={agents}
      dmTargets={dmTargets}
      agentDmChannels={agentDmChannels}
      initialInboxUnreadCount={inboxUnreadCount}
      initialUnreadInboxItems={initialUnreadInboxItems}
      channelMemberAgentIds={channelMemberAgentIds}
      channelMemberRoles={channelMemberRoles}
      initialRecentReports={recentReports}
      routines={routines}
      initialChannelUnread={channelUnread}
      initialPendingApprovalsCount={pendingApprovalsCount}
      initialUrgentUnreadCount={urgentUnreadCount}
      initialAgentPresence={agentPresence}
      initialChannelActivities={channelActivities}
    >
      {children}
    </WorkspaceShell>
  );
}

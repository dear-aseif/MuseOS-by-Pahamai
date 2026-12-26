import Link from "next/link";
import { ChannelChat } from "@/components/channel-chat";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchChannelAgentActivity,
  sortChannelAgentActivities,
  type ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import { getWorkspaceShellContext } from "@/lib/workspace/data";
import { fetchChannelMessages } from "@/lib/workspace/messages";
import { buttonClasses } from "@/components/ui/button";

export const dynamic = "force-dynamic";

interface ChannelPageProps {
  params: Promise<{ slug: string }>;
}

export default async function ChannelPage({ params }: ChannelPageProps) {
  const { slug } = await params;
  const [{ supabase, user, profile }, shellCtx] = await Promise.all([
    getCurrentProfile(),
    getWorkspaceShellContext(),
  ]);

  const channel =
    shellCtx.shell.channels.find((item) => item.slug === slug) ?? null;

  if (!user || !channel) {
    return (
      <div
        className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
        data-testid="channel-not-found"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Channel Tidak Tersedia
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Channel yang Anda buka tidak ditemukan atau tidak termasuk dalam hak
          akses peran Anda.
        </p>
        <Link
          href="/"
          className={buttonClasses("secondary", "base", "base", "mt-5")}
        >
          Kembali ke Channel Utama
        </Link>
      </div>
    );
  }

  // Membuka kanal = sudah dibaca, badge belum dibaca di sidebar hilang.
  if (profile) {
    await supabase.from("channel_members").upsert(
      {
        channel_id: channel.id,
        user_id: profile.id,
        last_read_at: new Date().toISOString(),
      },
      { onConflict: "channel_id,user_id" }
    );
  }

  const isOwner = profile?.role === "owner";
  const eligibleAgentIds = shellCtx.shell.channelMemberAgentIds[channel.id];
  const canReuseShellActivities =
    !shellCtx.channelActivitiesTruncated && Array.isArray(eligibleAgentIds);

  const activitiesPromise: Promise<{
    activities: ChannelAgentActivity[];
    error: string | null;
  }> = canReuseShellActivities
    ? Promise.resolve({
        activities: (() => {
          const eligibleSet = new Set(eligibleAgentIds);
          if (eligibleSet.size === 0) return [];
          const list = shellCtx.shell.channelActivities[channel.slug] ?? [];
          return sortChannelAgentActivities(
            list.filter((item) => eligibleSet.has(item.agent_id))
          );
        })(),
        error: null,
      })
    : fetchChannelAgentActivity(supabase, channel.id, undefined, {
        eligibleAgentIds,
      });

  const [{ messages }, { activities }] =
    await Promise.all([
      fetchChannelMessages(supabase, channel.id, {
        limit: 50,
        avatarMaps: shellCtx.avatarMaps,
      }),
      activitiesPromise,
    ]);

  const isOwnerOnlyReadOnly = !isOwner && Boolean(channel.owner_only_write);

  return (
    <ChannelChat
      key={channel.id}
      channel={channel}
      currentUserId={user.id}
      initialMessages={messages}
      initialActivities={activities}
      readOnly={isOwnerOnlyReadOnly}
      readOnlyReason={isOwnerOnlyReadOnly ? "owner_only_write" : undefined}
    />
  );
}

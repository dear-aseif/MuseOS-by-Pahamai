import Link from "next/link";
import { ChannelChat } from "@/components/channel-chat";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchChannelAgentActivity,
  sortChannelAgentActivities,
  type ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import {
  getWorkspaceShellContext,
  openOrGetDmChannel,
} from "@/lib/workspace/data";
import { fetchChannelMessages } from "@/lib/workspace/messages";
import { buttonClasses } from "@/components/ui/button";

export const dynamic = "force-dynamic";

interface DmPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ konteks?: string | string[] }>;
}

export default async function DmPage({ params, searchParams }: DmPageProps) {
  const { slug } = await params;
  const { konteks } = await searchParams;
  const replyContext =
    typeof konteks === "string" ? konteks.slice(0, 2000) : "";
  const [
    { supabase, user },
    shellCtx,
    { target, channel, readOnly, dmParticipants },
  ] = await Promise.all([
    getCurrentProfile(),
    getWorkspaceShellContext(),
    openOrGetDmChannel(slug),
  ]);

  if (!user || !channel || (!target && !readOnly)) {
    return (
      <div
        className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900"
        data-testid="dm-not-found"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Percakapan Tidak Tersedia
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Pesan pribadi yang Anda buka tidak ditemukan atau Anda bukan pihak
          dalam percakapan ini.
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

  // Tandai DM milik sendiri sudah dibaca saat dibuka.
  // Khusus mode hanya lihat (DM antar agent), JANGAN menyentuh channel_members (Task 54).
  const markReadPromise = !readOnly
    ? supabase
        .from("channel_members")
        .update({ last_read_at: new Date().toISOString() })
        .eq("channel_id", channel.id)
        .eq("user_id", user.id)
        .then(
          () => null,
          () => null
        )
    : Promise.resolve(null);

  // Untuk DM non-readOnly, tentukan agent lawan bicara sekali (tanpa RPC duplikat):
  // - Bila lawan bicara adalah Owner, tidak ada agent_id yang perlu ditampilkan.
  // - Bila lawan bicara adalah agent aktif yang sudah ada di shell, pakai id-nya langsung.
  // - Jika belum ditemukan di daftar agent shell (mis. Operator membuka DM dengan agent lain),
  //   panggil get_channel_member_agent_ids sekali lalu bagikan ke activity dan health.
  let eligibleAgentIds: string[] | undefined = undefined;
  if (!readOnly) {
    if (target?.is_owner) {
      eligibleAgentIds = [];
    } else if (target) {
      const matchedAgent = shellCtx.shell.agents.find(
        (ag) => ag.slug === target.target_key
      );
      if (matchedAgent) {
        eligibleAgentIds = [matchedAgent.id];
      } else {
        const { data } = await supabase.rpc("get_channel_member_agent_ids", {
          p_channel_id: channel.id,
        });
        eligibleAgentIds = Array.from(
          new Set(
            ((data ?? []) as Array<{ agent_id: string | null }>)
              .map((row) => row.agent_id)
              .filter((id): id is string => typeof id === "string" && id.length > 0)
          )
        );
      }
    }
  }

  const canReuseShellActivities =
    !readOnly &&
    !shellCtx.channelActivitiesTruncated &&
    Array.isArray(eligibleAgentIds);

  const activitiesPromise: Promise<{
    activities: ChannelAgentActivity[];
    error: string | null;
  }> = readOnly
    ? Promise.resolve({ activities: [], error: null })
    : canReuseShellActivities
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
      markReadPromise,
    ]);

  return (
    <ChannelChat
      key={channel.id}
      channel={channel}
      currentUserId={user.id}
      initialMessages={messages}
      initialActivities={activities}
      dmTarget={target}
      dmParticipants={dmParticipants}
      readOnly={readOnly}
      replyContext={replyContext}
    />
  );
}

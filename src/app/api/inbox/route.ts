import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchAgentInboxItems } from "@/lib/workspace/inbox";
import { withApiErrorLogging } from "@/lib/server/error-log";

/**
 * GET /api/inbox?agent_id=<uuid>
 * Mengambil antrean Inbox agent di bawah RLS pengguna aktif.
 * - Operator: selalu hanya boleh melihat Inbox agent miliknya sendiri.
 * - Owner: boleh melihat Inbox agent mana pun (hanya melihat, tidak mengubah status).
 */
async function handleGET(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const requestedAgentId = url.searchParams.get("agent_id")?.trim() || null;

  const isOwner = profile.role === "owner";
  let targetAgentId: string | null = null;

  if (isOwner) {
    if (requestedAgentId) {
      targetAgentId = requestedAgentId;
    } else {
      const { data: firstAgent } = await supabase
        .from("agents")
        .select("id")
        .eq("is_active", true)
        .order("slug", { ascending: true })
        .limit(1)
        .maybeSingle();
      targetAgentId = firstAgent?.id ?? null;
    }
  } else {
    if (!profile.agent_id) {
      return NextResponse.json(
        { error: "Akun operator belum terikat ke agent." },
        { status: 403 }
      );
    }
    if (requestedAgentId && requestedAgentId !== profile.agent_id) {
      return NextResponse.json(
        { error: "Operator hanya dapat mengakses Inbox agent miliknya sendiri." },
        { status: 403 }
      );
    }
    targetAgentId = profile.agent_id;
  }

  if (!targetAgentId) {
    return NextResponse.json({
      agentId: null,
      items: [],
      unreadCount: 0,
      isReadOnly: isOwner,
    });
  }

  const { items, unreadCount, error } = await fetchAgentInboxItems(
    supabase,
    targetAgentId
  );

  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat antrean Inbox agent." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    agentId: targetAgentId,
    items,
    unreadCount,
    isReadOnly: isOwner,
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/inbox" },
  handleGET
);

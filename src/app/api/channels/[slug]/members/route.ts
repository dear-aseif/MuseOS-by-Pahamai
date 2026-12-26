import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  parseMemberAssignments,
  syncChannelAgentMembers,
} from "@/lib/workspace/channels";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

interface RouteContext {
  params: Promise<{ slug: string }>;
}

async function handlePUT(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Belum login." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengatur anggota kanal." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Format permintaan tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { slug } = await context.params;
  const { data: channel } = await supabase
    .from("channels")
    .select("id, slug, kind, agent_id")
    .eq("slug", slug)
    .eq("is_archived", false)
    .maybeSingle();

  if (!channel) {
    return NextResponse.json(
      { error: "Kanal tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (channel.kind === "dm") {
    return NextResponse.json(
      { error: "Anggota pesan pribadi tidak dapat diubah." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawMembers =
    body.members !== undefined ? body.members : body.agent_ids;
  const parsedMembers = parseMemberAssignments(rawMembers);
  if (!parsedMembers.ok) {
    return NextResponse.json(
      { error: parsedMembers.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (channel.kind === "division" && parsedMembers.members.length === 0) {
    return NextResponse.json(
      { error: "Divisi wajib memiliki minimal satu anggota agent." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const syncResult = await syncChannelAgentMembers(
    supabase,
    channel.id,
    parsedMembers.members
  );

  if (syncResult.error) {
    return NextResponse.json(
      { error: syncResult.error },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      channel_id: channel.id,
      slug: channel.slug,
      member_agent_ids: syncResult.memberAgentIds,
      member_roles: syncResult.memberRoles,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const PUT = withApiErrorLogging(
  { source: "web_api", route: "/api/channels/[slug]/members" },
  handlePUT
);

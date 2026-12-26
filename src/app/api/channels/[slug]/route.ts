import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  CHANNEL_DESCRIPTION_MAX_LENGTH,
  CHANNEL_NAME_MAX_LENGTH,
  parseMemberAssignments,
  syncChannelAgentMembers,
} from "@/lib/workspace/channels";
import {
  isMissingColumnError,
  isSystemChannelSlug,
} from "@/lib/workspace/sidebar-order";
import { clearDoorbellChannelCache } from "@/lib/agent-api/doorbell-cache";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

interface RouteContext {
  params: Promise<{ slug: string }>;
}

async function handlePATCH(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Belum login." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengubah kanal ini." },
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

  const { data: existingChannel } = await supabase
    .from("channels")
    .select("id, slug, name, description, kind, agent_id, project_id")
    .eq("slug", slug)
    .maybeSingle();

  if (!existingChannel) {
    return NextResponse.json(
      { error: "Kanal tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (existingChannel.kind === "dm") {
    return NextResponse.json(
      { error: "Kanal pesan pribadi tidak dapat diubah." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const updates: Record<string, unknown> = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string") {
      return NextResponse.json(
        { error: "Nama kanal harus berupa teks." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmedName = body.name.trim();
    if (!trimmedName) {
      return NextResponse.json(
        { error: "Nama kanal wajib diisi." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (trimmedName.length > CHANNEL_NAME_MAX_LENGTH) {
      return NextResponse.json(
        { error: `Nama kanal maksimal ${CHANNEL_NAME_MAX_LENGTH} karakter.` },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.name = trimmedName;
  }

  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== "string") {
      return NextResponse.json(
        { error: "Deskripsi kanal harus berupa teks." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmedDesc =
      typeof body.description === "string" ? body.description.trim() : "";
    updates.description =
      trimmedDesc.length > 0
        ? trimmedDesc.slice(0, CHANNEL_DESCRIPTION_MAX_LENGTH)
        : null;
  }

  if (body.owner_only_write !== undefined) {
    if (typeof body.owner_only_write !== "boolean") {
      return NextResponse.json(
        { error: "Pengaturan izin menulis tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.owner_only_write = body.owner_only_write;
  }

  let archivedChanged = false;
  if (body.is_archived !== undefined) {
    if (typeof body.is_archived !== "boolean") {
      return NextResponse.json(
        { error: "Pengaturan arsip tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (existingChannel.kind !== "division" && existingChannel.kind !== "general") {
      return NextResponse.json(
        { error: "Hanya kanal umum atau divisi yang dapat diarsipkan dari sini." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (
      existingChannel.kind === "general" &&
      isSystemChannelSlug(existingChannel.slug)
    ) {
      return NextResponse.json(
        { error: "Kanal bawaan sistem tidak dapat dihapus atau diarsipkan." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.is_archived = body.is_archived;
    updates.archived_at = body.is_archived ? new Date().toISOString() : null;
    archivedChanged = true;
  }

  const hasMembersUpdate =
    body.members !== undefined || body.agent_ids !== undefined;

  let parsedMembersList: ReturnType<typeof parseMemberAssignments> | null = null;
  if (hasMembersUpdate) {
    const rawMembers =
      body.members !== undefined ? body.members : body.agent_ids;
    parsedMembersList = parseMemberAssignments(rawMembers);
    if (!parsedMembersList.ok) {
      return NextResponse.json(
        { error: parsedMembersList.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (
      existingChannel.kind === "division" &&
      parsedMembersList.members.length === 0
    ) {
      return NextResponse.json(
        { error: "Divisi wajib memiliki minimal satu anggota agent." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  let updatedChannel: Record<string, unknown> = existingChannel;
  if (Object.keys(updates).length > 0) {
    let { data: savedRow, error: updateError } = await supabase
      .from("channels")
      .update(updates)
      .eq("id", existingChannel.id)
      .select(
        "id, slug, name, description, kind, agent_id, project_id, is_archived, archived_at"
      )
      .maybeSingle();

    if (
      updateError &&
      "archived_at" in updates &&
      isMissingColumnError(updateError, "archived_at")
    ) {
      const fallbackUpdates = { ...updates };
      delete fallbackUpdates.archived_at;
      const fallbackRes = await supabase
        .from("channels")
        .update(fallbackUpdates)
        .eq("id", existingChannel.id)
        .select(
          "id, slug, name, description, kind, agent_id, project_id, is_archived"
        )
        .maybeSingle();
      savedRow = fallbackRes.data
        ? { ...fallbackRes.data, archived_at: null }
        : null;
      updateError = fallbackRes.error;
    }

    if (updateError) {
      return NextResponse.json(
        { error: "Gagal memperbarui kanal." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    if (savedRow) {
      updatedChannel = savedRow;
    } else {
      updatedChannel = { ...existingChannel, ...updates };
    }
    if (archivedChanged) {
      clearDoorbellChannelCache();
    }
  }

  let memberAgentIds: string[] | undefined;
  let memberRoles: Record<string, string> | undefined;

  if (parsedMembersList && parsedMembersList.ok) {
    const syncResult = await syncChannelAgentMembers(
      supabase,
      existingChannel.id,
      parsedMembersList.members
    );
    if (syncResult.error) {
      return NextResponse.json(
        { error: syncResult.error },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    memberAgentIds = syncResult.memberAgentIds;
    memberRoles = syncResult.memberRoles;
  }

  return NextResponse.json(
    {
      channel: updatedChannel,
      ...(memberAgentIds !== undefined
        ? { member_agent_ids: memberAgentIds }
        : {}),
      ...(memberRoles !== undefined ? { member_roles: memberRoles } : {}),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/channels/[slug]" },
  handlePATCH
);

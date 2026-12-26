import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  CHANNEL_DESCRIPTION_MAX_LENGTH,
  CHANNEL_NAME_MAX_LENGTH,
  parseMemberAssignments,
  resolveUniqueChannelSlug,
  syncChannelAgentMembers,
} from "@/lib/workspace/channels";
import {
  computeNextSortOrder,
  isMissingColumnError,
} from "@/lib/workspace/sidebar-order";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

/**
 * GET /api/channels?kind=general&archived=1
 * Khusus Owner: memuat daftar kanal terarsip (untuk dialog Kelola Umum).
 */
async function handleGET(request: NextRequest) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Belum login." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengelola daftar kanal." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind")?.trim() || "general";
  if (kind !== "general" && kind !== "division") {
    return NextResponse.json(
      { error: "Jenis kanal tidak didukung." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const archivedParam = url.searchParams.get("archived");
  const isArchived = archivedParam === "1" || archivedParam === "true";

  const res = await supabase
    .from("channels")
    .select(
      "id, slug, name, description, kind, agent_id, project_id, owner_only_write, is_archived, archived_at, updated_at"
    )
    .eq("kind", kind)
    .eq("is_archived", isArchived)
    .order("updated_at", { ascending: false })
    .limit(200);

  if (res.error && (isMissingColumnError(res.error, "archived_at") || isMissingColumnError(res.error, "owner_only_write"))) {
    const fallback = await supabase
      .from("channels")
      .select("id, slug, name, description, kind, agent_id, project_id, is_archived, updated_at")
      .eq("kind", kind)
      .eq("is_archived", isArchived)
      .order("updated_at", { ascending: false })
      .limit(200);
    if (fallback.error) {
      return NextResponse.json(
        { error: "Gagal memuat daftar kanal." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        channels: (fallback.data ?? []).map((row) => ({
          ...row,
          owner_only_write: false,
          archived_at: null,
        })),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (res.error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar kanal." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      channels: (res.data ?? []).map((row) => ({
        ...row,
        owner_only_write: Boolean(row.owner_only_write),
        archived_at: row.archived_at ?? null,
      })),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handlePOST(request: NextRequest) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Belum login." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat membuat kanal baru." },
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

  const kind = typeof body.kind === "string" ? body.kind.trim() : "division";
  if (kind !== "division" && kind !== "general") {
    return NextResponse.json(
      { error: "Jenis kanal tidak didukung." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const labelKind = kind === "general" ? "kanal" : "divisi";

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return NextResponse.json(
      { error: `Nama ${labelKind} wajib diisi.` },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (name.length > CHANNEL_NAME_MAX_LENGTH) {
    return NextResponse.json(
      {
        error: `Nama ${labelKind} maksimal ${CHANNEL_NAME_MAX_LENGTH} karakter.`,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const description =
    typeof body.description === "string" && body.description.trim().length > 0
      ? body.description.trim().slice(0, CHANNEL_DESCRIPTION_MAX_LENGTH)
      : null;

  const ownerOnlyWrite =
    kind === "general" && body.owner_only_write === true;

  const rawMembers =
    body.members !== undefined ? body.members : body.agent_ids;
  const parsedMembers = parseMemberAssignments(rawMembers);
  if (!parsedMembers.ok) {
    return NextResponse.json(
      { error: parsedMembers.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (kind === "division" && parsedMembers.members.length === 0) {
    return NextResponse.json(
      { error: "Pilih minimal satu agent sebagai anggota divisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const slug = await resolveUniqueChannelSlug(supabase, name);

  // Hitung sort_order agar kanal baru masuk paling bawah bagiannya.
  let nextSortOrder: number | null = null;
  const sortOrderRes = await supabase
    .from("channels")
    .select("sort_order")
    .eq("kind", kind)
    .eq("is_archived", false)
    .limit(500);
  if (!sortOrderRes.error && Array.isArray(sortOrderRes.data)) {
    nextSortOrder = computeNextSortOrder(
      (sortOrderRes.data as Array<{ sort_order?: number | null }>).map(
        (r) => r.sort_order
      )
    );
  }

  const insertPayload: Record<string, unknown> = {
    slug,
    name,
    description:
      description ??
      (kind === "general" ? `Kanal umum ${name}.` : `Kanal divisi ${name}.`),
    kind,
    agent_id: null,
    project_id: null,
    is_archived: false,
    created_by: user.id,
  };
  if (kind === "general") {
    insertPayload.owner_only_write = ownerOnlyWrite;
  }
  if (nextSortOrder !== null) {
    insertPayload.sort_order = nextSortOrder;
  }

  let createdChannel: Record<string, unknown> | null = null;
  let insertError: { message?: string; code?: string } | null = null;

  const primaryInsert = await supabase
    .from("channels")
    .insert(insertPayload)
    .select(
      "id, slug, name, description, kind, agent_id, project_id, owner_only_write, sort_order"
    )
    .single();

  if (primaryInsert.error) {
    const missingSortOrder = isMissingColumnError(
      primaryInsert.error,
      "sort_order"
    );
    const missingOwnerOnly = isMissingColumnError(
      primaryInsert.error,
      "owner_only_write"
    );
    if (missingSortOrder || (missingOwnerOnly && !ownerOnlyWrite)) {
      const basicPayload = { ...insertPayload };
      if (missingSortOrder) delete basicPayload.sort_order;
      if (missingOwnerOnly) delete basicPayload.owner_only_write;
      const fallbackSelect = missingOwnerOnly
        ? "id, slug, name, description, kind, agent_id, project_id"
        : "id, slug, name, description, kind, agent_id, project_id, owner_only_write";
      const fallbackInsert = await supabase
        .from("channels")
        .insert(basicPayload)
        .select(fallbackSelect)
        .single();
      createdChannel = fallbackInsert.data as Record<string, unknown> | null;
      insertError = fallbackInsert.error;
    } else {
      insertError = primaryInsert.error;
    }
  } else {
    createdChannel = primaryInsert.data as Record<string, unknown> | null;
  }

  if (insertError || !createdChannel || typeof createdChannel.id !== "string") {
    return NextResponse.json(
      {
        error:
          kind === "general"
            ? "Gagal membuat kanal umum baru."
            : "Gagal membuat kanal divisi baru.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const syncResult = await syncChannelAgentMembers(
    supabase,
    createdChannel.id,
    parsedMembers.members
  );

  if (syncResult.error) {
    await supabase.from("channels").delete().eq("id", createdChannel.id);
    return NextResponse.json(
      { error: syncResult.error },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      channel: {
        ...createdChannel,
        owner_only_write: Boolean(createdChannel.owner_only_write ?? ownerOnlyWrite),
        agent: null,
      },
      member_agent_ids: syncResult.memberAgentIds,
      member_roles: syncResult.memberRoles,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/channels" },
  handleGET
);

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/channels" },
  handlePOST
);

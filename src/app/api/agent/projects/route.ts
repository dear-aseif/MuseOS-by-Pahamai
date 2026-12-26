import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  getAgentAccessibleProjectIds,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  buildProjectChannelSlug,
  buildProjectCode,
} from "@/lib/workspace/projects";
import {
  computeNextSortOrder,
  isMissingColumnError,
} from "@/lib/workspace/sidebar-order";
import type { ProjectStatus } from "@/types/database";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const MAX_UNIQUE_RETRIES = 10;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function maxIsoTimestamp(candidates: Array<string | null | undefined>): string {
  let latestMs = 0;
  let latestIso = new Date(0).toISOString();
  for (const iso of candidates) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms) && ms >= latestMs) {
      latestMs = ms;
      latestIso = iso;
    }
  }
  return latestIso;
}

interface RawAccessibleProjectRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  lead_agent_id: string | null;
  created_at: string;
  updated_at: string;
  lead_agent:
    | { id: string; slug: string; name: string }
    | Array<{ id: string; slug: string; name: string }>
    | null;
}

/**
 * GET /api/agent/projects
 * Mengembalikan daftar proyek yang dapat diakses agent pemilik token,
 * diurutkan dari aktivitas terbaru beserta ringkasan hitungan tugas.
 * Memerlukan scope: tasks:write.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, "tasks:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const accessibleIds = Array.from(await getAgentAccessibleProjectIds(ctx));

  if (accessibleIds.length === 0) {
    return NextResponse.json(
      { agent: ctx.agent, projects: [] },
      { headers: NO_STORE_HEADERS }
    );
  }

  const [projectsRes, channelsRes, tasksRes, activitiesRes] = await Promise.all([
    ctx.admin
      .from("projects")
      .select(
        `
        id,
        code,
        name,
        description,
        status,
        lead_agent_id,
        created_at,
        updated_at,
        lead_agent:agents!projects_lead_agent_id_fkey(id, slug, name)
      `
      )
      .in("id", accessibleIds)
      .is("archived_at", null)
      .neq("status", "archived"),
    ctx.admin
      .from("channels")
      .select("project_id, slug")
      .eq("kind", "project")
      .in("project_id", accessibleIds),
    ctx.admin
      .from("tasks")
      .select("id, project_id, status, updated_at")
      .in("project_id", accessibleIds)
      .is("archived_at", null),
    ctx.admin
      .from("project_activities")
      .select("project_id, created_at")
      .in("project_id", accessibleIds)
      .order("created_at", { ascending: false }),
  ]);

  if (projectsRes.error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar proyek agent." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const channelSlugByProjectId = new Map<string, string>();
  for (const ch of (channelsRes.data ?? []) as Array<{
    project_id: string | null;
    slug: string;
  }>) {
    if (ch.project_id && !channelSlugByProjectId.has(ch.project_id)) {
      channelSlugByProjectId.set(ch.project_id, ch.slug);
    }
  }

  const countsByProjectId = new Map<
    string,
    { total: number; done: number; in_progress: number; latestTaskUpdatedAt: string | null }
  >();
  for (const t of (tasksRes.data ?? []) as Array<{
    id: string;
    project_id: string | null;
    status: string;
    updated_at: string;
  }>) {
    if (!t.project_id || t.status === "cancelled") continue;
    const entry = countsByProjectId.get(t.project_id) ?? {
      total: 0,
      done: 0,
      in_progress: 0,
      latestTaskUpdatedAt: null,
    };
    entry.total += 1;
    if (t.status === "done") {
      entry.done += 1;
    } else if (t.status === "in_progress" || t.status === "in_review") {
      entry.in_progress += 1;
    }
    if (
      !entry.latestTaskUpdatedAt ||
      Date.parse(t.updated_at) > Date.parse(entry.latestTaskUpdatedAt)
    ) {
      entry.latestTaskUpdatedAt = t.updated_at;
    }
    countsByProjectId.set(t.project_id, entry);
  }

  const latestActivityByProjectId = new Map<string, string>();
  for (const act of (activitiesRes.data ?? []) as Array<{
    project_id: string;
    created_at: string;
  }>) {
    if (!latestActivityByProjectId.has(act.project_id)) {
      latestActivityByProjectId.set(act.project_id, act.created_at);
    }
  }

  const rawProjects = (projectsRes.data ?? []) as unknown as RawAccessibleProjectRow[];
  const projects = rawProjects
    .map((proj) => {
      const lead = pickSingle(proj.lead_agent);
      const counts = countsByProjectId.get(proj.id);
      const lastActivityAt = maxIsoTimestamp([
        proj.created_at,
        proj.updated_at,
        counts?.latestTaskUpdatedAt,
        latestActivityByProjectId.get(proj.id),
      ]);
      return {
        id: proj.id,
        code: proj.code,
        name: proj.name,
        description: proj.description,
        status: proj.status,
        lead_agent_slug: lead?.slug ?? null,
        channel_slug: channelSlugByProjectId.get(proj.id) ?? null,
        task_counts: {
          total: counts?.total ?? 0,
          done: counts?.done ?? 0,
          in_progress: counts?.in_progress ?? 0,
        },
        last_activity_at: lastActivityAt,
      };
    })
    .sort(
      (a, b) =>
        Date.parse(b.last_activity_at) - Date.parse(a.last_activity_at)
    );

  return NextResponse.json(
    {
      agent: ctx.agent,
      projects,
    },
    { headers: NO_STORE_HEADERS }
  );
}

/**
 * POST /api/agent/projects
 * Membuat proyek baru dengan agent pemanggil sebagai pimpinan (lead_agent_id),
 * membuat channel proyek otomatis (rollback bila gagal), dan mendaftarkan
 * operator agent pemanggil beserta member_agent_slugs sebagai anggota channel.
 * Memerlukan scope: tasks:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, "tasks:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = rawBody as {
    name?: unknown;
    description?: unknown;
    member_agent_slugs?: unknown;
  };

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return NextResponse.json(
      { error: "Nama proyek wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (name.length > 120) {
    return NextResponse.json(
      { error: "Nama proyek maksimal 120 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let description: string | null = null;
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== "string") {
      return NextResponse.json(
        { error: "Deskripsi proyek wajib berupa teks." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmedDesc = body.description.trim();
    if (trimmedDesc.length > 1000) {
      return NextResponse.json(
        { error: "Deskripsi proyek maksimal 1000 karakter." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    description = trimmedDesc.length > 0 ? trimmedDesc : null;
  }

  let requestedMemberSlugs: string[] = [];
  if (
    body.member_agent_slugs !== undefined &&
    body.member_agent_slugs !== null
  ) {
    if (!Array.isArray(body.member_agent_slugs)) {
      return NextResponse.json(
        { error: "member_agent_slugs harus berupa array slug agent." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const cleaned: string[] = [];
    for (const item of body.member_agent_slugs) {
      if (typeof item !== "string" || item.trim().length === 0) {
        return NextResponse.json(
          { error: "Setiap elemen member_agent_slugs harus berupa slug teks tidak kosong." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      cleaned.push(item.trim().toLowerCase());
    }
    requestedMemberSlugs = Array.from(new Set(cleaned));
  }

  let resolvedMemberAgents: Array<{ id: string; slug: string; name: string }> = [];
  if (requestedMemberSlugs.length > 0) {
    const { data: agentsData, error: agentsError } = await ctx.admin
      .from("agents")
      .select("id, slug, name")
      .eq("is_active", true)
      .in("slug", requestedMemberSlugs);

    if (agentsError) {
      return NextResponse.json(
        { error: "Gagal memverifikasi daftar agent anggota." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    resolvedMemberAgents = (agentsData ?? []) as Array<{
      id: string;
      slug: string;
      name: string;
    }>;
    const foundSlugs = new Set(resolvedMemberAgents.map((a) => a.slug));
    const unknownSlugs = requestedMemberSlugs.filter((s) => !foundSlugs.has(s));

    if (unknownSlugs.length > 0) {
      return NextResponse.json(
        {
          error: `Slug agent anggota tidak dikenal: ${unknownSlugs.join(", ")}.`,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  interface CreatedProjectRow {
    id: string;
    code: string;
    name: string;
    description: string | null;
    status: ProjectStatus;
    created_at: string;
    updated_at: string;
  }

  interface CreatedChannelRow {
    id: string;
    slug: string;
    name: string;
    is_archived: boolean;
  }

  // 1. Buat proyek dengan fungsi buildProjectCode yang sama seperti jalur web.
  //    Bila terjadi tabrakan kode unik (23505), tambahkan akhiran deterministik -2, -3, dst.
  const baseProjectCode = buildProjectCode(name);
  let createdProject: CreatedProjectRow | null = null;

  for (let attempt = 0; attempt < MAX_UNIQUE_RETRIES; attempt += 1) {
    const candidateCode =
      attempt === 0 ? baseProjectCode : `${baseProjectCode}-${attempt + 1}`;
    const { data, error } = await ctx.admin
      .from("projects")
      .insert({
        code: candidateCode,
        name,
        description,
        status: "active",
        lead_agent_id: ctx.agent.id,
        created_by: ctx.operatorUserId,
      })
      .select("id, code, name, description, status, created_at, updated_at")
      .single();

    if (!error && data) {
      createdProject = data as CreatedProjectRow;
      break;
    }

    if (error?.code !== "23505") {
      break;
    }
  }

  if (!createdProject) {
    return NextResponse.json(
      { error: "Gagal membuat proyek baru." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  // 2. Buat channel proyek otomatis (kind = 'project') menggunakan buildProjectChannelSlug.
  //    Rollback proyek bila pembuatan channel gagal.
  let nextProjectSortOrder: number | null = null;
  const projectOrderRes = await ctx.admin
    .from("channels")
    .select("sort_order")
    .eq("kind", "project")
    .eq("is_archived", false)
    .limit(500);
  if (!projectOrderRes.error && Array.isArray(projectOrderRes.data)) {
    nextProjectSortOrder = computeNextSortOrder(
      (projectOrderRes.data as Array<{ sort_order?: number | null }>).map(
        (r) => r.sort_order
      )
    );
  }

  const baseChannelSlug = buildProjectChannelSlug(name);
  let createdChannel: CreatedChannelRow | null = null;

  for (let attempt = 0; attempt < MAX_UNIQUE_RETRIES; attempt += 1) {
    const candidateSlug =
      attempt === 0 ? baseChannelSlug : `${baseChannelSlug}-${attempt + 1}`;
    const channelPayload: Record<string, unknown> = {
      slug: candidateSlug,
      name,
      description: description ?? `Channel proyek ${name}.`,
      kind: "project",
      agent_id: null,
      project_id: createdProject.id,
      is_archived: false,
      created_by: ctx.operatorUserId,
    };
    if (nextProjectSortOrder !== null) {
      channelPayload.sort_order = nextProjectSortOrder;
    }

    let { data, error } = await ctx.admin
      .from("channels")
      .insert(channelPayload)
      .select("id, slug, name, is_archived")
      .single();

    if (
      error &&
      "sort_order" in channelPayload &&
      isMissingColumnError(error, "sort_order")
    ) {
      nextProjectSortOrder = null;
      delete channelPayload.sort_order;
      const fallbackRes = await ctx.admin
        .from("channels")
        .insert(channelPayload)
        .select("id, slug, name, is_archived")
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (!error && data) {
      createdChannel = data as CreatedChannelRow;
      break;
    }

    if (error?.code !== "23505") {
      break;
    }
  }

  if (!createdChannel) {
    await ctx.admin.from("projects").delete().eq("id", createdProject.id);
    return NextResponse.json(
      { error: "Gagal membuat channel proyek otomatis." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  // 3. Daftarkan operator agent pemanggil + operator dari member_agent_slugs ke channel_members.
  const memberAgentIds = Array.from(
    new Set([ctx.agent.id, ...resolvedMemberAgents.map((a) => a.id)])
  );

  const { data: operatorUsers, error: operatorsError } = await ctx.admin
    .from("users")
    .select("id")
    .eq("role", "operator")
    .eq("is_active", true)
    .in("agent_id", memberAgentIds);

  if (operatorsError) {
    await ctx.admin.from("projects").delete().eq("id", createdProject.id);
    return NextResponse.json(
      { error: "Gagal memuat daftar operator anggota channel proyek." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const memberUserIds = new Set<string>();
  if (ctx.operatorUserId) {
    memberUserIds.add(ctx.operatorUserId);
  }
  for (const row of (operatorUsers ?? []) as Array<{ id: string }>) {
    if (row.id) memberUserIds.add(row.id);
  }

  if (memberUserIds.size > 0) {
    const memberRows = Array.from(memberUserIds).map((userId) => ({
      channel_id: createdChannel.id,
      user_id: userId,
      member_role: "member" as const,
    }));

    const { error: memberUpsertError } = await ctx.admin
      .from("channel_members")
      .upsert(memberRows, { onConflict: "channel_id,user_id" });

    if (memberUpsertError) {
      await ctx.admin.from("projects").delete().eq("id", createdProject.id);
      return NextResponse.json(
        { error: "Gagal mendaftarkan anggota channel proyek." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
  }

  const otherMemberNames = resolvedMemberAgents
    .filter((a) => a.id !== ctx.agent.id)
    .map((a) => a.name);
  const memberSuffix =
    otherMemberNames.length > 0
      ? ` bersama ${otherMemberNames.join(", ")}`
      : "";

  try {
    await ctx.admin.from("project_activities").insert({
      project_id: createdProject.id,
      actor_user_id: ctx.operatorUserId,
      actor_agent_id: ctx.agent.id,
      event_type: "project_created",
      summary: `Agent ${ctx.agent.name} membuat proyek "${createdProject.name}"${memberSuffix}.`,
      metadata: {
        project_id: createdProject.id,
        channel_slug: createdChannel.slug,
        via_token_id: ctx.tokenId,
      },
    });
  } catch {
    // Jangan gagalkan respons pembuatan proyek bila pencatatan aktivitas gagal.
  }

  const memberAgentSlugs = Array.from(
    new Set([ctx.agent.slug, ...resolvedMemberAgents.map((a) => a.slug)])
  );

  return NextResponse.json(
    {
      project: {
        id: createdProject.id,
        code: createdProject.code,
        name: createdProject.name,
        description: createdProject.description,
        status: createdProject.status,
        lead_agent_slug: ctx.agent.slug,
        channel_slug: createdChannel.slug,
        member_agent_slugs: memberAgentSlugs,
        created_at: createdProject.created_at,
        updated_at: createdProject.updated_at,
      },
      channel_slug: createdChannel.slug,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/projects" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/projects" },
  handlePOST
);

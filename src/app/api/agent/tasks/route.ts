import { after, NextResponse } from "next/server";
import { labelEventShadow } from "@/lib/server/satpam";
import {
  authenticateAgentRequest,
  getAgentAccessibleProjectIds,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  normalizeTaskRow,
  parseDueDateInput,
  parseTaskPriorityInput,
  TASK_SELECT,
  type RawTaskRow,
} from "@/lib/workspace/tasks";
import type { ProjectStatus } from "@/types/database";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ResolvedProjectRow {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  lead_agent_id: string | null;
}

/**
 * POST /api/agent/tasks
 * Membuat tugas baru pada proyek yang dapat diakses agent pemilik token.
 * Status awal selalu kolom pertama papan ("todo" / Antrian).
 * Memerlukan scope: tasks:write.
 *
 * Pengaman Task 23:
 * - Agent tidak boleh menetapkan risk_category (field risk_category atau
 *   riskCategory ditolak HTTP 400 dengan kode RISK_CATEGORY_FORBIDDEN).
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

  const bodyObj = rawBody as Record<string, unknown>;

  // Tolak secara tegas bila agent mencoba mengirim risk_category saat membuat tugas baru.
  if ("risk_category" in bodyObj || "riskCategory" in bodyObj) {
    return NextResponse.json(
      {
        code: "RISK_CATEGORY_FORBIDDEN",
        error:
          "Agent tidak dapat menetapkan penanda risiko persetujuan (risk_category) melalui API agent.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (
    bodyObj.project_id !== undefined &&
    bodyObj.project_id !== null &&
    typeof bodyObj.project_id !== "string"
  ) {
    return NextResponse.json(
      { error: "Format project_id tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (
    bodyObj.project_code !== undefined &&
    bodyObj.project_code !== null &&
    typeof bodyObj.project_code !== "string"
  ) {
    return NextResponse.json(
      { error: "Format project_code tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const projectIdInput =
    typeof bodyObj.project_id === "string" ? bodyObj.project_id.trim() : "";
  const projectCodeInput =
    typeof bodyObj.project_code === "string" ? bodyObj.project_code.trim() : "";

  if (!projectIdInput && !projectCodeInput) {
    return NextResponse.json(
      { error: "Salah satu dari project_id atau project_code wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (projectIdInput && !UUID_REGEX.test(projectIdInput)) {
    return NextResponse.json(
      { error: "Format project_id tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Validasi judul tugas (batas sama dengan jalur web: wajib, maks 200 karakter)
  const title = typeof bodyObj.title === "string" ? bodyObj.title.trim() : "";
  if (!title) {
    return NextResponse.json(
      { error: "Judul tugas wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul tugas maksimal 200 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Validasi deskripsi opsional (batas sama dengan jalur web: maks 2000 karakter)
  let description: string | null = null;
  if (bodyObj.description !== undefined && bodyObj.description !== null) {
    if (typeof bodyObj.description !== "string") {
      return NextResponse.json(
        { error: "Deskripsi tugas wajib berupa teks." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmedDesc = bodyObj.description.trim();
    if (trimmedDesc.length > 2000) {
      return NextResponse.json(
        { error: "Deskripsi tugas maksimal 2000 karakter." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    description = trimmedDesc.length > 0 ? trimmedDesc : null;
  }

  const { value: priority, error: priorityError } = parseTaskPriorityInput(
    bodyObj.priority
  );
  if (priorityError) {
    return NextResponse.json(
      { error: priorityError },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { value: dueAt, error: dueError } = parseDueDateInput(bodyObj.due_date);
  if (dueError) {
    return NextResponse.json(
      { error: dueError },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (
    bodyObj.assignee_agent_slug !== undefined &&
    bodyObj.assignee_agent_slug !== null &&
    typeof bodyObj.assignee_agent_slug !== "string"
  ) {
    return NextResponse.json(
      { error: "Format assignee_agent_slug tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const assigneeSlugInput =
    typeof bodyObj.assignee_agent_slug === "string"
      ? bodyObj.assignee_agent_slug.trim().toLowerCase()
      : "";

  // Selesaikan proyek dari project_id dan/atau project_code
  let projectById: ResolvedProjectRow | null = null;
  let projectByCode: ResolvedProjectRow | null = null;

  if (projectIdInput) {
    const { data, error } = await ctx.admin
      .from("projects")
      .select("id, code, name, status, lead_agent_id")
      .eq("id", projectIdInput)
      .is("archived_at", null)
      .maybeSingle();
    if (error) {
      return NextResponse.json(
        { error: "Gagal memeriksa proyek tujuan." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    projectById = (data as ResolvedProjectRow | null) ?? null;
  }

  if (projectCodeInput) {
    const { data, error } = await ctx.admin
      .from("projects")
      .select("id, code, name, status, lead_agent_id")
      .eq("code", projectCodeInput)
      .is("archived_at", null)
      .maybeSingle();
    if (error) {
      return NextResponse.json(
        { error: "Gagal memeriksa proyek tujuan." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    projectByCode = (data as ResolvedProjectRow | null) ?? null;
  }

  let project: ResolvedProjectRow | null = null;
  if (projectIdInput && projectCodeInput) {
    if (!projectById && !projectByCode) {
      return NextResponse.json(
        { error: "Proyek tidak ditemukan." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (!projectById || !projectByCode || projectById.id !== projectByCode.id) {
      return NextResponse.json(
        { error: "project_id dan project_code tidak merujuk ke proyek yang sama." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    project = projectById;
  } else {
    project = projectById ?? projectByCode;
    if (!project) {
      return NextResponse.json(
        { error: "Proyek tidak ditemukan." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
  }

  // Periksa hak akses agent pemanggil ke proyek tujuan
  const accessibleProjectIds = await getAgentAccessibleProjectIds(ctx);
  if (!accessibleProjectIds.has(project.id)) {
    return NextResponse.json(
      { error: "Proyek berada di luar jangkauan akses agent ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (project.status === "archived") {
    return NextResponse.json(
      { error: "Proyek sudah diarsipkan dan tidak dapat ditambah tugas baru." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Selesaikan agent penanggung jawab (bawaan = agent pemanggil)
  let assigneeAgent: { id: string; slug: string; name: string } = {
    id: ctx.agent.id,
    slug: ctx.agent.slug,
    name: ctx.agent.name,
  };

  if (assigneeSlugInput && assigneeSlugInput !== ctx.agent.slug) {
    const { data: agentRow, error: agentErr } = await ctx.admin
      .from("agents")
      .select("id, slug, name")
      .eq("slug", assigneeSlugInput)
      .eq("is_active", true)
      .maybeSingle();

    if (agentErr || !agentRow) {
      return NextResponse.json(
        { error: `Agent penanggung jawab tidak dikenal: ${assigneeSlugInput}.` },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    assigneeAgent = agentRow as { id: string; slug: string; name: string };
  }

  // Pastikan agent penanggung jawab adalah pimpinan atau anggota channel proyek ini
  const allowedAgentIds = new Set<string>();
  if (project.lead_agent_id) {
    allowedAgentIds.add(project.lead_agent_id);
  }

  const { data: projectChannels } = await ctx.admin
    .from("channels")
    .select("id")
    .eq("kind", "project")
    .eq("project_id", project.id);

  const projectChannelIds = ((projectChannels ?? []) as Array<{ id: string }>).map(
    (c) => c.id
  );
  if (projectChannelIds.length > 0) {
    const { data: memberRows } = await ctx.admin
      .from("channel_members")
      .select("user_id")
      .in("channel_id", projectChannelIds);

    const memberUserIds = Array.from(
      new Set(((memberRows ?? []) as Array<{ user_id: string }>).map((m) => m.user_id))
    );
    if (memberUserIds.length > 0) {
      const { data: memberUsers } = await ctx.admin
        .from("users")
        .select("agent_id")
        .eq("is_active", true)
        .in("id", memberUserIds);

      for (const u of (memberUsers ?? []) as Array<{ agent_id: string | null }>) {
        if (u.agent_id) allowedAgentIds.add(u.agent_id);
      }
    }
  }

  if (!allowedAgentIds.has(assigneeAgent.id)) {
    return NextResponse.json(
      {
        error:
          "Agent yang ditugaskan harus merupakan pimpinan atau anggota proyek ini.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Insert tugas baru dengan status awal "todo" (kolom pertama papan: Antrian).
  // Trigger database trg_tasks_sync_agent_inbox otomatis membuat baris Inbox agent.
  const { data: insertedTask, error: insertError } = await ctx.admin
    .from("tasks")
    .insert({
      project_id: project.id,
      agent_id: assigneeAgent.id,
      created_by: ctx.operatorUserId,
      title,
      description,
      status: "todo",
      priority,
      risk_category: null,
      due_at: dueAt,
    })
    .select(TASK_SELECT)
    .single();

  if (insertError || !insertedTask) {
    return NextResponse.json(
      { error: "Gagal membuat tugas baru pada proyek ini." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const createdTask = normalizeTaskRow(insertedTask as unknown as RawTaskRow);

  try {
    await ctx.admin.from("project_activities").insert({
      project_id: project.id,
      actor_user_id: ctx.operatorUserId,
      actor_agent_id: ctx.agent.id,
      event_type: "task_created",
      summary: `Agent ${ctx.agent.name} membuat tugas "${createdTask.title}" untuk ${assigneeAgent.name}.`,
      metadata: {
        task_id: createdTask.id,
        agent_id: createdTask.agent_id,
        via_token_id: ctx.tokenId,
      },
    });
  } catch {
    // Jangan gagalkan respons pembuatan tugas bila pencatatan aktivitas gagal.
  }

  after(() =>
    labelEventShadow({
      eventType: "tugas_baru",
      eventId: createdTask.id,
      senderLabel: ctx.agent.slug,
      content: `Tugas untuk ${assigneeAgent.slug}: ${createdTask.title}`,
    })
  );

  return NextResponse.json(
    {
      task: {
        ...createdTask,
        project_code: project.code,
        assignee_agent_slug: createdTask.agent?.slug ?? assigneeAgent.slug,
      },
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/tasks" },
  handlePOST
);
/**
 * GET /api/agent/tasks?project_id=&status=&assignee=me&q=&limit=
 * Daftar tugas proyek yang dapat diakses agent. Scope tasks:write.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, "tasks:write");
  if (!auth.ok) return auth.response;
  const { ctx } = auth;
  const url = new URL(request.url);
  const accessibleIds = await getAgentAccessibleProjectIds(ctx);
  // S-03: saring ulang ID akses ke proyek yang belum diarsipkan
  // (archived_at kosong dan status bukan archived), karena cabang
  // channel_members pada getAgentAccessibleProjectIds belum menyaringnya.
  // Gagal memeriksa = gagal tertutup.
  let projectIds = new Set<string>();
  if (accessibleIds.size > 0) {
    const { data: liveProjects, error: liveError } = await ctx.admin
      .from("projects")
      .select("id")
      .in("id", [...accessibleIds])
      .is("archived_at", null)
      .neq("status", "archived");
    if (liveError) return NextResponse.json({ error: "Gagal memeriksa proyek yang dapat diakses." }, { status: 500, headers: NO_STORE_HEADERS });
    projectIds = new Set((liveProjects ?? []).map((row) => row.id));
  }
  if (projectIds.size === 0) return NextResponse.json({ agent: ctx.agent, tasks: [] }, { headers: NO_STORE_HEADERS });
  const limitRaw = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;
  let query = ctx.admin.from("tasks").select(TASK_SELECT).in("project_id", [...projectIds]).is("archived_at", null).order("updated_at", { ascending: false }).limit(limit);
  const projectId = url.searchParams.get("project_id");
  if (projectId) { if (!projectIds.has(projectId)) return NextResponse.json({ agent: ctx.agent, tasks: [] }, { headers: NO_STORE_HEADERS }); query = query.eq("project_id", projectId); }
  const status = url.searchParams.get("status");
  if (status) query = query.eq("status", status);
  if (url.searchParams.get("assignee") === "me") query = query.eq("agent_id", ctx.agent.id);
  const q = url.searchParams.get("q")?.trim();
  if (q) query = query.ilike("title", `%${q.replace(/[%_]/g, "")}%`);
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "Gagal membaca tugas." }, { status: 500, headers: NO_STORE_HEADERS });
  const tasks = ((data ?? []) as unknown as RawTaskRow[]).map(normalizeTaskRow);
  return NextResponse.json({ agent: ctx.agent, tasks }, { headers: NO_STORE_HEADERS });
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/tasks" },
  handleGET
);

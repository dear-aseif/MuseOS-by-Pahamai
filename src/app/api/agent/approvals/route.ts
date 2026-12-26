import { after, NextResponse } from "next/server";
import { labelEventShadow } from "@/lib/server/satpam";
import {
  authenticateAgentRequest,
  getAgentAccessibleProjectIds,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  fetchAgentApprovalsWithAudit,
  VALID_APPROVAL_CATEGORIES,
  VALID_APPROVAL_STATUSES,
  type ApprovalCategory,
  type ApprovalStatus,
} from "@/lib/workspace/approvals";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { notifyOwnersNewApproval } from "@/lib/server/push";

export const dynamic = "force-dynamic";

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 100;

/**
 * GET /api/agent/approvals
 * Mengembalikan daftar pengajuan persetujuan HANYA milik agent pemilik token beserta status terbaru,
 * keputusan/catatan Owner, dan jejak auditnya.
 * Mendukung filter opsional: ?status=...&category=...&limit=...
 * Memerlukan salah satu scope: approvals:write atau inbox:read.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, [
    "approvals:write",
    "inbox:read",
  ]);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const url = new URL(request.url);
  const rawStatus = url.searchParams.get("status")?.trim() ?? "";
  const rawCategory = url.searchParams.get("category")?.trim() ?? "";
  const rawLimit = url.searchParams.get("limit")?.trim() ?? "";

  let statusFilter: ApprovalStatus | undefined;
  if (rawStatus !== "") {
    if (!VALID_APPROVAL_STATUSES.has(rawStatus)) {
      return NextResponse.json(
        {
          error:
            "Filter status tidak valid (pending, approved, rejected, revision_requested, cancelled).",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    statusFilter = rawStatus as ApprovalStatus;
  }

  let categoryFilter: ApprovalCategory | undefined;
  if (rawCategory !== "") {
    if (!VALID_APPROVAL_CATEGORIES.has(rawCategory)) {
      return NextResponse.json(
        { error: "Filter kategori pengajuan tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    categoryFilter = rawCategory as ApprovalCategory;
  }

  let limit = DEFAULT_LIST_LIMIT;
  if (rawLimit !== "") {
    if (!/^\d+$/.test(rawLimit)) {
      return NextResponse.json(
        { error: "Parameter limit harus berupa bilangan bulat positif." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const parsed = Number.parseInt(rawLimit, 10);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      return NextResponse.json(
        { error: "Parameter limit harus minimal 1." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    limit = Math.min(parsed, MAX_LIST_LIMIT);
  }

  const { approvals, pendingCount, error } = await fetchAgentApprovalsWithAudit(
    ctx.admin,
    ctx.agent.id,
    {
      status: statusFilter,
      category: categoryFilter,
      limit,
    }
  );

  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar pengajuan persetujuan agent." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      agent: ctx.agent,
      approvals,
      pendingCount,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

/**
 * POST /api/agent/approvals
 * Mengajukan permintaan persetujuan baru ke Owner atas nama agent pemilik token,
 * dengan status awal Menunggu ('pending') dan catatan jejak audit awal ('submitted').
 * Memerlukan scope: approvals:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, "approvals:write");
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

  const body = rawBody as {
    title?: unknown;
    category?: unknown;
    description?: unknown;
    task_id?: unknown;
  };

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category =
    typeof body.category === "string" ? body.category.trim() : "";
  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  const taskId =
    typeof body.task_id === "string" && body.task_id.trim() !== ""
      ? body.task_id.trim()
      : null;

  if (!title) {
    return NextResponse.json(
      { error: "Judul pengajuan persetujuan wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul pengajuan maksimal 200 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (!VALID_APPROVAL_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: "Kategori pengajuan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (!description) {
    return NextResponse.json(
      { error: "Keterangan pengajuan wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let resolvedProjectId: string | null = null;
  if (taskId) {
    const { data: taskRow } = await ctx.admin
      .from("tasks")
      .select("id, project_id, agent_id")
      .eq("id", taskId)
      .is("archived_at", null)
      .maybeSingle();

    const accessibleProjects = await getAgentAccessibleProjectIds(ctx);
    const canAccessTask =
      Boolean(taskRow) &&
      (taskRow?.agent_id === ctx.agent.id ||
        (taskRow?.project_id ? accessibleProjects.has(taskRow.project_id) : false));

    if (!taskRow || !canAccessTask) {
      return NextResponse.json(
        { error: "Tugas yang ditautkan tidak ditemukan atau di luar jangkauan agent ini." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    // S-03: approval tidak boleh ditautkan ke proyek terarsip, termasuk
    // bila tugasnya milik agent ini sendiri atau ID proyek terarsip lolos
    // dari getAgentAccessibleProjectIds. Gagal memeriksa = gagal tertutup.
    if (taskRow.project_id) {
      const { data: liveProject, error: liveError } = await ctx.admin
        .from("projects")
        .select("id")
        .eq("id", taskRow.project_id)
        .is("archived_at", null)
        .neq("status", "archived")
        .maybeSingle();
      if (liveError) {
        return NextResponse.json(
          { error: "Gagal memeriksa proyek tugas yang ditautkan." },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
      if (!liveProject) {
        return NextResponse.json(
          { error: "Tugas yang ditautkan berada di proyek terarsip." },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }
    resolvedProjectId = taskRow.project_id;
  }

  const { data: inserted, error: insertError } = await ctx.admin
    .from("approvals")
    .insert({
      agent_id: ctx.agent.id,
      project_id: resolvedProjectId,
      task_id: taskId,
      requested_by: ctx.operatorUserId,
      title,
      category: category as ApprovalCategory,
      description,
      status: "pending",
    })
    .select(
      "id, agent_id, project_id, task_id, title, category, description, status, created_at"
    )
    .maybeSingle();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal menyimpan pengajuan persetujuan." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  await ctx.admin.from("approval_audit_logs").insert({
    approval_id: inserted.id,
    agent_id: ctx.agent.id,
    actor_user_id: ctx.operatorUserId,
    action: "submitted",
    note: `Diajukan oleh Agent ${ctx.agent.name} melalui API (${ctx.tokenLabel}).`,
  });

  await notifyOwnersNewApproval({
    id: inserted.id,
    title,
    category: category as ApprovalCategory,
  });

  after(() =>
    labelEventShadow({
      eventType: "kartu_persetujuan",
      eventId: inserted.id,
      senderLabel: ctx.agent.slug,
      content: `${title}. ${description}`,
    })
  );

  return NextResponse.json(
    { approval: inserted },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/approvals" },
  handleGET
);

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/approvals" },
  handlePOST
);

import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { recordProjectActivity } from "@/lib/workspace/handoffs";
import {
  buildProjectChannelSlug,
  buildProjectCode,
  fetchVisibleProjects,
} from "@/lib/workspace/projects";
import {
  computeNextSortOrder,
  isMissingColumnError,
} from "@/lib/workspace/sidebar-order";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const { projects, error } = await fetchVisibleProjects(supabase);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar proyek." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { projects },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

async function handlePOST(request: NextRequest) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat membuat proyek." },
      { status: 403 }
    );
  }

  let body: { name?: unknown; description?: unknown; agentIds?: unknown };
  try {
    body = (await request.json()) as {
      name?: unknown;
      description?: unknown;
      agentIds?: unknown;
    };
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return NextResponse.json(
      { error: "Nama proyek wajib diisi." },
      { status: 400 }
    );
  }
  if (name.length > 120) {
    return NextResponse.json(
      { error: "Nama proyek maksimal 120 karakter." },
      { status: 400 }
    );
  }

  const description =
    typeof body.description === "string" && body.description.trim().length > 0
      ? body.description.trim().slice(0, 1000)
      : null;

  const agentIds = Array.isArray(body.agentIds)
    ? Array.from(
        new Set(
          body.agentIds.filter(
            (id): id is string => typeof id === "string" && id.trim().length > 0
          )
        )
      )
    : [];

  const projectCode = buildProjectCode(name);
  const channelSlug = buildProjectChannelSlug(name);

  // 1. Buat proyek
  const { data: createdProject, error: projectError } = await supabase
    .from("projects")
    .insert({
      code: projectCode,
      name,
      description,
      status: "active",
      lead_agent_id: null,
      created_by: user.id,
    })
    .select("id, code, name, description, status, created_at, updated_at")
    .single();

  if (projectError || !createdProject) {
    return NextResponse.json(
      { error: "Gagal membuat proyek baru." },
      { status: 500 }
    );
  }

  // 2. Buat channel proyek otomatis (kind = 'project') di paling bawah bagian Proyek
  let nextProjectSortOrder: number | null = null;
  const projectOrderRes = await supabase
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

  const projectChannelInsert: Record<string, unknown> = {
    slug: channelSlug,
    name,
    description: description ?? `Channel proyek ${name}.`,
    kind: "project",
    agent_id: null,
    project_id: createdProject.id,
    is_archived: false,
    created_by: user.id,
  };
  if (nextProjectSortOrder !== null) {
    projectChannelInsert.sort_order = nextProjectSortOrder;
  }

  let { data: createdChannel, error: channelError } = await supabase
    .from("channels")
    .insert(projectChannelInsert)
    .select("id, slug, name, is_archived")
    .single();

  if (
    channelError &&
    "sort_order" in projectChannelInsert &&
    isMissingColumnError(channelError, "sort_order")
  ) {
    delete projectChannelInsert.sort_order;
    const fallbackRes = await supabase
      .from("channels")
      .insert(projectChannelInsert)
      .select("id, slug, name, is_archived")
      .single();
    createdChannel = fallbackRes.data;
    channelError = fallbackRes.error;
  }

  if (channelError || !createdChannel) {
    // Rollback proyek bila pembuatan channel gagal
    await supabase.from("projects").delete().eq("id", createdProject.id);
    return NextResponse.json(
      { error: "Gagal membuat channel proyek otomatis." },
      { status: 500 }
    );
  }

  // 3. Tambahkan operator dari agent terpilih sebagai anggota channel proyek
  if (agentIds.length > 0) {
    const { data: operatorUsers } = await supabase
      .from("users")
      .select("id")
      .eq("role", "operator")
      .eq("is_active", true)
      .in("agent_id", agentIds);

    const memberRows = ((operatorUsers ?? []) as Array<{ id: string }>).map(
      (u) => ({
        channel_id: createdChannel.id,
        user_id: u.id,
        member_role: "member" as const,
      })
    );

    if (memberRows.length > 0) {
      await supabase
        .from("channel_members")
        .upsert(memberRows, { onConflict: "channel_id,user_id" });
    }
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const fullProject = projects.find((p) => p.id === createdProject.id) ?? null;

  const memberNames =
    fullProject && fullProject.member_agents.length > 0
      ? ` dengan anggota ${fullProject.member_agents.map((a) => a.name).join(", ")}`
      : "";

  await recordProjectActivity(supabase, {
    projectId: createdProject.id,
    actorUserId: user.id,
    actorAgentId: null,
    eventType: "project_created",
    summary: `Membuat proyek "${createdProject.name}"${memberNames}.`,
    metadata: { project_id: createdProject.id },
  });

  return NextResponse.json(
    { project: fullProject },
    { status: 201, headers: { "Cache-Control": "private, no-store" } }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/projects" },
  handlePOST
);

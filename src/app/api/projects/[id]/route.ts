import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { recordProjectActivity } from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function handlePATCH(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengubah atau mengarsipkan proyek." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const { data: existingProject } = await supabase
    .from("projects")
    .select("id, name, description, status, archived_at")
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();

  if (!existingProject) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan." },
      { status: 404 }
    );
  }

  let body: {
    action?: unknown;
    name?: unknown;
    description?: unknown;
    agentIds?: unknown;
  };
  try {
    body = (await request.json()) as {
      action?: unknown;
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

  // Ambil channel proyek terkait
  const { data: projectChannel } = await supabase
    .from("channels")
    .select("id")
    .eq("project_id", id)
    .eq("kind", "project")
    .maybeSingle();

  // Mode arsip: tandai archived_at dan status 'archived' tanpa menghapus kanal/pesan proyek
  if (body.action === "archive") {
    const archivedAt = new Date().toISOString();
    const { data: archivedRow, error: archiveProjErr } = await supabase
      .from("projects")
      .update({ status: "archived", archived_at: archivedAt })
      .eq("id", id)
      .is("archived_at", null)
      .select("id, name, archived_at")
      .maybeSingle();

    if (archiveProjErr || !archivedRow) {
      return NextResponse.json(
        { error: "Gagal mengarsipkan proyek." },
        { status: archiveProjErr ? 500 : 404 }
      );
    }

    await recordProjectActivity(supabase, {
      projectId: id,
      actorUserId: user.id,
      actorAgentId: null,
      eventType: "project_archived",
      summary: `Mengarsipkan papan proyek "${existingProject.name}".`,
      metadata: { project_id: id, archived_at: archivedRow.archived_at },
    });

    return NextResponse.json(
      {
        deletedId: archivedRow.id,
        archivedId: archivedRow.id,
        archivedAt: archivedRow.archived_at,
      },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  // Mode ubah nama, deskripsi, dan anggota
  const nextName =
    typeof body.name === "string" ? body.name.trim() : existingProject.name;
  if (!nextName) {
    return NextResponse.json(
      { error: "Nama proyek wajib diisi." },
      { status: 400 }
    );
  }
  if (nextName.length > 120) {
    return NextResponse.json(
      { error: "Nama proyek maksimal 120 karakter." },
      { status: 400 }
    );
  }

  const nextDescription =
    body.description === undefined
      ? existingProject.description
      : typeof body.description === "string" && body.description.trim().length > 0
        ? body.description.trim().slice(0, 1000)
        : null;

  const { error: updateProjErr } = await supabase
    .from("projects")
    .update({
      name: nextName,
      description: nextDescription,
    })
    .eq("id", id);

  if (updateProjErr) {
    return NextResponse.json(
      { error: "Gagal menyimpan perubahan proyek." },
      { status: 500 }
    );
  }

  if (nextName !== existingProject.name) {
    await recordProjectActivity(supabase, {
      projectId: id,
      actorUserId: user.id,
      actorAgentId: null,
      eventType: "project_renamed",
      summary: `Mengubah nama proyek dari "${existingProject.name}" menjadi "${nextName}".`,
      metadata: { old_name: existingProject.name, new_name: nextName },
    });
  }

  if (projectChannel) {
    await supabase
      .from("channels")
      .update({
        name: nextName,
        description: nextDescription ?? `Channel proyek ${nextName}.`,
      })
      .eq("id", projectChannel.id);

    // Sinkronkan anggota channel proyek bila agentIds dikirim
    if (Array.isArray(body.agentIds)) {
      const targetAgentIds = Array.from(
        new Set(
          body.agentIds.filter(
            (aid): aid is string =>
              typeof aid === "string" && aid.trim().length > 0
          )
        )
      );

      let desiredUserIds: string[] = [];
      if (targetAgentIds.length > 0) {
        const { data: operatorUsers } = await supabase
          .from("users")
          .select("id")
          .eq("role", "operator")
          .eq("is_active", true)
          .in("agent_id", targetAgentIds);

        desiredUserIds = ((operatorUsers ?? []) as Array<{ id: string }>).map(
          (u) => u.id
        );
      }

      const { data: currentMembers } = await supabase
        .from("channel_members")
        .select("user_id")
        .eq("channel_id", projectChannel.id);

      const currentUserIds = (
        (currentMembers ?? []) as Array<{ user_id: string }>
      ).map((m) => m.user_id);

      const desiredSet = new Set(desiredUserIds);
      const currentSet = new Set(currentUserIds);

      const toRemove = currentUserIds.filter((uid) => !desiredSet.has(uid));
      const toAdd = desiredUserIds.filter((uid) => !currentSet.has(uid));

      // Petakan user_id -> nama agent untuk kalimat aktivitas
      const changedUserIds = Array.from(new Set([...toRemove, ...toAdd]));
      const agentNameByUserId = new Map<string, string>();
      if (changedUserIds.length > 0) {
        const { data: changedUsers } = await supabase
          .from("users")
          .select("id, agent:agents(name)")
          .in("id", changedUserIds);

        for (const row of (changedUsers ?? []) as Array<{
          id: string;
          agent: { name: string } | { name: string }[] | null;
        }>) {
          const ag = Array.isArray(row.agent) ? row.agent[0] : row.agent;
          if (ag?.name) {
            agentNameByUserId.set(row.id, ag.name);
          }
        }
      }

      if (toRemove.length > 0) {
        await supabase
          .from("channel_members")
          .delete()
          .eq("channel_id", projectChannel.id)
          .in("user_id", toRemove);

        const removedNames = toRemove
          .map((uid) => agentNameByUserId.get(uid) ?? "Anggota")
          .join(", ");
        await recordProjectActivity(supabase, {
          projectId: id,
          actorUserId: user.id,
          actorAgentId: null,
          eventType: "member_removed",
          summary: `Mengeluarkan ${removedNames} dari anggota proyek.`,
          metadata: { removed_user_ids: toRemove },
        });
      }

      if (toAdd.length > 0) {
        await supabase.from("channel_members").upsert(
          toAdd.map((uid) => ({
            channel_id: projectChannel.id,
            user_id: uid,
            member_role: "member" as const,
          })),
          { onConflict: "channel_id,user_id" }
        );

        const addedNames = toAdd
          .map((uid) => agentNameByUserId.get(uid) ?? "Anggota")
          .join(", ");
        await recordProjectActivity(supabase, {
          projectId: id,
          actorUserId: user.id,
          actorAgentId: null,
          eventType: "member_added",
          summary: `Menambahkan ${addedNames} sebagai anggota proyek.`,
          metadata: { added_user_ids: toAdd },
        });
      }
    }
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const updated = projects.find((p) => p.id === id) ?? null;

  return NextResponse.json(
    { project: updated },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

async function handleDELETE(_request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat menghapus proyek." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const archivedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("projects")
    .update({ archived_at: archivedAt, status: "archived" })
    .eq("id", id)
    .is("archived_at", null)
    .select("id, name, archived_at")
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau gagal diarsipkan." },
      { status: error ? 500 : 404 }
    );
  }

  await recordProjectActivity(supabase, {
    projectId: data.id,
    actorUserId: user.id,
    actorAgentId: null,
    eventType: "project_archived",
    summary: `Mengarsipkan papan proyek "${data.name}".`,
    metadata: { project_id: data.id, archived_at: data.archived_at },
  });

  return NextResponse.json(
    { deletedId: data.id, archivedId: data.id, archivedAt: data.archived_at },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]" },
  handlePATCH
);
export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]" },
  handleDELETE
);

import { NextResponse } from "next/server";
import { authenticateAgentRequest, getAgentAccessibleProjectIds, NO_STORE_HEADERS } from "@/lib/agent-api/auth";
import { withApiErrorLogging } from "@/lib/server/error-log";
export const dynamic = "force-dynamic";
/** GET /api/agent/search?q= kata kunci di tugas, proyek, konteks bersama. */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, "tasks:write");
  if (!auth.ok) return auth.response;
  const { ctx } = auth;
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ error: "q minimal 2 karakter." }, { status: 400, headers: NO_STORE_HEADERS });
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const accessibleIds = await getAgentAccessibleProjectIds(ctx);
  // S-03: getAgentAccessibleProjectIds dapat mengikutsertakan proyek
  // terarsip lewat cabang channel_members. Saring ulang di sini ke proyek
  // yang belum diarsipkan (archived_at kosong dan status bukan archived)
  // sebelum ID-nya dipakai mencari tugas/proyek. Gagal memeriksa = gagal
  // tertutup, bukan membuka proyek terarsip.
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
  const [tasks, projects, context] = await Promise.all([
    projectIds.size ? ctx.admin.from("tasks").select("id,project_id,title,status,due_at").in("project_id", [...projectIds]).ilike("title", like).is("archived_at", null).limit(20) : Promise.resolve({ data: [] }),
    projectIds.size ? ctx.admin.from("projects").select("id,code,name,status").in("id", [...projectIds]).ilike("name", like).is("archived_at", null).neq("status", "archived").limit(20) : Promise.resolve({ data: [] }),
    ctx.admin.from("shared_contexts").select("id,title,category,updated_at").ilike("title", like).limit(20),
  ]);
  return NextResponse.json({ agent: ctx.agent, q, tasks: tasks.data ?? [], projects: projects.data ?? [], context: context.data ?? [] }, { headers: NO_STORE_HEADERS });
}
export const GET = withApiErrorLogging({ source: "agent_api", route: "/api/agent/search" }, handleGET);

import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchAgentsConnectionProbe } from "@/lib/supabase/probe";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

async function handleGET() {
  // Middleware sudah menolak pengguna belum login (401). Probe memakai kunci server
  // sehingga dibatasi hanya untuk Owner.
  const { profile } = await getCurrentProfile();
  if (profile?.role !== "owner") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const probe = await fetchAgentsConnectionProbe();

  const statusCode = probe.state === "error" ? 503 : 200;

  return NextResponse.json(
    {
      app: "MuseOS",
      status: probe.state,
      message: probe.message,
      agentCount: probe.agents.length,
      agents: probe.agents.map((agent) => ({
        slug: agent.slug,
        name: agent.name,
        division: agent.division,
        brandColor: agent.brand_color,
        isOrchestrator: agent.is_orchestrator,
      })),
      latencyMs: probe.latencyMs,
      checkedAt: probe.checkedAt,
    },
    { status: statusCode }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/health" },
  handleGET
);

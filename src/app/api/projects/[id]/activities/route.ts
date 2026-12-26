import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchProjectActivities } from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function handleGET(_request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const { id } = await context.params;
  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === id) ?? null;

  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  const { activities, error } = await fetchProjectActivities(supabase, project.id);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat garis waktu proyek." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { activities },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/activities" },
  handleGET
);

import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  buildVmMonitorAgentActionUrl,
  getVmMonitorUrl,
  isValidVmMonitorAgentSlug,
  type VmMonitorAgentAction,
} from "@/lib/server/vm-monitor";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

function resolveAction(
  request: Request,
  defaultAction: VmMonitorAgentAction
): VmMonitorAgentAction | null {
  const raw = new URL(request.url).searchParams.get("action")?.trim();
  if (!raw) return defaultAction;
  if (raw === "summary" || raw === "refresh") return raw;
  return null;
}

/**
 * Proksi server-side khusus Owner untuk mengambil ringkasan (`/summary`)
 * atau memicu segarkan (`/refresh`) monitor VM satu agent.
 * `VM_MONITOR_URL` beserta kuncinya tetap di server dan tidak pernah bocor ke browser.
 */
async function handleAgentVmMonitor(
  request: Request,
  context: RouteContext,
  defaultAction: VmMonitorAgentAction
) {
  const { user, profile } = await getCurrentProfile();
  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat membuka monitor VM." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const { slug } = await context.params;
  if (!isValidVmMonitorAgentSlug(slug)) {
    return NextResponse.json(
      { error: "Slug agent tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const action = resolveAction(request, defaultAction);
  if (!action) {
    return NextResponse.json(
      { error: "Aksi monitor tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const configuredUrl = await getVmMonitorUrl();
  if (!configuredUrl) {
    return NextResponse.json(
      { error: "Monitor VM belum terkonfigurasi." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const upstreamUrl = buildVmMonitorAgentActionUrl(configuredUrl, slug, action);
  if (!upstreamUrl) {
    return NextResponse.json(
      { error: "Konfigurasi monitor VM tidak valid." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: "GET",
      redirect: "manual",
      headers: { Accept: "application/json" },
    });
  } catch {
    return NextResponse.json(
      { error: "Monitor VM tidak dapat dihubungi." },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  if (!upstream.ok) {
    return NextResponse.json(
      { error: "Monitor VM mengembalikan respons tidak valid." },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return NextResponse.json(
      { error: "Respons monitor VM tidak dapat dibaca." },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(payload, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/vm-monitor/agent/[slug]" },
  (request: Request, context: RouteContext) =>
    handleAgentVmMonitor(request, context, "summary")
);

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/vm-monitor/agent/[slug]" },
  (request: Request, context: RouteContext) =>
    handleAgentVmMonitor(request, context, "refresh")
);

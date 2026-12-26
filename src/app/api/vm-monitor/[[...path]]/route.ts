import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  buildVmMonitorUpstreamUrl,
  getVmMonitorUrl,
  rewriteVmMonitorHtml,
} from "@/lib/server/vm-monitor";
import { VM_MONITOR_CSP } from "@/lib/server/csp";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ path?: string[] }>;
}

/**
 * GET /api/vm-monitor[/...]
 * Proksi server-side khusus Owner ke halaman Monitor Resource VM.
 * VM_MONITOR_URL beserta kuncinya hanya hidup di server: tidak masuk
 * DOM, riwayat browser, atau header yang terlihat klien (S-13).
 */
async function handleGET(request: Request, context: RouteContext) {
  const { user, profile } = await getCurrentProfile();
  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat membuka monitor VM." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const configuredUrl = await getVmMonitorUrl();
  if (!configuredUrl) {
    return NextResponse.json(
      { error: "Monitor VM belum terkonfigurasi." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const { path = [] } = await context.params;
  const upstreamUrl = buildVmMonitorUpstreamUrl(
    configuredUrl,
    path,
    new URL(request.url).searchParams
  );
  if (!upstreamUrl) {
    return NextResponse.json(
      { error: "Konfigurasi monitor VM tidak valid." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: "GET",
      redirect: "manual",
      headers: { Accept: request.headers.get("accept") ?? "*/*" },
    });
  } catch {
    return NextResponse.json(
      { error: "Monitor VM tidak dapat dihubungi." },
      { status: 502, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const contentType = upstream.headers.get("content-type") ?? "text/html; charset=utf-8";
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });

  if (contentType.includes("text/html")) {
    // HTML upstream same-origin dibatasi CSP khusus monitor: tidak ada
    // jalur keluar ke origin lain, hanya boleh di-frame halaman sendiri.
    headers.set("Content-Security-Policy", VM_MONITOR_CSP);
    const html = await upstream.text();
    return new Response(rewriteVmMonitorHtml(html, configuredUrl), {
      status: upstream.status,
      headers,
    });
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/vm-monitor" },
  handleGET
);

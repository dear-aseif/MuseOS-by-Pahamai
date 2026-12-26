"use client";

import {
  buildPreviewSearchResults,
  PREVIEW_AGENT_PRESENCE,
  PREVIEW_AGENT_VM_SUMMARY_BY_SLUG,
  PREVIEW_ALL_TOKENS,
  PREVIEW_APPROVALS,
  PREVIEW_BOARD_TASKS_BY_PROJECT,
  PREVIEW_CHANNEL_ACTIVITIES,
  PREVIEW_CHANNEL_UNREAD,
  PREVIEW_DASHBOARD_DATA,
  PREVIEW_DM_SUMMARIES,
  PREVIEW_LEO_VM_SUMMARY,
  PREVIEW_MESSAGES_BY_SLUG,
  PREVIEW_NOTIFICATIONS_DATA,
  PREVIEW_NOW_ISO,
  PREVIEW_PROJECTS,
  PREVIEW_ROUTINE_GENERATED_TASKS,
  PREVIEW_ROUTINE_RUNS,
  PREVIEW_ROUTINE_TEMPLATES,
  PREVIEW_SHARED_CONTEXT_ENTRIES,
  PREVIEW_TODAY_WITA,
} from "@/lib/preview/fixtures";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const READONLY_ERROR_BODY = {
  error:
    "Mode pratinjau hanya lihat (data contoh). Perubahan tidak disimpan.",
  preview_readonly: true,
};

function handleMockApiRequest(url: URL, method: string): Response {
  const { pathname, searchParams } = url;

  // Tegas tolak seluruh aksi tulis/ubah/hapus agar pratinjau tidak pernah
  // pura-pura berhasil jika ada tombol mutasi yang terpanggil.
  if (method !== "GET" && method !== "HEAD") {
    return jsonResponse(READONLY_ERROR_BODY, 403);
  }

  if (pathname === "/api/presence") {
    return jsonResponse({ ok: true, agents: PREVIEW_AGENT_PRESENCE });
  }

  if (pathname === "/api/dashboard") {
    return jsonResponse(PREVIEW_DASHBOARD_DATA);
  }

  if (pathname === "/api/notifications") {
    return jsonResponse({
      badgeCount: PREVIEW_NOTIFICATIONS_DATA.badgeCount,
      unreadCount: PREVIEW_NOTIFICATIONS_DATA.unreadCount,
      unreadCompletionsCount: PREVIEW_NOTIFICATIONS_DATA.unreadCompletionsCount,
      pendingApprovalsCount: PREVIEW_DASHBOARD_DATA.pendingApprovalsCount,
      attention: PREVIEW_DASHBOARD_DATA.attention,
      channelUnread: PREVIEW_CHANNEL_UNREAD,
    });
  }

  if (pathname === "/api/dm/summary") {
    return jsonResponse({ summaries: PREVIEW_DM_SUMMARIES });
  }

  if (pathname === "/api/projects") {
    return jsonResponse({ projects: PREVIEW_PROJECTS });
  }

  if (pathname === "/api/approvals") {
    return jsonResponse({
      approvals: PREVIEW_APPROVALS,
      pendingCount: PREVIEW_APPROVALS.filter((a) => a.status === "pending")
        .length,
    });
  }

  if (pathname === "/api/skill-transfers") {
    return jsonResponse({ transfers: [] });
  }

  if (pathname === "/api/search") {
    const q = searchParams.get("q") ?? "";
    const type = searchParams.get("type") ?? "all";
    const agent = searchParams.get("agent") ?? "all";
    return jsonResponse(buildPreviewSearchResults(q, type, agent));
  }

  if (pathname.startsWith("/api/vm-monitor/agent/")) {
    const slug = decodeURIComponent(
      pathname.slice("/api/vm-monitor/agent/".length).split("/")[0] ?? "leo"
    );
    return jsonResponse(
      PREVIEW_AGENT_VM_SUMMARY_BY_SLUG[slug] ?? PREVIEW_LEO_VM_SUMMARY
    );
  }

  if (pathname === "/api/tokens" || pathname.startsWith("/api/tokens/")) {
    return jsonResponse({ tokens: PREVIEW_ALL_TOKENS });
  }

  if (pathname.startsWith("/api/channels/") && pathname.endsWith("/messages")) {
    const slug = decodeURIComponent(
      pathname.slice("/api/channels/".length, -"/messages".length)
    );
    return jsonResponse({
      messages: PREVIEW_MESSAGES_BY_SLUG[slug] ?? [],
      activities: PREVIEW_CHANNEL_ACTIVITIES[slug] ?? [],
    });
  }

  if (pathname.startsWith("/api/projects/") && pathname.includes("/tasks")) {
    const projectId = decodeURIComponent(
      pathname.slice("/api/projects/".length).split("/")[0] ?? ""
    );
    return jsonResponse({
      ok: true,
      tasks: PREVIEW_BOARD_TASKS_BY_PROJECT[projectId] ?? [],
    });
  }

  if (pathname === "/api/context") {
    return jsonResponse({ entries: PREVIEW_SHARED_CONTEXT_ENTRIES });
  }

  if (pathname === "/api/templates") {
    return jsonResponse({
      todayWita: PREVIEW_TODAY_WITA,
      renderedAtIso: PREVIEW_NOW_ISO,
      templates: PREVIEW_ROUTINE_TEMPLATES,
      generatedTasks: PREVIEW_ROUTINE_GENERATED_TASKS,
      routineRuns: PREVIEW_ROUTINE_RUNS,
    });
  }

  if (pathname === "/api/inbox") {
    return jsonResponse({ unreadCount: 0, items: [] });
  }

  // Fallback aman untuk GET endpoint /api/* lain agar tidak pernah menyentuh backend.
  return jsonResponse({ ok: true, preview: true });
}

const LIVE_WORKSPACE_PREFIXES = [
  "/dashboard",
  "/channels",
  "/projects",
  "/dm",
  "/search",
  "/approvals",
  "/notifications",
  "/agents",
  "/inbox",
  "/context",
  "/divisi",
  "/rutinitas",
  "/calendar",
  "/reports",
  "/status",
  "/support",
  "/standup",
  "/templates",
  "/satpam",
  "/login",
  "/reset-password",
];

function isBlockedLiveRoutePrefetch(url: URL): boolean {
  if (typeof window === "undefined") return false;
  if (url.origin !== window.location.origin) return false;
  if (url.searchParams.has("_rsc") && url.pathname !== "/app-preview") {
    return true;
  }
  return LIVE_WORKSPACE_PREFIXES.some(
    (prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)
  );
}

let activeBridgeCount = 0;
let originalFetch: typeof window.fetch | null = null;

/**
 * Memasang jembatan mock window.fetch khusus saat /app-preview aktif.
 * - Semua panggilan GET /api/* dijawab langsung dengan fixtures lokal.
 * - Semua panggilan tulis/hapus /api/* ditolak 403 secara lokal (tidak pura-pura berhasil).
 * - Semua prefetch RSC Next.js ke rute workspace live diblokir di klien agar
 *   tidak pernah menembak middleware/Supabase produksi.
 * - Semua panggilan ke host Supabase diblokir total.
 */
export function acquirePreviewFetchBridge(): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  activeBridgeCount += 1;

  if (activeBridgeCount === 1 && originalFetch === null) {
    originalFetch = window.fetch.bind(window);
    const nativeFetch = originalFetch;

    window.fetch = async (
      input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> => {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (
        init?.method ??
        (typeof input === "object" && "method" in input ? input.method : "GET")
      ).toUpperCase();

      let parsed: URL | null = null;
      try {
        parsed = new URL(rawUrl, window.location.origin);
      } catch {
        parsed = null;
      }

      if (parsed) {
        // Blokir total segala request ke host Supabase.
        if (parsed.hostname.includes("supabase")) {
          return jsonResponse({ error: "Blocked in app-preview" }, 403);
        }

        // Intercept seluruh /api/* lokal dengan fixtures.
        if (
          parsed.origin === window.location.origin &&
          parsed.pathname.startsWith("/api/")
        ) {
          return handleMockApiRequest(parsed, method);
        }

        // Cegah Next.js <Link> prefetch menembak rute workspace live (/dashboard, /channels/*, dll.).
        if (isBlockedLiveRoutePrefetch(parsed)) {
          return new Response(null, { status: 204 });
        }
      }

      return nativeFetch(input, init);
    };
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeBridgeCount = Math.max(0, activeBridgeCount - 1);
    if (activeBridgeCount === 0 && originalFetch !== null) {
      window.fetch = originalFetch;
      originalFetch = null;
    }
  };
}

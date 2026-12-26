import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  executeGlobalSearch,
  VALID_SEARCH_TYPES,
  type SearchTypeFilter,
} from "@/lib/workspace/search";
import { withApiErrorLogging } from "@/lib/server/error-log";

/**
 * GET /api/search?q=<kata_kunci>&type=all|messages|tasks|files|context&agent=all|<slug>
 * Pencarian global di bawah RLS pengguna aktif tanpa service_role.
 */
async function handleGET(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim();
  const rawType = (url.searchParams.get("type") ?? "all").trim();
  const agentSlug = (url.searchParams.get("agent") ?? "all").trim();

  if (query.length < 2) {
    return NextResponse.json(
      { error: "Masukkan minimal 2 karakter untuk mencari." },
      { status: 400 }
    );
  }

  const type: SearchTypeFilter = VALID_SEARCH_TYPES.has(rawType)
    ? (rawType as SearchTypeFilter)
    : "all";

  const results = await executeGlobalSearch(supabase, user.id, {
    query,
    type,
    agentSlug,
  });

  return NextResponse.json(results);
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/search" },
  handleGET
);

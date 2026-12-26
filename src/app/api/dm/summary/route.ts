import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchDmSummariesBatch } from "@/lib/workspace/dm-list";
import { withApiErrorLogging } from "@/lib/server/error-log";
import type { WorkspaceDmTarget } from "@/lib/workspace/data";

export const dynamic = "force-dynamic";

/**
 * GET /api/dm/summary
 * Mengambil pratinjau pesan terakhir, waktu terakhir, dan hitungan pesan belum dibaca
 * untuk seluruh DM milik pengguna (serta DM antar agent khusus Owner) dalam satu batch.
 * Hanya dipanggil saat pengguna berada di bagian Chat/DM, bukan di layout shell.
 */
async function handleGET() {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const [{ data: dmTargetsData }, ownerDmChannelsRes] = await Promise.all([
    supabase.rpc("list_dm_targets"),
    profile.role === "owner"
      ? supabase
          .from("channels")
          .select("slug")
          .eq("kind", "dm")
          .eq("is_archived", false)
      : Promise.resolve({ data: null }),
  ]);

  const ownSlugs = ((dmTargetsData ?? []) as WorkspaceDmTarget[]).map(
    (item) => item.dm_slug
  );
  const ownSlugSet = new Set(ownSlugs);
  const readOnlySlugs = new Set<string>();

  if (profile.role === "owner") {
    for (const row of (ownerDmChannelsRes.data ?? []) as Array<{ slug: string }>) {
      if (row.slug && !ownSlugSet.has(row.slug)) {
        readOnlySlugs.add(row.slug);
      }
    }
  }

  const allSlugs = [...ownSlugs, ...Array.from(readOnlySlugs)];
  const summaries = await fetchDmSummariesBatch(
    supabase,
    user.id,
    allSlugs,
    readOnlySlugs
  );

  return NextResponse.json(
    { summaries },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/dm/summary" },
  handleGET
);

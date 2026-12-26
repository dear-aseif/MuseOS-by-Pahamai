import { GlobalSearch } from "@/components/global-search";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  executeGlobalSearch,
  fetchAllActiveAgentsForFilter,
  VALID_SEARCH_TYPES,
  type GlobalSearchResults,
  type SearchTypeFilter,
} from "@/lib/workspace/search";

export const dynamic = "force-dynamic";

interface SearchPageProps {
  searchParams: Promise<{ q?: string; type?: string; agent?: string }>;
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const { q: rawQ, type: rawType, agent: rawAgent } = await searchParams;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return null;
  }

  const query = (rawQ ?? "").trim();
  const type =
    rawType === "projects"
      ? "projects"
      : rawType && VALID_SEARCH_TYPES.has(rawType)
        ? (rawType as SearchTypeFilter)
        : "all";
  const agentSlug = (rawAgent ?? "all").trim() || "all";

  const agents = await fetchAllActiveAgentsForFilter(supabase);

  let initialResults: GlobalSearchResults | null = null;
  let initialError: string | null = null;

  if (query.length === 1) {
    initialError = "Masukkan minimal 2 karakter untuk mencari.";
  } else if (query.length >= 2 && type !== "projects") {
    initialResults = await executeGlobalSearch(supabase, user.id, {
      query,
      type,
      agentSlug,
    });
  }

  return (
    <GlobalSearch
      userId={user.id}
      agents={agents}
      initialQuery={query}
      initialType={type}
      initialAgentSlug={agentSlug}
      initialResults={initialResults}
      initialError={initialError}
    />
  );
}

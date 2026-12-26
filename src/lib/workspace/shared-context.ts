import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskAgentSummary } from "@/lib/workspace/tasks";

export type SharedContextCategory =
  | "brand_guide"
  | "sop"
  | "account_list"
  | "important_links"
  | "other";

export const SHARED_CONTEXT_CATEGORIES: ReadonlyArray<{
  value: SharedContextCategory;
  label: string;
}> = [
  { value: "brand_guide", label: "Panduan Brand" },
  { value: "sop", label: "SOP" },
  { value: "account_list", label: "Daftar Akun" },
  { value: "important_links", label: "Tautan Penting" },
  { value: "other", label: "Lainnya" },
];

export const VALID_CONTEXT_CATEGORIES = new Set<string>(
  SHARED_CONTEXT_CATEGORIES.map((c) => c.value)
);

export interface SharedContextAuthor {
  id: string;
  full_name: string;
  role: string;
}

export interface SharedContextItem {
  id: string;
  title: string;
  category: SharedContextCategory;
  content: string;
  external_url: string | null;
  created_by: string | null;
  created_by_agent_id: string | null;
  created_at: string;
  updated_at: string;
  author_user: SharedContextAuthor | null;
  author_agent: TaskAgentSummary | null;
}

interface RawContextRow {
  id: string;
  title: string;
  category: string;
  content: string;
  external_url: string | null;
  created_by: string | null;
  created_by_agent_id: string | null;
  created_at: string;
  updated_at: string;
  author_user: SharedContextAuthor | SharedContextAuthor[] | null;
  author_agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

const CONTEXT_SELECT = `
  id,
  title,
  category,
  content,
  external_url,
  created_by,
  created_by_agent_id,
  created_at,
  updated_at,
  author_user:users!shared_contexts_created_by_fkey(id, full_name, role),
  author_agent:agents!shared_contexts_created_by_agent_id_fkey(id, slug, name, brand_color)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeCategory(raw: string): SharedContextCategory {
  if (VALID_CONTEXT_CATEGORIES.has(raw)) {
    return raw as SharedContextCategory;
  }
  return "other";
}

export function contextCategoryLabel(category: SharedContextCategory): string {
  return (
    SHARED_CONTEXT_CATEGORIES.find((c) => c.value === category)?.label ??
    "Lainnya"
  );
}

export function validateOptionalUrl(raw: unknown): {
  value: string | null;
  error: string | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { value: null, error: null };
  }
  if (typeof raw !== "string") {
    return { value: null, error: "Format tautan luar tidak valid." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null, error: null };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        value: null,
        error: "Tautan luar harus diawali http:// atau https://.",
      };
    }
    return { value: trimmed, error: null };
  } catch {
    return {
      value: null,
      error: "Tautan luar tidak valid. Gunakan format https://...",
    };
  }
}

export function normalizeContextRow(row: RawContextRow): SharedContextItem {
  return {
    id: row.id,
    title: row.title,
    category: normalizeCategory(row.category),
    content: row.content,
    external_url: row.external_url,
    created_by: row.created_by,
    created_by_agent_id: row.created_by_agent_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author_user: pickSingle(row.author_user),
    author_agent: pickSingle(row.author_agent),
  };
}

export async function fetchSharedContexts(
  supabase: SupabaseClient,
  category?: string | null
): Promise<{ entries: SharedContextItem[]; error: string | null }> {
  let query = supabase
    .from("shared_contexts")
    .select(CONTEXT_SELECT)
    .order("updated_at", { ascending: false });

  if (category && VALID_CONTEXT_CATEGORIES.has(category)) {
    query = query.eq("category", category);
  }

  const { data, error } = await query;
  if (error) {
    return { entries: [], error: error.message };
  }

  const rows = (data ?? []) as unknown as RawContextRow[];
  return {
    entries: rows.map(normalizeContextRow),
    error: null,
  };
}

export { CONTEXT_SELECT };

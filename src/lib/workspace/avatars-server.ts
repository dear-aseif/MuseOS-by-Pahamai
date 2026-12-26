import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerAdminClient } from "@/lib/agent-api/auth";

export interface WorkspaceAvatarMaps {
  byUserId: Record<string, string>;
  byAgentId: Record<string, string>;
  byAgentSlug: Record<string, string>;
  ownerAvatarUrl: string | null;
}

export interface WorkspaceActiveUser {
  id: string;
  role: string;
  agent_id: string | null;
  full_name: string;
  avatar_url: string | null;
  agent_slug: string | null;
}

export interface WorkspaceActiveUsersBundle {
  users: WorkspaceActiveUser[];
  avatarMaps: WorkspaceAvatarMaps;
}

const EMPTY_AVATAR_MAPS: WorkspaceAvatarMaps = {
  byUserId: {},
  byAgentId: {},
  byAgentSlug: {},
  ownerAvatarUrl: null,
};

const EMPTY_BUNDLE: WorkspaceActiveUsersBundle = {
  users: [],
  avatarMaps: EMPTY_AVATAR_MAPS,
};

const ACTIVE_USERS_LIMIT = 200;

async function queryActiveUsersBundle(
  client: SupabaseClient
): Promise<WorkspaceActiveUsersBundle> {
  const { data, error } = await client
    .from("users")
    .select(
      "id, role, agent_id, full_name, avatar_url, agent:agents!users_agent_id_fkey(slug)"
    )
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(ACTIVE_USERS_LIMIT);

  if (error || !data) {
    return EMPTY_BUNDLE;
  }

  const users: WorkspaceActiveUser[] = [];
  const byUserId: Record<string, string> = {};
  const byAgentId: Record<string, string> = {};
  const byAgentSlug: Record<string, string> = {};
  let ownerAvatarUrl: string | null = null;

  for (const row of data as unknown as Array<{
    id: string;
    role: string;
    agent_id: string | null;
    full_name?: string | null;
    avatar_url: string | null;
    agent?: { slug: string } | Array<{ slug: string }> | null;
  }>) {
    const rawAgent = Array.isArray(row.agent) ? row.agent[0] : row.agent;
    const url = typeof row.avatar_url === "string" ? row.avatar_url.trim() : "";

    users.push({
      id: row.id,
      role: row.role,
      agent_id: row.agent_id,
      full_name: typeof row.full_name === "string" ? row.full_name : "",
      avatar_url: url || null,
      agent_slug: rawAgent?.slug ?? null,
    });

    if (!url) continue;

    byUserId[row.id] = url;

    if (row.role === "operator" && row.agent_id) {
      if (!byAgentId[row.agent_id]) {
        byAgentId[row.agent_id] = url;
      }
      if (rawAgent?.slug && !byAgentSlug[rawAgent.slug]) {
        byAgentSlug[rawAgent.slug] = url;
      }
    } else if (row.role === "owner" && !ownerAvatarUrl) {
      ownerAvatarUrl = url;
    }
  }

  return {
    users,
    avatarMaps: {
      byUserId,
      byAgentId,
      byAgentSlug,
      ownerAvatarUrl,
    },
  };
}

const fetchAdminActiveUsersBundleCached = cache(
  async (): Promise<WorkspaceActiveUsersBundle | null> => {
    const admin = await createServerAdminClient();
    if (!admin) return null;
    return queryActiveUsersBundle(admin);
  }
);

const fetchFallbackActiveUsersBundleCached = cache(
  async (client: SupabaseClient): Promise<WorkspaceActiveUsersBundle> => {
    return queryActiveUsersBundle(client);
  }
);

/**
 * Memuat daftar pengguna aktif beserta peta avatar_url dalam satu query terbatas
 * yang di-dedupe per request dengan React cache(). Tidak pernah memilih email
 * atau kolom sensitif lain.
 */
export async function fetchWorkspaceActiveUsers(
  fallbackClient?: SupabaseClient
): Promise<WorkspaceActiveUsersBundle> {
  try {
    const adminResult = await fetchAdminActiveUsersBundleCached();
    if (adminResult !== null) {
      return adminResult;
    }
    if (!fallbackClient) {
      return EMPTY_BUNDLE;
    }
    return await fetchFallbackActiveUsersBundleCached(fallbackClient);
  } catch {
    return EMPTY_BUNDLE;
  }
}

/**
 * Memuat peta avatar_url untuk pengguna aktif di workspace (Owner & Operator agent).
 * Dipakai khusus di sisi server sesudah pengguna terautentikasi agar avatar seluruh
 * anggota workspace (termasuk pesan yang dikirim lewat API agent dan target DM)
 * dapat tampil konsisten tanpa mengekspos email atau kolom sensitif lain.
 */
export async function fetchWorkspaceAvatarMaps(
  fallbackClient?: SupabaseClient
): Promise<WorkspaceAvatarMaps> {
  const bundle = await fetchWorkspaceActiveUsers(fallbackClient);
  return bundle.avatarMaps;
}

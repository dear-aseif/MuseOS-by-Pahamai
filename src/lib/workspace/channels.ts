import type { SupabaseClient } from "@supabase/supabase-js";

export const CHANNEL_NAME_MAX_LENGTH = 120;
export const CHANNEL_DESCRIPTION_MAX_LENGTH = 1000;
export const CHANNEL_MEMBER_ROLE_LABEL_MAX_LENGTH = 80;
export const CHANNEL_SLUG_MAX_LENGTH = 60;

export interface ChannelMemberAssignment {
  agent_id: string;
  role_label: string | null;
}

export function slugifyChannelName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, CHANNEL_SLUG_MAX_LENGTH);

  return base || "kanal";
}

/**
 * Mencari slug kanal yang belum dipakai di tabel channels.
 * Jika baseSlug kosong/terpakai, menambahkan akhiran -2, -3, dst.
 */
export async function resolveUniqueChannelSlug(
  supabase: SupabaseClient,
  rawName: string
): Promise<string> {
  const baseSlug = slugifyChannelName(rawName);

  const { data: existingRows } = await supabase
    .from("channels")
    .select("slug")
    .limit(500);

  const taken = new Set(
    ((existingRows ?? []) as Array<{ slug: string }>).map((row) =>
      row.slug.toLowerCase()
    )
  );

  if (!taken.has(baseSlug)) {
    return baseSlug;
  }

  for (let i = 2; i <= 100; i += 1) {
    const suffix = `-${i}`;
    const candidate = `${baseSlug.slice(0, CHANNEL_SLUG_MAX_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  const fallbackSuffix = `-${Math.random().toString(36).slice(2, 6)}`;
  return `${baseSlug.slice(0, CHANNEL_SLUG_MAX_LENGTH - fallbackSuffix.length)}${fallbackSuffix}`;
}

export function parseMemberAssignments(raw: unknown): {
  ok: true;
  members: ChannelMemberAssignment[];
} | {
  ok: false;
  error: string;
} {
  if (!Array.isArray(raw)) {
    return { ok: true, members: [] };
  }

  const byAgentId = new Map<string, ChannelMemberAssignment>();

  for (const item of raw) {
    if (typeof item === "string") {
      const agentId = item.trim();
      if (!agentId) continue;
      if (!byAgentId.has(agentId)) {
        byAgentId.set(agentId, { agent_id: agentId, role_label: null });
      }
      continue;
    }

    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: "Format daftar anggota tidak valid." };
    }

    const record = item as Record<string, unknown>;
    const agentId =
      typeof record.agent_id === "string" ? record.agent_id.trim() : "";
    if (!agentId) {
      return { ok: false, error: "ID agent anggota tidak valid." };
    }

    let roleLabel: string | null = null;
    if (record.role_label !== undefined && record.role_label !== null) {
      if (typeof record.role_label !== "string") {
        return { ok: false, error: "Peran anggota harus berupa teks." };
      }
      const trimmedRole = record.role_label.trim();
      if (trimmedRole.length > CHANNEL_MEMBER_ROLE_LABEL_MAX_LENGTH) {
        return {
          ok: false,
          error: `Peran anggota maksimal ${CHANNEL_MEMBER_ROLE_LABEL_MAX_LENGTH} karakter.`,
        };
      }
      roleLabel = trimmedRole.length > 0 ? trimmedRole : null;
    }

    byAgentId.set(agentId, { agent_id: agentId, role_label: roleLabel });
  }

  return { ok: true, members: Array.from(byAgentId.values()) };
}

/**
 * Menyinkronkan keanggotaan operator agent pada sebuah kanal di tabel channel_members,
 * termasuk menyimpan peran khusus (role_label) bila kolom tersedia.
 */
export async function syncChannelAgentMembers(
  supabase: SupabaseClient,
  channelId: string,
  assignments: ChannelMemberAssignment[]
): Promise<{
  memberAgentIds: string[];
  memberRoles: Record<string, string>;
  error: string | null;
}> {
  const agentIds = assignments.map((m) => m.agent_id);
  const roleByAgentId = new Map(
    assignments.map((m) => [m.agent_id, m.role_label])
  );

  // Ambil operator aktif untuk agent yang diminta
  let operatorUsers: Array<{ id: string; agent_id: string }> = [];
  if (agentIds.length > 0) {
    const { data: userRows, error: usersErr } = await supabase
      .from("users")
      .select("id, agent_id")
      .eq("role", "operator")
      .eq("is_active", true)
      .in("agent_id", agentIds);

    if (usersErr) {
      return {
        memberAgentIds: [],
        memberRoles: {},
        error: "Gagal memuat akun operator agent.",
      };
    }

    operatorUsers = ((userRows ?? []) as Array<{
      id: string;
      agent_id: string | null;
    }>).filter(
      (u): u is { id: string; agent_id: string } =>
        typeof u.agent_id === "string" && u.agent_id.length > 0
    );
  }

  const desiredUserIds = new Set(operatorUsers.map((u) => u.id));

  // Ambil anggota kanal saat ini agar bisa menghapus operator yang dicabut
  const { data: existingMemberRows } = await supabase
    .from("channel_members")
    .select("user_id")
    .eq("channel_id", channelId);

  const existingUserIds = ((existingMemberRows ?? []) as Array<{
    user_id: string;
  }>).map((row) => row.user_id);

  // Cari mana dari existingUserIds yang merupakan operator (jangan hapus Owner bila ada)
  const userIdsToCheck = existingUserIds.filter(
    (uid) => !desiredUserIds.has(uid)
  );
  if (userIdsToCheck.length > 0) {
    const { data: removableOperators } = await supabase
      .from("users")
      .select("id")
      .eq("role", "operator")
      .in("id", userIdsToCheck);

    const removableIds = ((removableOperators ?? []) as Array<{ id: string }>).map(
      (u) => u.id
    );

    if (removableIds.length > 0) {
      const { error: delErr } = await supabase
        .from("channel_members")
        .delete()
        .eq("channel_id", channelId)
        .in("user_id", removableIds);

      if (delErr) {
        return {
          memberAgentIds: [],
          memberRoles: {},
          error: "Gagal memperbarui anggota kanal.",
        };
      }
    }
  }

  // Upsert operator terpilih beserta role_label
  if (operatorUsers.length > 0) {
    const rowsWithRole = operatorUsers.map((u) => ({
      channel_id: channelId,
      user_id: u.id,
      member_role: "member" as const,
      role_label: roleByAgentId.get(u.agent_id) ?? null,
    }));

    const { error: upsertErr } = await supabase
      .from("channel_members")
      .upsert(rowsWithRole, { onConflict: "channel_id,user_id" });

    if (upsertErr) {
      // Fallback bila kolom role_label belum diterapkan pada DB lama
      const isMissingCol =
        upsertErr.message?.toLowerCase().includes("role_label") ||
        upsertErr.code === "42703";
      if (!isMissingCol) {
        return {
          memberAgentIds: [],
          memberRoles: {},
          error: "Gagal menyimpan anggota kanal.",
        };
      }
      const rowsBasic = operatorUsers.map((u) => ({
        channel_id: channelId,
        user_id: u.id,
        member_role: "member" as const,
      }));
      const { error: fallbackErr } = await supabase
        .from("channel_members")
        .upsert(rowsBasic, { onConflict: "channel_id,user_id" });

      if (fallbackErr) {
        return {
          memberAgentIds: [],
          memberRoles: {},
          error: "Gagal menyimpan anggota kanal.",
        };
      }
    }
  }

  const memberAgentIds = Array.from(
    new Set(operatorUsers.map((u) => u.agent_id))
  );
  const memberRoles: Record<string, string> = {};
  for (const agentId of memberAgentIds) {
    const label = roleByAgentId.get(agentId);
    if (label) {
      memberRoles[agentId] = label;
    }
  }

  return { memberAgentIds, memberRoles, error: null };
}

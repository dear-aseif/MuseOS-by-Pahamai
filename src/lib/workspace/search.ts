import type { SupabaseClient } from "@supabase/supabase-js";
import {
  formatActorDisplayName,
  formatAgentDisplayName,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import {
  contextCategoryLabel,
  type SharedContextCategory,
} from "@/lib/workspace/shared-context";
import { formatFileSize } from "@/lib/workspace/task-details";
import { BOARD_COLUMNS, type BoardColumnStatus, type TaskAgentSummary } from "@/lib/workspace/tasks";

export type SearchTypeFilter = "all" | "messages" | "tasks" | "files" | "context";

export const VALID_SEARCH_TYPES = new Set<string>([
  "all",
  "messages",
  "tasks",
  "files",
  "context",
]);

export interface SearchMessageResult {
  id: string;
  snippet: string;
  senderName: string;
  senderIsOwner: boolean;
  senderAgent: TaskAgentSummary | null;
  channelName: string;
  channelKind: "general" | "division" | "project" | "dm";
  href: string;
  createdAt: string;
}

export interface SearchTaskResult {
  id: string;
  title: string;
  descriptionSnippet: string | null;
  projectId: string;
  projectName: string;
  status: BoardColumnStatus;
  statusLabel: string;
  agent: TaskAgentSummary | null;
  href: string;
}

export interface SearchFileResult {
  id: string;
  fileName: string;
  sizeLabel: string;
  projectId: string;
  projectName: string;
  taskTitle: string | null;
  uploaderName: string;
  href: string;
  createdAt: string;
}

export interface SearchContextResult {
  id: string;
  title: string;
  categoryLabel: string;
  snippet: string;
  authorName: string;
  href: string;
  updatedAt: string;
}

export interface GlobalSearchResults {
  query: string;
  type: SearchTypeFilter;
  agentSlug: string;
  totalCount: number;
  messages: SearchMessageResult[];
  tasks: SearchTaskResult[];
  files: SearchFileResult[];
  contexts: SearchContextResult[];
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function boardStatusLabel(status: string): string {
  return BOARD_COLUMNS.find((c) => c.status === status)?.label ?? status;
}

/**
 * Mengambil potongan teks di sekitar kata kunci agar mudah dibaca pada hasil pencarian.
 */
function buildSnippet(text: string, query: string, maxLen = 180): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const idx = clean.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return `${clean.slice(0, maxLen)}...`;
  const start = Math.max(0, idx - 50);
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < clean.length ? "..." : "";
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

/** Pola ILIKE literal: wildcard LIKE di-escape. Aman untuk .ilike() terparameter. */
export function buildIlikePattern(query: string): string {
  return `%${query.replace(/[%_\\]/g, "\\$&")}%`;
}

/**
 * T-05: pola ILIKE untuk disisipkan ke string .or(...) PostgREST.
 * Karakter , ( ) " adalah pemisah/quote sintaks filter PostgREST dan *
 * adalah alias wildcard LIKE di sana, jadi semuanya dibuang dari kata kunci
 * sebelum pola dibangun. Tanpa ini q seperti "x,title.ilike.%" bisa
 * menyisipkan predikat filter terhadap kolom lain.
 */
export function buildPostgrestOrIlikePattern(query: string): string {
  return buildIlikePattern(query.replace(/[,()"*]/g, ""));
}

/**
 * Menjalankan pencarian global lintas Pesan, Tugas, File, dan Konteks Bersama
 * sepenuhnya di bawah RLS pengguna aktif (tanpa service_role).
 * Khusus DM: hanya mencari DM yang benar-benar beranggotakan userId aktif
 * sehingga Owner maupun pihak ketiga tidak pernah melihat DM antar operator lain.
 */
export async function executeGlobalSearch(
  supabase: SupabaseClient,
  userId: string,
  params: {
    query: string;
    type: SearchTypeFilter;
    agentSlug: string;
  }
): Promise<GlobalSearchResults> {
  const q = params.query.trim();
  const type = params.type;
  const agentSlug = params.agentSlug || "all";

  if (q.length < 2) {
    return {
      query: q,
      type,
      agentSlug,
      totalCount: 0,
      messages: [],
      tasks: [],
      files: [],
      contexts: [],
    };
  }

  // Escaping karakter wildcard LIKE agar pencarian literal aman
  const pattern = buildIlikePattern(q);
  // T-05: pola khusus .or(...) PostgREST, karakter pemisah filter dibuang
  // agar q tidak bisa menyisipkan predikat filter lain.
  const orPattern = buildPostgrestOrIlikePattern(q);

  // Resolve agentId jika filter divisi dipilih
  let filterAgentId: string | null = null;
  if (agentSlug !== "all") {
    const { data: agentRow } = await supabase
      .from("agents")
      .select("id, slug")
      .eq("slug", agentSlug)
      .maybeSingle();
    filterAgentId = agentRow?.id ?? "__none__";
  }

  const wantMessages = type === "all" || type === "messages";
  const wantTasks = type === "all" || type === "tasks";
  const wantFiles = type === "all" || type === "files";
  const wantContext = type === "all" || type === "context";

  const [messages, tasks, files, contexts] = await Promise.all([
    wantMessages
      ? searchMessages(supabase, userId, q, pattern, filterAgentId)
      : Promise.resolve([]),
    wantTasks
      ? searchTasks(supabase, q, orPattern, filterAgentId)
      : Promise.resolve([]),
    wantFiles
      ? searchFiles(supabase, pattern, filterAgentId)
      : Promise.resolve([]),
    wantContext
      ? searchContexts(supabase, q, orPattern, filterAgentId)
      : Promise.resolve([]),
  ]);

  return {
    query: q,
    type,
    agentSlug,
    totalCount:
      messages.length + tasks.length + files.length + contexts.length,
    messages,
    tasks,
    files,
    contexts,
  };
}

async function searchMessages(
  supabase: SupabaseClient,
  userId: string,
  rawQuery: string,
  pattern: string,
  filterAgentId: string | null
): Promise<SearchMessageResult[]> {
  if (filterAgentId === "__none__") return [];

  // 1. Ambil daftar channel non-DM yang dapat diakses pengguna (di bawah RLS)
  //    dan daftar channel_id DM yang benar-benar diikuti userId aktif (privasi DM 2 pihak).
  const [nonDmRes, myMembershipsRes, dmTargetsRes] = await Promise.all([
    supabase
      .from("channels")
      .select("id, slug, name, kind, agent_id")
      .neq("kind", "dm")
      .eq("is_archived", false),
    supabase
      .from("channel_members")
      .select("channel_id")
      .eq("user_id", userId),
    supabase.rpc("list_dm_targets"),
  ]);

  const myMemberChannelIds = new Set(
    ((myMembershipsRes.data ?? []) as Array<{ channel_id: string }>).map(
      (m) => m.channel_id
    )
  );

  let myDmChannels: Array<{
    id: string;
    slug: string;
    name: string;
    kind: "dm";
    agent_id: string | null;
  }> = [];

  if (myMemberChannelIds.size > 0) {
    const { data: dmRows } = await supabase
      .from("channels")
      .select("id, slug, name, kind, agent_id")
      .eq("kind", "dm")
      .eq("is_archived", false)
      .in("id", Array.from(myMemberChannelIds));
    myDmChannels = (dmRows ?? []) as typeof myDmChannels;
  }

  const dmLabelBySlug = new Map<string, string>();
  for (const t of (dmTargetsRes.data ?? []) as Array<{
    target_key?: string;
    dm_slug: string;
    display_name: string;
    is_owner?: boolean;
  }>) {
    const label = t.is_owner
      ? t.display_name
      : formatAgentDisplayName({
          name: t.display_name,
          slug: t.target_key,
        });
    dmLabelBySlug.set(t.dm_slug, `DM: ${label}`);
  }

  type ChanInfo = {
    id: string;
    slug: string;
    name: string;
    kind: "general" | "division" | "project" | "dm";
    agent_id: string | null;
  };
  const channelMap = new Map<string, ChanInfo>();
  for (const ch of (nonDmRes.data ?? []) as ChanInfo[]) {
    channelMap.set(ch.id, ch);
  }
  for (const dm of myDmChannels) {
    channelMap.set(dm.id, dm);
  }

  const allowedChannelIds = Array.from(channelMap.keys());
  if (allowedChannelIds.length === 0) return [];

  const { data: msgRows } = await supabase
    .from("messages")
    .select(
      `
      id,
      channel_id,
      sender_agent_id,
      content,
      created_at,
      sender_user:users!messages_sender_user_id_fkey(id, full_name, role),
      sender_agent:agents!messages_sender_agent_id_fkey(id, slug, name, brand_color)
    `
    )
    .in("channel_id", allowedChannelIds)
    .is("deleted_at", null)
    .ilike("content", pattern)
    .order("created_at", { ascending: false })
    .limit(30);

  type RawMsg = {
    id: string;
    channel_id: string;
    sender_agent_id: string | null;
    content: string;
    created_at: string;
    sender_user:
      | { id: string; full_name: string; role: string }
      | Array<{ id: string; full_name: string; role: string }>
      | null;
    sender_agent: TaskAgentSummary | TaskAgentSummary[] | null;
  };

  const results: SearchMessageResult[] = [];
  for (const row of (msgRows ?? []) as unknown as RawMsg[]) {
    const channel = channelMap.get(row.channel_id);
    if (!channel) continue;

    if (
      filterAgentId &&
      channel.agent_id !== filterAgentId &&
      row.sender_agent_id !== filterAgentId
    ) {
      continue;
    }

    const senderUser = pickSingle(row.sender_user);
    const senderAgent = pickSingle(row.sender_agent);
    const isDm = channel.kind === "dm";

    results.push({
      id: row.id,
      snippet: buildSnippet(row.content, rawQuery),
      senderName: formatActorDisplayName({
        agent: senderAgent,
        user: senderUser,
        fallback: "Pengguna",
      }),
      senderIsOwner: senderUser?.role === "owner",
      senderAgent,
      channelName: isDm
        ? (dmLabelBySlug.get(channel.slug) ?? "Pesan Pribadi")
        : `#${channel.name}`,
      channelKind: channel.kind,
      href: isDm ? `/dm/${channel.slug}` : `/channels/${channel.slug}`,
      createdAt: row.created_at,
    });
  }

  return results;
}

async function searchTasks(
  supabase: SupabaseClient,
  rawQuery: string,
  orPattern: string,
  filterAgentId: string | null
): Promise<SearchTaskResult[]> {
  if (filterAgentId === "__none__") return [];

  let query = supabase
    .from("tasks")
    .select(
      `
      id,
      project_id,
      agent_id,
      title,
      description,
      status,
      project:projects!tasks_project_id_fkey(id, name, status, archived_at),
      agent:agents!tasks_agent_id_fkey(id, slug, name, brand_color)
    `
    )
    .not("project_id", "is", null)
    .is("archived_at", null)
    .or(`title.ilike.${orPattern},description.ilike.${orPattern}`)
    .order("updated_at", { ascending: false })
    .limit(30);

  if (filterAgentId) {
    query = query.eq("agent_id", filterAgentId);
  }

  const { data } = await query;

  type RawTask = {
    id: string;
    project_id: string | null;
    agent_id: string;
    title: string;
    description: string | null;
    status: string;
    project:
      | { id: string; name: string; status: string; archived_at?: string | null }
      | Array<{
          id: string;
          name: string;
          status: string;
          archived_at?: string | null;
        }>
      | null;
    agent: TaskAgentSummary | TaskAgentSummary[] | null;
  };

  const results: SearchTaskResult[] = [];
  for (const row of (data ?? []) as unknown as RawTask[]) {
    const project = pickSingle(row.project);
    if (
      !row.project_id ||
      !project ||
      project.archived_at ||
      project.status === "archived"
    ) {
      continue;
    }

    results.push({
      id: row.id,
      title: row.title,
      descriptionSnippet: row.description
        ? buildSnippet(row.description, rawQuery, 140)
        : null,
      projectId: row.project_id,
      projectName: project.name,
      status: (row.status || "todo") as BoardColumnStatus,
      statusLabel: boardStatusLabel(row.status),
      agent: pickSingle(row.agent),
      href: `/projects/${row.project_id}/tasks/${row.id}`,
    });
  }

  return results;
}

async function searchFiles(
  supabase: SupabaseClient,
  pattern: string,
  filterAgentId: string | null
): Promise<SearchFileResult[]> {
  if (filterAgentId === "__none__") return [];

  let query = supabase
    .from("files")
    .select(
      `
      id,
      project_id,
      task_id,
      agent_id,
      file_name,
      size_bytes,
      created_at,
      project:projects!files_project_id_fkey(id, name),
      task:tasks!files_task_id_fkey(id, title),
      uploader_user:users!files_uploaded_by_fkey(id, full_name, role),
      uploader_agent:agents!files_agent_id_fkey(id, slug, name)
    `
    )
    .not("project_id", "is", null)
    .ilike("file_name", pattern)
    .order("created_at", { ascending: false })
    .limit(30);

  if (filterAgentId) {
    query = query.eq("agent_id", filterAgentId);
  }

  const { data } = await query;

  type RawFile = {
    id: string;
    project_id: string | null;
    task_id: string | null;
    file_name: string;
    size_bytes: number;
    created_at: string;
    project: { id: string; name: string } | Array<{ id: string; name: string }> | null;
    task: { id: string; title: string } | Array<{ id: string; title: string }> | null;
    uploader_user:
      | { id: string; full_name: string; role: string }
      | Array<{ id: string; full_name: string; role: string }>
      | null;
    uploader_agent:
      | { id: string; slug: string; name: string }
      | Array<{ id: string; slug: string; name: string }>
      | null;
  };

  const results: SearchFileResult[] = [];
  for (const row of (data ?? []) as unknown as RawFile[]) {
    const project = pickSingle(row.project);
    if (!row.project_id || !project) continue;
    const task = pickSingle(row.task);
    const uploader = pickSingle(row.uploader_user);
    const uploaderAgent = pickSingle(row.uploader_agent);

    results.push({
      id: row.id,
      fileName: row.file_name,
      sizeLabel: formatFileSize(Number(row.size_bytes ?? 0)),
      projectId: row.project_id,
      projectName: project.name,
      taskTitle: task?.title ?? null,
      uploaderName: formatActorDisplayName({
        agent: uploader?.role === "owner" ? null : uploaderAgent,
        user: uploader,
        fallback: "Pengguna",
      }),
      href: `/projects/${row.project_id}/files`,
      createdAt: row.created_at,
    });
  }

  return results;
}

async function searchContexts(
  supabase: SupabaseClient,
  rawQuery: string,
  orPattern: string,
  filterAgentId: string | null
): Promise<SearchContextResult[]> {
  if (filterAgentId === "__none__") return [];

  let query = supabase
    .from("shared_contexts")
    .select(
      `
      id,
      title,
      category,
      content,
      updated_at,
      author_user:users!shared_contexts_created_by_fkey(id, full_name, role),
      author_agent:agents!shared_contexts_created_by_agent_id_fkey(id, slug, name)
    `
    )
    .or(`title.ilike.${orPattern},content.ilike.${orPattern}`)
    .order("updated_at", { ascending: false })
    .limit(30);

  if (filterAgentId) {
    query = query.eq("created_by_agent_id", filterAgentId);
  }

  const { data } = await query;

  type RawCtx = {
    id: string;
    title: string;
    category: string;
    content: string;
    updated_at: string;
    author_user:
      | { id: string; full_name: string; role: string }
      | Array<{ id: string; full_name: string; role: string }>
      | null;
    author_agent:
      | { id: string; slug: string; name: string }
      | Array<{ id: string; slug: string; name: string }>
      | null;
  };

  return ((data ?? []) as unknown as RawCtx[]).map((row) => {
    const author = pickSingle(row.author_user);
    const authorAgent = pickSingle(row.author_agent);
    return {
      id: row.id,
      title: row.title,
      categoryLabel: contextCategoryLabel(
        (row.category || "other") as SharedContextCategory
      ),
      snippet: buildSnippet(row.content, rawQuery),
      authorName: formatActorDisplayName({
        agent: author?.role === "owner" ? null : authorAgent,
        user: author,
        fallback: "Pengguna",
      }),
      href: "/context",
      updatedAt: row.updated_at,
    };
  });
}

export async function fetchAllActiveAgentsForFilter(
  supabase: SupabaseClient
): Promise<Pick<WorkspaceAgent, "id" | "slug" | "name" | "platform" | "brand_color">[]> {
  const { data } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("agents")
        .select("id, slug, name, platform, brand_color")
        .eq("is_active", true),
    () =>
      supabase
        .from("agents")
        .select("id, slug, name, brand_color")
        .eq("is_active", true)
  );

  const order: Record<string, number> = { elsa: 1, sam: 2, deva: 3, lulu: 4 };
  return (
    (data ?? []) as Pick<WorkspaceAgent, "id" | "slug" | "name" | "platform" | "brand_color">[]
  ).sort((a, b) => (order[a.slug] ?? 99) - (order[b.slug] ?? 99));
}

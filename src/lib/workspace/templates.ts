import type { SupabaseClient } from "@supabase/supabase-js";
import { getTodayWitaDate } from "@/lib/workspace/reports";
import {
  normalizeTaskPriority,
  normalizeTaskRow,
  TASK_SELECT,
  type BoardTaskItem,
  type RawTaskRow,
  type TaskAgentSummary,
  type TaskPriority,
} from "@/lib/workspace/tasks";

import {
  advanceOccurrenceDate,
  buildRoutineRunHref,
  dueAtForOccurrence,
  normalizeAssigneeScope,
  normalizeRecurrenceType,
  normalizeRoutineKind,
  normalizeRoutineRunStatus,
  resolveAssigneeIds,
  resolveRoutineRunDisplayStatus,
  type AssigneeScope,
  type RecurrenceType,
  type RoutineKind,
  type RoutineRunDisplayStatus,
  type RoutineRunStatus,
} from "@/lib/workspace/routine-schedule";

export type {
  AssigneeScope,
  RecurrenceType,
  RoutineKind,
  RoutineRunDisplayStatus,
  RoutineRunStatus,
};
export {
  advanceOccurrenceDate,
  buildRoutineRunHref,
  resolveRoutineRunDisplayStatus,
};

export const WEEKDAY_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: "Senin" },
  { value: 2, label: "Selasa" },
  { value: 3, label: "Rabu" },
  { value: 4, label: "Kamis" },
  { value: 5, label: "Jumat" },
  { value: 6, label: "Sabtu" },
  { value: 7, label: "Minggu" },
];

export interface TemplateProjectSummary {
  id: string;
  name: string;
  status: string;
}

export interface RecurringTemplateItem {
  id: string;
  project_id: string;
  agent_id: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  recurrence_type: RecurrenceType;
  day_of_week: number | null;
  day_of_month: number | null;
  assignee_scope: AssigneeScope;
  agent_ids: string[];
  due_time: string | null; // HH:MM WITA
  next_due_date: string; // YYYY-MM-DD (WITA)
  is_active: boolean;
  output_channel_slug: string | null;
  routine_kind: RoutineKind;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  project: TemplateProjectSummary | null;
  agent: TaskAgentSummary | null;
}

export interface RoutineRunItem {
  id: string;
  template_id: string;
  scheduled_for: string;
  status: RoutineRunStatus;
  message_id: string | null;
  channel_slug: string | null;
  created_at: string;
}

export interface TemplateGeneratedTaskItem {
  id: string;
  project_id: string;
  project_name: string;
  template_id: string;
  template_occurrence_date: string;
  title: string;
  status: string;
  priority: TaskPriority;
  due_at: string | null;
  agent: TaskAgentSummary | null;
  href: string;
}

interface RawTemplateRow {
  id: string;
  project_id: string;
  agent_id: string;
  title: string;
  description: string | null;
  priority: string | null;
  recurrence_type: string;
  day_of_week: number | null;
  day_of_month: number | null;
  assignee_scope: string | null;
  agent_ids: string[] | null;
  due_time: string | null;
  next_due_date: string;
  is_active: boolean;
  output_channel_slug?: string | null;
  routine_kind?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  project: TemplateProjectSummary | TemplateProjectSummary[] | null;
  agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

interface RawRoutineRunRow {
  id: string;
  template_id: string;
  scheduled_for: string;
  status: string;
  message_id: string | null;
  channel_slug: string | null;
  created_at: string;
}

export const ROUTINE_RUN_SELECT = `
  id,
  template_id,
  scheduled_for,
  status,
  message_id,
  channel_slug,
  created_at
`;

export const TEMPLATE_SELECT = `
  id,
  project_id,
  agent_id,
  title,
  description,
  priority,
  recurrence_type,
  day_of_week,
  day_of_month,
  assignee_scope,
  agent_ids,
  due_time,
  next_due_date,
  is_active,
  output_channel_slug,
  routine_kind,
  created_by,
  created_at,
  updated_at,
  project:projects!recurring_task_templates_project_id_fkey(id, name, status),
  agent:agents!recurring_task_templates_agent_id_fkey(id, slug, name, brand_color)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function normalizeRoutineRunRow(row: RawRoutineRunRow): RoutineRunItem {
  return {
    id: row.id,
    template_id: row.template_id,
    scheduled_for: row.scheduled_for,
    status: normalizeRoutineRunStatus(row.status),
    message_id: row.message_id ?? null,
    channel_slug: row.channel_slug ?? null,
    created_at: row.created_at,
  };
}

export function normalizeTemplateRow(row: RawTemplateRow): RecurringTemplateItem {
  return {
    id: row.id,
    project_id: row.project_id,
    agent_id: row.agent_id,
    title: row.title,
    description: row.description,
    priority: normalizeTaskPriority(row.priority),
    recurrence_type: normalizeRecurrenceType(row.recurrence_type),
    day_of_week: row.day_of_week,
    day_of_month: row.day_of_month,
    assignee_scope: normalizeAssigneeScope(row.assignee_scope),
    agent_ids: row.agent_ids ?? [row.agent_id],
    due_time: row.due_time ? row.due_time.slice(0, 5) : null,
    next_due_date: row.next_due_date,
    is_active: Boolean(row.is_active),
    output_channel_slug: row.output_channel_slug ?? null,
    routine_kind: normalizeRoutineKind(row.routine_kind),
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    project: pickSingle(row.project),
    agent: pickSingle(row.agent),
  };
}

export function weekdayLabel(dayOfWeek: number | null): string {
  return (
    WEEKDAY_OPTIONS.find((opt) => opt.value === dayOfWeek)?.label ?? "Senin"
  );
}

export function recurrenceSummary(t: {
  recurrence_type: RecurrenceType;
  day_of_week: number | null;
  day_of_month: number | null;
  due_time?: string | null;
}): string {
  const jam = t.due_time ? ` ${t.due_time.slice(0, 5)} WITA` : "";
  if (t.recurrence_type === "daily") return `Harian${jam}`;
  if (t.recurrence_type === "monthly") {
    return `Bulanan (tanggal ${t.day_of_month ?? 1})${jam}`;
  }
  return `Mingguan (setiap ${weekdayLabel(t.day_of_week)})${jam}`;
}

function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const [y, m, d] = ymd.split("-").map(Number);
  return { y, m, d };
}

export function validateTemplateDate(raw: unknown): {
  value: string | null;
  error: string | null;
} {
  if (typeof raw !== "string") {
    return { value: null, error: "Tanggal jatuh tempo berikutnya wajib diisi." };
  }
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { value: null, error: "Format tanggal harus YYYY-MM-DD." };
  }
  const { y, m, d } = parseYmd(trimmed);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return { value: null, error: "Tanggal tidak valid." };
  }
  return { value: trimmed, error: null };
}

/** Agent anggota proyek lewat channel proyek (sumber sama dengan daftar proyek). */
export async function fetchProjectMemberAgentIds(
  supabase: SupabaseClient,
  projectId: string
): Promise<string[]> {
  const { data: channel } = await supabase
    .from("channels")
    .select("id")
    .eq("kind", "project")
    .eq("project_id", projectId)
    .maybeSingle();
  if (!channel) return [];
  const { data: members } = await supabase
    .from("channel_members")
    .select("user_id")
    .eq("channel_id", channel.id);
  const userIds = [...new Set((members ?? []).map((m) => m.user_id as string))];
  if (userIds.length === 0) return [];
  const { data: users } = await supabase
    .from("users")
    .select("id, agent_id")
    .in("id", userIds);
  const agentIds: string[] = [];
  for (const u of users ?? []) {
    if (u.agent_id && !agentIds.includes(u.agent_id as string)) {
      agentIds.push(u.agent_id as string);
    }
  }
  // Hanya agent aktif yang menerima tugas rutinitas.
  if (agentIds.length === 0) return [];
  const { data: agents } = await supabase
    .from("agents")
    .select("id")
    .eq("is_active", true)
    .in("id", agentIds);
  const active = new Set((agents ?? []).map((a) => a.id as string));
  return agentIds.filter((id) => active.has(id));
}

/**
 * Menjalankan satu periode rutinitas secara idempoten.
 * - Jenis 'pesan': TIDAK melahirkan tugas, cukup mencatat baris routine_runs
 *   dengan status 'menunggu' untuk jadwal periode tersebut.
 * - Jenis 'tugas': melahirkan satu tugas per agent penanggung jawab
 *   (dedupe per template_id, occurrenceDate, agent_id).
 */
export async function generateTemplateOccurrence(
  supabase: SupabaseClient,
  template: RecurringTemplateItem,
  occurrenceDate: string,
  actorUserId: string
): Promise<{
  created: boolean;
  createdCount: number;
  duplicate: boolean;
  task: BoardTaskItem | null;
  tasks: BoardTaskItem[];
  run: RoutineRunItem | null;
  nextDueDate: string;
  error: string | null;
}> {
  if (template.routine_kind === "pesan") {
    const scheduledFor = dueAtForOccurrence(occurrenceDate, template.due_time);
    const { data: existingRunRow } = await supabase
      .from("routine_runs")
      .select(ROUTINE_RUN_SELECT)
      .eq("template_id", template.id)
      .eq("scheduled_for", scheduledFor)
      .maybeSingle();

    let run: RoutineRunItem | null = existingRunRow
      ? normalizeRoutineRunRow(existingRunRow as unknown as RawRoutineRunRow)
      : null;
    let created = false;

    if (!run) {
      const { data: insertedRun, error: insertRunError } = await supabase
        .from("routine_runs")
        .insert({
          template_id: template.id,
          scheduled_for: scheduledFor,
          status: "menunggu",
          message_id: null,
          channel_slug: template.output_channel_slug,
        })
        .select(ROUTINE_RUN_SELECT)
        .maybeSingle();

      if (insertRunError) {
        if (insertRunError.code === "23505") {
          const { data: raceRow } = await supabase
            .from("routine_runs")
            .select(ROUTINE_RUN_SELECT)
            .eq("template_id", template.id)
            .eq("scheduled_for", scheduledFor)
            .maybeSingle();
          run = raceRow
            ? normalizeRoutineRunRow(raceRow as unknown as RawRoutineRunRow)
            : null;
        } else {
          return {
            created: false,
            createdCount: 0,
            duplicate: false,
            task: null,
            tasks: [],
            run: null,
            nextDueDate: template.next_due_date,
            error: insertRunError.message,
          };
        }
      } else if (insertedRun) {
        run = normalizeRoutineRunRow(insertedRun as unknown as RawRoutineRunRow);
        created = true;
      }
    }

    let nextDueDate = template.next_due_date;
    if (occurrenceDate >= template.next_due_date) {
      nextDueDate = advanceOccurrenceDate(
        occurrenceDate,
        template.recurrence_type,
        template.day_of_month
      );
      await supabase
        .from("recurring_task_templates")
        .update({ next_due_date: nextDueDate, updated_by: actorUserId })
        .eq("id", template.id);
    }

    return {
      created,
      createdCount: created ? 1 : 0,
      duplicate: !created,
      task: null,
      tasks: [],
      run,
      nextDueDate,
      error: null,
    };
  }

  const memberAgentIds = await fetchProjectMemberAgentIds(
    supabase,
    template.project_id
  );
  const assigneeIds = resolveAssigneeIds({
    scope: template.assignee_scope,
    agentIds: template.agent_ids,
    anchorAgentId: template.agent_id,
    memberAgentIds,
  });

  const { data: existingRows } = await supabase
    .from("tasks")
    .select(TASK_SELECT)
    .eq("template_id", template.id)
    .eq("template_occurrence_date", occurrenceDate);
  const existing = ((existingRows ?? []) as unknown as RawTaskRow[]).map(
    normalizeTaskRow
  );
  const existingAgentIds = new Set(
    existing.map((t) => t.agent_id)
  );

  const dueAt = dueAtForOccurrence(occurrenceDate, template.due_time);
  const createdTasks: BoardTaskItem[] = [];

  for (const agentId of assigneeIds) {
    if (existingAgentIds.has(agentId)) continue;
    const { data: inserted, error: insertError } = await supabase
      .from("tasks")
      .insert({
        project_id: template.project_id,
        agent_id: agentId,
        created_by: actorUserId,
        title: template.title,
        description: template.description,
        status: "todo",
        priority: template.priority,
        due_at: dueAt,
        template_id: template.id,
        template_occurrence_date: occurrenceDate,
      })
      .select(TASK_SELECT)
      .maybeSingle();
    if (insertError) {
      if (insertError.code === "23505") continue; // sudah dibuat bersamaan
      return {
        created: createdTasks.length > 0,
        createdCount: createdTasks.length,
        duplicate: false,
        task: createdTasks[0] ?? existing[0] ?? null,
        tasks: [...existing, ...createdTasks],
        run: null,
        nextDueDate: template.next_due_date,
        error: insertError.message,
      };
    }
    if (inserted) {
      createdTasks.push(
        normalizeTaskRow(inserted as unknown as RawTaskRow)
      );
    }
  }

  let nextDueDate = template.next_due_date;
  if (occurrenceDate >= template.next_due_date) {
    nextDueDate = advanceOccurrenceDate(
      occurrenceDate,
      template.recurrence_type,
      template.day_of_month
    );
    await supabase
      .from("recurring_task_templates")
      .update({ next_due_date: nextDueDate, updated_by: actorUserId })
      .eq("id", template.id);
  }

  const allTasks = [...existing, ...createdTasks];
  return {
    created: createdTasks.length > 0,
    createdCount: createdTasks.length,
    duplicate: createdTasks.length === 0,
    task: allTasks[0] ?? null,
    tasks: allTasks,
    run: null,
    nextDueDate,
    error: null,
  };
}

const MAX_CATCHUP_PER_TEMPLATE = 6;
const MAX_TOTAL_AUTO_GEN = 20;

/**
 * Pemeriksaan otomatis saat /rutinitas dibuka: semua template aktif pada proyek
 * yang bisa diakses pengguna dengan next_due_date <= hari ini (WITA) diproses
 * (melahirkan tugas untuk jenis 'tugas', mencatat routine_runs status menunggu
 * untuk jenis 'pesan').
 */
export async function runDueTemplatesAutoCheck(
  supabase: SupabaseClient,
  actorUserId: string
): Promise<{
  generatedCount: number;
  generatedTaskCount: number;
  generatedRunCount: number;
}> {
  const todayWita = getTodayWitaDate();

  const { data: dueRows, error } = await supabase
    .from("recurring_task_templates")
    .select(TEMPLATE_SELECT)
    .eq("is_active", true)
    .lte("next_due_date", todayWita)
    .order("next_due_date", { ascending: true });

  if (error || !dueRows || dueRows.length === 0) {
    return { generatedCount: 0, generatedTaskCount: 0, generatedRunCount: 0 };
  }

  const dueTemplates = (dueRows as unknown as RawTemplateRow[]).map(
    normalizeTemplateRow
  );

  let totalGenerated = 0;
  let generatedTaskCount = 0;
  let generatedRunCount = 0;

  for (const tpl of dueTemplates) {
    if (totalGenerated >= MAX_TOTAL_AUTO_GEN) break;
    if (tpl.project?.status === "archived") continue;

    let currentTpl = tpl;
    let steps = 0;

    while (
      currentTpl.next_due_date <= todayWita &&
      steps < MAX_CATCHUP_PER_TEMPLATE &&
      totalGenerated < MAX_TOTAL_AUTO_GEN
    ) {
      const targetDate = currentTpl.next_due_date;
      const result = await generateTemplateOccurrence(
        supabase,
        currentTpl,
        targetDate,
        actorUserId
      );
      if (result.error) break;
      totalGenerated += result.createdCount;
      if (currentTpl.routine_kind === "pesan") {
        generatedRunCount += result.createdCount;
      } else {
        generatedTaskCount += result.createdCount;
      }
      if (result.nextDueDate <= targetDate) break;
      currentTpl = { ...currentTpl, next_due_date: result.nextDueDate };
      steps += 1;
    }
  }

  return { generatedCount: totalGenerated, generatedTaskCount, generatedRunCount };
}

/**
 * Memuat daftar template, tugas hasil template, dan riwayat hasil (routine_runs)
 * pada proyek yang dapat diakses pengguna.
 */
export async function fetchTemplatesAndGeneratedTasks(
  supabase: SupabaseClient
): Promise<{
  todayWita: string;
  templates: RecurringTemplateItem[];
  generatedTasks: TemplateGeneratedTaskItem[];
  routineRuns: RoutineRunItem[];
  error: string | null;
}> {
  const todayWita = getTodayWitaDate();

  const [templatesRes, tasksRes, runsRes] = await Promise.all([
    supabase
      .from("recurring_task_templates")
      .select(TEMPLATE_SELECT)
      .order("is_active", { ascending: false })
      .order("next_due_date", { ascending: true })
      .order("created_at", { ascending: false }),
    supabase
      .from("tasks")
      .select(
        `
        id,
        project_id,
        template_id,
        template_occurrence_date,
        title,
        status,
        priority,
        due_at,
        project:projects!tasks_project_id_fkey(id, name, status, archived_at),
        agent:agents!tasks_agent_id_fkey(id, slug, name, brand_color)
      `
      )
      .not("template_id", "is", null)
      .is("archived_at", null)
      .order("template_occurrence_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(120),
    supabase
      .from("routine_runs")
      .select(ROUTINE_RUN_SELECT)
      .order("scheduled_for", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const errorMessage =
    templatesRes.error?.message ??
    tasksRes.error?.message ??
    runsRes.error?.message ??
    null;

  const templates = ((templatesRes.data ?? []) as unknown as RawTemplateRow[]).map(
    normalizeTemplateRow
  );
  const routineRuns = (
    (runsRes.data ?? []) as unknown as RawRoutineRunRow[]
  ).map(normalizeRoutineRunRow);

  interface RawGeneratedTask {
    id: string;
    project_id: string | null;
    template_id: string | null;
    template_occurrence_date: string | null;
    title: string;
    status: string;
    priority: string | null;
    due_at: string | null;
    project:
      | { id: string; name: string; status?: string | null; archived_at?: string | null }
      | Array<{
          id: string;
          name: string;
          status?: string | null;
          archived_at?: string | null;
        }>
      | null;
    agent: TaskAgentSummary | TaskAgentSummary[] | null;
  }

  const generatedTasks: TemplateGeneratedTaskItem[] = [];
  for (const row of (tasksRes.data ?? []) as unknown as RawGeneratedTask[]) {
    const project = pickSingle(row.project);
    if (
      !row.project_id ||
      !row.template_id ||
      !project ||
      project.archived_at ||
      project.status === "archived"
    ) {
      continue;
    }
    generatedTasks.push({
      id: row.id,
      project_id: row.project_id,
      project_name: project.name,
      template_id: row.template_id,
      template_occurrence_date: row.template_occurrence_date ?? "",
      title: row.title,
      status: row.status,
      priority: normalizeTaskPriority(row.priority),
      due_at: row.due_at,
      agent: pickSingle(row.agent),
      href: `/projects/${row.project_id}/tasks/${row.id}`,
    });
  }

  return {
    todayWita,
    templates,
    generatedTasks,
    routineRuns,
    error: errorMessage,
  };
}

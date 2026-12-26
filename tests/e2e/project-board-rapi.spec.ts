import assert from "node:assert/strict";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import path from "node:path";
import type { Readable } from "node:stream";
import { test, expect, chromium, type Browser, type Page } from "@playwright/test";

type Row = Record<string, unknown>;
type NextProcess = ChildProcessByStdio<null, Readable, Readable>;

const ROOT = path.resolve(process.cwd());
const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const SAM_USER_ID = "00000000-0000-4000-8000-000000000002";
const ELSA_USER_ID = "00000000-0000-4000-8000-000000000003";
const OWNER_EMAIL = "owner@museos.local";
const SAM_EMAIL = "sam@museos.local";
const TEST_PASSWORD = "Password123!";
const ANON_KEY = `museos_${createHash("sha256").update("board-rapi-anon").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("board-rapi-service").digest("hex")}`;
const FORBIDDEN_DASH_RE = /[\u2013\u2014]/;

function nowIso() {
  return new Date().toISOString();
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resolveChromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) {
    return process.env.CHROMIUM_PATH;
  }
  return undefined;
}

function splitSelect(input: string) {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (input.slice(start).trim()) parts.push(input.slice(start).trim());
  return parts;
}

function parseInValues(raw: string): string[] {
  const inner = raw.replace(/^\(|\)$/g, "");
  if (!inner) return [];
  return inner.split(",").map((v) => v.replace(/^"|"$/g, ""));
}

function matchesFilter(row: Row, rawKey: string, rawValue: string) {
  let negated = false;
  let key = rawKey;
  let value = rawValue;
  if (rawKey.startsWith("not.")) {
    negated = true;
    key = rawKey.slice(4);
  }
  if (value.startsWith("not.")) {
    negated = !negated;
    value = value.slice(4);
  }

  const sep = value.indexOf(".");
  const op = sep >= 0 ? value.slice(0, sep) : "eq";
  const expected = sep >= 0 ? value.slice(sep + 1) : value;
  const actual = row[key];
  let result = true;

  if (op === "eq" || op === "neq") {
    const eq =
      expected === "null"
        ? actual === null || actual === undefined
        : String(actual ?? "") === expected;
    result = op === "neq" ? !eq : eq;
  } else if (op === "is") {
    result =
      expected === "null"
        ? actual === null || actual === undefined
        : String(actual) === expected;
  } else if (op === "in") {
    const vals = parseInValues(expected);
    result = vals.includes(String(actual ?? ""));
  } else if (["gt", "gte", "lt", "lte"].includes(op)) {
    const left = typeof actual === "number" ? actual : String(actual ?? "");
    const right = typeof actual === "number" ? Number(expected) : expected;
    result =
      op === "gt"
        ? left > right
        : op === "gte"
          ? left >= right
          : op === "lt"
            ? left < right
            : left <= right;
  }

  return negated ? !result : result;
}

function sortRows(rows: Row[], orderValues: string[]) {
  const orders = orderValues
    .flatMap((v) => v.split(","))
    .map((v) => {
      const [column, direction] = v.trim().split(".");
      return { column, desc: direction === "desc" };
    })
    .filter((o) => Boolean(o.column));

  if (orders.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const order of orders) {
      const av = a[order.column];
      const bv = b[order.column];
      if (av === bv) continue;
      if (av === null || av === undefined) return order.desc ? 1 : -1;
      if (bv === null || bv === undefined) return order.desc ? -1 : 1;
      const cmp =
        typeof av === "boolean" && typeof bv === "boolean"
          ? Number(av) - Number(bv)
          : String(av).localeCompare(String(bv));
      if (cmp !== 0) return order.desc ? -cmp : cmp;
    }
    return 0;
  });
}

function inferForeignKey(table: string, relTable: string, hint?: string) {
  if (hint) {
    if (hint.includes("from_agent_id")) return "from_agent_id";
    if (hint.includes("to_agent_id")) return "to_agent_id";
    if (hint.includes("lead_agent_id")) return "lead_agent_id";
    if (hint.includes("actor_user_id")) return "actor_user_id";
    if (hint.includes("actor_agent_id")) return "actor_agent_id";
    if (hint.includes("agent_id")) return "agent_id";
    if (hint.includes("project_id")) return "project_id";
    if (hint.includes("task_id")) return "task_id";
    if (hint.includes("user_id")) return "user_id";
    if (hint.includes("channel_id")) return "channel_id";
  }
  if (relTable === "agents") return "agent_id";
  if (relTable === "projects") return "project_id";
  if (relTable === "tasks") return "task_id";
  if (relTable === "users") return "user_id";
  if (relTable === "channels") return "channel_id";
  return `${relTable.replace(/s$/, "")}_id`;
}

function projectRow(
  db: Map<string, Row[]>,
  table: string,
  row: Row,
  selectParam: string | null
): Row {
  if (!selectParam || selectParam.trim() === "*") return clone(row);
  const out: Row = {};
  for (const part of splitSelect(selectParam)) {
    if (part === "*") {
      Object.assign(out, clone(row));
      continue;
    }
    const relMatch = part.match(
      /^(?:([a-zA-Z0-9_]+):)?([a-zA-Z0-9_]+)(?:!([a-zA-Z0-9_]+))?\((.*)\)$/
    );
    if (relMatch) {
      const alias = relMatch[1] ?? relMatch[2];
      const relTable = relMatch[2];
      const hint = relMatch[3];
      const inner = relMatch[4];
      const fk = inferForeignKey(table, relTable, hint);
      const fkVal = row[fk];
      const relRows = db.get(relTable) ?? [];
      const found = relRows.find((r) => r.id === fkVal);
      out[alias] = found ? projectRow(db, relTable, found, inner) : null;
      continue;
    }
    const aliasMatch = part.match(/^([a-zA-Z0-9_]+):([a-zA-Z0-9_]+)$/);
    if (aliasMatch) {
      out[aliasMatch[1]] = clone(row[aliasMatch[2]] ?? null);
    } else {
      out[part] = clone(row[part] ?? null);
    }
  }
  return out;
}

function queryRows(db: Map<string, Row[]>, table: string, url: URL) {
  let rows = [...(db.get(table) ?? [])];
  for (const [key, value] of url.searchParams) {
    if (["select", "order", "limit", "offset", "count"].includes(key)) continue;
    rows = rows.filter((r) => matchesFilter(r, key, value));
  }
  const totalCount = rows.length;
  rows = sortRows(rows, url.searchParams.getAll("order"));
  const offset = Number(url.searchParams.get("offset") ?? "0");
  const limitRaw = url.searchParams.get("limit");
  if (offset > 0) rows = rows.slice(offset);
  if (limitRaw !== null) rows = rows.slice(0, Number(limitRaw));
  const selectParam = url.searchParams.get("select");
  return {
    rows: rows.map((r) => projectRow(db, table, r, selectParam)),
    count: totalCount,
  };
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

interface BoardHarness {
  baseUrl: string;
  projectId: string;
  finishedProjectId: string;
  finishedProjectName: string;
  finishedChannelSlug: string;
  finishedMessageText: string;
  samAgentId: string;
  elsaAgentId: string;
  bottomTaskId: string;
  bottomTaskTitle: string;
  getProjects: () => Row[];
  getChannels: () => Row[];
  getMessages: () => Row[];
  getTasks: () => Row[];
  getActivities: () => Row[];
  close: () => Promise<void>;
}

async function startHarness(): Promise<BoardHarness> {
  const createdAt = nowIso();
  const samAgentId = randomUUID();
  const elsaAgentId = randomUUID();
  const projectId = randomUUID();
  const finishedProjectId = randomUUID();
  const finishedProjectName = "Proyek Selesai Arsip";
  const finishedChannelSlug = "proyek-selesai-arsip";
  const finishedMessageText = "Riwayat pesan kanal proyek selesai tetap aman.";
  const generalChannelId = randomUUID();
  const projectChannelId = randomUUID();
  const finishedProjectChannelId = randomUUID();

  const agents: Row[] = [
    {
      id: samAgentId,
      slug: "sam",
      name: "Sam",
      division: "Engineering",
      description: "Engineering",
      brand_color: "#2563EB",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: elsaAgentId,
      slug: "elsa",
      name: "Elsa",
      division: "Operations",
      description: "Operations",
      brand_color: "#7C3AED",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ];

  const users: Row[] = [
    {
      id: OWNER_ID,
      email: OWNER_EMAIL,
      full_name: "Owner MuseOS",
      role: "owner",
      agent_id: null,
      avatar_url: null,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: SAM_USER_ID,
      email: SAM_EMAIL,
      full_name: "Operator Sam",
      role: "operator",
      agent_id: samAgentId,
      avatar_url: null,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: ELSA_USER_ID,
      email: "elsa@museos.local",
      full_name: "Operator Elsa",
      role: "operator",
      agent_id: elsaAgentId,
      avatar_url: null,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ];

  const channels: Row[] = [
    {
      id: generalChannelId,
      slug: "umum",
      name: "umum",
      description: "Kanal umum",
      kind: "general",
      agent_id: null,
      project_id: null,
      owner_only_write: false,
      is_archived: false,
      created_by: OWNER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: projectChannelId,
      slug: "proyek-papan-rapi",
      name: "Proyek Papan Rapi",
      description: "Kanal proyek papan tugas",
      kind: "project",
      agent_id: null,
      project_id: projectId,
      owner_only_write: false,
      is_archived: false,
      created_by: OWNER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: finishedProjectChannelId,
      slug: finishedChannelSlug,
      name: finishedProjectName,
      description: "Kanal proyek selesai untuk uji hapus arsip",
      kind: "project",
      agent_id: null,
      project_id: finishedProjectId,
      owner_only_write: false,
      is_archived: false,
      created_by: OWNER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ];

  // 12 tugas di kolom Dikerjakan agar halaman panjang dan kartu paling bawah butuh scroll,
  // ditambah 1 kartu Selesai pendek sebagai pembanding ringkasnya kartu tugas.
  const overdueIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const longBottomDescription =
    "Ringkasan pekerjaan sangat panjang untuk memastikan kartu tugas tetap ringkas hanya beberapa baris saja. Baris kedua menjelaskan ruang lingkup implementasi. Baris ketiga mencatat hasil pemeriksaan kualitas. Baris keempat memuat detail lengkap yang hanya terlihat penuh saat hover atau saat tombol Read more diklik.";
  const tasks: Row[] = [];
  for (let i = 1; i <= 12; i += 1) {
    const ts = new Date(Date.now() - (20 - i) * 60_000).toISOString();
    tasks.push({
      id: randomUUID(),
      project_id: projectId,
      agent_id: i % 2 === 0 ? elsaAgentId : samAgentId,
      created_by: OWNER_ID,
      title: `Tugas Papan #${i}`,
      description:
        i === 12
          ? longBottomDescription
          : `Deskripsi singkat untuk tugas #${i}.`,
      status: "in_progress",
      priority: i === 12 ? "urgent" : "medium",
      risk_category: null,
      template_id: null,
      template_occurrence_date: null,
      due_at: i === 12 ? overdueIso : null,
      completed_at: null,
      archived_at: null,
      created_at: ts,
      updated_at: ts,
    });
  }
  const shortDoneTaskId = randomUUID();
  tasks.push({
    id: shortDoneTaskId,
    project_id: projectId,
    agent_id: samAgentId,
    created_by: OWNER_ID,
    title: "Tugas Selesai Ringkas",
    description: "Sudah selesai dan rapi.",
    status: "done",
    priority: "medium",
    risk_category: null,
    template_id: null,
    template_occurrence_date: null,
    due_at: null,
    completed_at: createdAt,
    archived_at: null,
    created_at: createdAt,
    updated_at: createdAt,
  });
  tasks.push({
    id: randomUUID(),
    project_id: finishedProjectId,
    agent_id: samAgentId,
    created_by: OWNER_ID,
    title: "Deliverable Proyek Selesai",
    description: "Semua pekerjaan proyek ini telah tuntas.",
    status: "done",
    priority: "medium",
    risk_category: null,
    template_id: null,
    template_occurrence_date: null,
    due_at: null,
    completed_at: createdAt,
    archived_at: null,
    created_at: createdAt,
    updated_at: createdAt,
  });

  const bottomTask = tasks[11]!;
  const bottomTaskId = String(bottomTask.id);
  const bottomTaskTitle = String(bottomTask.title);

  const inboxItems: Row[] = tasks.map((t) => ({
    id: randomUUID(),
    agent_id: t.agent_id,
    source_type: "task",
    source_id: t.id,
    project_id: projectId,
    task_id: t.id,
    status: "unread",
    metadata: {},
    read_at: null,
    completed_at: null,
    created_at: t.created_at,
    updated_at: t.updated_at,
  }));

  const db = new Map<string, Row[]>([
    ["agents", agents],
    ["users", users],
    ["channels", channels],
    [
      "channel_members",
      [
        {
          id: randomUUID(),
          channel_id: generalChannelId,
          user_id: OWNER_ID,
          member_role: "owner",
          role_label: null,
          joined_at: createdAt,
          last_read_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: generalChannelId,
          user_id: SAM_USER_ID,
          member_role: "member",
          role_label: null,
          joined_at: createdAt,
          last_read_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: projectChannelId,
          user_id: OWNER_ID,
          member_role: "owner",
          role_label: null,
          joined_at: createdAt,
          last_read_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: projectChannelId,
          user_id: SAM_USER_ID,
          member_role: "member",
          role_label: null,
          joined_at: createdAt,
          last_read_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: projectChannelId,
          user_id: ELSA_USER_ID,
          member_role: "member",
          role_label: null,
          joined_at: createdAt,
          last_read_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: finishedProjectChannelId,
          user_id: OWNER_ID,
          member_role: "owner",
          role_label: null,
          joined_at: createdAt,
          last_read_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: finishedProjectChannelId,
          user_id: SAM_USER_ID,
          member_role: "member",
          role_label: null,
          joined_at: createdAt,
          last_read_at: createdAt,
        },
      ],
    ],
    [
      "projects",
      [
        {
          id: projectId,
          code: "PRJ-RAPI",
          name: "Proyek Papan Rapi",
          description: "Proyek uji papan tugas rapi",
          client_name: null,
          status: "active",
          lead_agent_id: samAgentId,
          created_by: OWNER_ID,
          starts_at: null,
          due_at: null,
          archived_at: null,
          created_at: createdAt,
          updated_at: createdAt,
        },
        {
          id: finishedProjectId,
          code: "PRJ-SELESAI",
          name: finishedProjectName,
          description: "Proyek selesai siap dihapus dan diarsipkan",
          client_name: null,
          status: "active",
          lead_agent_id: samAgentId,
          created_by: OWNER_ID,
          starts_at: null,
          due_at: null,
          archived_at: null,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
    ["tasks", tasks],
    ["task_handoffs", []],
    ["project_activities", []],
    ["agent_inbox_items", inboxItems],
    ["approvals", []],
    ["approval_audit_logs", []],
    ["daily_reports", []],
    [
      "messages",
      [
        {
          id: randomUUID(),
          channel_id: finishedProjectChannelId,
          sender_user_id: OWNER_ID,
          sender_agent_id: null,
          parent_message_id: null,
          content: finishedMessageText,
          message_type: "text",
          metadata: {},
          edited_at: null,
          deleted_at: null,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
    ["urgent_notifications", []],
    ["app_error_logs", []],
    ["agent_channel_activity", []],
    [
      "agent_api_tokens",
      [
        {
          id: randomUUID(),
          agent_id: samAgentId,
          name: "token-sam",
          token_prefix: "mos_sam",
          is_active: true,
          revoked_at: null,
          expires_at: null,
          last_used_at: createdAt,
          created_at: createdAt,
        },
      ],
    ],
    [
      "user_presence",
      [
        { user_id: OWNER_ID, last_seen: createdAt, updated_at: createdAt },
        { user_id: SAM_USER_ID, last_seen: createdAt, updated_at: createdAt },
        { user_id: ELSA_USER_ID, last_seen: createdAt, updated_at: createdAt },
      ],
    ],
  ]);

  const tokenToUser = new Map<string, { id: string; email: string }>();

  function issueSession(email: string) {
    const userRow = users.find((u) => u.email === email);
    if (!userRow) return null;
    const accessToken = `tok_${randomUUID().replace(/-/g, "")}`;
    const refreshToken = `ref_${randomUUID().replace(/-/g, "")}`;
    tokenToUser.set(accessToken, {
      id: String(userRow.id),
      email: String(userRow.email),
    });
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: refreshToken,
      user: {
        id: String(userRow.id),
        aud: "authenticated",
        role: "authenticated",
        email: String(userRow.email),
        app_metadata: { provider: "email", providers: ["email"] },
        user_metadata: { full_name: String(userRow.full_name) },
        created_at: createdAt,
      },
    };
  }

  function resolveSessionUser(req: IncomingMessage) {
    const auth = req.headers.authorization ?? "";
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    return tokenToUser.get(match[1]) ?? null;
  }

  const backendServer: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      res.setHeader("Content-Type", "application/json");

      if (url.pathname === "/auth/v1/token" && req.method === "POST") {
        const body = (await readBody(req)) as { email?: string; password?: string };
        const email = String(body.email ?? "").trim().toLowerCase();
        const session =
          body.password === TEST_PASSWORD ? issueSession(email) : null;
        if (!session) {
          res.writeHead(400).end(JSON.stringify({ error: "Invalid credentials" }));
          return;
        }
        res.writeHead(200).end(JSON.stringify(session));
        return;
      }

      if (url.pathname === "/auth/v1/user" && req.method === "GET") {
        const sessionUser = resolveSessionUser(req);
        if (!sessionUser) {
          res.writeHead(401).end(JSON.stringify({ message: "Unauthorized" }));
          return;
        }
        const userRow = users.find((u) => u.id === sessionUser.id);
        res.writeHead(200).end(
          JSON.stringify({
            id: sessionUser.id,
            aud: "authenticated",
            role: "authenticated",
            email: sessionUser.email,
            user_metadata: { full_name: String(userRow?.full_name ?? "") },
          })
        );
        return;
      }

      if (url.pathname === "/auth/v1/logout" && req.method === "POST") {
        res.writeHead(204).end();
        return;
      }

      if (
        url.pathname === "/rest/v1/rpc/list_channel_member_agent_ids_batch" &&
        req.method === "POST"
      ) {
        const body = (await readBody(req)) as { p_channel_ids?: string[] };
        const requested = new Set(body.p_channel_ids ?? []);
        const userById = new Map(
          (db.get("users") ?? []).map((u) => [String(u.id), u])
        );
        const rows: Array<{ channel_id: string; agent_id: string }> = [];
        for (const cm of db.get("channel_members") ?? []) {
          const chId = String(cm.channel_id);
          if (!requested.has(chId)) continue;
          const u = userById.get(String(cm.user_id));
          if (!u || u.role !== "operator" || !u.is_active || !u.agent_id) {
            continue;
          }
          rows.push({ channel_id: chId, agent_id: String(u.agent_id) });
        }
        res.writeHead(200).end(JSON.stringify(rows));
        return;
      }

      if (
        url.pathname === "/rest/v1/rpc/list_channel_member_agent_ids" &&
        req.method === "POST"
      ) {
        const body = (await readBody(req)) as { p_channel_id?: string };
        const chId = String(body.p_channel_id ?? "");
        const userById = new Map(
          (db.get("users") ?? []).map((u) => [String(u.id), u])
        );
        const rows: Array<{ agent_id: string }> = [];
        for (const cm of db.get("channel_members") ?? []) {
          if (String(cm.channel_id) !== chId) continue;
          const u = userById.get(String(cm.user_id));
          if (!u || u.role !== "operator" || !u.is_active || !u.agent_id) {
            continue;
          }
          rows.push({ agent_id: String(u.agent_id) });
        }
        res.writeHead(200).end(JSON.stringify(rows));
        return;
      }

      if (
        url.pathname === "/rest/v1/rpc/list_dm_targets" &&
        req.method === "POST"
      ) {
        res.writeHead(200).end(JSON.stringify([]));
        return;
      }

      if (!url.pathname.startsWith("/rest/v1/")) {
        res.writeHead(404).end(JSON.stringify({ message: "Not found" }));
        return;
      }

      const table = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
      if (!db.has(table)) db.set(table, []);

      if (req.method === "GET" || req.method === "HEAD") {
        const result = queryRows(db, table, url);
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        const payload = wantsObject ? (result.rows[0] ?? null) : result.rows;
        if (
          url.searchParams.get("count") === "exact" ||
          String(req.headers.prefer ?? "").includes("count=exact")
        ) {
          res.setHeader(
            "Content-Range",
            `0-${Math.max(0, result.rows.length - 1)}/${result.count}`
          );
        }
        res.writeHead(200).end(req.method === "HEAD" ? "" : JSON.stringify(payload));
        return;
      }

      if (req.method === "POST") {
        const body = await readBody(req);
        const rows = db.get(table) ?? [];
        const list = Array.isArray(body) ? (body as Row[]) : [body as Row];
        const ts = nowIso();
        const inserted = list.map((item) => ({
          id: randomUUID(),
          created_at: ts,
          updated_at: ts,
          ...(table === "tasks"
            ? {
                archived_at: null,
                completed_at: null,
                risk_category: null,
                template_id: null,
                template_occurrence_date: null,
              }
            : {}),
          ...clone(item),
        }));
        rows.push(...inserted);
        db.set(table, rows);
        const selectParam = url.searchParams.get("select");
        const projected = inserted.map((r) => projectRow(db, table, r, selectParam));
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        res
          .writeHead(201)
          .end(JSON.stringify(wantsObject ? projected[0] : projected));
        return;
      }

      if (req.method === "PATCH") {
        const body = (await readBody(req)) as Row;
        const rows = db.get(table) ?? [];
        const updated: Row[] = [];
        for (const row of rows) {
          let match = true;
          for (const [key, val] of url.searchParams) {
            if (["select", "order", "limit", "offset"].includes(key)) continue;
            if (!matchesFilter(row, key, val)) {
              match = false;
              break;
            }
          }
          if (match) {
            Object.assign(row, clone(body), { updated_at: nowIso() });
            updated.push(row);
          }
        }
        const selectParam = url.searchParams.get("select");
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        const projected = updated.map((r) => projectRow(db, table, r, selectParam));
        res
          .writeHead(200)
          .end(JSON.stringify(wantsObject ? (projected[0] ?? null) : projected));
        return;
      }

      if (req.method === "DELETE") {
        res
          .writeHead(500)
          .end(
            JSON.stringify({
              message:
                "Hard DELETE must NOT be called; archive via PATCH archived_at instead.",
            })
          );
        return;
      }

      res.writeHead(405).end(JSON.stringify({ message: "Method not allowed" }));
    } catch (err) {
      res.writeHead(500).end(
        JSON.stringify({
          message: err instanceof Error ? err.message : String(err),
        })
      );
    }
  });

  const backendPort = await getFreePort();
  backendServer.listen(backendPort, "127.0.0.1");
  await once(backendServer, "listening");
  const backendUrl = `http://127.0.0.1:${backendPort}`;

  const appPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  const nextBin = path.join(ROOT, "node_modules", ".bin", "next");

  const nextProc: NextProcess = spawn(
    nextBin,
    ["start", "-H", "127.0.0.1", "-p", String(appPort)],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: backendUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
        NO_PROXY: "127.0.0.1,localhost",
        no_proxy: "127.0.0.1,localhost",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok || res.status === 503) break;
    } catch {
      // tunggu siap
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  return {
    baseUrl,
    projectId,
    finishedProjectId,
    finishedProjectName,
    finishedChannelSlug,
    finishedMessageText,
    samAgentId,
    elsaAgentId,
    bottomTaskId,
    bottomTaskTitle,
    getProjects: () => clone(db.get("projects") ?? []),
    getChannels: () => clone(db.get("channels") ?? []),
    getMessages: () => clone(db.get("messages") ?? []),
    getTasks: () => clone(db.get("tasks") ?? []),
    getActivities: () => clone(db.get("project_activities") ?? []),
    close: async () => {
      nextProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 300));
      backendServer.close();
    },
  };
}

async function loginAs(page: Page, baseUrl: string, email: string) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 20_000,
  });
}

async function assertModalCenteredInViewport(
  page: Page,
  modalTestId: string,
  expectedMinScrollY: number
) {
  const modal = page.getByTestId(modalTestId);
  await expect(modal).toBeVisible();

  const metrics = await page.evaluate((testId) => {
    const overlay = document.querySelector<HTMLElement>(
      `[data-testid="${testId}"]`
    );
    const dialogBox = overlay?.firstElementChild as HTMLElement | null;
    if (!overlay || !dialogBox) return null;
    const overlayStyle = window.getComputedStyle(overlay);
    const rect = dialogBox.getBoundingClientRect();
    return {
      position: overlayStyle.position,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollY: window.scrollY,
      rectTop: rect.top,
      rectBottom: rect.bottom,
      rectLeft: rect.left,
      rectRight: rect.right,
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
    };
  }, modalTestId);

  assert.ok(metrics, `Modal ${modalTestId} harus memiliki dialog box`);
  assert.equal(metrics.position, "fixed", `Modal ${modalTestId} harus fixed`);
  assert.ok(
    metrics.scrollY >= expectedMinScrollY,
    `Halaman tidak boleh dipaksa scroll ke atas (scrollY=${metrics.scrollY})`
  );
  assert.ok(
    metrics.rectTop >= 0 && metrics.rectBottom <= metrics.viewportHeight,
    `Modal ${modalTestId} harus berada penuh dalam viewport (top=${metrics.rectTop}, bottom=${metrics.rectBottom}, vh=${metrics.viewportHeight})`
  );
  assert.ok(
    Math.abs(metrics.centerX - metrics.viewportWidth / 2) < 40,
    `Modal ${modalTestId} harus di tengah horizontal`
  );
  assert.ok(
    Math.abs(metrics.centerY - metrics.viewportHeight / 2) < 40,
    `Modal ${modalTestId} harus di tengah vertikal`
  );
}

test.describe("Papan tugas rapi: hapus arsip, tanpa garis kiri, modal tengah", () => {
  let harness: BoardHarness;
  let browser: Browser;

  test.beforeAll(async () => {
    harness = await startHarness();
    browser = await chromium.launch({
      headless: true,
      executablePath: resolveChromiumPath(),
    });
  });

  test.afterAll(async () => {
    await browser?.close();
    await harness?.close();
  });

  test("Owner: kartu tanpa garis kiri, modal tengah dari kartu terbawah, dan hapus mengarsipkan tugas", async () => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 760 },
    });
    const page = await context.newPage();

    await loginAs(page, harness.baseUrl, OWNER_EMAIL);

    // 1. Cek KPI Dashboard sebelum arsip: 12 tugas berjalan & 1 lewat tenggat
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    const kpiTasksBefore = page.getByTestId("dashboard-kpi-tasks");
    await expect(kpiTasksBefore).toContainText("12");
    await expect(kpiTasksBefore).toContainText("1 lewat tenggat");

    // 2. Buka Papan Tugas
    await page.goto(
      `${harness.baseUrl}/projects/${harness.projectId}/board`,
      { waitUntil: "networkidle" }
    );
    await expect(page.getByTestId("project-board")).toBeVisible();
    await expect(page.getByTestId("task-card")).toHaveCount(13);

    // 3. Item 1 baru: kotak kosong "Belum ada tugas" sebesar kartu tugas, tulisan di tengah, kolom sejajar
    const layoutAudit = await page.evaluate(() => {
      const emptyTodo = document.querySelector<HTMLElement>(
        '[data-testid="board-column-empty-todo"]'
      );
      const emptyReview = document.querySelector<HTMLElement>(
        '[data-testid="board-column-empty-in_review"]'
      );
      const doneCard = document.querySelector<HTMLElement>(
        '[data-testid="board-column-done"] [data-testid="task-card"]'
      );
      const cols = ["todo", "in_progress", "in_review", "done"].map((status) => {
        const el = document.querySelector<HTMLElement>(
          `[data-testid="board-column-${status}"]`
        );
        const rect = el?.getBoundingClientRect();
        return rect
          ? { status, top: rect.top, width: rect.width, height: rect.height }
          : null;
      });
      if (!emptyTodo || !emptyReview || !doneCard) return null;
      const emptyRect = emptyTodo.getBoundingClientRect();
      const cardRect = doneCard.getBoundingClientRect();
      const emptyStyle = window.getComputedStyle(emptyTodo);
      return {
        emptyText: emptyTodo.innerText.trim(),
        emptyWidth: emptyRect.width,
        emptyHeight: emptyRect.height,
        cardWidth: cardRect.width,
        cardHeight: cardRect.height,
        display: emptyStyle.display,
        alignItems: emptyStyle.alignItems,
        justifyContent: emptyStyle.justifyContent,
        textAlign: emptyStyle.textAlign,
        cols,
      };
    });
    assert.ok(layoutAudit, "Kotak kosong dan kartu pembanding harus ada");
    assert.match(layoutAudit.emptyText, /Belum ada tugas/i);
    assert.ok(
      Math.abs(layoutAudit.emptyHeight - layoutAudit.cardHeight) <= 16,
      `Tinggi kotak kosong (${layoutAudit.emptyHeight}) harus sebesar kartu tugas (${layoutAudit.cardHeight})`
    );
    assert.ok(
      Math.abs(layoutAudit.emptyWidth - layoutAudit.cardWidth) <= 4,
      `Lebar kotak kosong (${layoutAudit.emptyWidth}) harus sejajar dengan kartu tugas (${layoutAudit.cardWidth})`
    );
    assert.equal(layoutAudit.display, "flex");
    assert.equal(layoutAudit.alignItems, "center");
    assert.equal(layoutAudit.justifyContent, "center");
    assert.equal(layoutAudit.textAlign, "center");
    const firstCol = layoutAudit.cols[0]!;
    for (const col of layoutAudit.cols) {
      assert.ok(col);
      assert.ok(
        Math.abs(col.top - firstCol.top) <= 2,
        `Kolom ${col.status} harus sejajar di bagian atas`
      );
      assert.ok(
        Math.abs(col.width - firstCol.width) <= 4,
        `Lebar kolom ${col.status} harus sejajar`
      );
    }

    // 3b. Pastikan TIDAK ada garis warna-warni di sisi kiri kartu tugas
    // dan tinggi semua kartu seragam (deskripsi pendek, deskripsi panjang + Urgen, kartu Selesai)
    const borderAndHeightAudit = await page.evaluate(() => {
      const cards = Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid="task-card"]')
      );
      return cards.map((card) => {
        const cs = window.getComputedStyle(card);
        const rect = card.getBoundingClientRect();
        return {
          inlineBorderLeftWidth: card.style.borderLeftWidth,
          inlineBorderLeftColor: card.style.borderLeftColor,
          leftWidth: cs.borderLeftWidth,
          topWidth: cs.borderTopWidth,
          leftColor: cs.borderLeftColor,
          topColor: cs.borderTopColor,
          height: rect.height,
        };
      });
    });
    assert.equal(borderAndHeightAudit.length, 13);
    const referenceCardHeight = borderAndHeightAudit[0]!.height;
    for (const item of borderAndHeightAudit) {
      assert.equal(item.inlineBorderLeftWidth, "");
      assert.equal(item.inlineBorderLeftColor, "");
      assert.equal(item.leftWidth, item.topWidth);
      assert.equal(item.leftColor, item.topColor);
      assert.ok(
        Math.abs(item.height - referenceCardHeight) <= 2,
        `Tinggi kartu tugas harus seragam (${item.height} vs ${referenceCardHeight})`
      );
    }

    // Tidak ada dropdown status, tombol Serahkan, atau tombol Hapus di permukaan kartu
    await expect(page.getByTestId("task-status-select")).toHaveCount(0);
    await expect(page.getByTestId("task-handoff-btn")).toHaveCount(0);
    await expect(page.getByTestId("task-delete-btn")).toHaveCount(0);
    await expect(page.getByTestId("task-read-more-btn")).toHaveCount(0);

    // Kartu di kolom Selesai: centang, waktu selesai, tombol Lihat Hasil, dan TIDAK ada tulisan status lama "Dikerjakan"
    const doneColumn = page.getByTestId("board-column-done");
    const doneCard = doneColumn.getByTestId("task-card").first();
    await expect(doneCard).toHaveAttribute("data-task-status", "done");
    await expect(doneCard.getByTestId("task-done-checkmark")).toBeVisible();
    await expect(doneCard.getByTestId("task-card-completed-at")).toContainText(
      /Selesai/i
    );
    await expect(doneCard.getByTestId("task-view-result-btn")).toHaveText(
      "Lihat Hasil"
    );
    await expect(doneCard.getByTestId("task-primary-action-btn")).toHaveCount(0);
    await expect(doneCard.getByTestId("task-card-agent")).toContainText(
      "Sam • Agent Muse"
    );
    const doneCardText = await doneCard.innerText();
    assert.equal(/Dikerjakan/i.test(doneCardText), false);
    assert.equal(/Serahkan/i.test(doneCardText), false);

    // Uji alur tombol utama per kolom: Antrian -> Dikerjakan -> Review -> Selesai
    await page.getByTestId("open-create-task-btn").click();
    await expect(page.getByTestId("task-form-modal")).toBeVisible();
    const flowTaskTitle = "Tugas Alur Kanban Lengkap";
    await page.getByTestId("task-title-input").fill(flowTaskTitle);
    await page.getByTestId("task-desc-input").fill("Uji alur tombol utama per kolom.");
    await page.getByTestId("task-submit-btn").click();
    await expect(page.getByTestId("task-form-modal")).toHaveCount(0);

    const todoColumn = page.getByTestId("board-column-todo");
    const inProgressColumn = page.getByTestId("board-column-in_progress");
    const reviewColumn = page.getByTestId("board-column-in_review");

    const flowCardInTodo = todoColumn.locator('[data-testid="task-card"]', {
      hasText: flowTaskTitle,
    });
    await expect(flowCardInTodo).toBeVisible();
    await expect(
      flowCardInTodo.getByTestId("task-primary-action-btn")
    ).toHaveText("Mulai Kerjakan");
    await expect(
      flowCardInTodo.getByTestId("task-priority-label")
    ).toHaveText("Normal");
    await expect(
      flowCardInTodo.getByTestId("task-card-updated")
    ).toContainText(/Diubah/i);
    await flowCardInTodo.getByTestId("task-primary-action-btn").click();

    const flowCardInProgress = inProgressColumn.locator(
      '[data-testid="task-card"]',
      { hasText: flowTaskTitle }
    );
    await expect(flowCardInProgress).toBeVisible();
    await expect(
      flowCardInProgress.getByTestId("task-primary-action-btn")
    ).toHaveText("Kirim ke Review");
    await flowCardInProgress.getByTestId("task-primary-action-btn").click();

    const flowCardInReview = reviewColumn.locator('[data-testid="task-card"]', {
      hasText: flowTaskTitle,
    });
    await expect(flowCardInReview).toBeVisible();
    await expect(
      flowCardInReview.getByTestId("task-primary-action-btn")
    ).toHaveText("Tandai Selesai");
    await flowCardInReview.getByTestId("task-primary-action-btn").click();

    const flowCardInDone = doneColumn.locator('[data-testid="task-card"]', {
      hasText: flowTaskTitle,
    });
    await expect(flowCardInDone).toBeVisible();
    await expect(flowCardInDone).toHaveAttribute("data-task-status", "done");
    await expect(flowCardInDone.getByTestId("task-done-checkmark")).toBeVisible();
    await expect(
      flowCardInDone.getByTestId("task-card-completed-at")
    ).toContainText(/Selesai/i);
    await expect(
      flowCardInDone.getByTestId("task-view-result-btn")
    ).toHaveText("Lihat Hasil");
    assert.equal(/Dikerjakan/i.test(await flowCardInDone.innerText()), false);

    // Pindah status tetap bisa lewat Lihat Detail (modal detail) dan tetap sinkron
    await flowCardInDone.getByTestId("task-card-menu-btn").click();
    await flowCardInDone.getByTestId("task-menu-detail-btn").click();
    await expect(page.getByTestId("task-detail-modal")).toBeVisible();
    await expect(
      page.getByTestId("task-detail-modal-status-select")
    ).toHaveValue("done");
    await page.getByTestId("task-detail-modal-done-btn").click();
    await expect(page.getByTestId("task-detail-modal")).toHaveCount(0);

    // Arsipkan tugas uji alur agar jumlah kartu kembali 13 untuk uji lanjutan
    await flowCardInDone.getByTestId("task-card-menu-btn").click();
    await flowCardInDone.getByTestId("task-delete-btn").click();
    await page.getByTestId("task-delete-confirm-btn").click();
    await expect(page.getByTestId("task-delete-modal")).toHaveCount(0);
    await expect(page.getByTestId("task-card")).toHaveCount(13);

    // Pastikan tidak ada tombol "Arsip" terpisah pada kartu
    const bottomCard = page.locator(
      `[data-testid="task-card"][data-task-id="${harness.bottomTaskId}"]`
    );
    await bottomCard.scrollIntoViewIfNeeded();
    await expect(bottomCard.getByRole("button", { name: /arsip/i })).toHaveCount(0);
    await expect(bottomCard.getByTestId("task-urgent-badge")).toHaveText("Urgen");
    await expect(bottomCard.getByTestId("task-card-updated")).toContainText(
      /Diubah/i
    );
    await expect(bottomCard.getByTestId("task-card-agent")).toContainText(
      "Elsa • Agent Muse"
    );
    await expect(
      bottomCard.getByTestId("task-primary-action-btn")
    ).toHaveText("Kirim ke Review");

    // Tambahan Owner: kartu dengan deskripsi panjang dipotong ringkas 2 baris
    const descClamping = await bottomCard
      .getByTestId("task-card-description")
      .evaluate((el) => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        lineClamp: window.getComputedStyle(el).webkitLineClamp,
      }));
    assert.equal(descClamping.lineClamp, "2");
    assert.ok(
      descClamping.scrollHeight > descClamping.clientHeight + 1,
      `Deskripsi panjang harus terpotong (scrollHeight=${descClamping.scrollHeight}, clientHeight=${descClamping.clientHeight})`
    );

    const scrollYAtBottom = await page.evaluate(() => window.scrollY);
    assert.ok(
      scrollYAtBottom > 300,
      `Halaman seharusnya sudah di-scroll ke kartu terbawah (scrollY=${scrollYAtBottom})`
    );

    // Item 2 baru: pratinjau hover dihapus total (tidak ada tooltip DOM maupun atribut title)
    await bottomCard.getByTestId("task-card-description").hover();
    await expect(
      page.locator('[data-testid="task-card-description-tooltip"]')
    ).toHaveCount(0);
    await expect(page.locator('[role="tooltip"]')).toHaveCount(0);
    const hoverAttrAudit = await bottomCard.evaluate((card) => {
      const desc = card.querySelector('[data-testid="task-card-description"]');
      const title = card.querySelector('[data-testid="task-card-title"]');
      return {
        descTitle: desc?.getAttribute("title"),
        headingTitle: title?.getAttribute("title"),
      };
    });
    assert.equal(hoverAttrAudit.descTitle, null);
    assert.equal(hoverAttrAudit.headingTitle, null);

    // Baca lengkap lewat menu titik tiga -> Lihat Detail membuka modal detail di tengah layar tanpa scroll ke atas
    await bottomCard.getByTestId("task-card-menu-btn").click();
    await expect(bottomCard.getByTestId("task-card-menu")).toBeVisible();
    await bottomCard.getByTestId("task-menu-detail-btn").click();
    await assertModalCenteredInViewport(
      page,
      "task-detail-modal",
      scrollYAtBottom - 50
    );
    const detailModalText = await page
      .getByTestId("task-detail-modal")
      .innerText();
    assert.equal(FORBIDDEN_DASH_RE.test(detailModalText), false);
    await expect(
      page.getByTestId("task-detail-modal-description")
    ).toContainText("tombol Read more diklik");
    await page.getByTestId("task-detail-modal-done-btn").click();
    await expect(page.getByTestId("task-detail-modal")).toHaveCount(0);

    // 4. Item 3: Klik Serahkan dari menu titik tiga pada kartu terbawah -> buka pop-up modal di tengah layar
    await bottomCard.getByTestId("task-card-menu-btn").click();
    await bottomCard.getByTestId("task-handoff-btn").click();
    await assertModalCenteredInViewport(page, "handoff-modal", scrollYAtBottom - 50);
    const handoffModalText = await page.getByTestId("handoff-modal").innerText();
    assert.equal(FORBIDDEN_DASH_RE.test(handoffModalText), false);
    await page.getByTestId("handoff-note-input").fill("Lanjutkan uji papan.");
    await page.getByTestId("handoff-submit-btn").click();
    await expect(page.getByTestId("handoff-modal")).toHaveCount(0);
    await expect(page.getByTestId("handoffs-list")).toContainText(
      harness.bottomTaskTitle
    );

    // 5. Item 3: Klik Ubah dari menu titik tiga pada kartu terbawah -> buka pop-up modal di tengah layar
    await bottomCard.scrollIntoViewIfNeeded();
    await bottomCard.getByTestId("task-card-menu-btn").click();
    await bottomCard.getByTestId("task-edit-btn").click();
    await assertModalCenteredInViewport(
      page,
      "task-form-modal",
      scrollYAtBottom - 50
    );
    const editModalText = await page.getByTestId("task-form-modal").innerText();
    assert.equal(FORBIDDEN_DASH_RE.test(editModalText), false);
    const updatedTitle = "Tugas Papan Terbawah Diperbarui";
    await page.getByTestId("task-title-input").fill(updatedTitle);
    await page.getByTestId("task-submit-btn").click();
    await expect(page.getByTestId("task-form-modal")).toHaveCount(0);
    await expect(bottomCard.getByTestId("task-card-title")).toHaveText(
      updatedTitle
    );

    // 6. Item 1 & 3: Klik Hapus dari menu titik tiga pada kartu terbawah -> pop-up konfirmasi di tengah layar
    await bottomCard.scrollIntoViewIfNeeded();
    await bottomCard.getByTestId("task-card-menu-btn").click();
    await bottomCard.getByTestId("task-delete-btn").click();
    await assertModalCenteredInViewport(
      page,
      "task-delete-modal",
      scrollYAtBottom - 50
    );

    const deleteDesc = await page
      .getByTestId("task-delete-modal-description")
      .innerText();
    assert.match(deleteDesc, /tampilan di papan/i);
    assert.match(deleteDesc, /diarsipkan/i);
    assert.match(deleteDesc, /tetap tersimpan/i);
    const deleteModalAllText = await page
      .getByTestId("task-delete-modal")
      .innerText();
    assert.equal(FORBIDDEN_DASH_RE.test(deleteModalAllText), false);

    // Batal tidak mengarsipkan tugas
    await page.getByTestId("task-delete-cancel-btn").click();
    await expect(page.getByTestId("task-delete-modal")).toHaveCount(0);
    await expect(bottomCard).toBeVisible();

    // Konfirmasi Hapus -> hilang dari papan, data di DB tetap ada dengan archived_at terisi
    await bottomCard.getByTestId("task-card-menu-btn").click();
    await bottomCard.getByTestId("task-delete-btn").click();
    await page.getByTestId("task-delete-confirm-btn").click();
    await expect(page.getByTestId("task-delete-modal")).toHaveCount(0);
    await expect(bottomCard).toHaveCount(0);
    await expect(page.getByTestId("task-card")).toHaveCount(12);

    const storedRows = harness.getTasks();
    assert.equal(storedRows.length, 15, "Data tugas harus tetap tersimpan di DB");
    const archivedRow = storedRows.find((r) => r.id === harness.bottomTaskId);
    assert.ok(archivedRow, "Baris tugas terarsip harus masih ada di DB");
    assert.ok(
      typeof archivedRow.archived_at === "string" &&
        archivedRow.archived_at.length > 0,
      "Kolom archived_at harus terisi"
    );

    const archivedActivity = harness
      .getActivities()
      .find((a) => a.event_type === "task_archived");
    assert.ok(archivedActivity, "Aktivitas task_archived harus tercatat");

    // Reload papan: tugas terarsip tetap tidak tampil
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("task-card")).toHaveCount(12);
    await expect(bottomCard).toHaveCount(0);

    // 7. Cek KPI Dashboard setelah arsip tugas: 11 tugas berjalan, 0 lewat tenggat, dan 2 proyek aktif
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    const kpiTasksAfter = page.getByTestId("dashboard-kpi-tasks");
    await expect(kpiTasksAfter).toContainText("11");
    await expect(kpiTasksAfter).not.toContainText("lewat tenggat");
    await expect(kpiTasksAfter).toContainText("Di 2 proyek aktif");
    await expect(
      page.getByTestId("dashboard-active-project-item")
    ).toHaveCount(2);

    // 8. Item 3 baru: Papan proyek selesai punya opsi Hapus (Owner), pop-up konfirmasi jelas,
    // arsipkan proyek (archived_at), hilangkan dari daftar Papan Proyek, sidebar, dan KPI,
    // tanpa menghapus kanal proyek dan riwayat pesan.
    await page.goto(
      `${harness.baseUrl}/projects/${harness.finishedProjectId}/board`,
      { waitUntil: "networkidle" }
    );
    await expect(page.getByTestId("board-project-name")).toHaveText(
      harness.finishedProjectName
    );
    // Papan proyek berumah di sidebar Home: kanal proyek tampil di daftar
    // Proyek sidebar Home, bukan lagi sidebar Tugas terpisah.
    await expect(page.getByTestId("sidebar-channels-project")).toContainText(
      harness.finishedProjectName
    );

    await page.getByTestId("board-delete-project-btn").click();
    await expect(page.getByTestId("project-delete-modal")).toBeVisible();
    const projectDeleteDesc = await page
      .getByTestId("project-delete-modal-description")
      .innerText();
    assert.match(projectDeleteDesc, /diarsipkan/i);
    assert.match(projectDeleteDesc, /tetap tersimpan/i);
    assert.match(projectDeleteDesc, /daftar Papan Proyek/i);
    assert.match(projectDeleteDesc, /sidebar/i);
    assert.match(projectDeleteDesc, /KPI/i);
    assert.match(projectDeleteDesc, /Kanal proyek dan riwayat pesan tidak dihapus/i);
    const projectDeleteModalAllText = await page
      .getByTestId("project-delete-modal")
      .innerText();
    assert.equal(FORBIDDEN_DASH_RE.test(projectDeleteModalAllText), false);

    // Batal tidak mengarsipkan proyek
    await page.getByTestId("project-delete-cancel-btn").click();
    await expect(page.getByTestId("project-delete-modal")).toHaveCount(0);

    // Konfirmasi Hapus -> redirect ke /projects, proyek hilang dari daftar & sidebar
    await page.getByTestId("board-delete-project-btn").click();
    await page.getByTestId("project-delete-confirm-btn").click();
    await page.waitForURL((url) => url.pathname === "/projects", {
      timeout: 20_000,
    });
    await expect(
      page.getByTestId(`project-card-${harness.finishedProjectId}`)
    ).toHaveCount(0);
    await expect(page.getByTestId("sidebar-channels-project")).not.toContainText(
      harness.finishedProjectName
    );
    await expect(
      page.getByTestId(`project-card-${harness.projectId}`)
    ).toBeVisible();

    // Pastikan data proyek tetap tersimpan di DB dengan archived_at terisi
    const projectRows = harness.getProjects();
    assert.equal(projectRows.length, 2, "Data proyek harus tetap tersimpan di DB");
    const archivedProjectRow = projectRows.find(
      (p) => p.id === harness.finishedProjectId
    );
    assert.ok(archivedProjectRow);
    assert.ok(
      typeof archivedProjectRow.archived_at === "string" &&
        archivedProjectRow.archived_at.length > 0,
      "Kolom archived_at pada projects harus terisi"
    );

    // Kanal proyek dan riwayat pesan TIDAK dihapus dan masih dapat diakses langsung
    const channelRows = harness.getChannels();
    const projectChannelRow = channelRows.find(
      (c) => c.slug === harness.finishedChannelSlug
    );
    assert.ok(projectChannelRow, "Kanal proyek tidak boleh dihapus");
    assert.equal(
      projectChannelRow.is_archived,
      false,
      "Kanal proyek tidak boleh diarsipkan/dihapus"
    );
    const messageRows = harness.getMessages();
    assert.ok(
      messageRows.some((m) => m.content === harness.finishedMessageText),
      "Riwayat pesan kanal proyek tidak boleh dihapus"
    );

    await page.goto(`${harness.baseUrl}/channels/${harness.finishedChannelSlug}`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByText(harness.finishedMessageText)).toBeVisible();

    // Papan proyek terarsip tidak lagi dapat dibuka sebagai papan aktif
    await page.goto(
      `${harness.baseUrl}/projects/${harness.finishedProjectId}/board`,
      { waitUntil: "networkidle" }
    );
    await expect(page.getByTestId("board-not-found")).toBeVisible();

    // KPI Dashboard turun dari "Di 2 proyek aktif" menjadi "Di 1 proyek aktif"
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("dashboard-kpi-tasks")).toContainText(
      "Di 1 proyek aktif"
    );
    await expect(
      page.getByTestId("dashboard-active-project-item")
    ).toHaveCount(1);

    await context.close();
  });

  test("Operator tidak melihat tombol Hapus dan ditolak 403 saat memanggil DELETE API", async () => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 760 },
    });
    const page = await context.newPage();

    await loginAs(page, harness.baseUrl, SAM_EMAIL);
    await page.goto(
      `${harness.baseUrl}/projects/${harness.projectId}/board`,
      { waitUntil: "networkidle" }
    );

    await expect(page.getByTestId("task-card")).toHaveCount(12);
    await expect(page.getByTestId("task-delete-btn")).toHaveCount(0);
    await expect(page.getByTestId("board-delete-project-btn")).toHaveCount(0);

    // Operator juga tidak melihat tombol Hapus proyek di halaman /projects
    await page.goto(`${harness.baseUrl}/projects`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("projects-page-header")).toBeVisible();
    await expect(page.getByTestId("project-delete-btn")).toHaveCount(0);

    // Kembali ke papan untuk cek modal Ubah dan tolakan 403 DELETE API
    await page.goto(
      `${harness.baseUrl}/projects/${harness.projectId}/board`,
      { waitUntil: "networkidle" }
    );

    // Pastikan menu titik tiga Operator tidak memiliki tombol Hapus dan Ubah membuka modal tengah
    const firstCard = page.getByTestId("task-card").first();
    await firstCard.getByTestId("task-card-menu-btn").click();
    await expect(firstCard.getByTestId("task-card-menu")).toBeVisible();
    await expect(firstCard.getByTestId("task-delete-btn")).toHaveCount(0);
    await firstCard.getByTestId("task-edit-btn").click();
    await expect(page.getByTestId("task-form-modal")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("task-form-modal")).toHaveCount(0);

    // Panggilan langsung DELETE tugas oleh Operator harus ditolak 403 dan tidak mengarsipkan tugas
    const activeTask = harness
      .getTasks()
      .find((t) => t.archived_at === null && t.project_id === harness.projectId);
    assert.ok(activeTask);
    const deleteStatus = await page.evaluate(
      async ({ projectId, taskId }) => {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
          { method: "DELETE" }
        );
        return res.status;
      },
      { projectId: harness.projectId, taskId: String(activeTask.id) }
    );
    assert.equal(deleteStatus, 403);

    const stillActive = harness
      .getTasks()
      .find((t) => t.id === activeTask.id);
    assert.equal(stillActive?.archived_at, null);

    // Panggilan langsung DELETE proyek oleh Operator harus ditolak 403 dan tidak mengarsipkan proyek
    const deleteProjectStatus = await page.evaluate(async (projectId) => {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
        method: "DELETE",
      });
      return res.status;
    }, harness.projectId);
    assert.equal(deleteProjectStatus, 403);

    const projectStillActive = harness
      .getProjects()
      .find((p) => p.id === harness.projectId);
    assert.equal(projectStillActive?.archived_at, null);

    await context.close();
  });
});

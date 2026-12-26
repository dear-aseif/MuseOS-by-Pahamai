import assert from "node:assert/strict";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import path from "node:path";
import type { Readable } from "node:stream";
import { test, expect, chromium, type Browser } from "@playwright/test";

type Row = Record<string, unknown>;
type NextProcess = ChildProcessByStdio<null, Readable, Readable>;

interface QueryLogEntry {
  method: string;
  pathname: string;
  search: string;
}

const ROOT = path.resolve(process.cwd());
const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const OWNER_EMAIL = "owner@museos.local";
const SAM_EMAIL = "sam@museos.local";
const TEST_PASSWORD = "Password123!";
const ANON_KEY = `museos_${createHash("sha256").update("shell-diet-anon").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("shell-diet-service").digest("hex")}`;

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
      return { column, descending: direction === "desc" };
    })
    .filter((o) => o.column);
  return [...rows].sort((aRow, bRow) => {
    for (const order of orders) {
      const a = aRow[order.column];
      const b = bRow[order.column];
      if (a === b) continue;
      if (a === null || a === undefined) return 1;
      if (b === null || b === undefined) return -1;
      const cmp = a < b ? -1 : 1;
      return order.descending ? -cmp : cmp;
    }
    return 0;
  });
}

function relationTable(alias: string) {
  if (
    [
      "agent",
      "sender_agent",
      "actor_agent",
      "lead_agent",
      "recipient_agent",
      "from_agent",
    ].includes(alias)
  ) {
    return "agents";
  }
  if (["sender_user", "actor_user", "requester", "decider", "author"].includes(alias)) {
    return "users";
  }
  if (alias === "channel") return "channels";
  if (alias === "project") return "projects";
  if (alias === "task") return "tasks";
  return null;
}

function selectRow(row: Row, select: string | null, db: Map<string, Row[]>): Row {
  if (!select || select === "*") return clone(row);
  const result: Row = {};
  for (const part of splitSelect(select)) {
    const rel = /^([a-zA-Z_][a-zA-Z0-9_]*):[a-zA-Z_][a-zA-Z0-9_]*(?:![a-zA-Z0-9_]+)?\((.*)\)$/.exec(
      part
    );
    if (rel) {
      const [, alias, nested] = rel;
      if (alias === "attachments") {
        result[alias] = [];
        continue;
      }
      const table = relationTable(alias);
      const fk =
        alias === "requester"
          ? row["requested_by"]
          : alias === "decider"
            ? row["decided_by"]
            : alias === "author"
              ? row["author_user_id"]
              : row[`${alias}_id`];
      const related =
        table && fk
          ? (db.get(table) ?? []).find((c) => c.id === fk)
          : null;
      result[alias] = related ? selectRow(related, nested, db) : null;
      continue;
    }
    const [name] = part.split(":");
    if (name && name !== "count") {
      result[name] = clone(row[name] ?? null);
    }
  }
  return result;
}

function queryRows(db: Map<string, Row[]>, table: string, url: URL) {
  let rows = [...(db.get(table) ?? [])];
  for (const [key, value] of url.searchParams) {
    if (["select", "order", "limit", "offset", "head", "count"].includes(key)) {
      continue;
    }
    rows = rows.filter((row) => matchesFilter(row, key, value));
  }
  rows = sortRows(rows, url.searchParams.getAll("order"));
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? rows.length);
  const total = rows.length;
  rows = rows.slice(offset, offset + limit);
  const select = url.searchParams.get("select");
  return {
    count: total,
    rows: rows.map((row) => selectRow(row, select, db)),
  };
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

async function getFreePort(): Promise<number> {
  const srv = createNetServer();
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  const addr = srv.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  srv.close();
  return port;
}

interface DietHarness {
  baseUrl: string;
  todayWita: string;
  agents: Row[];
  operatorUsers: Row[];
  queryLog: QueryLogEntry[];
  clearQueryLog: () => void;
  setDailyReports: (rows: Row[]) => void;
  close: () => Promise<void>;
}

async function startDietHarness(): Promise<DietHarness> {
  const createdAt = nowIso();
  const todayWita = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const agents = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      slug: "elsa",
      name: "Elsa",
      division: "Business Development & Internal",
      description: "Orkestrator utama Muse Agency.",
      brand_color: "#7C3AED",
      is_orchestrator: true,
      is_active: true,
      created_at: createdAt,
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      slug: "sam",
      name: "Sam",
      division: "Product Development",
      description: "Engineering & Architecture.",
      brand_color: "#2563EB",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
    },
    {
      id: "10000000-0000-4000-8000-000000000003",
      slug: "deva",
      name: "Deva",
      division: "Marketing & Social Media",
      description: "Campaign & Content.",
      brand_color: "#059669",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
    },
    {
      id: "10000000-0000-4000-8000-000000000004",
      slug: "lulu",
      name: "Lulu",
      division: "Security & QA",
      description: "Audit & Reliability.",
      brand_color: "#DB2777",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
    },
  ];

  const users = [
    {
      id: OWNER_ID,
      email: OWNER_EMAIL,
      full_name: "Owner MuseOS",
      avatar_url: null,
      role: "owner",
      agent_id: null,
      is_active: true,
      created_at: createdAt,
    },
    ...agents.map((ag, idx) => ({
      id: `20000000-0000-4000-8000-00000000000${idx + 1}`,
      email: `${ag.slug}@museos.local`,
      full_name: `Operator ${ag.name}`,
      avatar_url: null,
      role: "operator",
      agent_id: ag.id,
      is_active: true,
      created_at: createdAt,
    })),
  ];

  const projectId = "00000000-0000-4000-8000-000000000201";
  const umumId = "00000000-0000-4000-8000-000000000101";
  const pengumumanId = "00000000-0000-4000-8000-000000000102";
  const divElsaId = "00000000-0000-4000-8000-000000000103";
  const divSamId = "00000000-0000-4000-8000-000000000104";
  const divDevaId = "00000000-0000-4000-8000-000000000105";
  const divLuluId = "00000000-0000-4000-8000-000000000106";
  const projChId = "00000000-0000-4000-8000-000000000107";
  const dmElsaOwnerId = "00000000-0000-4000-8000-000000000108";
  const dmDevaSamId = "00000000-0000-4000-8000-000000000109";

  const channels = [
    {
      id: umumId,
      slug: "umum",
      name: "umum",
      description: "Ruang bersama tim dan agent.",
      kind: "general",
      agent_id: null,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: pengumumanId,
      slug: "pengumuman",
      name: "pengumuman",
      description: "Pengumuman resmi Owner.",
      kind: "general",
      agent_id: null,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: divElsaId,
      slug: "bisnis-elsa",
      name: "bisnis-elsa",
      description: "Divisi Elsa.",
      kind: "division",
      agent_id: agents[0].id,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: divSamId,
      slug: "produk-sam",
      name: "produk-sam",
      description: "Divisi Sam.",
      kind: "division",
      agent_id: agents[1].id,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: divDevaId,
      slug: "marketing-deva",
      name: "marketing-deva",
      description: "Divisi Deva.",
      kind: "division",
      agent_id: agents[2].id,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: divLuluId,
      slug: "security-lulu",
      name: "security-lulu",
      description: "Divisi Lulu.",
      kind: "division",
      agent_id: agents[3].id,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: projChId,
      slug: "proyek-beta",
      name: "Proyek Beta",
      description: "Kanal proyek uji diet CPU.",
      kind: "project",
      agent_id: null,
      project_id: projectId,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: dmElsaOwnerId,
      slug: "dm-elsa-owner",
      name: "DM elsa & owner",
      description: "DM Owner dan Elsa.",
      kind: "dm",
      agent_id: null,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: dmDevaSamId,
      slug: "dm-deva-sam",
      name: "DM deva & sam",
      description: "DM antar agent Deva dan Sam.",
      kind: "dm",
      agent_id: null,
      project_id: null,
      is_archived: false,
      created_by: users[2].id,
    },
  ];

  const operatorUsers = users.filter((u) => u.role === "operator");
  const channelMembers: Row[] = [
    ...operatorUsers.map((u) => ({
      id: randomUUID(),
      channel_id: umumId,
      user_id: u.id,
      member_role: "member",
    })),
    ...operatorUsers.map((u) => ({
      id: randomUUID(),
      channel_id: pengumumanId,
      user_id: u.id,
      member_role: "member",
    })),
    { id: randomUUID(), channel_id: divElsaId, user_id: operatorUsers[0].id, member_role: "member" },
    { id: randomUUID(), channel_id: divSamId, user_id: operatorUsers[1].id, member_role: "member" },
    { id: randomUUID(), channel_id: divDevaId, user_id: operatorUsers[2].id, member_role: "member" },
    { id: randomUUID(), channel_id: divLuluId, user_id: operatorUsers[3].id, member_role: "member" },
    ...operatorUsers.map((u) => ({
      id: randomUUID(),
      channel_id: projChId,
      user_id: u.id,
      member_role: "member",
    })),
    { id: randomUUID(), channel_id: dmElsaOwnerId, user_id: OWNER_ID, member_role: "member" },
    { id: randomUUID(), channel_id: dmElsaOwnerId, user_id: operatorUsers[0].id, member_role: "member" },
    { id: randomUUID(), channel_id: dmDevaSamId, user_id: operatorUsers[2].id, member_role: "member" },
    { id: randomUUID(), channel_id: dmDevaSamId, user_id: operatorUsers[1].id, member_role: "member" },
  ];

  const db = new Map<string, Row[]>([
    ["agents", agents],
    ["users", users],
    ["channels", channels],
    ["channel_members", channelMembers],
    [
      "projects",
      [
        {
          id: projectId,
          code: "PRJ-BETA-01",
          name: "Proyek Beta",
          description: "Proyek uji shell.",
          status: "active",
          lead_agent_id: agents[1].id,
          created_by: OWNER_ID,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
    [
      "messages",
      [
        {
          id: randomUUID(),
          channel_id: umumId,
          sender_user_id: OWNER_ID,
          sender_agent_id: null,
          content: "Pesan pembuka kanal umum diet CPU.",
          message_type: "text",
          deleted_at: null,
          created_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: dmElsaOwnerId,
          sender_user_id: operatorUsers[0].id,
          sender_agent_id: agents[0].id,
          content: "Halo Owner, ini pesan DM Elsa.",
          message_type: "text",
          deleted_at: null,
          created_at: createdAt,
        },
        {
          id: randomUUID(),
          channel_id: dmDevaSamId,
          sender_user_id: operatorUsers[1].id,
          sender_agent_id: agents[1].id,
          content: "Diskusi internal Sam ke Deva.",
          message_type: "text",
          deleted_at: null,
          created_at: createdAt,
        },
      ],
    ],
    ["message_attachments", []],
    [
      "agent_api_tokens",
      agents.map((ag, idx) => ({
        id: `30000000-0000-4000-8000-00000000000${idx + 1}`,
        agent_id: ag.id,
        label: `Token ${ag.name}`,
        token_prefix: `museos_0000000${idx + 1}`,
        scopes: ["inbox:read", "messages:write"],
        is_active: true,
        last_used_at: createdAt,
        created_at: createdAt,
        revoked_at: null,
        expires_at: null,
      })),
    ],
    [
      "user_presence",
      operatorUsers.map((u, idx) => ({
        user_id: u.id,
        agent_id: u.agent_id,
        // Elsa & Sam online (aktif), Deva & Lulu offline (>1 jam lalu)
        last_seen:
          idx < 2
            ? createdAt
            : new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      })),
    ],
    [
      "agent_channel_activity",
      agents.map((ag) => ({
        agent_id: ag.id,
        channel_id: umumId,
        last_read_message_id: null,
        last_read_at: createdAt,
        state: "working",
        state_detail: `Sedang memantau kanal oleh ${ag.name}`,
        state_updated_at: createdAt,
        created_at: createdAt,
      })),
    ],
    [
      "daily_reports",
      [
        {
          id: randomUUID(),
          agent_id: agents[1].id,
          author_user_id: operatorUsers[1].id,
          report_date: todayWita,
          summary: "TEKS_PANJANG_RINGKASAN_TIDAK_BOLEH_DIMUAT_DI_SHELL",
          completed_today: "TEKS_PANJANG_SELESAI_TIDAK_BOLEH_DIMUAT_DI_SHELL",
          in_progress: "TEKS_PANJANG_BERJALAN_TIDAK_BOLEH_DIMUAT_DI_SHELL",
          blockers_text: "Menunggu verifikasi migrasi",
          plan_tomorrow: "TEKS_PANJANG_BESOK_TIDAK_BOLEH_DIMUAT_DI_SHELL",
          status: "submitted",
          submitted_at: createdAt,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
    [
      "approvals",
      [
        {
          id: randomUUID(),
          agent_id: agents[1].id,
          project_id: projectId,
          task_id: null,
          requested_by: operatorUsers[1].id,
          decided_by: null,
          title: "Rilis Diet CPU Shell",
          category: "product_release",
          description: "Persetujuan uji.",
          payload: {},
          status: "pending",
          decision_note: null,
          decided_at: null,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
    ["approval_audit_logs", []],
    ["agent_inbox_items", []],
    ["tasks", []],
    ["task_handoffs", []],
    ["project_activities", []],
    ["urgent_notifications", []],
    ["app_error_logs", []],
  ]);

  const sessions = new Map<string, Row>();
  const queryLog: QueryLogEntry[] = [];

  function resolveSessionUser(req: IncomingMessage): Row | null {
    const authHeader = req.headers.authorization ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    return sessions.get(token) ?? null;
  }

  const backendServer: Server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/auth/v1/user" || url.pathname.startsWith("/rest/v1/")) {
        queryLog.push({
          method: req.method ?? "GET",
          pathname: url.pathname,
          search: url.search,
        });
      }

      if (url.pathname === "/auth/v1/token" && req.method === "POST") {
        const body = (await readBody(req)) as { email?: string; password?: string };
        const matched = users.find((u) => u.email === body.email);
        if (!matched || body.password !== TEST_PASSWORD) {
          res.writeHead(400).end(JSON.stringify({ error: "invalid_grant" }));
          return;
        }
        const accessToken = randomUUID();
        const authUser = {
          id: matched.id,
          email: matched.email,
          aud: "authenticated",
          role: "authenticated",
          app_metadata: { provider: "email" },
          user_metadata: { full_name: matched.full_name },
          created_at: createdAt,
        };
        sessions.set(accessToken, authUser);
        res.writeHead(200).end(
          JSON.stringify({
            access_token: accessToken,
            refresh_token: randomUUID(),
            token_type: "bearer",
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user: authUser,
          })
        );
        return;
      }

      if (url.pathname === "/auth/v1/user" && req.method === "GET") {
        const sessionUser = resolveSessionUser(req);
        if (!sessionUser) {
          res.writeHead(403).end(JSON.stringify({ error: "invalid_token" }));
          return;
        }
        res.writeHead(200).end(JSON.stringify(sessionUser));
        return;
      }

      if (url.pathname === "/auth/v1/logout" && req.method === "POST") {
        const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        sessions.delete(token);
        res.writeHead(204).end();
        return;
      }

      if (
        url.pathname === "/rest/v1/rpc/get_channels_member_agent_ids" &&
        req.method === "POST"
      ) {
        const body = (await readBody(req)) as { p_channel_ids?: string[] };
        const requested = new Set(body.p_channel_ids ?? []);
        const userById = new Map((db.get("users") ?? []).map((u) => [String(u.id), u]));
        const seen = new Set<string>();
        const rows: Array<{ channel_id: string; agent_id: string }> = [];
        for (const cm of db.get("channel_members") ?? []) {
          const chId = String(cm.channel_id);
          if (!requested.has(chId)) continue;
          const u = userById.get(String(cm.user_id));
          if (!u || u.role !== "operator" || !u.is_active || !u.agent_id) continue;
          const pair = `${chId}:${u.agent_id}`;
          if (seen.has(pair)) continue;
          seen.add(pair);
          rows.push({ channel_id: chId, agent_id: String(u.agent_id) });
        }
        res.writeHead(200).end(JSON.stringify(rows));
        return;
      }

      if (
        url.pathname === "/rest/v1/rpc/get_channel_member_agent_ids" &&
        req.method === "POST"
      ) {
        const body = (await readBody(req)) as { p_channel_id?: string };
        const chId = String(body.p_channel_id ?? "");
        const userById = new Map((db.get("users") ?? []).map((u) => [String(u.id), u]));
        const ids = Array.from(
          new Set(
            (db.get("channel_members") ?? [])
              .filter((cm) => String(cm.channel_id) === chId)
              .map((cm) => userById.get(String(cm.user_id)))
              .filter((u): u is Row => Boolean(u && u.role === "operator" && u.is_active && u.agent_id))
              .map((u) => String(u.agent_id))
          )
        );
        res.writeHead(200).end(JSON.stringify(ids.map((agent_id) => ({ agent_id }))));
        return;
      }

      if (url.pathname === "/rest/v1/rpc/list_dm_targets" && req.method === "POST") {
        const sessionUser = resolveSessionUser(req);
        const me = users.find((u) => u.id === sessionUser?.id);
        const meKey =
          me?.role === "operator"
            ? (agents.find((a) => a.id === me.agent_id)?.slug ?? "sam")
            : "owner";
        const canonical = (a: string, b: string) =>
          a < b ? `dm-${a}-${b}` : `dm-${b}-${a}`;
        const list: Row[] = [];
        if (me?.role === "operator") {
          list.push({
            target_key: "owner",
            display_name: "Owner MuseOS",
            subtitle: "Owner",
            brand_color: "#0F172A",
            is_owner: true,
            is_orchestrator: false,
            dm_slug: canonical(meKey, "owner"),
          });
        }
        for (const ag of agents) {
          if (ag.slug === meKey) continue;
          list.push({
            target_key: ag.slug,
            display_name: ag.name,
            subtitle: ag.division,
            brand_color: ag.brand_color,
            is_owner: false,
            is_orchestrator: ag.is_orchestrator,
            dm_slug: canonical(meKey, ag.slug),
          });
        }
        res.writeHead(200).end(JSON.stringify(list));
        return;
      }

      if (!url.pathname.startsWith("/rest/v1/")) {
        res.writeHead(404).end(JSON.stringify({ message: "Not found" }));
        return;
      }

      const table = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
      if (!db.has(table)) db.set(table, []);

      if (req.method === "GET" || req.method === "HEAD") {
        // Simulasi RLS sederhana untuk Operator pada channels & agents
        const sessionUser = resolveSessionUser(req);
        const apiKey = req.headers.apikey ?? "";
        const isService = apiKey === SERVICE_KEY;
        const me = !isService ? users.find((u) => u.id === sessionUser?.id) : null;

        let scopedDb = db;
        if (me && me.role === "operator") {
          scopedDb = new Map(db);
          if (table === "agents") {
            scopedDb.set(
              "agents",
              (db.get("agents") ?? []).filter((a) => a.is_active === true)
            );
          }
          if (table === "channels") {
            const myMemberChannelIds = new Set(
              (db.get("channel_members") ?? [])
                .filter((cm) => cm.user_id === me.id)
                .map((cm) => String(cm.channel_id))
            );
            scopedDb.set(
              "channels",
              (db.get("channels") ?? []).filter(
                (c) =>
                  c.kind === "general" ||
                  (c.kind === "division" && c.agent_id === me.agent_id) ||
                  myMemberChannelIds.has(String(c.id))
              )
            );
          }
        }

        const result = queryRows(scopedDb, table, url);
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
        const inserted = list.map((item) => ({ id: randomUUID(), ...clone(item) }));
        rows.push(...inserted);
        db.set(table, rows);
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        res.writeHead(201).end(JSON.stringify(wantsObject ? inserted[0] : inserted));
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
            Object.assign(row, clone(body));
            updated.push(row);
          }
        }
        res.writeHead(200).end(JSON.stringify(updated));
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

  // Tunggu server Next.js siap
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok || res.status === 503) break;
    } catch {
      // belum siap
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  return {
    baseUrl,
    todayWita,
    agents,
    operatorUsers,
    queryLog,
    clearQueryLog: () => {
      queryLog.length = 0;
    },
    setDailyReports: (rows: Row[]) => {
      db.set("daily_reports", clone(rows));
    },
    close: async () => {
      nextProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 400));
      if (!nextProc.killed) nextProc.kill("SIGKILL");
      await new Promise<void>((resolve) => backendServer.close(() => resolve()));
    },
  };
}

let harness: DietHarness | undefined;
let browser: Browser | undefined;

test.beforeAll(async () => {
  harness = await startDietHarness();
  browser = await chromium.launch({
    headless: true,
    executablePath: resolveChromiumPath(),
  });
});

test.afterAll(async () => {
  await browser?.close();
  await harness?.close();
});

async function loginViaUi(
  page: import("@playwright/test").Page,
  baseUrl: string,
  email: string
) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 20_000,
  });
}

test("Owner: diet CPU shell, kanal, DM, dan dashboard mempertahankan UI serta memangkas query", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    await loginViaUi(page, harness.baseUrl, OWNER_EMAIL);
    await expect(page.getByTestId("owner-dashboard")).toBeVisible();

    // 1. Ukur muat halaman kanal /channels/umum (SSR murni lewat fetch dengan cookie sesi).
    // Pindahkan tab browser ke about:blank dulu agar prefetch <Link> & polling tidak mencemari hitungan.
    const cookies = await context.cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    await page.goto("about:blank");
    await new Promise((r) => setTimeout(r, 300));

    harness.clearQueryLog();
    const channelRes = await fetch(`${harness.baseUrl}/channels/umum`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(channelRes.status, 200);
    const channelHtml = await channelRes.text();
    assert.ok(channelHtml.includes("Pesan pembuka kanal umum diet CPU."));
    assert.ok(!channelHtml.includes("TEKS_PANJANG_RINGKASAN_TIDAK_BOLEH_DIMUAT_DI_SHELL"));

    const channelQueries = [...harness.queryLog];
    const authCalls = channelQueries.filter((q) => q.pathname === "/auth/v1/user");
    const restCalls = channelQueries.filter((q) => q.pathname.startsWith("/rest/v1/"));
    const perChannelRpcCalls = restCalls.filter(
      (q) => q.pathname === "/rest/v1/rpc/get_channel_member_agent_ids"
    );
    const agentTableCalls = restCalls.filter((q) => q.pathname === "/rest/v1/agents");
    const reportCalls = restCalls.filter((q) => q.pathname === "/rest/v1/daily_reports");
    const presenceCalls = restCalls.filter((q) => q.pathname === "/rest/v1/user_presence");
    const activityCalls = restCalls.filter((q) => q.pathname === "/rest/v1/agent_channel_activity");
    const tokenCalls = restCalls.filter((q) => q.pathname === "/rest/v1/agent_api_tokens");
    const taskCalls = restCalls.filter((q) => q.pathname === "/rest/v1/tasks");

    console.log(
      `[OWNER /channels/umum] auth=${authCalls.length}, rest=${restCalls.length}, tables=${restCalls.map((q) => q.pathname.replace("/rest/v1/", "")).join(",")}`
    );

    // Verifikasi target diet CPU pada halaman kanal:
    // - auth.getUser(): 2 (1 middleware + 1 RSC getCurrentProfile ter-cache; sebelumnya 1 + 3 = 4)
    // - restCalls: <= 15 (14 shell + 1 messages; sebelumnya 61 DB/RPC)
    expect(authCalls.length).toBe(2);
    expect(perChannelRpcCalls.length).toBe(0);
    expect(agentTableCalls.length).toBe(1);
    expect(restCalls.length).toBeLessThanOrEqual(15);

    // Pastikan daily_reports shell tidak memuat kolom full-text
    expect(reportCalls.length).toBe(1);
    expect(reportCalls[0].search).not.toContain("completed_today");
    expect(reportCalls[0].search).not.toContain("plan_tomorrow");
    expect(reportCalls[0].search).not.toContain("in_progress");

    // Pastikan query presence/activity/token/task semua berbatas (limit)
    expect(presenceCalls.every((q) => q.search.includes("limit="))).toBe(true);
    expect(activityCalls.every((q) => q.search.includes("limit="))).toBe(true);
    expect(tokenCalls.every((q) => q.search.includes("limit="))).toBe(true);
    expect(taskCalls.every((q) => q.search.includes("limit="))).toBe(true);

    // 2. Uji endpoint ringkas polling badge shell /api/notifications?summary=1
    const summaryRes = await fetch(
      `${harness.baseUrl}/api/notifications?summary=1`,
      { headers: { Cookie: cookieHeader } }
    );
    assert.equal(summaryRes.status, 200);
    const summaryJson = (await summaryRes.json()) as {
      badgeCount: number;
      pendingApprovalsCount: number;
    };
    expect(summaryJson.pendingApprovalsCount).toBe(1);
    expect(summaryJson.badgeCount).toBeGreaterThanOrEqual(2); // 1 pending approval + 1 report blocker

    // 3. Verifikasi UI penuh di browser: Kanal, dropdown anggota kanal, sidebar Home tanpa Agent Muse, DM, Dashboard, dan menu Agent
    const forbiddenDashRe = /[\u2013\u2014]/;

    // 3a. Dashboard (sidebar Home): daftar Agent Muse tidak lagi muncul di sidebar,
    // tetapi menu Agent di rail dan halaman /agents tetap utuh.
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("owner-dashboard")).toBeVisible();
    await expect(page.getByTestId("sidebar-agent-list")).toHaveCount(0);
    await expect(
      page.getByTestId("channel-sidebar").getByText("Agent Muse")
    ).toHaveCount(0);
    await expect(page.getByTestId("nav-rail-agents-link")).toBeVisible();

    await page.getByTestId("nav-rail-agents-link").click();
    await page.waitForURL((u) => u.pathname === "/agents", { timeout: 20_000 });
    await expect(page.getByTestId("sidebar-agent-nav-list")).toBeVisible();

    // 3b. Halaman kanal (umum, pengumuman, divisi, proyek):
    // - Bagian Anggota channel ini tidak tampil di sidebar
    // - Klik judul kanal di top bar membuka dropdown berisi daftar anggota + status online/offline + hitungan
    const channelChecks: Array<{
      slug: string;
      expectedCount: string;
      expectedSummary: string;
      expectedMembers: Array<{ slug: string; state: "active" | "offline" }>;
      expectProjectBoardLink?: boolean;
    }> = [
      {
        slug: "umum",
        expectedCount: "4",
        expectedSummary: "2 operator membuka MuseOS · 2 tidak membuka",
        expectedMembers: [
          { slug: "elsa", state: "active" },
          { slug: "sam", state: "active" },
          { slug: "deva", state: "offline" },
          { slug: "lulu", state: "offline" },
        ],
      },
      {
        slug: "pengumuman",
        expectedCount: "4",
        expectedSummary: "2 operator membuka MuseOS · 2 tidak membuka",
        expectedMembers: [
          { slug: "elsa", state: "active" },
          { slug: "sam", state: "active" },
          { slug: "deva", state: "offline" },
          { slug: "lulu", state: "offline" },
        ],
      },
      {
        slug: "bisnis-elsa",
        expectedCount: "1",
        expectedSummary: "1 operator membuka MuseOS · 0 tidak membuka",
        expectedMembers: [{ slug: "elsa", state: "active" }],
      },
      {
        slug: "marketing-deva",
        expectedCount: "1",
        expectedSummary: "0 operator membuka MuseOS · 1 tidak membuka",
        expectedMembers: [{ slug: "deva", state: "offline" }],
      },
      {
        slug: "proyek-beta",
        expectedCount: "4",
        expectedSummary: "2 operator membuka MuseOS · 2 tidak membuka",
        expectedMembers: [
          { slug: "elsa", state: "active" },
          { slug: "sam", state: "active" },
          { slug: "deva", state: "offline" },
          { slug: "lulu", state: "offline" },
        ],
        expectProjectBoardLink: true,
      },
    ];

    for (const check of channelChecks) {
      await page.goto(`${harness.baseUrl}/channels/${check.slug}`, {
        waitUntil: "networkidle",
      });
      if (check.slug === "umum") {
        await expect(
          page.getByText("Pesan pembuka kanal umum diet CPU.")
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name: /pengumuman/i }).first()
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name: /Proyek Beta/i }).first()
        ).toBeVisible();
      }

      // Sidebar kanal tidak menampilkan daftar anggota maupun Agent Muse
      await expect(page.getByTestId("chat-sidebar-members")).toHaveCount(0);
      await expect(page.getByTestId("sidebar-agent-list")).toHaveCount(0);

      // Klik judul kanal di top bar -> dropdown memuat daftar anggota kanal
      harness.clearQueryLog();
      await page.getByTestId("header-channel-info-button").click();
      const dropdown = page.getByTestId("header-channel-info");
      await expect(dropdown).toBeVisible();
      const dropdownText = (await dropdown.textContent()) ?? "";
      expect(forbiddenDashRe.test(dropdownText)).toBe(false);

      await expect(dropdown.getByTestId("channel-info-members")).toBeVisible();
      await expect(
        dropdown.getByTestId("channel-info-members-count")
      ).toHaveText(check.expectedCount);
      await expect(
        dropdown.getByTestId("channel-info-members-summary")
      ).toHaveText(check.expectedSummary);

      for (const member of check.expectedMembers) {
        const item = dropdown.getByTestId(`channel-info-member-${member.slug}`);
        await expect(item).toBeVisible();
        await expect(item).toHaveAttribute("data-presence-state", member.state);
      }

      if (check.expectProjectBoardLink) {
        await expect(
          dropdown.getByTestId("chat-project-board-link")
        ).toBeVisible();
      }

      // Membuka dropdown memakai data anggota shell (tanpa query DB baru)
      const dropdownRestCalls = harness.queryLog.filter((q) =>
        q.pathname.startsWith("/rest/v1/")
      );
      expect(dropdownRestCalls).toHaveLength(0);

      // Tutup dropdown dengan Escape
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("header-channel-info")).toHaveCount(0);
    }

    await page.goto(`${harness.baseUrl}/dm`, { waitUntil: "networkidle" });
    await expect(page.getByText("Elsa").first()).toBeVisible();
    await expect(page.getByText("Sam & Deva").first()).toBeVisible();

    await page.goto(`${harness.baseUrl}/dm/dm-elsa-owner`, {
      waitUntil: "networkidle",
    });
    await expect(
      page
        .getByTestId("chat-message-content")
        .filter({ hasText: "Halo Owner, ini pesan DM Elsa." })
    ).toBeVisible();

    await page.goto(`${harness.baseUrl}/dm/dm-deva-sam`, {
      waitUntil: "networkidle",
    });
    await expect(
      page
        .getByTestId("chat-message-content")
        .filter({ hasText: "Diskusi internal Sam ke Deva." })
    ).toBeVisible();

    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("owner-dashboard")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("Operator: shell memakai RPC batch get_channels_member_agent_ids sekali tanpa RPC per kanal", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    await loginViaUi(page, harness.baseUrl, SAM_EMAIL);
    const cookies = await context.cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    await page.goto("about:blank");
    await new Promise((r) => setTimeout(r, 300));

    harness.clearQueryLog();
    const channelRes = await fetch(`${harness.baseUrl}/channels/umum`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(channelRes.status, 200);
    const html = await channelRes.text();
    assert.ok(html.includes("Pesan pembuka kanal umum diet CPU."));

    const queries = [...harness.queryLog];
    const authCalls = queries.filter((q) => q.pathname === "/auth/v1/user");
    const restCalls = queries.filter((q) => q.pathname.startsWith("/rest/v1/"));
    const batchRpcCalls = restCalls.filter(
      (q) => q.pathname === "/rest/v1/rpc/get_channels_member_agent_ids"
    );
    const perChannelRpcCalls = restCalls.filter(
      (q) => q.pathname === "/rest/v1/rpc/get_channel_member_agent_ids"
    );

    console.log(
      `[OPERATOR /channels/umum] auth=${authCalls.length}, rest=${restCalls.length}, tables=${restCalls.map((q) => q.pathname.replace("/rest/v1/", "")).join(",")}`
    );

    expect(authCalls.length).toBe(2);
    expect(batchRpcCalls.length).toBe(1);
    expect(perChannelRpcCalls.length).toBe(0);
    expect(restCalls.length).toBeLessThanOrEqual(13);

    await page.goto(`${harness.baseUrl}/channels/umum`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByText("Pesan pembuka kanal umum diet CPU.")).toBeVisible();
    await expect(page.getByTestId("chat-sidebar-members")).toHaveCount(0);
    await expect(page.getByTestId("sidebar-agent-list")).toHaveCount(0);

    await page.getByTestId("header-channel-info-button").click();
    const opDropdown = page.getByTestId("header-channel-info");
    await expect(opDropdown).toBeVisible();
    await expect(opDropdown.getByTestId("channel-info-members")).toBeVisible();
    await expect(opDropdown.getByTestId("channel-info-members-count")).toHaveText("4");
    await expect(
      opDropdown.getByTestId("channel-info-members-summary")
    ).toHaveText("2 operator membuka MuseOS · 2 tidak membuka");
  } finally {
    await context.close();
  }
});

test("Owner: Ringkasan Laporan Harian di Dashboard (WITA), arsip /reports, dan budget query terjaga", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");
  const context = await browser.newContext();
  const page = await context.newPage();
  const forbiddenDashRe = /[\u2013\u2014]/;

  try {
    await loginViaUi(page, harness.baseUrl, OWNER_EMAIL);
    await expect(page.getByTestId("owner-dashboard")).toBeVisible();

    // 1. Ukur budget query SSR /dashboard (tanpa query baru per kanal/per DM, 1 query batch daily_reports di dashboard)
    const cookies = await context.cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    await page.goto("about:blank");
    await new Promise((r) => setTimeout(r, 300));

    harness.clearQueryLog();
    const dashboardRes = await fetch(`${harness.baseUrl}/dashboard`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(dashboardRes.status, 200);
    const dashboardHtml = await dashboardRes.text();
    assert.ok(dashboardHtml.includes("Ringkasan Laporan Harian"));

    const dashQueries = [...harness.queryLog];
    const dashAuthCalls = dashQueries.filter((q) => q.pathname === "/auth/v1/user");
    const dashRestCalls = dashQueries.filter((q) => q.pathname.startsWith("/rest/v1/"));
    const dashReportCalls = dashRestCalls.filter(
      (q) => q.pathname === "/rest/v1/daily_reports"
    );
    const dashPerChannelRpcCalls = dashRestCalls.filter(
      (q) => q.pathname === "/rest/v1/rpc/get_channel_member_agent_ids"
    );

    console.log(
      `[OWNER /dashboard] auth=${dashAuthCalls.length}, rest=${dashRestCalls.length}, daily_reports=${dashReportCalls.length}`
    );

    // 1 middleware + 1 RSC cached getCurrentProfile
    expect(dashAuthCalls.length).toBe(2);
    // Tidak ada RPC per kanal
    expect(dashPerChannelRpcCalls.length).toBe(0);
    // 1 query lean shell + 1 query batch dashboard untuk tanggal hari ini WITA (0 tambahan query)
    expect(dashReportCalls.length).toBe(2);
    const dashboardBatchReportCall = dashReportCalls.find((q) =>
      q.search.includes("completed_today")
    );
    expect(dashboardBatchReportCall).toBeTruthy();
    expect(dashboardBatchReportCall?.search).toContain(
      `report_date=eq.${harness.todayWita}`
    );
    expect(dashboardBatchReportCall?.search).toContain("limit=");

    // 2. Kondisi 1 dari 4 agent sudah lapor (Sam dengan hambatan)
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    const section = page.getByTestId("dashboard-daily-reports-section");
    await expect(section).toBeVisible();
    const sectionText = (await section.textContent()) ?? "";
    expect(forbiddenDashRe.test(sectionText)).toBe(false);

    await expect(page.getByTestId("dashboard-daily-reports-count")).toContainText(
      "1 dari 4 agent sudah lapor"
    );
    await expect(
      page.getByTestId("dashboard-daily-reports-missing")
    ).toContainText("Belum lapor");
    await expect(
      page.getByTestId("dashboard-daily-reports-missing")
    ).toContainText("Elsa • Agent Muse, Deva • Agent Muse, Lulu • Agent Muse");
    await expect(
      page.getByTestId("dashboard-daily-report-summary-sam")
    ).toContainText("TEKS_PANJANG_SELESAI_TIDAK_BOLEH_DIMUAT_DI_SHELL");

    // Verifikasi Hierarki v2:
    // - Kartu Hambatan terpisah dihapus; hambatan tampil tepat sekali di dalam Butuh Perhatian
    await expect(page.getByTestId("dashboard-blockers-section")).toHaveCount(0);
    const attentionCard = page.getByTestId("needs-attention-card");
    const blockerItems = page.getByTestId("dashboard-report-blocker-item");
    await expect(blockerItems).toHaveCount(1);
    await expect(
      attentionCard.getByTestId("dashboard-report-blocker-item")
    ).toHaveCount(1);
    await expect(blockerItems.first()).toContainText("Hambatan Sam • Agent Muse");
    await expect(blockerItems.first()).toContainText(
      "Menunggu verifikasi migrasi"
    );
    const openReportLink = attentionCard.getByTestId(
      "dashboard-blocker-open-report-sam"
    );
    await expect(openReportLink).toHaveText("Buka laporan");
    const blockerDot = attentionCard.getByTestId("dashboard-blocker-dot");
    await expect(blockerDot).toHaveCount(1);

    // - Proyek Aktif berada di rail kanan sejajar Butuh Perhatian dan Status Agent
    const rightRail = page.getByTestId("dashboard-right-rail");
    await expect(
      rightRail.getByTestId("needs-attention-card")
    ).toBeVisible();
    await expect(
      rightRail.getByTestId("dashboard-agents-section")
    ).toBeVisible();
    await expect(
      rightRail.getByTestId("dashboard-active-projects-section")
    ).toBeVisible();

    // - Kolom kiri berisi Keputusan Berikutnya, Ringkasan Laporan Harian, Aktivitas Terbaru
    const mainColumn = page.getByTestId("dashboard-main-column");
    await expect(
      mainColumn.getByTestId("dashboard-approvals-section")
    ).toBeVisible();
    await expect(
      mainColumn.getByTestId("dashboard-daily-reports-section")
    ).toBeVisible();
    await expect(
      mainColumn.getByTestId("dashboard-activity-section")
    ).toBeVisible();
    await expect(
      mainColumn.getByTestId("dashboard-active-projects-section")
    ).toHaveCount(0);

    // - Tidak ada avatar dan tidak ada dot status di Ringkasan Laporan Harian & Status Agent
    await expect(
      page.getByTestId("owner-dashboard").locator("img")
    ).toHaveCount(0);
    await expect(
      page.locator('[data-testid^="dashboard-agent-avatar-"]')
    ).toHaveCount(0);

    // - Status Agent berformat teks meta redup (contoh: "0 tugas, Offline" / "4 tugas, Online")
    const agentGridText =
      (await page.getByTestId("dashboard-agent-grid").textContent()) ?? "";
    expect(agentGridText).not.toContain("Belum lapor");
    await expect(page.getByTestId("dashboard-agent-card-sam")).toContainText(
      /\d+ tugas, (Online|Siaga|Offline)/
    );

    // - Verifikasi nilai visual persis Spec v2 (Inter Regular 400, permukaan, warna, rail 320px, dot 8px)
    const v2Metrics = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>(
        '[data-testid="owner-dashboard"]'
      );
      const title = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-page-title"]'
      );
      const kpiCard = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-kpi-approvals"]'
      );
      const sectionCard = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-daily-reports-section"]'
      );
      const rightRailEl = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-right-rail"]'
      );
      const blockerDotEl = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-blocker-dot"]'
      );
      const openReportEl = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-blocker-open-report-sam"]'
      );
      const sidebarEl = document.querySelector<HTMLElement>(
        '[data-testid="channel-sidebar"]'
      );

      // Pastikan tidak ada elemen non-400 di dalam dashboard (kecuali GettingStartedCard bila tampil)
      const nonRegularWeights: string[] = [];
      if (root) {
        for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
          if (el.closest('[data-testid="getting-started-card"]')) continue;
          const fw = Number(getComputedStyle(el).fontWeight);
          if (!Number.isNaN(fw) && fw !== 400) {
            nonRegularWeights.push(`${el.tagName}:${fw}`);
          }
        }
      }

      return {
        rootBg: root ? getComputedStyle(root).backgroundColor : "",
        rootFont: root ? getComputedStyle(root).fontFamily : "",
        sidebarFont: sidebarEl ? getComputedStyle(sidebarEl).fontFamily : "",
        rootPaddingLeft: root ? getComputedStyle(root).paddingLeft : "",
        rootPaddingTop: root ? getComputedStyle(root).paddingTop : "",
        titleSize: title ? getComputedStyle(title).fontSize : "",
        titleColor: title ? getComputedStyle(title).color : "",
        kpiBg: kpiCard ? getComputedStyle(kpiCard).backgroundColor : "",
        sectionBg: sectionCard
          ? getComputedStyle(sectionCard).backgroundColor
          : "",
        sectionRadius: sectionCard
          ? getComputedStyle(sectionCard).borderRadius
          : "",
        sectionBorderColor: sectionCard
          ? getComputedStyle(sectionCard).borderTopColor
          : "",
        rightRailWidth: rightRailEl
          ? Math.round(rightRailEl.getBoundingClientRect().width)
          : 0,
        blockerDotWidth: blockerDotEl
          ? Math.round(blockerDotEl.getBoundingClientRect().width)
          : 0,
        blockerDotBg: blockerDotEl
          ? getComputedStyle(blockerDotEl).backgroundColor
          : "",
        openReportColor: openReportEl
          ? getComputedStyle(openReportEl).color
          : "",
        nonRegularWeights,
      };
    });

    expect(v2Metrics.rootBg).toBe("rgb(10, 10, 11)");
    expect(v2Metrics.rootFont.toLowerCase()).toContain("inter");
    expect(v2Metrics.sidebarFont.toLowerCase()).not.toContain("inter");
    expect(v2Metrics.rootPaddingLeft).toBe("32px");
    expect(v2Metrics.rootPaddingTop).toBe("28px");
    expect(v2Metrics.titleSize).toBe("20px");
    expect(v2Metrics.titleColor).toBe("rgb(255, 255, 255)");
    expect(v2Metrics.kpiBg).toBe("rgb(26, 26, 28)");
    expect(v2Metrics.sectionBg).toBe("rgb(22, 22, 23)");
    expect(v2Metrics.sectionRadius).toBe("16px");
    expect(v2Metrics.sectionBorderColor).toBe("rgb(38, 38, 40)");
    expect(v2Metrics.rightRailWidth).toBe(320);
    expect(v2Metrics.blockerDotWidth).toBe(8);
    expect(v2Metrics.blockerDotBg).toBe("rgb(239, 68, 68)");
    expect(v2Metrics.openReportColor).toBe("rgb(16, 185, 129)");
    expect(v2Metrics.nonRegularWeights).toEqual([]);

    // Verifikasi strict Mobile 390px (spec frame Figma 6:2) tanpa mengubah desktop
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);

    await expect(page.getByTestId("dashboard-report-blocker-item")).toHaveCount(
      1
    );
    await expect(
      page.getByTestId("owner-dashboard").locator("img")
    ).toHaveCount(0);
    const mobileRenderedTexts = await page.evaluate(() => {
      const sepMobile = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-agent-sep-mobile-sam"]'
      );
      const sepDesktop = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-agent-sep-desktop-sam"]'
      );
      const actLink = document.querySelector<HTMLElement>(
        '[data-testid="dashboard-activity-all-link"]'
      );
      return {
        sepMobileAfter: sepMobile
          ? getComputedStyle(sepMobile, "::after").content
          : "",
        sepDesktopDisplay: sepDesktop ? getComputedStyle(sepDesktop).display : "",
        activityAllLinkText: actLink ? actLink.innerText.trim() : "",
      };
    });
    expect(mobileRenderedTexts.sepMobileAfter).toBe('" · "');
    expect(mobileRenderedTexts.sepDesktopDisplay).toBe("none");
    expect(mobileRenderedTexts.activityAllLinkText).toBe("Lihat semua");

    const mobileMetrics = await page.evaluate(() => {
      const q = (sel: string) => document.querySelector<HTMLElement>(sel);
      const root = q('[data-testid="owner-dashboard"]');
      const header = q('[data-testid="dashboard-header"]');
      const title = q('[data-testid="dashboard-page-title"]');
      const dateEl = q('[data-testid="dashboard-page-date"]');
      const quickNav = q('[data-testid="dashboard-quick-nav"]');
      const firstNavLink = quickNav?.querySelector<HTMLElement>("a") ?? null;
      const kpiRow = q('[data-testid="dashboard-kpi-row"]');
      const kpiApprovals = q('[data-testid="dashboard-kpi-approvals"]');
      const kpiAgents = q('[data-testid="dashboard-kpi-agents"]');
      const kpiTasks = q('[data-testid="dashboard-kpi-tasks"]');
      const kpiLabel = kpiApprovals?.querySelectorAll<HTMLElement>("p")[0] ?? null;
      const kpiNumber = kpiApprovals?.querySelectorAll<HTMLElement>("p")[1] ?? null;
      const contentGrid = q('[data-testid="dashboard-content-grid"]');
      const secApprovals = q('[data-testid="dashboard-approvals-section"]');
      const secAttention = q('[data-testid="needs-attention-card"]');
      const secReports = q('[data-testid="dashboard-daily-reports-section"]');
      const secAgents = q('[data-testid="dashboard-agents-section"]');
      const secProjects = q('[data-testid="dashboard-active-projects-section"]');
      const secActivity = q('[data-testid="dashboard-activity-section"]');
      const blockerDot = q('[data-testid="dashboard-blocker-dot"]');
      const blockerBody = q('[data-testid="dashboard-blocker-body"]');
      const blockerTitle = q('[data-testid="dashboard-blocker-title"]');
      const blockerDesc = q('[data-testid="dashboard-blocker-desc"]');
      const openReport = q('[data-testid="dashboard-blocker-open-report-sam"]');
      const reportTrack = q('[data-testid="dashboard-daily-reports-progress-track"]');
      const reportFill = q('[data-testid="dashboard-daily-reports-progress-fill"]');
      const missingRow = q('[data-testid="dashboard-daily-reports-missing"]');
      const missingBadge = q('[data-testid="dashboard-daily-reports-missing-badge"]');
      const missingNames = q('[data-testid="dashboard-daily-reports-missing-names"]');
      const reportLink = q('[data-testid="dashboard-daily-report-item-sam"] a');
      const reportName = q('[data-testid="dashboard-daily-report-name-sam"]');
      const reportSummary = q('[data-testid="dashboard-daily-report-summary-sam"]');
      const reportTime = reportLink?.querySelector<HTMLElement>("time") ?? null;
      const agentName = q('[data-testid="dashboard-agent-name-sam"]');
      const projName = q('[data-testid="dashboard-active-project-name"]');
      const projProgressLabel = q('[data-testid="dashboard-active-project-progress-label"]');

      const nonRegularWeights: string[] = [];
      if (root) {
        for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
          if (el.closest('[data-testid="getting-started-card"]')) continue;
          const fw = Number(getComputedStyle(el).fontWeight);
          if (!Number.isNaN(fw) && fw !== 400) {
            nonRegularWeights.push(`${el.tagName}:${fw}`);
          }
        }
      }

      const rectTop = (el: HTMLElement | null) =>
        el ? Math.round(el.getBoundingClientRect().top) : -1;

      return {
        scrollWidth: document.documentElement.scrollWidth,
        rootBg: root ? getComputedStyle(root).backgroundColor : "",
        rootFont: root ? getComputedStyle(root).fontFamily : "",
        rootPl: root ? getComputedStyle(root).paddingLeft : "",
        rootPr: root ? getComputedStyle(root).paddingRight : "",
        rootPt: root ? getComputedStyle(root).paddingTop : "",
        rootPb: root ? getComputedStyle(root).paddingBottom : "",
        headerRowGap: header ? getComputedStyle(header).rowGap : "",
        headerMb: header ? getComputedStyle(header).marginBottom : "",
        titleSize: title ? getComputedStyle(title).fontSize : "",
        titleColor: title ? getComputedStyle(title).color : "",
        dateSize: dateEl ? getComputedStyle(dateEl).fontSize : "",
        dateColor: dateEl ? getComputedStyle(dateEl).color : "",
        navPt: quickNav ? getComputedStyle(quickNav).paddingTop : "",
        navGap: quickNav ? getComputedStyle(quickNav).columnGap : "",
        navLinkSize: firstNavLink ? getComputedStyle(firstNavLink).fontSize : "",
        navLinkColor: firstNavLink ? getComputedStyle(firstNavLink).color : "",
        kpiRowGap: kpiRow ? getComputedStyle(kpiRow).rowGap : "",
        kpiColGap: kpiRow ? getComputedStyle(kpiRow).columnGap : "",
        kpiRow0SameY:
          kpiApprovals && kpiAgents
            ? Math.abs(
                kpiApprovals.getBoundingClientRect().top -
                  kpiAgents.getBoundingClientRect().top
              ) <= 2
            : false,
        kpiRow1Below:
          kpiApprovals && kpiTasks
            ? kpiTasks.getBoundingClientRect().top >
              kpiApprovals.getBoundingClientRect().bottom
            : false,
        kpiCardPad: kpiApprovals ? getComputedStyle(kpiApprovals).paddingTop : "",
        kpiCardGap: kpiApprovals ? getComputedStyle(kpiApprovals).rowGap : "",
        kpiLabelSize: kpiLabel ? getComputedStyle(kpiLabel).fontSize : "",
        kpiLabelTracking: kpiLabel ? getComputedStyle(kpiLabel).letterSpacing : "",
        kpiLabelColor: kpiLabel ? getComputedStyle(kpiLabel).color : "",
        kpiNumberSize: kpiNumber ? getComputedStyle(kpiNumber).fontSize : "",
        kpiNumberColor: kpiNumber ? getComputedStyle(kpiNumber).color : "",
        gridMt: contentGrid ? getComputedStyle(contentGrid).marginTop : "",
        gridRowGap: contentGrid ? getComputedStyle(contentGrid).rowGap : "",
        sectionOrderTops: [
          rectTop(secApprovals),
          rectTop(secAttention),
          rectTop(secReports),
          rectTop(secAgents),
          rectTop(secProjects),
          rectTop(secActivity),
        ],
        sectionPadAttention: secAttention ? getComputedStyle(secAttention).paddingTop : "",
        sectionPadReports: secReports ? getComputedStyle(secReports).paddingTop : "",
        sectionPadAgents: secAgents ? getComputedStyle(secAgents).paddingTop : "",
        sectionPadProjects: secProjects ? getComputedStyle(secProjects).paddingTop : "",
        sectionPadActivity: secActivity ? getComputedStyle(secActivity).paddingTop : "",
        blockerDotWidth: blockerDot ? Math.round(blockerDot.getBoundingClientRect().width) : 0,
        blockerDotBg: blockerDot ? getComputedStyle(blockerDot).backgroundColor : "",
        blockerBodyGap: blockerBody ? getComputedStyle(blockerBody).rowGap : "",
        blockerTitleSize: blockerTitle ? getComputedStyle(blockerTitle).fontSize : "",
        blockerTitleColor: blockerTitle ? getComputedStyle(blockerTitle).color : "",
        blockerDescSize: blockerDesc ? getComputedStyle(blockerDesc).fontSize : "",
        blockerDescColor: blockerDesc ? getComputedStyle(blockerDesc).color : "",
        openReportColor: openReport ? getComputedStyle(openReport).color : "",
        reportTrackHeight: reportTrack ? Math.round(reportTrack.getBoundingClientRect().height) : 0,
        reportTrackBg: reportTrack ? getComputedStyle(reportTrack).backgroundColor : "",
        reportTrackRadius: reportTrack ? getComputedStyle(reportTrack).borderRadius : "",
        reportFillBg: reportFill ? getComputedStyle(reportFill).backgroundColor : "",
        missingGap: missingRow ? getComputedStyle(missingRow).columnGap : "",
        missingBadgeSize: missingBadge ? getComputedStyle(missingBadge).fontSize : "",
        missingBadgeColor: missingBadge ? getComputedStyle(missingBadge).color : "",
        missingNamesSize: missingNames ? getComputedStyle(missingNames).fontSize : "",
        missingNamesColor: missingNames ? getComputedStyle(missingNames).color : "",
        reportRowGap: reportLink ? getComputedStyle(reportLink).rowGap : "",
        reportNameSize: reportName ? getComputedStyle(reportName).fontSize : "",
        reportNameColor: reportName ? getComputedStyle(reportName).color : "",
        reportSummarySize: reportSummary ? getComputedStyle(reportSummary).fontSize : "",
        reportSummaryColor: reportSummary ? getComputedStyle(reportSummary).color : "",
        reportTwoTier:
          reportName && reportTime && reportSummary
            ? Math.abs(
                reportName.getBoundingClientRect().top -
                  reportTime.getBoundingClientRect().top
              ) <= 4 &&
              reportSummary.getBoundingClientRect().top >
                reportName.getBoundingClientRect().top
            : false,
        agentNameSize: agentName ? getComputedStyle(agentName).fontSize : "",
        agentNameColor: agentName ? getComputedStyle(agentName).color : "",
        projNameSize: projName ? getComputedStyle(projName).fontSize : "",
        projNameColor: projName ? getComputedStyle(projName).color : "",
        projProgressLabelColor: projProgressLabel
          ? getComputedStyle(projProgressLabel).color
          : "",
        nonRegularWeights,
      };
    });

    expect(mobileMetrics.scrollWidth).toBeLessThanOrEqual(390);
    expect(mobileMetrics.rootBg).toBe("rgb(10, 10, 11)");
    expect(mobileMetrics.rootFont.toLowerCase()).toContain("inter");
    expect(mobileMetrics.rootPl).toBe("16px");
    expect(mobileMetrics.rootPr).toBe("16px");
    expect(mobileMetrics.rootPt).toBe("20px");
    expect(mobileMetrics.rootPb).toBe("24px");
    expect(mobileMetrics.headerRowGap).toBe("4px");
    expect(mobileMetrics.headerMb).toBe("14px");
    expect(mobileMetrics.titleSize).toBe("20px");
    expect(mobileMetrics.titleColor).toBe("rgb(255, 255, 255)");
    expect(mobileMetrics.dateSize).toBe("12px");
    expect(mobileMetrics.dateColor).toBe("rgb(140, 140, 140)");
    expect(mobileMetrics.navPt).toBe("6px");
    expect(mobileMetrics.navGap).toBe("16px");
    expect(mobileMetrics.navLinkSize).toBe("13px");
    expect(mobileMetrics.navLinkColor).toBe("rgb(204, 204, 204)");
    expect(mobileMetrics.kpiRowGap).toBe("12px");
    expect(mobileMetrics.kpiColGap).toBe("12px");
    expect(mobileMetrics.kpiRow0SameY).toBe(true);
    expect(mobileMetrics.kpiRow1Below).toBe(true);
    expect(mobileMetrics.kpiCardPad).toBe("16px");
    expect(mobileMetrics.kpiCardGap).toBe("4px");
    expect(mobileMetrics.kpiLabelSize).toBe("10px");
    expect(mobileMetrics.kpiLabelTracking).toBe("0.8px");
    expect(mobileMetrics.kpiLabelColor).toBe("rgb(115, 115, 115)");
    expect(mobileMetrics.kpiNumberSize).toBe("32px");
    expect(mobileMetrics.kpiNumberColor).toBe("rgb(255, 255, 255)");
    expect(mobileMetrics.gridMt).toBe("14px");
    expect(mobileMetrics.gridRowGap).toBe("14px");
    // Urutan vertikal strict: Keputusan -> Butuh Perhatian -> Laporan -> Status Agent -> Proyek Aktif -> Aktivitas Terbaru
    for (let i = 1; i < mobileMetrics.sectionOrderTops.length; i += 1) {
      expect(mobileMetrics.sectionOrderTops[i]).toBeGreaterThan(
        mobileMetrics.sectionOrderTops[i - 1]
      );
    }
    expect(mobileMetrics.sectionPadAttention).toBe("16px");
    expect(mobileMetrics.sectionPadReports).toBe("16px");
    expect(mobileMetrics.sectionPadAgents).toBe("16px");
    expect(mobileMetrics.sectionPadProjects).toBe("16px");
    expect(mobileMetrics.sectionPadActivity).toBe("16px");
    expect(mobileMetrics.blockerDotWidth).toBe(8);
    expect(mobileMetrics.blockerDotBg).toBe("rgb(239, 68, 68)");
    expect(mobileMetrics.blockerBodyGap).toBe("4px");
    expect(mobileMetrics.blockerTitleSize).toBe("13px");
    expect(mobileMetrics.blockerTitleColor).toBe("rgb(255, 255, 255)");
    expect(mobileMetrics.blockerDescSize).toBe("12px");
    expect(mobileMetrics.blockerDescColor).toBe("rgb(204, 204, 204)");
    expect(mobileMetrics.openReportColor).toBe("rgb(16, 185, 129)");
    expect(mobileMetrics.reportTrackHeight).toBe(6);
    expect(mobileMetrics.reportTrackBg).toBe("rgb(28, 28, 31)");
    expect(mobileMetrics.reportTrackRadius).toBe("3px");
    expect(mobileMetrics.reportFillBg).toBe("rgb(16, 185, 129)");
    expect(mobileMetrics.missingGap).toBe("6px");
    expect(mobileMetrics.missingBadgeSize).toBe("13px");
    expect(mobileMetrics.missingBadgeColor).toBe("rgb(245, 158, 11)");
    expect(mobileMetrics.missingNamesSize).toBe("13px");
    expect(mobileMetrics.missingNamesColor).toBe("rgb(204, 204, 204)");
    expect(mobileMetrics.reportRowGap).toBe("2px");
    expect(mobileMetrics.reportNameSize).toBe("13px");
    expect(mobileMetrics.reportNameColor).toBe("rgb(255, 255, 255)");
    expect(mobileMetrics.reportSummarySize).toBe("13px");
    expect(mobileMetrics.reportSummaryColor).toBe("rgb(204, 204, 204)");
    expect(mobileMetrics.reportTwoTier).toBe(true);
    expect(mobileMetrics.agentNameSize).toBe("13px");
    expect(mobileMetrics.agentNameColor).toBe("rgb(255, 255, 255)");
    expect(mobileMetrics.projNameSize).toBe("14px");
    expect(mobileMetrics.projNameColor).toBe("rgb(255, 255, 255)");
    expect(mobileMetrics.projProgressLabelColor).toBe("rgb(204, 204, 204)");
    expect(mobileMetrics.nonRegularWeights).toEqual([]);

    if (process.env.MUSEOS_MOBILE_SCREENSHOT_PATH) {
      await page.screenshot({
        path: process.env.MUSEOS_MOBILE_SCREENSHOT_PATH,
        fullPage: true,
      });
    }

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(100);

    // Klik tautan Laporan lengkap -> membuka arsip /reports
    await page.getByTestId("dashboard-daily-reports-full-link").click();
    await page.waitForURL((u) => u.pathname === "/reports", { timeout: 20_000 });
    await expect(page.getByTestId("owner-reports")).toBeVisible();
    await expect(page.getByTestId("reports-date-picker")).toBeVisible();
    await expect(page.getByTestId("owner-reported-count")).toContainText(
      "1 dari 4 agent sudah lapor"
    );

    // Kembali ke Dashboard lalu klik baris Sam -> fokus ke laporan Sam di /reports
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("dashboard-daily-report-item-sam").click();
    await page.waitForURL(
      (u) => u.pathname === "/reports" && u.searchParams.get("agent") === "sam",
      { timeout: 20_000 }
    );
    await expect(page.getByTestId("report-selected-detail")).toContainText(
      "Sam • Agent Muse"
    );

    // 3. Kondisi 0 dari 4 agent sudah lapor -> bagian tetap tampil setiap masuk dashboard
    harness.setDailyReports([]);
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    await expect(section).toBeVisible();
    await expect(page.getByTestId("dashboard-daily-reports-count")).toContainText(
      "0 dari 4 agent sudah lapor"
    );
    await expect(
      page.getByTestId("dashboard-report-blocker-item")
    ).toHaveCount(0);
    await expect(
      page.getByTestId("dashboard-daily-reports-missing")
    ).toContainText(
      "Elsa • Agent Muse, Sam • Agent Muse, Deva • Agent Muse, Lulu • Agent Muse"
    );
    await expect(page.getByTestId("dashboard-daily-reports-empty")).toBeVisible();

    // 4. Kondisi semua 4 agent aktif sudah lapor (tanpa hambatan) -> tidak ada label Belum lapor
    const ts = nowIso();
    harness.setDailyReports(
      harness.agents.map((ag, idx) => ({
        id: randomUUID(),
        agent_id: ag.id,
        author_user_id: harness!.operatorUsers[idx].id,
        report_date: harness!.todayWita,
        summary: `Ringkasan harian ${String(ag.name)}.`,
        completed_today: `Menyelesaikan prioritas harian ${String(ag.name)}.`,
        in_progress: "Pemantauan rutin.",
        blockers_text: "",
        plan_tomorrow: "Lanjutkan target besok.",
        status: "submitted",
        submitted_at: ts,
        created_at: ts,
        updated_at: ts,
      }))
    );
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("dashboard-daily-reports-count")).toContainText(
      "4 dari 4 agent sudah lapor"
    );
    await expect(
      page.getByTestId("dashboard-daily-reports-missing")
    ).toHaveCount(0);
    await expect(
      page.getByTestId("dashboard-daily-reports-all-reported")
    ).toBeVisible();
    for (const slug of ["elsa", "sam", "deva", "lulu"]) {
      await expect(
        page.getByTestId(`dashboard-daily-report-item-${slug}`)
      ).toBeVisible();
    }
    const completeText = (await section.textContent()) ?? "";
    expect(forbiddenDashRe.test(completeText)).toBe(false);
  } finally {
    await context.close();
  }
});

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
const OWNER_EMAIL = "owner@museos.local";
const SAM_EMAIL = "sam@museos.local";
const TEST_PASSWORD = "Password123!";
const ANON_KEY = `museos_${createHash("sha256").update("agent-delete-anon").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("agent-delete-service").digest("hex")}`;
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
  const values: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      values.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  values.push(current);
  return values;
}

function matchesFilter(row: Row, rawKey: string, rawValue: string) {
  let negated = false;
  let key = rawKey;
  let expr = rawValue;

  if (key.startsWith("not.")) {
    negated = true;
    key = key.slice(4);
  }
  if (expr.startsWith("not.")) {
    negated = !negated;
    expr = expr.slice(4);
  }

  const sep = expr.indexOf(".");
  const operator = sep >= 0 ? expr.slice(0, sep) : "eq";
  const expected = sep >= 0 ? expr.slice(sep + 1) : expr;
  const actual = row[key];
  let result = true;

  if (operator === "eq" || operator === "neq") {
    const equal =
      expected === "null"
        ? actual === null || actual === undefined
        : String(actual ?? "") === expected;
    result = operator === "neq" ? !equal : equal;
  } else if (operator === "is") {
    result =
      expected === "null"
        ? actual === null || actual === undefined
        : String(actual) === expected;
  } else if (operator === "in") {
    const values = parseInValues(expected);
    result = values.includes(String(actual ?? ""));
  } else if (["gt", "gte", "lt", "lte"].includes(operator)) {
    const left = typeof actual === "number" ? actual : String(actual ?? "");
    const right = typeof actual === "number" ? Number(expected) : expected;
    result =
      operator === "gt"
        ? left > right
        : operator === "gte"
          ? left >= right
          : operator === "lt"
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
  return [...rows].sort((left, right) => {
    for (const order of orders) {
      const a = left[order.column];
      const b = right[order.column];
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
  if (["sender_user", "actor_user"].includes(alias)) return "users";
  if (alias === "project") return "projects";
  if (alias === "task") return "tasks";
  if (alias === "handoff") return "task_handoffs";
  if (alias === "approval") return "approvals";
  return null;
}

function selectRow(
  row: Row,
  select: string | null,
  database: Map<string, Row[]>
): Row {
  if (!select || select === "*") return clone(row);
  const result: Row = {};
  for (const part of splitSelect(select)) {
    const relation =
      /^([a-zA-Z_][a-zA-Z0-9_]*):[a-zA-Z_][a-zA-Z0-9_]*(?:![a-zA-Z0-9_]+)?\((.*)\)$/.exec(
        part
      );
    if (relation) {
      const [, alias, nestedSelect] = relation;
      const table = relationTable(alias);
      const foreignId = row[`${alias}_id`];
      const related =
        table && foreignId
          ? (database.get(table) ?? []).find((c) => c.id === foreignId)
          : null;
      result[alias] = related ? selectRow(related, nestedSelect, database) : null;
      continue;
    }
    const [name] = part.split(":");
    if (name && name !== "count") {
      result[name] = clone(row[name] ?? null);
    }
  }
  return result;
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

async function freePort(): Promise<number> {
  const s = createNetServer();
  await new Promise<void>((resolve, reject) => {
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = s.address();
  if (!addr || typeof addr === "string") throw new Error("No port");
  await new Promise<void>((resolve, reject) =>
    s.close((err) => (err ? reject(err) : resolve()))
  );
  return addr.port;
}

async function stopProcess(child: NextProcess | null) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  try {
    if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGTERM");
    else child.kill("SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
  const timer = setTimeout(() => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
      else child.kill("SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }, 5000);
  await exited;
  clearTimeout(timer);
}

interface AuthMockUser {
  id: string;
  email: string;
  password: string;
  full_name: string;
  banned?: boolean;
  ban_duration?: string | null;
}

interface AgentDeleteHarness {
  baseUrl: string;
  database: Map<string, Row[]>;
  authUsers: Map<string, AuthMockUser>;
  generalChannelId: string;
  close: () => Promise<void>;
}

/**
 * Memeriksa apakah baris public.agents terhalang FK ON DELETE RESTRICT atau
 * CHECK constraint kanal divisi sebagaimana skema migrasi produksi MuseOS.
 */
function findBlockingAgentConstraint(
  agentId: string,
  database: Map<string, Row[]>
): { code: string; message: string } | null {
  const checks: Array<{ table: string; column: string; constraint: string }> = [
    { table: "users", column: "agent_id", constraint: "users_agent_id_fkey" },
    { table: "tasks", column: "agent_id", constraint: "tasks_agent_id_fkey" },
    { table: "approvals", column: "agent_id", constraint: "approvals_agent_id_fkey" },
    {
      table: "daily_reports",
      column: "agent_id",
      constraint: "daily_reports_agent_id_fkey",
    },
    {
      table: "task_handoffs",
      column: "from_agent_id",
      constraint: "task_handoffs_from_agent_id_fkey",
    },
    {
      table: "task_handoffs",
      column: "to_agent_id",
      constraint: "task_handoffs_to_agent_id_fkey",
    },
    {
      table: "approval_audit_logs",
      column: "agent_id",
      constraint: "approval_audit_logs_agent_id_fkey",
    },
    {
      table: "recurring_task_templates",
      column: "agent_id",
      constraint: "recurring_task_templates_agent_id_fkey",
    },
    {
      table: "skill_transfers",
      column: "from_agent_id",
      constraint: "skill_transfers_from_agent_id_fkey",
    },
    {
      table: "skill_transfers",
      column: "to_agent_id",
      constraint: "skill_transfers_to_agent_id_fkey",
    },
  ];

  for (const check of checks) {
    const rows = database.get(check.table) ?? [];
    if (rows.some((r) => r[check.column] === agentId)) {
      return {
        code: "23503",
        message: `update or delete on table "agents" violates foreign key constraint "${check.constraint}" on table "${check.table}"`,
      };
    }
  }

  const channels = database.get("channels") ?? [];
  if (
    channels.some((c) => c.kind === "division" && c.agent_id === agentId)
  ) {
    return {
      code: "23514",
      message: `new row for relation "channels" violates check constraint "channels_kind_scope_check"`,
    };
  }

  return null;
}

async function startAgentDeleteHarness(): Promise<AgentDeleteHarness> {
  const createdAt = nowIso();
  const seededAgents = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      slug: "elsa",
      name: "Elsa",
      division: "Business Development & Internal",
      description: "Orchestrator dan strategi bisnis.",
      brand_color: "#7C3AED",
      is_orchestrator: true,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      slug: "sam",
      name: "Sam",
      division: "Product Development (App & Web)",
      description: "Pengembangan aplikasi dan web.",
      brand_color: "#2563EB",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: "10000000-0000-4000-8000-000000000003",
      slug: "deva",
      name: "Deva",
      division: "Marketing & Social Media",
      description: "Kampanye dan konten.",
      brand_color: "#059669",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: "10000000-0000-4000-8000-000000000004",
      slug: "lulu",
      name: "Lulu",
      division: "Cybersecurity & Maintenance",
      description: "Keamanan dan pemeliharaan.",
      brand_color: "#DB2777",
      is_orchestrator: false,
      is_active: true,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ];

  const seededUsers = [
    {
      id: OWNER_ID,
      email: OWNER_EMAIL,
      full_name: "Owner MuseOS",
      avatar_url: null,
      role: "owner",
      agent_id: null,
      is_active: true,
    },
    ...seededAgents.map((a, idx) => ({
      id: `20000000-0000-4000-8000-00000000000${idx + 1}`,
      email: `${a.slug}@museos.local`,
      full_name: `Operator ${a.name}`,
      avatar_url: null,
      role: "operator",
      agent_id: a.id,
      is_active: true,
    })),
  ];

  const authUsers = new Map<string, AuthMockUser>();
  for (const u of seededUsers) {
    authUsers.set(u.id, {
      id: u.id,
      email: u.email,
      password: TEST_PASSWORD,
      full_name: u.full_name,
      banned: false,
      ban_duration: null,
    });
  }

  const generalChannelId = "00000000-0000-4000-8000-000000000101";
  const database = new Map<string, Row[]>([
    ["agents", seededAgents],
    ["users", seededUsers],
    [
      "channels",
      [
        {
          id: generalChannelId,
          slug: "umum",
          name: "umum",
          description: "Ruang bersama tim dan agent.",
          kind: "general",
          agent_id: null,
          project_id: null,
          is_archived: false,
          created_by: OWNER_ID,
        },
      ],
    ],
    [
      "channel_members",
      seededUsers.map((u) => ({
        id: randomUUID(),
        channel_id: generalChannelId,
        user_id: u.id,
        member_role: u.role === "owner" ? "owner" : "member",
      })),
    ],
    ["agent_api_tokens", []],
    ["api_tokens", []],
    [
      "user_presence",
      [
        {
          user_id: seededUsers[1].id,
          agent_id: seededAgents[0].id,
          last_seen: createdAt,
        },
      ],
    ],
    ["agent_channel_activity", []],
    ["agent_inbox_items", []],
    ["push_subscriptions", []],
    ["daily_reports", []],
    ["approvals", []],
    ["approval_audit_logs", []],
    ["task_handoffs", []],
    ["recurring_task_templates", []],
    ["skill_transfers", []],
    ["urgent_notifications", []],
    ["app_error_logs", []],
    ["projects", []],
    ["tasks", []],
    ["messages", []],
  ]);

  const sessions = new Map<string, Row>();
  const rateLimits = new Map<string, number>();

  const backendServer: Server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    );
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      // Auth: sign in
      if (url.pathname === "/auth/v1/token" && req.method === "POST") {
        const body = (await readBody(req)) as { email?: string; password?: string };
        const matched = Array.from(authUsers.values()).find(
          (u) =>
            u.email.toLowerCase() === (body.email ?? "").toLowerCase() &&
            u.password === body.password
        );
        if (!matched || matched.banned) {
          res.writeHead(400).end(
            JSON.stringify({
              error: "invalid_grant",
              error_description: matched?.banned
                ? "User is banned"
                : "Invalid login credentials",
            })
          );
          return;
        }
        const authUserObj = {
          id: matched.id,
          email: matched.email,
          aud: "authenticated",
          role: "authenticated",
          app_metadata: { provider: "email" },
          user_metadata: { full_name: matched.full_name },
          created_at: nowIso(),
        };
        const accessToken = randomUUID();
        sessions.set(accessToken, authUserObj);
        res.writeHead(200).end(
          JSON.stringify({
            access_token: accessToken,
            refresh_token: randomUUID(),
            token_type: "bearer",
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user: authUserObj,
          })
        );
        return;
      }

      // Auth: current user
      if (url.pathname === "/auth/v1/user" && req.method === "GET") {
        const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        const user = sessions.get(token);
        if (!user) {
          res.writeHead(403).end(
            JSON.stringify({ error: "invalid_token", error_description: "Invalid JWT" })
          );
          return;
        }
        res.writeHead(200).end(JSON.stringify(user));
        return;
      }

      // Auth: logout
      if (url.pathname === "/auth/v1/logout" && req.method === "POST") {
        const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        sessions.delete(token);
        res.writeHead(204).end();
        return;
      }

      // Auth Admin: createUser
      if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
        const body = (await readBody(req)) as {
          email?: string;
          password?: string;
          user_metadata?: { full_name?: string };
        };
        const email = (body.email ?? "").trim().toLowerCase();
        const duplicate = Array.from(authUsers.values()).some(
          (u) => u.email.toLowerCase() === email
        );
        if (duplicate) {
          res.writeHead(422).end(
            JSON.stringify({
              code: "email_exists",
              message: "A user with this email address has already been registered",
            })
          );
          return;
        }
        const id = randomUUID();
        const fullName = body.user_metadata?.full_name ?? email;
        authUsers.set(id, {
          id,
          email,
          password: body.password ?? "",
          full_name: fullName,
          banned: false,
          ban_duration: null,
        });
        res.writeHead(200).end(
          JSON.stringify({
            id,
            email,
            aud: "authenticated",
            role: "authenticated",
            user_metadata: body.user_metadata ?? {},
            created_at: nowIso(),
          })
        );
        return;
      }

      // Auth Admin: updateUserById (ban_duration)
      if (
        url.pathname.startsWith("/auth/v1/admin/users/") &&
        (req.method === "PUT" || req.method === "PATCH")
      ) {
        const targetId = decodeURIComponent(
          url.pathname.slice("/auth/v1/admin/users/".length)
        );
        const body = (await readBody(req)) as { ban_duration?: string };
        const existing = authUsers.get(targetId);
        if (!existing) {
          res.writeHead(404).end(JSON.stringify({ message: "User not found" }));
          return;
        }
        if (body.ban_duration && body.ban_duration !== "none") {
          existing.banned = true;
          existing.ban_duration = body.ban_duration;
        }
        res.writeHead(200).end(
          JSON.stringify({
            id: existing.id,
            email: existing.email,
            aud: "authenticated",
            role: "authenticated",
            banned_until: existing.banned ? "2126-12-12T00:00:00Z" : null,
          })
        );
        return;
      }

      // Auth Admin: deleteUser
      if (url.pathname.startsWith("/auth/v1/admin/users/") && req.method === "DELETE") {
        const targetId = decodeURIComponent(
          url.pathname.slice("/auth/v1/admin/users/".length)
        );
        authUsers.delete(targetId);
        res.writeHead(200).end(JSON.stringify({}));
        return;
      }

      // RPCs
      if (url.pathname === "/rest/v1/rpc/increment_agent_rate_limit" && req.method === "POST") {
        const body = (await readBody(req)) as { p_token_id?: string };
        const key = `${body.p_token_id}:${Math.floor(Date.now() / 300000)}`;
        const count = (rateLimits.get(key) ?? 0) + 1;
        rateLimits.set(key, count);
        res.writeHead(200).end(JSON.stringify(count));
        return;
      }

      if (url.pathname === "/rest/v1/rpc/get_channel_member_agent_ids" && req.method === "POST") {
        const activeAgents = (database.get("agents") ?? [])
          .filter((a) => a.is_active === true)
          .map((a) => ({ agent_id: a.id }));
        res.writeHead(200).end(JSON.stringify(activeAgents));
        return;
      }

      if (url.pathname === "/rest/v1/rpc/list_dm_targets" && req.method === "POST") {
        const list = (database.get("agents") ?? [])
          .filter((a) => a.is_active === true)
          .map((a) => ({
            target_key: a.slug,
            display_name: a.name,
            subtitle: a.division,
            brand_color: a.brand_color,
            is_owner: false,
            is_orchestrator: Boolean(a.is_orchestrator),
            dm_slug: `dm-owner-${a.slug}`,
          }));
        res.writeHead(200).end(JSON.stringify(list));
        return;
      }

      if (!url.pathname.startsWith("/rest/v1/")) {
        res.writeHead(404).end(JSON.stringify({ message: "Not found" }));
        return;
      }

      const table = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
      const rows = database.get(table) ?? [];
      if (!database.has(table)) database.set(table, rows);

      if (req.method === "GET" || req.method === "HEAD") {
        let matched = [...rows];
        for (const [key, value] of url.searchParams) {
          if (["select", "order", "limit", "offset", "head", "count"].includes(key)) {
            continue;
          }
          matched = matched.filter((r) => matchesFilter(r, key, value));
        }
        matched = sortRows(matched, url.searchParams.getAll("order"));
        const total = matched.length;
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? matched.length);
        matched = matched.slice(offset, offset + limit);
        const select = url.searchParams.get("select");
        const selected = matched.map((r) => selectRow(r, select, database));
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        if (url.searchParams.get("count") === "exact") {
          res.setHeader(
            "Content-Range",
            `0-${Math.max(0, selected.length - 1)}/${total}`
          );
        }
        res.writeHead(200).end(
          JSON.stringify(wantsObject ? (selected[0] ?? null) : selected)
        );
        return;
      }

      if (req.method === "POST") {
        const body = (await readBody(req)) as Row | Row[];
        const incoming = Array.isArray(body) ? body : [body];
        const inserted: Row[] = [];
        const prefer = String(req.headers.prefer ?? "");
        const ignoreDuplicates = prefer.includes("resolution=ignore-duplicates");
        const mergeDuplicates = prefer.includes("resolution=merge-duplicates");

        for (const input of incoming) {
          const ts = nowIso();
          const row: Row = {
            id: randomUUID(),
            ...clone(input),
          };
          if (table === "agents") {
            if (rows.some((r) => r.slug === row.slug)) {
              res.writeHead(409).end(JSON.stringify({ code: "23505", message: "duplicate key" }));
              return;
            }
            row.created_at ??= ts;
            row.updated_at ??= ts;
          }
          if (table === "users") {
            if (rows.some((r) => r.email === row.email)) {
              res.writeHead(409).end(JSON.stringify({ code: "23505", message: "duplicate key" }));
              return;
            }
            row.avatar_url ??= null;
          }
          if (table === "agent_api_tokens") {
            row.last_used_at ??= null;
            row.revoked_at ??= null;
            row.expires_at ??= null;
            row.created_at ??= ts;
          }
          if (table === "channel_members" && (ignoreDuplicates || mergeDuplicates)) {
            const exists = rows.find(
              (r) => r.channel_id === row.channel_id && r.user_id === row.user_id
            );
            if (exists) {
              if (mergeDuplicates) Object.assign(exists, row, { id: exists.id });
              inserted.push(exists);
              continue;
            }
          }
          if (table === "user_presence" && mergeDuplicates) {
            const exists = rows.find((r) => r.user_id === row.user_id);
            if (exists) {
              Object.assign(exists, row);
              inserted.push(exists);
              continue;
            }
          }
          rows.push(row);
          inserted.push(row);
        }

        const select = url.searchParams.get("select");
        const selected = inserted.map((r) => selectRow(r, select, database));
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        res.writeHead(201).end(
          JSON.stringify(wantsObject ? (selected[0] ?? null) : selected)
        );
        return;
      }

      if (req.method === "PATCH") {
        const body = (await readBody(req)) as Row;
        const updated: Row[] = [];
        for (const row of rows) {
          const ok = [...url.searchParams].every(
            ([key, value]) =>
              ["select", "order", "limit", "offset"].includes(key) ||
              matchesFilter(row, key, value)
          );
          if (ok) {
            if (
              table === "agents" &&
              typeof body.slug === "string" &&
              rows.some((other) => other.id !== row.id && other.slug === body.slug)
            ) {
              res.writeHead(409).end(JSON.stringify({ code: "23505", message: "duplicate key" }));
              return;
            }
            Object.assign(row, clone(body));
            updated.push(row);
          }
        }
        const select = url.searchParams.get("select");
        const selected = updated.map((r) => selectRow(r, select, database));
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        res.writeHead(200).end(
          JSON.stringify(wantsObject ? (selected[0] ?? null) : selected)
        );
        return;
      }

      if (req.method === "DELETE") {
        const kept: Row[] = [];
        const removed: Row[] = [];
        for (const row of rows) {
          const ok = [...url.searchParams].every(
            ([key, value]) =>
              ["select", "order", "limit", "offset"].includes(key) ||
              matchesFilter(row, key, value)
          );
          if (ok) removed.push(row);
          else kept.push(row);
        }

        // Terapkan aturan FK ON DELETE RESTRICT nyata untuk tabel agents
        if (table === "agents") {
          for (const target of removed) {
            const blocker = findBlockingAgentConstraint(
              String(target.id),
              database
            );
            if (blocker) {
              res.writeHead(409).end(JSON.stringify(blocker));
              return;
            }
          }
        }

        database.set(table, kept);
        const select = url.searchParams.get("select");
        const selected = removed.map((r) => selectRow(r, select, database));
        res.writeHead(200).end(JSON.stringify(selected));
        return;
      }

      res.writeHead(405).end(JSON.stringify({ message: "Method not allowed" }));
    } catch (err) {
      res.writeHead(500).end(
        JSON.stringify({ message: err instanceof Error ? err.message : "Error" })
      );
    }
  });

  await new Promise<void>((resolve, reject) => {
    backendServer.once("error", reject);
    backendServer.listen(0, "127.0.0.1", () => resolve());
  });
  const backendAddr = backendServer.address();
  if (!backendAddr || typeof backendAddr === "string") {
    throw new Error("Backend port unavailable");
  }
  const backendUrl = `http://127.0.0.1:${backendAddr.port}`;

  const appPort = await freePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  let logs = "";
  const nextProc: NextProcess = spawn(
    process.execPath,
    [
      path.join(ROOT, "node_modules/next/dist/bin/next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(appPort),
    ],
    {
      cwd: ROOT,
      detached: process.platform !== "win32",
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        NEXT_PUBLIC_SUPABASE_URL: backendUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  const appendLog = (chunk: Buffer) => {
    logs = `${logs}${chunk.toString()}`.slice(-20000);
  };
  nextProc.stdout.on("data", appendLog);
  nextProc.stderr.on("data", appendLog);

  let ready = false;
  for (let i = 0; i < 120; i += 1) {
    if (nextProc.exitCode !== null) {
      throw new Error(`Next.js exited early:\n${logs}`);
    }
    try {
      const res = await fetch(`${baseUrl}/login`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.status < 500) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready) {
    await stopProcess(nextProc);
    backendServer.close();
    throw new Error(`Next.js did not become ready:\n${logs}`);
  }

  return {
    baseUrl,
    database,
    authUsers,
    generalChannelId,
    close: async () => {
      await stopProcess(nextProc);
      await new Promise<void>((resolve) => backendServer.close(() => resolve()));
    },
  };
}

async function loginAs(page: Page, baseUrl: string, email: string) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(TEST_PASSWORD);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 25000 }),
    page.getByRole("button", { name: "Masuk" }).click(),
  ]);
}

let harness: AgentDeleteHarness | null = null;
let browser: Browser | null = null;

test.beforeAll(async () => {
  harness = await startAgentDeleteHarness();
  browser = await chromium.launch({
    headless: true,
    executablePath: resolveChromiumPath(),
  });
});

test.afterAll(async () => {
  if (browser) await browser.close();
  if (harness) await harness.close();
});

test("Hapus Agent penuh: mode nonaktif tuntas (FK restrict), hard delete bersih, tolak slug salah, tolak orkestrator, dan tolak non-owner", async () => {
  assert(harness && browser);

  const ownerCtx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const ownerPage = await ownerCtx.newPage();

  try {
    await loginAs(ownerPage, harness.baseUrl, OWNER_EMAIL);

    // 1. Buat agent dummy "tester-iseng" dengan operator + token + riwayat pesan (di stack lokal)
    const createRes = await ownerPage.evaluate(async () => {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Tester Iseng",
          slug: "tester-iseng",
          division: "Eksperimen QA",
          description: "Agent dummy lokal untuk uji hapus.",
          brand_color: "#0891B2",
          token: {
            label: "Token Tester Iseng",
            scopes: ["inbox:read", "messages:write"],
            expires_in_days: 30,
          },
        }),
      });
      return {
        status: res.status,
        body: (await res.json()) as {
          agent: { id: string };
          operator: { id: string; email: string };
          temporary_password: string;
          raw_token: string;
        },
      };
    });

    expect(createRes.status).toBe(201);
    const createdAgentId = String(createRes.body.agent.id);
    const createdOperatorId = String(createRes.body.operator.id);
    const createdOperatorEmail = String(createRes.body.operator.email);
    const createdOperatorPassword = String(createRes.body.temporary_password);
    const createdRawToken = String(createRes.body.raw_token);

    // Pastikan token agent berfungsi sebelum dihapus
    const preDeleteTokenCheck = await fetch(`${harness.baseUrl}/api/agent/channels`, {
      headers: { Authorization: `Bearer ${createdRawToken}` },
    });
    expect(preDeleteTokenCheck.status).toBe(200);

    // Sisipkan riwayat pesan milik tester-iseng (TIDAK BOLEH ikut terhapus!)
    const preservedMessageId = randomUUID();
    (harness.database.get("messages") ?? []).push({
      id: preservedMessageId,
      channel_id: harness.generalChannelId,
      sender_user_id: createdOperatorId,
      sender_agent_id: createdAgentId,
      content: "Pesan bersejarah dari Tester Iseng yang harus tetap utuh.",
      message_type: "text",
      metadata: {},
      created_at: nowIso(),
      updated_at: nowIso(),
    });

    // 2. Uji proteksi orkestrator (Elsa) di UI dan API
    await ownerPage.goto(`${harness.baseUrl}/agents/elsa`, {
      waitUntil: "networkidle",
    });
    await expect(ownerPage.getByTestId("agent-danger-zone")).toBeVisible();
    await expect(ownerPage.getByTestId("orchestrator-delete-blocked")).toContainText(
      "Agent orkestrator"
    );
    await expect(ownerPage.getByTestId("open-delete-agent-btn")).toBeDisabled();

    const orchestratorDeleteApi = await ownerPage.evaluate(async () => {
      const res = await fetch("/api/agents/elsa", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm_slug: "elsa" }),
      });
      return {
        status: res.status,
        body: (await res.json()) as { error?: string },
      };
    });
    expect(orchestratorDeleteApi.status).toBe(403);
    expect(String(orchestratorDeleteApi.body.error)).toContain("orkestrator");
    expect(
      (harness.database.get("agents") ?? []).some(
        (a) => a.slug === "elsa" && a.is_active === true
      )
    ).toBe(true);

    // 3. Buka halaman detail agent dummy /agents/tester-iseng
    await ownerPage.goto(`${harness.baseUrl}/agents/tester-iseng`, {
      waitUntil: "networkidle",
    });

    const dangerZone = ownerPage.getByTestId("agent-danger-zone");
    await expect(dangerZone).toBeVisible();
    const dangerText = (await dangerZone.textContent()) ?? "";
    expect(FORBIDDEN_DASH_RE.test(dangerText)).toBe(false);

    // Zona berbahaya di halaman hanya menampilkan tombol pembuka (form ada di modal)
    await expect(ownerPage.getByTestId("delete-agent-modal")).toHaveCount(0);
    await expect(ownerPage.getByTestId("delete-agent-confirm-panel")).toHaveCount(0);

    // Buka pop-up peringatan hapus agent
    await ownerPage.getByTestId("open-delete-agent-btn").click();
    const deleteModal = ownerPage.getByTestId("delete-agent-modal");
    await expect(deleteModal).toBeVisible();
    await expect(deleteModal).toHaveAttribute("role", "dialog");
    await expect(deleteModal).toHaveAttribute("aria-modal", "true");
    const modalText = (await deleteModal.textContent()) ?? "";
    expect(FORBIDDEN_DASH_RE.test(modalText)).toBe(false);
    expect(modalText).toContain("token API");
    expect(modalText).toContain("dinonaktifkan");
    expect(modalText).toContain("Keanggotaan kanal");
    expect(modalText).toContain("Riwayat pesan tetap disimpan");

    await expect(deleteModal.getByTestId("delete-agent-confirm-panel")).toBeVisible();
    await expect(deleteModal.getByTestId("confirm-delete-agent-btn")).toBeDisabled();
    await expect(deleteModal.getByTestId("cancel-delete-agent-btn")).toBeVisible();

    // Uji tombol Batal menutup modal dan mereset isian saat dibuka ulang
    await deleteModal.getByTestId("delete-agent-slug-input").fill("sementara");
    await deleteModal.getByTestId("cancel-delete-agent-btn").click();
    await expect(ownerPage.getByTestId("delete-agent-modal")).toHaveCount(0);

    // Buka ulang lalu uji tutup dengan Escape
    await ownerPage.getByTestId("open-delete-agent-btn").click();
    await expect(deleteModal).toBeVisible();
    await expect(deleteModal.getByTestId("delete-agent-slug-input")).toHaveValue("");
    await ownerPage.keyboard.press("Escape");
    await expect(ownerPage.getByTestId("delete-agent-modal")).toHaveCount(0);

    // Buka kembali untuk uji konfirmasi slug salah dan penghapusan
    await ownerPage.getByTestId("open-delete-agent-btn").click();
    await expect(deleteModal).toBeVisible();
    await expect(deleteModal.getByTestId("confirm-delete-agent-btn")).toBeDisabled();

    // 4. Konfirmasi slug salah ditolak di UI dan API
    await deleteModal.getByTestId("delete-agent-slug-input").fill("tester-salah");
    await expect(deleteModal.getByTestId("delete-agent-slug-mismatch-hint")).toBeVisible();
    await expect(deleteModal.getByTestId("confirm-delete-agent-btn")).toBeDisabled();

    const wrongSlugApi = await ownerPage.evaluate(async () => {
      const res = await fetch("/api/agents/tester-iseng", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm_slug: "tester-salah" }),
      });
      return {
        status: res.status,
        body: (await res.json()) as { error?: string },
      };
    });
    expect(wrongSlugApi.status).toBe(400);
    expect(String(wrongSlugApi.body.error)).toContain("tidak cocok");

    // Pastikan belum ada data yang berubah akibat konfirmasi salah
    expect(
      (harness.database.get("agent_api_tokens") ?? []).some(
        (t) => t.agent_id === createdAgentId && t.is_active === true
      )
    ).toBe(true);

    // 5. Ketik slug persis lalu hapus agent lewat UI
    await ownerPage.getByTestId("delete-agent-slug-input").fill("tester-iseng");
    await expect(ownerPage.getByTestId("confirm-delete-agent-btn")).toBeEnabled();

    await Promise.all([
      ownerPage.waitForURL((u) => u.pathname === "/agents", { timeout: 20000 }),
      ownerPage.getByTestId("confirm-delete-agent-btn").click(),
    ]);

    // Kembali ke /agents dengan pesan hasil yang jelas (mode deactivated karena FK users.agent_id)
    const deletedBanner = ownerPage.getByTestId("agent-deleted-banner");
    await expect(deletedBanner).toBeVisible();
    await expect(deletedBanner).toHaveAttribute("data-delete-mode", "deactivated");
    const bannerText = (await deletedBanner.textContent()) ?? "";
    expect(FORBIDDEN_DASH_RE.test(bannerText)).toBe(false);
    expect(bannerText).toContain("Tester Iseng");
    expect(bannerText).toContain("tester-iseng");

    // Agent hilang dari daftar /agents dan sidebar
    await expect(
      ownerPage.getByTestId("agent-overview-link-tester-iseng")
    ).toHaveCount(0);
    await expect(
      ownerPage.locator('a[href="/agents/tester-iseng"]')
    ).toHaveCount(0);

    // Verifikasi state database setelah mode nonaktif tuntas
    const archivedAgent = (harness.database.get("agents") ?? []).find(
      (a) => a.id === createdAgentId
    );
    assert(archivedAgent, "Baris agent harus tetap ada dalam mode nonaktif tuntas");
    expect(archivedAgent.is_active).toBe(false);
    expect(String(archivedAgent.slug)).toMatch(/^tester-iseng-dihapus-\d+/);

    // Token dicabut / terhapus dan langsung ditolak 401
    expect(
      (harness.database.get("agent_api_tokens") ?? []).filter(
        (t) => t.agent_id === createdAgentId
      )
    ).toHaveLength(0);
    const postDeleteTokenCheck = await fetch(`${harness.baseUrl}/api/agent/channels`, {
      headers: { Authorization: `Bearer ${createdRawToken}` },
    });
    expect(postDeleteTokenCheck.status).toBe(401);

    // Keanggotaan kanal operator dilepas
    expect(
      (harness.database.get("channel_members") ?? []).filter(
        (m) => m.user_id === createdOperatorId
      )
    ).toHaveLength(0);

    // Akun operator dinonaktifkan di public.users dan diblokir di Auth
    const deactivatedOp = (harness.database.get("users") ?? []).find(
      (u) => u.id === createdOperatorId
    );
    expect(deactivatedOp?.is_active).toBe(false);
    expect(harness.authUsers.get(createdOperatorId)?.banned).toBe(true);

    // Coba login dengan kredensial operator lama harus ditolak
    const loginCtx = await browser.newContext();
    const loginPage = await loginCtx.newPage();
    try {
      await loginPage.goto(`${harness.baseUrl}/login`, {
        waitUntil: "domcontentloaded",
      });
      await loginPage.locator("#email").fill(createdOperatorEmail);
      await loginPage.locator("#password").fill(createdOperatorPassword);
      await loginPage.getByRole("button", { name: "Masuk" }).click();
      await expect(loginPage).toHaveURL(/\/login/);
      await expect(loginPage.locator('form [role="alert"]')).toBeVisible();
    } finally {
      await loginCtx.close();
    }

    // Riwayat pesan TETAP UTUH
    expect(
      (harness.database.get("messages") ?? []).some(
        (m) => m.id === preservedMessageId
      )
    ).toBe(true);

    // Agent lain (Elsa, Sam, Deva, Lulu) dan keanggotaannya TIDAK tersentuh
    for (const coreSlug of ["elsa", "sam", "deva", "lulu"]) {
      expect(
        (harness.database.get("agents") ?? []).some(
          (a) => a.slug === coreSlug && a.is_active === true
        )
      ).toBe(true);
    }

    // Slug lama "tester-iseng" kini bebas dipakai lagi
    const reuseCheck = await ownerPage.evaluate(async () => {
      const res = await fetch("/api/agents/check?slug=tester-iseng");
      return {
        status: res.status,
        body: (await res.json()) as { available?: boolean },
      };
    });
    expect(reuseCheck.status).toBe(200);
    expect(reuseCheck.body.available).toBe(true);

    // 6. Uji mode hard delete (agent bersih tanpa baris FK restrict)
    const cleanAgentId = randomUUID();
    (harness.database.get("agents") ?? []).push({
      id: cleanAgentId,
      slug: "tester-bersih",
      name: "Tester Bersih",
      division: "Uji Hard Delete",
      description: "Agent tanpa baris FK restrict.",
      brand_color: "#059669",
      is_orchestrator: false,
      is_active: true,
      created_at: nowIso(),
      updated_at: nowIso(),
    });

    await ownerPage.goto(`${harness.baseUrl}/agents/tester-bersih`, {
      waitUntil: "networkidle",
    });
    await ownerPage.getByTestId("open-delete-agent-btn").click();
    await ownerPage.getByTestId("delete-agent-slug-input").fill("tester-bersih");
    await Promise.all([
      ownerPage.waitForURL((u) => u.pathname === "/agents", { timeout: 20000 }),
      ownerPage.getByTestId("confirm-delete-agent-btn").click(),
    ]);

    const hardDeleteBanner = ownerPage.getByTestId("agent-deleted-banner");
    await expect(hardDeleteBanner).toBeVisible();
    await expect(hardDeleteBanner).toHaveAttribute("data-delete-mode", "deleted");
    expect(
      (harness.database.get("agents") ?? []).some((a) => a.id === cleanAgentId)
    ).toBe(false);
  } finally {
    await ownerCtx.close();
  }

  // 7. Uji non-owner (Operator Sam) ditolak di UI dan API
  const opCtx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const opPage = await opCtx.newPage();

  try {
    await loginAs(opPage, harness.baseUrl, SAM_EMAIL);

    // Operator tidak bisa mengakses halaman detail /agents/deva
    await opPage.goto(`${harness.baseUrl}/agents/deva`, {
      waitUntil: "networkidle",
    });
    expect(new URL(opPage.url()).pathname).not.toBe("/agents/deva");

    // Operator memanggil DELETE /api/agents/deva langsung -> 403
    const nonOwnerDelete = await opPage.evaluate(async () => {
      const res = await fetch("/api/agents/deva", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm_slug: "deva" }),
      });
      return {
        status: res.status,
        body: (await res.json()) as { error?: string },
      };
    });
    expect(nonOwnerDelete.status).toBe(403);
    expect(String(nonOwnerDelete.body.error)).toContain("Hanya Owner");

    // Pastikan Deva tetap utuh
    expect(
      (harness.database.get("agents") ?? []).some(
        (a) => a.slug === "deva" && a.is_active === true
      )
    ).toBe(true);
  } finally {
    await opCtx.close();
  }

  // 8. Uji permintaan tanpa login ditolak 401
  const anonDelete = await fetch(`${harness.baseUrl}/api/agents/deva`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm_slug: "deva" }),
  });
  expect(anonDelete.status).toBe(401);
});

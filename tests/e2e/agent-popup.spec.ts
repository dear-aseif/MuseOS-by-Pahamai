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
const ANON_KEY = `museos_${createHash("sha256").update("agent-popup-anon").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("agent-popup-service").digest("hex")}`;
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

interface AgentPopupHarness {
  baseUrl: string;
  database: Map<string, Row[]>;
  authUsers: Map<string, { id: string; email: string; password: string; full_name: string }>;
  close: () => Promise<void>;
}

async function startAgentPopupHarness(): Promise<AgentPopupHarness> {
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

  const authUsers = new Map<
    string,
    { id: string; email: string; password: string; full_name: string }
  >();
  for (const u of seededUsers) {
    authUsers.set(u.id, {
      id: u.id,
      email: u.email,
      password: TEST_PASSWORD,
      full_name: u.full_name,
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
    ["daily_reports", []],
    ["approvals", []],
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
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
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
        if (!matched) {
          res.writeHead(400).end(
            JSON.stringify({
              error: "invalid_grant",
              error_description: "Invalid login credentials",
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

      // Auth Admin: deleteUser (rollback)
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
        const allAgents = (database.get("agents") ?? []).map((a) => ({
          agent_id: a.id,
        }));
        res.writeHead(200).end(JSON.stringify(allAgents));
        return;
      }

      if (url.pathname === "/rest/v1/rpc/list_dm_targets" && req.method === "POST") {
        const list = (database.get("agents") ?? []).map((a) => ({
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
        database.set(table, kept);
        res.writeHead(200).end(JSON.stringify(removed));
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
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // waiting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready) {
    await stopProcess(nextProc);
    throw new Error(`Next.js did not become ready:\n${logs}`);
  }

  return {
    baseUrl,
    database,
    authUsers,
    close: async () => {
      await stopProcess(nextProc);
      if (backendServer.listening) {
        backendServer.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          backendServer.close((err) => (err ? reject(err) : resolve()))
        );
      }
    },
  };
}

async function login(browser: Browser, baseUrl: string, email: string, password: string) {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.fill('input[name="email"], input[type="email"]', email);
  await page.fill('input[name="password"], input[type="password"]', password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }),
    page.click('button[type="submit"]'),
  ]);
  return { context, page };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function apiJson<T = Record<string, any>>(
  page: Page,
  method: string,
  urlPath: string,
  body?: unknown
): Promise<{ status: number; json: T }> {
  return page.evaluate(
    async ({ method, urlPath, body }) => {
      const res = await fetch(urlPath, {
        method,
        headers: { "Content-Type": "application/json" },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const json = await res.json().catch(() => null);
      return { status: res.status, json };
    },
    { method, urlPath, body }
  ) as Promise<{ status: number; json: T }>;
}

test.describe("Pop-up Tambah Agent 3 langkah gaya Muse & menu Agent", () => {
  let harness: AgentPopupHarness;
  let browser: Browser;

  test.beforeAll(async () => {
    harness = await startAgentPopupHarness();
    const executablePath = resolveChromiumPath();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args: ["--no-sandbox"],
    });
  });

  test.afterAll(async () => {
    await browser?.close();
    await harness?.close();
  });

  test("API: cek slug, auto-resolve email, pembuatan atomik agent+token, dan status koneksi", async () => {
    const owner = await login(browser, harness.baseUrl, OWNER_EMAIL, TEST_PASSWORD);
    const sam = await login(browser, harness.baseUrl, SAM_EMAIL, TEST_PASSWORD);

    try {
      // 1. Cek slug tersedia, sudah dipakai, invalid, dan role guard
      const avail = await apiJson(owner.page, "GET", "/api/agents/check?slug=raka-baru");
      expect(avail.status).toBe(200);
      expect(avail.json.valid).toBe(true);
      expect(avail.json.available).toBe(true);
      expect(avail.json.suggested_operator_email).toBe("raka-baru@museos.local");
      expect(avail.json.email_adjusted).toBe(false);

      const taken = await apiJson(owner.page, "GET", "/api/agents/check?slug=sam");
      expect(taken.status).toBe(200);
      expect(taken.json.available).toBe(false);

      const invalid = await apiJson(owner.page, "GET", "/api/agents/check?slug=ada%20spasi");
      expect(invalid.status).toBe(200);
      expect(invalid.json.valid).toBe(false);

      const opCheck = await apiJson(sam.page, "GET", "/api/agents/check?slug=raka-baru");
      expect(opCheck.status).toBe(403);

      const unauthCheck = await fetch(`${harness.baseUrl}/api/agents/check?slug=raka-baru`);
      expect(unauthCheck.status).toBe(401);

      // 2. Pembuatan atomik agent + operator + umum + token pertama dengan deskripsi opsional
      const createRes = await apiJson(owner.page, "POST", "/api/agents", {
        name: "Raka API",
        slug: "raka-api",
        division: "Operasional dan Riset",
        description: "",
        brand_color: "#0891b2",
        auto_resolve_email: true,
        token: {
          label: "Token utama Raka API",
          scopes: [
            "inbox:read",
            "messages:write",
            "tasks:write",
            "reports:write",
            "approvals:write",
          ],
          expires_in_days: 90,
        },
      });
      expect(createRes.status).toBe(201);
      expect(createRes.json.token.expires_at).toBeTruthy();
      expect(createRes.json.agent.slug).toBe("raka-api");
      expect(createRes.json.agent.description).toBe("");
      expect(createRes.json.operator_email).toBe("raka-api@museos.local");
      expect(createRes.json.temporary_password.length).toBeGreaterThanOrEqual(16);
      expect(createRes.json.raw_token).toMatch(/^museos_[0-9a-f]{64}$/);
      expect(createRes.json.token.scopes).toHaveLength(5);

      // Pastikan database hanya menyimpan hash SHA-256, bukan token asli
      const storedTokens = (harness.database.get("agent_api_tokens") ?? []).filter(
        (t) => t.agent_id === createRes.json.agent.id
      );
      expect(storedTokens).toHaveLength(1);
      expect(String(storedTokens[0].token_hash)).toMatch(/^[0-9a-f]{64}$/);
      expect(storedTokens[0].token_hash).not.toBe(createRes.json.raw_token);

      // 3. Validasi gagal, duplikat 409, role 403/401, dan tidak ada user auth yatim
      const authBefore = harness.authUsers.size;
      const dup = await apiJson(owner.page, "POST", "/api/agents", {
        name: "Sam Dup",
        slug: "sam",
        division: "Produk",
        brand_color: "#2563EB",
        operator_email: "sam-dup@museos.local",
      });
      expect(dup.status).toBe(409);

      const badScopes = await apiJson(owner.page, "POST", "/api/agents", {
        name: "Bad Scope",
        slug: "bad-scope",
        division: "Produk",
        brand_color: "#2563EB",
        token: { label: "Tok", scopes: ["unknown:scope"], expires_in_days: 30 },
      });
      expect(badScopes.status).toBe(400);

      const opAttempt = await apiJson(sam.page, "POST", "/api/agents", {
        name: "Ilegal",
        slug: "ilegal",
        division: "Produk",
        brand_color: "#2563EB",
      });
      expect(opAttempt.status).toBe(403);
      expect(harness.authUsers.size).toBe(authBefore);

      // 4. Bentrok email otomatis disesuaikan
      harness.database.get("users")?.push({
        id: "99999999-9999-4999-8999-999999999999",
        email: "bima@museos.local",
        full_name: "Akun Lama Bima",
        role: "operator",
        agent_id: "10000000-0000-4000-8000-000000000001",
        is_active: true,
      });
      const checkBima = await apiJson(owner.page, "GET", "/api/agents/check?slug=bima");
      expect(checkBima.status).toBe(200);
      expect(checkBima.json.available).toBe(true);
      expect(checkBima.json.suggested_operator_email).toBe("bima-2@museos.local");
      expect(checkBima.json.email_adjusted).toBe(true);

      const createBima = await apiJson(owner.page, "POST", "/api/agents", {
        name: "Bima",
        slug: "bima",
        division: "Riset",
        brand_color: "#2563EB",
        auto_resolve_email: true,
        token: { label: "Token utama Bima", scopes: ["inbox:read"], expires_in_days: 30 },
      });
      expect(createBima.status).toBe(201);
      expect(createBima.json.operator_email).toBe("bima-2@museos.local");

      // 5. Status koneksi endpoint ringan: false sebelum panggilan -> true sesudah GET /api/agent/inbox
      const connBefore = await apiJson(owner.page, "GET", "/api/agents/raka-api/connection");
      expect(connBefore.status).toBe(200);
      expect(connBefore.json.connected).toBe(false);

      const opConn = await apiJson(sam.page, "GET", "/api/agents/raka-api/connection");
      expect(opConn.status).toBe(403);

      const inboxCall = await fetch(`${harness.baseUrl}/api/agent/inbox`, {
        headers: { Authorization: `Bearer ${createRes.json.raw_token}` },
      });
      expect(inboxCall.status).toBe(200);

      const connAfter = await apiJson(owner.page, "GET", "/api/agents/raka-api/connection");
      expect(connAfter.status).toBe(200);
      expect(connAfter.json.connected).toBe(true);
      expect(connAfter.json.last_used_at).toBeTruthy();
    } finally {
      await owner.context.close();
      await sam.context.close();
    }
  });

  test("UI: sidebar tanpa legenda, redirect /agents/new, Token API tanpa default Elsa, dan alur penuh pop-up 3 langkah", async () => {
    const owner = await login(browser, harness.baseUrl, OWNER_EMAIL, TEST_PASSWORD);
    const page = owner.page;
    const shotsDir = process.env.POPUP_SHOTS_DIR;
    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

    try {
      // 1. Sidebar Agent (PUSAT KELOLA AGENT & DAFTAR AGENT), PageHeader Semua Agent, slug tersembunyi di kartu ringkasan
      await page.goto(`${harness.baseUrl}/agents`, { waitUntil: "domcontentloaded" });
      await expect(page.locator('[data-testid="sidebar-agent-status-legend"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="agents-page-header"]')).toContainText("Semua Agent");
      await expect(page.locator('[data-testid="agent-card-slug-elsa"]')).toHaveCount(0);

      await page.click('[data-testid="agents-header-add-btn"]');
      const modal = page.locator('[data-testid="add-agent-modal"]');
      await expect(modal).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/agents");

      // Form kosong -> Esc langsung menutup tanpa konfirmasi
      await page.keyboard.press("Escape");
      await expect(modal).toBeHidden();

      // 2. Rute lama /agents/new dialihkan ke /agents sambil membuka pop-up
      await page.goto(`${harness.baseUrl}/agents/new`, { waitUntil: "domcontentloaded" });
      await expect(modal).toBeVisible();
      await page.waitForFunction(
        () => window.location.pathname === "/agents" && window.location.search === ""
      );
      await page.click('[data-testid="add-agent-cancel-btn"]');
      await expect(modal).toBeHidden();

      // 3. Halaman Token API global tidak default ke Elsa (wajib pilih) di modal buat token; detail agent tetap berfungsi
      await page.goto(`${harness.baseUrl}/agents/tokens`, { waitUntil: "domcontentloaded" });
      await expect(page.locator('[data-testid="create-token-form"]')).toHaveCount(0);
      await page.click('[data-testid="open-create-token-modal-btn"]');
      const globalAgentSelect = page.locator('[data-testid="token-agent-select"]');
      await expect(globalAgentSelect).toBeVisible();
      await expect(globalAgentSelect).toHaveValue("");
      await page.keyboard.press("Escape");
      await expect(page.locator('[data-testid="create-token-modal"]')).toBeHidden();

      await page.goto(`${harness.baseUrl}/agents/elsa`, { waitUntil: "domcontentloaded" });
      await expect(page.locator('[data-testid="create-token-form"]')).toHaveCount(0);
      await page.click('[data-testid="open-create-token-modal-btn"]');
      await expect(page.locator('[data-testid="create-token-form"]')).toBeVisible();
      await expect(page.locator('[data-testid="token-agent-select"]')).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.locator('[data-testid="create-token-modal"]')).toBeHidden();

      // 4. Alur penuh pop-up 3 langkah dalam dark mode netral
      await page.goto(`${harness.baseUrl}/agents`, { waitUntil: "domcontentloaded" });
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      await page.click('[data-testid="agents-header-add-btn"]');
      await expect(modal).toBeVisible();

      // Langkah 1: nama -> slug otomatis + pratinjau @slug + cek ketersediaan + email otomatis + platform
      await expect(page.locator('[data-testid="add-agent-platform-group"]')).toBeVisible();
      await page.click('[data-testid="add-agent-platform-openclaw"]');
      await page.fill('[data-testid="add-agent-name"]', "Nadia Muse");
      await expect(page.locator('[data-testid="add-agent-step-rail"]')).toBeVisible();
      await page.click('[data-testid="add-agent-slug-edit-btn"]');
      await expect(page.locator('[data-testid="add-agent-slug"]')).toHaveValue("nadia-muse");
      await expect(page.locator('[data-testid="add-agent-slug-preview"]')).toHaveText(
        "@nadia-muse"
      );
      await expect(page.locator('[data-testid="add-agent-slug-status"]')).toHaveAttribute(
        "data-slug-status",
        "available"
      );
      await expect(page.locator('[data-testid="add-agent-auto-email"]')).toHaveText(
        "nadia-muse@museos.local"
      );

      // Slug bentrok -> status taken
      await page.fill('[data-testid="add-agent-slug"]', "sam");
      await expect(page.locator('[data-testid="add-agent-slug-status"]')).toHaveAttribute(
        "data-slug-status",
        "taken"
      );

      // Slug invalid -> status invalid
      await page.fill('[data-testid="add-agent-slug"]', "nadia spasi");
      await expect(page.locator('[data-testid="add-agent-slug-status"]')).toHaveAttribute(
        "data-slug-status",
        "invalid"
      );

      // Slug baru tersedia
      await page.fill('[data-testid="add-agent-slug"]', "nadia-popup");
      await expect(page.locator('[data-testid="add-agent-slug-status"]')).toHaveAttribute(
        "data-slug-status",
        "available"
      );
      await expect(page.locator('[data-testid="add-agent-auto-email"]')).toHaveText(
        "nadia-popup@museos.local"
      );

      // Esc saat form terisi -> meminta konfirmasi
      await page.keyboard.press("Escape");
      await expect(page.locator('[data-testid="add-agent-close-confirm"]')).toBeVisible();
      await page.click('[data-testid="add-agent-cancel-close-btn"]');
      await expect(page.locator('[data-testid="add-agent-close-confirm"]')).toBeHidden();

      // Pilih divisi baru lewat dropdown, warna pengenal, deskripsi kosong (opsional)
      await page.selectOption('[data-testid="add-agent-division-select"]', "__new");
      await page.fill('[data-testid="add-agent-custom-division"]', "Desain Produk");
      await page.click('[data-testid="add-agent-color-swatch-d97706"]');

      const step1Text = await modal.innerText();
      assert.ok(!FORBIDDEN_DASH_RE.test(step1Text), "Langkah 1 tidak boleh memuat em/en dash");
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, "step1-dark.png") });

      // Lanjut ke Langkah 2
      await page.click('[data-testid="add-agent-next-btn"]');
      await expect(page.locator('[data-testid="add-agent-step-2"]')).toBeVisible();

      for (const sc of [
        "inbox:read",
        "messages:write",
        "tasks:write",
        "reports:write",
        "approvals:write",
      ]) {
        await expect(page.locator(`[data-testid="add-agent-scope-${sc}"]`)).toHaveAttribute(
          "aria-checked",
          "true"
        );
      }

      // Matikan satu scope lalu pulihkan preset Standar agent
      await page.click('[data-testid="add-agent-scope-approvals:write"]');
      await expect(
        page.locator('[data-testid="add-agent-scope-approvals:write"]')
      ).toHaveAttribute("aria-checked", "false");
      await page.click('[data-testid="add-agent-restore-preset-btn"]');
      await expect(
        page.locator('[data-testid="add-agent-scope-approvals:write"]')
      ).toHaveAttribute("aria-checked", "true");

      await expect(page.locator('[data-testid="add-agent-token-label"]')).toHaveValue(
        "Token utama Nadia Muse"
      );
      const summary = page.locator('[data-testid="add-agent-summary"]');
      await expect(summary).toContainText("Nadia Muse");
      await expect(summary).toContainText("@nadia-popup");
      await expect(summary).toContainText("Desain Produk");
      await expect(summary).toContainText("5 izin aktif");

      const step2Text = await modal.innerText();
      assert.ok(!FORBIDDEN_DASH_RE.test(step2Text), "Langkah 2 tidak boleh memuat em/en dash");
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, "step2-dark.png") });

      // Klik "Buat Agent & Token" -> masuk Langkah 3
      await page.click('[data-testid="add-agent-create-btn"]');
      await expect(page.locator('[data-testid="add-agent-step-3"]')).toBeVisible();

      const rawToken = (
        await page.locator('[data-testid="add-agent-result-token"]').innerText()
      ).trim();
      const opEmail = (
        await page.locator('[data-testid="add-agent-result-email"]').innerText()
      ).trim();
      const tempPassword = (
        await page.locator('[data-testid="add-agent-result-password"]').innerText()
      ).trim();

      expect(rawToken).toMatch(/^museos_[0-9a-f]{64}$/);
      expect(opEmail).toBe("nadia-popup@museos.local");
      expect(tempPassword.length).toBeGreaterThanOrEqual(16);

      const checklist = page.locator('[data-testid="add-agent-install-checklist"]');
      await expect(checklist).toContainText("https://museos.example.com");
      await expect(checklist).toContainText(`Authorization: Bearer ${rawToken}`);
      await expect(checklist).toContainText("/api/agent/inbox");

      const step3Text = await modal.innerText();
      assert.ok(!FORBIDDEN_DASH_RE.test(step3Text), "Langkah 3 tidak boleh memuat em/en dash");
      if (shotsDir) {
        await page.screenshot({ path: path.join(shotsDir, "step3-waiting-dark.png") });
      }

      // Tutup sebelum salin -> wajib konfirmasi
      await page.click('[data-testid="add-agent-done-btn"]');
      await expect(page.locator('[data-testid="add-agent-close-confirm"]')).toBeVisible();
      await page.click('[data-testid="add-agent-cancel-close-btn"]');

      // Salin token saja -> masih konfirmasi karena kata sandi sementara belum disalin
      await page.click('[data-testid="add-agent-copy-token-btn"]');
      await page.click('[data-testid="add-agent-done-btn"]');
      await expect(page.locator('[data-testid="add-agent-close-confirm"]')).toBeVisible();
      await page.click('[data-testid="add-agent-cancel-close-btn"]');

      // Salin kata sandi sementara
      await page.click('[data-testid="add-agent-copy-password-btn"]');

      // Status hidup: waiting -> panggilan API pertama -> connected ("Agent terhubung")
      const connStatus = page.locator('[data-testid="add-agent-connection-status"]');
      await expect(connStatus).toHaveAttribute("data-connection-state", "waiting");

      const ping = await fetch(`${harness.baseUrl}/api/agent/inbox`, {
        headers: { Authorization: `Bearer ${rawToken}` },
      });
      expect(ping.status).toBe(200);

      await expect(connStatus).toHaveAttribute("data-connection-state", "connected", {
        timeout: 10000,
      });
      await expect(connStatus).toContainText("Agent terhubung");
      if (shotsDir) {
        await page.screenshot({ path: path.join(shotsDir, "step3-connected-dark.png") });
      }

      // Keduanya sudah disalin -> Selesai langsung menutup pop-up
      await page.click('[data-testid="add-agent-done-btn"]');
      await expect(modal).toBeHidden();

      // Agent baru muncul di sidebar Agent
      await expect(
        page.locator('[data-testid="sidebar-agent-link-nadia-popup"]')
      ).toBeVisible();

      // Operator baru dapat login memakai email + kata sandi sementara yang tampil di Langkah 3
      const newOp = await login(browser, harness.baseUrl, opEmail, tempPassword);
      try {
        expect(new URL(newOp.page.url()).pathname).not.toMatch(/^\/login/);
      } finally {
        await newOp.context.close();
      }
    } finally {
      await owner.context.close();
    }
  });
});

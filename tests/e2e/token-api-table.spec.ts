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

const ROOT = path.resolve(process.cwd());
const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const SAM_USER_ID = "00000000-0000-4000-8000-000000000002";
const OWNER_EMAIL = "owner@museos.local";
const SAM_EMAIL = "sam@museos.local";
const TEST_PASSWORD = "Password123!";
const ANON_KEY = `museos_${createHash("sha256").update("token-table-anon").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("token-table-service").digest("hex")}`;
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
      return { column, descending: direction === "desc" };
    })
    .filter((o) => Boolean(o.column));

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

interface TokenTableHarness {
  baseUrl: string;
  database: Map<string, Row[]>;
  restRequests: Array<{ method: string; pathname: string }>;
  close: () => Promise<void>;
}

const ELSA_AGENT_ID = "10000000-0000-4000-8000-000000000001";
const SAM_AGENT_ID = "10000000-0000-4000-8000-000000000002";
const DEVA_AGENT_ID = "10000000-0000-4000-8000-000000000003";

const TOKEN_ELSA_FULL = "20000000-0000-4000-8000-000000000001";
const TOKEN_SAM_SOON = "20000000-0000-4000-8000-000000000002";
const TOKEN_DEVA_EXPIRED = "20000000-0000-4000-8000-000000000003";
const TOKEN_ELSA_REVOKED = "20000000-0000-4000-8000-000000000004";

async function startTokenTableHarness(): Promise<TokenTableHarness> {
  const now = Date.now();
  const createdAt = new Date(now - 5 * 86_400_000).toISOString();
  const lastUsedRecent = new Date(now - 2 * 3_600_000).toISOString();
  const expiresSoon = new Date(now + 3 * 86_400_000).toISOString();
  const expiresPast = new Date(now - 2 * 86_400_000).toISOString();
  const revokedAt = new Date(now - 1 * 86_400_000).toISOString();

  const seededAgents = [
    {
      id: ELSA_AGENT_ID,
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
      id: SAM_AGENT_ID,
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
      id: DEVA_AGENT_ID,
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
  ];

  const seededTokens = [
    {
      id: TOKEN_ELSA_FULL,
      agent_id: ELSA_AGENT_ID,
      label: "Worker Utama Elsa",
      token_prefix: "museos_elsa1111",
      token_hash: createHash("sha256").update("seed-elsa-1").digest("hex"),
      scopes: [
        "inbox:read",
        "messages:write",
        "tasks:write",
        "reports:write",
        "approvals:write",
      ],
      is_active: true,
      last_used_at: lastUsedRecent,
      created_at: createdAt,
      revoked_at: null,
      expires_at: null,
      created_by: OWNER_ID,
    },
    {
      id: TOKEN_SAM_SOON,
      agent_id: SAM_AGENT_ID,
      label: "Deploy Bot Sam",
      token_prefix: "museos_sam22222",
      token_hash: createHash("sha256").update("seed-sam-2").digest("hex"),
      scopes: ["inbox:read", "tasks:write"],
      is_active: true,
      last_used_at: null,
      created_at: createdAt,
      revoked_at: null,
      expires_at: expiresSoon,
      created_by: OWNER_ID,
    },
    {
      id: TOKEN_DEVA_EXPIRED,
      agent_id: DEVA_AGENT_ID,
      label: "Integrasi Lama Deva",
      token_prefix: "museos_deva3333",
      token_hash: createHash("sha256").update("seed-deva-3").digest("hex"),
      scopes: ["inbox:read"],
      is_active: true,
      last_used_at: lastUsedRecent,
      created_at: createdAt,
      revoked_at: null,
      expires_at: expiresPast,
      created_by: OWNER_ID,
    },
    {
      id: TOKEN_ELSA_REVOKED,
      agent_id: ELSA_AGENT_ID,
      label: "Token Cadangan Elsa",
      token_prefix: "museos_elsa4444",
      token_hash: createHash("sha256").update("seed-elsa-4").digest("hex"),
      scopes: ["inbox:read", "messages:write", "reports:write"],
      is_active: false,
      last_used_at: null,
      created_at: createdAt,
      revoked_at: revokedAt,
      expires_at: null,
      created_by: OWNER_ID,
    },
  ];

  const seededUsers = [
    {
      id: OWNER_ID,
      email: OWNER_EMAIL,
      full_name: "Owner MuseOS",
      role: "owner",
      agent_id: null,
      avatar_url: null,
      is_active: true,
      created_at: createdAt,
    },
    {
      id: SAM_USER_ID,
      email: SAM_EMAIL,
      full_name: "Operator Sam",
      role: "agent_operator",
      agent_id: SAM_AGENT_ID,
      avatar_url: null,
      is_active: true,
      created_at: createdAt,
    },
  ];

  const seededChannels = [
    {
      id: "00000000-0000-4000-8000-000000000101",
      slug: "general",
      name: "General",
      type: "general",
      agent_id: null,
      project_id: null,
      is_archived: false,
      created_at: createdAt,
    },
  ];

  const database = new Map<string, Row[]>([
    ["agents", seededAgents],
    ["users", seededUsers],
    ["channels", seededChannels],
    [
      "channel_members",
      [
        {
          id: "00000000-0000-4000-8000-000000000201",
          channel_id: seededChannels[0].id,
          user_id: OWNER_ID,
          role: "owner",
          created_at: createdAt,
        },
        {
          id: "00000000-0000-4000-8000-000000000202",
          channel_id: seededChannels[0].id,
          user_id: SAM_USER_ID,
          role: "member",
          created_at: createdAt,
        },
      ],
    ],
    ["messages", []],
    ["message_attachments", []],
    ["projects", []],
    ["tasks", []],
    ["task_handoffs", []],
    ["daily_reports", []],
    ["approvals", []],
    ["activity_logs", []],
    ["notifications", []],
    ["user_presence", []],
    ["agent_inbox_items", []],
    ["agent_api_tokens", seededTokens],
    ["project_templates", []],
    ["template_tasks", []],
    ["standup_sessions", []],
    ["standup_participants", []],
    ["standup_notes", []],
    ["standup_speaking_requests", []],
    ["standup_signal_events", []],
    ["agent_skill_transfers", []],
    ["workspace_context_docs", []],
  ]);

  const authUsers = new Map<
    string,
    { id: string; email: string; password: string; full_name: string }
  >([
    [
      OWNER_ID,
      {
        id: OWNER_ID,
        email: OWNER_EMAIL,
        password: TEST_PASSWORD,
        full_name: "Owner MuseOS",
      },
    ],
    [
      SAM_USER_ID,
      {
        id: SAM_USER_ID,
        email: SAM_EMAIL,
        password: TEST_PASSWORD,
        full_name: "Operator Sam",
      },
    ],
  ]);

  const sessions = new Map<string, string>();
  const restRequests: Array<{ method: string; pathname: string }> = [];

  function issueSession(userId: string) {
    const token = `access_${randomUUID().replace(/-/g, "")}`;
    sessions.set(token, userId);
    const u = authUsers.get(userId)!;
    return {
      access_token: token,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: `refresh_${userId}`,
      user: {
        id: u.id,
        aud: "authenticated",
        role: "authenticated",
        email: u.email,
        user_metadata: { full_name: u.full_name },
      },
    };
  }

  function resolveUserFromReq(req: IncomingMessage) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) return null;
    const token = auth.slice(7);
    const userId = sessions.get(token);
    if (!userId) return null;
    return authUsers.get(userId) ?? null;
  }

  const backendServer: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      res.setHeader("Content-Type", "application/json");

      if (url.pathname === "/auth/v1/token" && req.method === "POST") {
        const body = (await readBody(req)) as {
          email?: string;
          password?: string;
          refresh_token?: string;
        };
        if (url.searchParams.get("grant_type") === "refresh_token" && body.refresh_token) {
          const userId = body.refresh_token.replace(/^refresh_/, "");
          if (authUsers.has(userId)) {
            res.writeHead(200).end(JSON.stringify(issueSession(userId)));
            return;
          }
        }
        const matched = [...authUsers.values()].find(
          (u) =>
            u.email.toLowerCase() === (body.email ?? "").toLowerCase() &&
            u.password === body.password
        );
        if (!matched) {
          res.writeHead(400).end(JSON.stringify({ error_description: "Invalid login credentials" }));
          return;
        }
        res.writeHead(200).end(JSON.stringify(issueSession(matched.id)));
        return;
      }

      if (url.pathname === "/auth/v1/user" && req.method === "GET") {
        const u = resolveUserFromReq(req);
        if (!u) {
          res.writeHead(401).end(JSON.stringify({ message: "Invalid JWT" }));
          return;
        }
        res.writeHead(200).end(
          JSON.stringify({
            id: u.id,
            aud: "authenticated",
            role: "authenticated",
            email: u.email,
            user_metadata: { full_name: u.full_name },
          })
        );
        return;
      }

      if (url.pathname === "/auth/v1/logout" && req.method === "POST") {
        res.writeHead(204).end();
        return;
      }

      if (!url.pathname.startsWith("/rest/v1/")) {
        res.writeHead(404).end(JSON.stringify({ message: "Not found" }));
        return;
      }

      restRequests.push({ method: req.method ?? "GET", pathname: url.pathname });

      const table = url.pathname.replace(/^\/rest\/v1\//, "");
      if (!database.has(table)) {
        res.writeHead(404).end(JSON.stringify({ message: `Unknown table ${table}` }));
        return;
      }
      const rows = database.get(table)!;

      if (req.method === "GET" || req.method === "HEAD") {
        let filtered = rows.filter((row) =>
          [...url.searchParams].every(
            ([key, value]) =>
              ["select", "order", "limit", "offset"].includes(key) ||
              matchesFilter(row, key, value)
          )
        );
        const orders = url.searchParams.getAll("order");
        if (orders.length > 0) filtered = sortRows(filtered, orders);
        const total = filtered.length;
        const offset = Number(url.searchParams.get("offset") ?? "0");
        const limitRaw = url.searchParams.get("limit");
        if (offset > 0) filtered = filtered.slice(offset);
        if (limitRaw !== null) filtered = filtered.slice(0, Number(limitRaw));

        const select = url.searchParams.get("select");
        const selected = filtered.map((r) => selectRow(r, select, database));
        const prefer = String(req.headers.prefer ?? "");
        if (prefer.includes("count=exact")) {
          const end = total === 0 ? 0 : Math.max(0, selected.length - 1);
          res.setHeader("Content-Range", total === 0 ? "*/0" : `0-${end}/${total}`);
        }
        if (req.method === "HEAD") {
          res.writeHead(200).end();
          return;
        }
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        if (wantsObject) {
          if (selected.length === 0) {
            res.writeHead(406).end(JSON.stringify({ code: "PGRST116", message: "0 rows" }));
            return;
          }
          res.writeHead(200).end(JSON.stringify(selected[0]));
          return;
        }
        res.writeHead(200).end(JSON.stringify(selected));
        return;
      }

      if (req.method === "POST") {
        const body = await readBody(req);
        const incoming = Array.isArray(body) ? (body as Row[]) : [body as Row];
        const inserted: Row[] = [];
        for (const input of incoming) {
          const ts = nowIso();
          const row: Row = {
            id: randomUUID(),
            ...clone(input),
          };
          if (table === "agent_api_tokens") {
            row.last_used_at ??= null;
            row.revoked_at ??= null;
            row.expires_at ??= null;
            row.created_at ??= ts;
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
    restRequests,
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
    viewport: { width: 1440, height: 960 },
    colorScheme: "dark",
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

test.describe("Halaman Token API gaya Cloudflare (tabel rapi, modal buat token, pencarian klien)", () => {
  let harness: TokenTableHarness;
  let browser: Browser;

  test.beforeAll(async () => {
    harness = await startTokenTableHarness();
    browser = await chromium.launch({
      headless: true,
      executablePath: resolveChromiumPath(),
    });
  });

  test.afterAll(async () => {
    if (browser) await browser.close();
    if (harness) await harness.close();
  });

  test("Owner melihat tabel Token API, filter pencarian klien, buat & cabut token lewat modal, dan konsisten di detail agent", async () => {
    const owner = await login(browser, harness.baseUrl, OWNER_EMAIL, TEST_PASSWORD);
    const page = owner.page;
    const shotsDir = process.env.TOKEN_SHOTS_DIR;
    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

    try {
      await page.goto(`${harness.baseUrl}/agents/tokens`, {
        waitUntil: "domcontentloaded",
      });
      await page.evaluate(() => document.documentElement.classList.add("dark"));

      // 1. Header, hitungan aktif/total, tombol + Buat Token di kanan atas, form tidak permanen
      await expect(page.locator('[data-testid="tokens-count-badge"]')).toContainText(
        "2 Aktif / 4 Total"
      );
      await expect(
        page.locator('[data-testid="open-create-token-modal-btn"]')
      ).toContainText("+");
      await expect(
        page.locator('[data-testid="open-create-token-modal-btn"]')
      ).toContainText("Buat Token");
      await expect(page.locator('[data-testid="create-token-form"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="create-token-modal"]')).toHaveCount(0);

      // 2. Kolom tabel sesuai susunan Cloudflare
      const headers = await page
        .locator('[data-testid="tokens-table"] thead th')
        .allInnerTexts();
      expect(headers.slice(0, 6).map((h) => h.trim().toLowerCase())).toEqual([
        "nama token",
        "agent",
        "awalan",
        "izin",
        "terakhir dipakai",
        "masa berlaku",
      ]);

      // Baris ringkas & izin dipersingkat dengan +N bila banyak (5 izin -> 2 tampil + +3)
      const fullRow = page.locator(`[data-testid="token-row-${TOKEN_ELSA_FULL}"]`);
      await expect(fullRow).toBeVisible();
      await expect(fullRow).toContainText("Worker Utama Elsa");
      await expect(fullRow).toContainText("Elsa • Agent Muse");
      await expect(fullRow).toContainText("museos_elsa1111...");
      await expect(
        page.locator(`[data-testid="token-scopes-extra-${TOKEN_ELSA_FULL}"]`)
      ).toHaveText("+3");
      await expect(
        page.locator(`[data-testid="token-status-${TOKEN_ELSA_FULL}"]`)
      ).toContainText("Aktif");

      // Status segera berakhir, kedaluwarsa, dan dicabut tampil jelas
      await expect(
        page.locator(`[data-testid="token-expiry-${TOKEN_SAM_SOON}"]`)
      ).toHaveAttribute("data-expiry-warning", "soon");
      await expect(
        page.locator(`[data-testid="token-expiry-${TOKEN_DEVA_EXPIRED}"]`)
      ).toHaveAttribute("data-expiry-warning", "expired");
      await expect(
        page.locator(`[data-testid="token-status-${TOKEN_DEVA_EXPIRED}"]`)
      ).toContainText("Kedaluwarsa");
      await expect(
        page.locator(`[data-testid="token-status-${TOKEN_ELSA_REVOKED}"]`)
      ).toContainText("Dicabut");
      await expect(
        page.locator(`[data-testid="revoke-token-${TOKEN_ELSA_REVOKED}"]`)
      ).toHaveCount(0);

      // Cek tidak ada em dash / en dash di seluruh isi halaman Token API
      const pageText = await page.locator('[data-testid="agent-tokens-section"]').innerText();
      assert.equal(
        FORBIDDEN_DASH_RE.test(pageText),
        false,
        `Ditemukan em/en dash terlarang di halaman Token API:\n${pageText}`
      );

      // Cek tabel muat rapi tanpa scroll horizontal di desktop 1440px
      const tableMetrics = await page.evaluate(() => {
        const list = document.querySelector('[data-testid="tokens-list"]');
        const table = document.querySelector('[data-testid="tokens-table"]');
        if (!list || !table) return null;
        return {
          clientWidth: list.clientWidth,
          scrollWidth: list.scrollWidth,
          tableWidth: table.getBoundingClientRect().width,
        };
      });
      assert.ok(tableMetrics);
      assert.ok(
        tableMetrics.scrollWidth <= tableMetrics.clientWidth + 2,
        `Tabel meluap horizontal di desktop 1440px: ${JSON.stringify(tableMetrics)}`
      );

      if (shotsDir) {
        await page.screenshot({
          path: path.join(shotsDir, "01-tokens-table-dark.png"),
          fullPage: false,
        });
      }

      // 3. Pencarian sisi klien tanpa query baru ke server
      const restCountBeforeSearch = harness.restRequests.length;
      await page.fill('[data-testid="tokens-search-input"]', "Deploy Bot");
      await expect(page.locator('[data-testid="tokens-table"] tbody tr')).toHaveCount(1);
      await expect(
        page.locator(`[data-testid="token-row-${TOKEN_SAM_SOON}"]`)
      ).toBeVisible();
      await expect(page.locator('[data-testid="tokens-search-summary"]')).toContainText(
        "Menampilkan 1 dari 4 token"
      );

      await page.fill('[data-testid="tokens-search-input"]', "museos_deva3333");
      await expect(page.locator('[data-testid="tokens-table"] tbody tr')).toHaveCount(1);
      await expect(
        page.locator(`[data-testid="token-row-${TOKEN_DEVA_EXPIRED}"]`)
      ).toBeVisible();

      await page.fill('[data-testid="tokens-search-input"]', "tidak-ada-token");
      await expect(page.locator('[data-testid="tokens-search-empty"]')).toBeVisible();

      await page.click('[data-testid="tokens-search-clear"]');
      await expect(page.locator('[data-testid="tokens-table"] tbody tr')).toHaveCount(4);
      assert.equal(
        harness.restRequests.length,
        restCountBeforeSearch,
        "Pencarian token tidak boleh memicu query backend baru"
      );

      // 4. Klik + Buat Token -> pop-up modal tengah layar dengan form lengkap & token 1x di modal sama
      await page.click('[data-testid="open-create-token-modal-btn"]');
      const modal = page.locator('[data-testid="create-token-modal"]');
      await expect(modal).toBeVisible();
      await expect(page.locator('[data-testid="create-token-form"]')).toBeVisible();
      await expect(page.locator('[data-testid="token-agent-select"]')).toHaveValue("");

      // Standar agent (semua 5 izin) aktif secara bawaan
      for (const scope of [
        "inbox:read",
        "messages:write",
        "tasks:write",
        "reports:write",
        "approvals:write",
      ]) {
        await expect(page.locator(`[data-testid="token-scope-${scope}"]`)).toBeChecked();
      }

      // Coba matikan satu izin lalu klik tombol Standar agent untuk menyalakan lagi
      await page.uncheck('[data-testid="token-scope-approvals:write"]');
      await expect(
        page.locator('[data-testid="token-scope-approvals:write"]')
      ).not.toBeChecked();
      await page.click('[data-testid="token-select-all-scopes"]');
      await expect(
        page.locator('[data-testid="token-scope-approvals:write"]')
      ).toBeChecked();

      if (shotsDir) {
        await page.screenshot({
          path: path.join(shotsDir, "02-create-token-modal-dark.png"),
          fullPage: false,
        });
      }

      await page.selectOption('[data-testid="token-agent-select"]', SAM_AGENT_ID);
      await page.fill('[data-testid="token-label-input"]', "CI Worker Sam Baru");
      await page.selectOption('[data-testid="token-expiry-select"]', "30");
      await page.click('[data-testid="create-token-submit"]');

      // Token asli tampil satu kali di pop-up yang sama
      await expect(modal).toBeVisible();
      await expect(page.locator('[data-testid="one-time-token-banner"]')).toBeVisible();
      const rawToken = (
        await page.locator('[data-testid="one-time-token-value"]').innerText()
      ).trim();
      assert.match(rawToken, /^museos_[0-9a-f]{64}$/);

      const modalText = await modal.innerText();
      assert.equal(
        FORBIDDEN_DASH_RE.test(modalText),
        false,
        `Ditemukan em/en dash di modal Token API:\n${modalText}`
      );

      await page.click('[data-testid="copy-one-time-token-btn"]');
      await expect(page.locator('[data-testid="copy-one-time-token-btn"]')).toContainText(
        "Tersalin"
      );

      if (shotsDir) {
        await page.screenshot({
          path: path.join(shotsDir, "03-one-time-token-modal-dark.png"),
          fullPage: false,
        });
      }

      await page.click('[data-testid="dismiss-one-time-token-btn"]');
      await expect(modal).toHaveCount(0);

      // Tabel & hitungan aktif/total langsung diperbarui
      await expect(page.locator('[data-testid="tokens-count-badge"]')).toContainText(
        "3 Aktif / 5 Total"
      );
      await expect(page.locator('[data-testid="tokens-table"]')).toContainText(
        "CI Worker Sam Baru"
      );

      // 5. Aksi Cabut di kanan tabel
      await page.click(`[data-testid="revoke-token-${TOKEN_SAM_SOON}"]`);
      await expect(
        page.locator(`[data-testid="confirm-revoke-token-${TOKEN_SAM_SOON}"]`)
      ).toBeVisible();
      await page.click(`[data-testid="confirm-revoke-token-${TOKEN_SAM_SOON}"]`);

      await expect(
        page.locator(`[data-testid="token-status-${TOKEN_SAM_SOON}"]`)
      ).toContainText("Dicabut");
      await expect(page.locator('[data-testid="tokens-count-badge"]')).toContainText(
        "2 Aktif / 5 Total"
      );

      // 6. Halaman Semua Agent (/agents) tidak lagi menampilkan panel Kesehatan Agent
      await page.goto(`${harness.baseUrl}/agents`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.locator('[data-testid="agent-health-panel"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="agent-overview-link-elsa"]')).toBeVisible();

      // 7. Halaman detail agent (/agents/elsa) memakai komponen tabel + modal yang sama dan tetap memiliki Kesehatan Agent
      await page.goto(`${harness.baseUrl}/agents/elsa`, {
        waitUntil: "domcontentloaded",
      });
      await page.evaluate(() => document.documentElement.classList.add("dark"));

      await expect(page.locator('[data-testid="agent-health-panel"]')).toBeVisible();
      await expect(page.locator('[data-testid="agent-card-slug-elsa"]')).toHaveText("@elsa");
      await expect(page.locator('[data-testid="agent-rename-open-btn"]')).toBeVisible();
      await expect(page.locator('[data-testid="tokens-description"]')).toContainText(
        "Kunci akses terprogram khusus agent Elsa pada endpoint /api/agent/*"
      );
      await expect(page.locator('[data-testid="tokens-count-badge"]')).toContainText(
        "1 Aktif / 2 Total"
      );
      await expect(page.locator('[data-testid="tokens-table"] tbody tr')).toHaveCount(2);
      await expect(page.locator('[data-testid="create-token-form"]')).toHaveCount(0);

      await page.click('[data-testid="open-create-token-modal-btn"]');
      await expect(page.locator('[data-testid="create-token-modal"]')).toBeVisible();
      await expect(page.locator('[data-testid="token-agent-select"]')).toHaveCount(0);
      await page.fill('[data-testid="token-label-input"]', "Webhook Elsa");
      await page.click('[data-testid="create-token-submit"]');
      await expect(page.locator('[data-testid="one-time-token-banner"]')).toBeVisible();
      await page.click('[data-testid="dismiss-one-time-token-btn"]');
      await expect(page.locator('[data-testid="tokens-count-badge"]')).toContainText(
        "2 Aktif / 3 Total"
      );

      if (shotsDir) {
        await page.locator('[data-testid="agent-tokens-section"]').scrollIntoViewIfNeeded();
        await page.screenshot({
          path: path.join(shotsDir, "04-agent-detail-tokens-dark.png"),
          fullPage: false,
        });
      }
    } finally {
      await owner.context.close();
    }

    // 7. Non-Owner tetap tidak bisa membuka /agents/tokens (dialihkan ke /)
    const operator = await login(browser, harness.baseUrl, SAM_EMAIL, TEST_PASSWORD);
    try {
      await operator.page.goto(`${harness.baseUrl}/agents/tokens`, {
        waitUntil: "domcontentloaded",
      });
      await operator.page.waitForURL((u) => u.pathname !== "/agents/tokens", {
        timeout: 15000,
      });
      expect(new URL(operator.page.url()).pathname).not.toBe("/agents/tokens");
      expect(["/", "/channels/general"]).toContain(
        new URL(operator.page.url()).pathname
      );
    } finally {
      await operator.context.close();
    }
  });
});

import { spawn, type ChildProcessByStdio } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer as createNetServer } from "node:net";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { once } from "node:events";
import type { Readable } from "node:stream";

type Row = Record<string, unknown>;
type NextProcess = ChildProcessByStdio<null, Readable, Readable>;

export interface LocalAgent {
  id: string;
  slug: string;
  name: string;
  division: string;
  brand_color: string;
  token: string;
}

const ROOT = path.resolve(process.cwd());
const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const CHANNEL_ID = "00000000-0000-4000-8000-000000000101";
const PROJECT_CHANNEL_ID = "00000000-0000-4000-8000-000000000102";
const PROJECT_ID = "00000000-0000-4000-8000-000000000201";
const OWNER_EMAIL = "owner.penerimaan@museos.invalid";
const OWNER_PASSWORD = "KataSandiLokal123!";
const ANON_KEY = `museos_${createHash("sha256").update("standup-anon-key").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("standup-service-key").digest("hex")}`;

function nowIso() {
  return new Date().toISOString();
}

function clone<T>(value: T): T {
  if (value === undefined) return value;
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeAgents(): LocalAgent[] {
  const definitions = [
    ["elsa", "Elsa", "Business Development & Internal", "#7C3AED"],
    ["sam", "Sam", "Product Development (App & Web)", "#2563EB"],
    ["deva", "Deva", "Quality Assurance & Operations", "#059669"],
    ["lulu", "Lulu", "Content & Creative", "#DB2777"],
  ] as const;
  return definitions.map(([slug, name, division, brand_color], index) => ({
    id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    slug,
    name,
    division,
    brand_color,
    token: `museos_${String(index + 1).padStart(64, "0")}`,
  }));
}

function seedDatabase(agents: LocalAgent[]) {
  const createdAt = nowIso();
  const agentRows = agents.map((agent) => ({
    id: agent.id,
    slug: agent.slug,
    name: agent.name,
    division: agent.division,
    description: `Agent ${agent.name} untuk penerimaan lokal.`,
    brand_color: agent.brand_color,
    is_active: true,
    is_orchestrator: false,
  }));
  const operatorRows = agents.map((agent, index) => ({
    id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    email: `${agent.slug}.penerimaan@museos.invalid`,
    full_name: `Operator ${agent.name}`,
    role: "operator",
    agent_id: agent.id,
    is_active: true,
  }));
  const owner = {
    id: OWNER_ID,
    email: OWNER_EMAIL,
    full_name: "Owner Penerimaan",
    role: "owner",
    agent_id: null,
    is_active: true,
  };
  const channels = [
    {
      id: CHANNEL_ID,
      slug: "umum",
      name: "umum",
      description: "Kanal umum penerimaan standup.",
      kind: "general",
      agent_id: null,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: PROJECT_CHANNEL_ID,
      slug: "proyek-ruang-standup",
      name: "Ruang Standup Video Call",
      description: "Kanal proyek penerimaan standup.",
      kind: "project",
      agent_id: null,
      project_id: PROJECT_ID,
      is_archived: false,
      created_by: OWNER_ID,
    },
  ];
  const tokenRows = agents.map((agent, index) => ({
    id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    agent_id: agent.id,
    label: "Token penerimaan lokal",
    token_prefix: agent.token.slice(0, 15),
    token_hash: createHash("sha256").update(agent.token).digest("hex"),
    scopes: ["inbox:read", "messages:write"],
    is_active: true,
    last_used_at: createdAt,
    created_at: createdAt,
    revoked_at: null,
    expires_at: null,
  }));

  const seededTables = new Map<string, Row[]>([
    ["agents", agentRows],
    ["users", [owner, ...operatorRows]],
    ["channels", channels],
    ["projects", [{
      id: PROJECT_ID,
      code: "PRJ-RUANGS-0B6D",
      name: "Ruang Standup Video Call",
      description: "Data lokal untuk penerimaan ruang standup.",
      status: "active",
      lead_agent_id: null,
      created_by: OWNER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    }]],
    ["channel_members", operatorRows.map((user) => ({
      id: randomUUID(),
      channel_id: PROJECT_CHANNEL_ID,
      user_id: user.id,
      member_role: "member",
    }))],
    ["agent_api_tokens", tokenRows],
    ["user_presence", operatorRows.map((user) => ({
      user_id: user.id,
      agent_id: user.agent_id,
      last_seen: createdAt,
    }))],
    ["agent_channel_activity", agents.map((agent) => ({
      agent_id: agent.id,
      channel_id: CHANNEL_ID,
      state: "idle",
      state_detail: null,
      last_read_message_id: null,
      last_read_at: createdAt,
      state_updated_at: createdAt,
    }))],
    ["messages", []],
    ["message_attachments", []],
    ["tasks", []],
    ["agent_inbox_items", []],
    ["task_handoffs", []],
    ["project_activities", []],
    ["daily_reports", []],
    ["approvals", []],
    ["approval_audit_logs", []],
    ["urgent_notifications", []],
    ["app_error_logs", []],
  ]);
  seededTables.set("calendar_events", []);
  seededTables.set("files", []);
  seededTables.set("shared_contexts", []);
  seededTables.set("recurring_task_templates", []);
  seededTables.set("routine_runs", []);
  seededTables.set("task_comments", []);
  seededTables.set("pending_message_attachments", []);
  seededTables.set("storage_files", []);
  return seededTables;
}

function splitSelect(input: string) {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      parts.push(input.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (input.slice(start).trim()) parts.push(input.slice(start).trim());
  return parts;
}

function matchesFilter(row: Row, rawKey: string, rawValue: string) {
  const negated = rawKey.startsWith("not.");
  const key = negated ? rawKey.slice(4) : rawKey;
  const separator = rawValue.indexOf(".");
  const operator = separator >= 0 ? rawValue.slice(0, separator) : "eq";
  const expected = separator >= 0 ? rawValue.slice(separator + 1) : rawValue;
  const actual = row[key];
  let result = true;

  if (operator === "eq" || operator === "neq") {
    const equal = expected === "null"
      ? actual === null || actual === undefined
      : String(actual ?? "") === expected;
    result = operator === "neq" ? !equal : equal;
  } else if (operator === "is") {
    result = expected === "null"
      ? actual === null || actual === undefined
      : expected === "not.null"
        ? actual !== null && actual !== undefined
        : String(actual) === expected;
  } else if (operator === "in") {
    const values = expected.replace(/^\(|\)$/g, "").split(",");
    result = values.includes(String(actual ?? ""));
  } else if (["gt", "gte", "lt", "lte"].includes(operator)) {
    const left = typeof actual === "number" ? actual : String(actual ?? "");
    const right = typeof actual === "number" ? Number(expected) : expected;
    result = operator === "gt"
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
  const orders = orderValues.flatMap((value) => value.split(",")).map((value) => {
    const [column, direction] = value.trim().split(".");
    return { column, descending: direction === "desc" };
  }).filter((order) => order.column);
  return [...rows].sort((left, right) => {
    for (const order of orders) {
      const a = left[order.column];
      const b = right[order.column];
      if (a === b) continue;
      if (a === null || a === undefined) return 1;
      if (b === null || b === undefined) return -1;
      const comparison = a < b ? -1 : 1;
      return order.descending ? -comparison : comparison;
    }
    return 0;
  });
}

function relationTable(alias: string) {
  if (["agent", "sender_agent", "actor_agent", "lead_agent", "recipient_agent", "from_agent"].includes(alias)) {
    return "agents";
  }
  if (["sender_user", "actor_user"].includes(alias)) return "users";
  if (alias === "project") return "projects";
  if (alias === "task") return "tasks";
  if (alias === "handoff") return "task_handoffs";
  if (alias === "approval") return "approvals";
  return null;
}

function selectRow(row: Row, select: string | null, database: Map<string, Row[]>): Row {
  if (!select || select === "*") return clone(row);
  const sourceRow = { ...row };
  if (Object.hasOwn(row, "metadata")) sourceRow.metadata = {};
  const result: Row = {};
  for (const part of splitSelect(select)) {
    const relation = /^([a-zA-Z_][a-zA-Z0-9_]*):[a-zA-Z_][a-zA-Z0-9_]*(?:![a-zA-Z0-9_]+)?\((.*)\)$/.exec(part);
    if (relation) {
      const [, alias, nestedSelect] = relation;
      if (alias === "attachments") {
        const rows = (database.get("message_attachments") ?? [])
          .filter((candidate) => candidate.message_id === row.id)
          .map((candidate) => selectRow(candidate, nestedSelect, database));
        result[alias] = rows;
        continue;
      }
      const table = relationTable(alias);
      const foreignId = row[`${alias}_id`];
      const related = table && foreignId
        ? (database.get(table) ?? []).find((candidate) => candidate.id === foreignId)
        : null;
      result[alias] = related ? selectRow(related, nestedSelect, database) : null;
      continue;
    }
    const [name] = part.split(":");
    if (name && name !== "count") result[name] = clone(sourceRow[name] ?? null);
  }
  return result;
}

function queryRows(database: Map<string, Row[]>, table: string, url: URL) {
  let rows = [...(database.get(table) ?? [])];
  for (const [key, value] of url.searchParams) {
    if (["select", "order", "limit", "offset", "head", "count"].includes(key)) continue;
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
    rows: rows.map((row) => selectRow(row, select, database)),
  };
}

async function readBody(request: import("node:http").IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

function defaultRow(table: string, body: Row): Row {
  const timestamp = nowIso();
  const row: Row = {
    id: randomUUID(),
    ...clone(body),
  };
  if (table === "messages") {
    row.message_type ??= "text";
    row.deleted_at ??= null;
    row.created_at ??= timestamp;
  }
  if (table === "tasks") {
    row.status ??= "todo";
    row.completed_at ??= null;
    row.created_at ??= timestamp;
    row.updated_at = timestamp;
  }
  if (table === "project_activities") row.created_at ??= timestamp;
  return row;
}

interface LocalBackend {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

async function startBackend(agents: LocalAgent[]): Promise<LocalBackend> {
  const database = seedDatabase(agents);
  const sessions = new Map<string, Row>();
  const rateLimits = new Map<string, number>();
  const ownerAuth = {
    id: OWNER_ID,
    email: OWNER_EMAIL,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider: "email" },
    user_metadata: { full_name: "Owner Penerimaan" },
    created_at: nowIso(),
  };

  const server = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "*");
    response.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    if (request.method === "OPTIONS") {
      response.writeHead(204).end();
      return;
    }
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/auth/v1/token" && request.method === "POST") {
        const body = await readBody(request) as { email?: string; password?: string };
        if (body.email !== OWNER_EMAIL || body.password !== OWNER_PASSWORD) {
          response.writeHead(400).end(JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials" }));
          return;
        }
        const accessToken = randomUUID();
        const refreshToken = randomUUID();
        sessions.set(accessToken, ownerAuth);
        response.writeHead(200).end(JSON.stringify({
          access_token: accessToken,
          refresh_token: refreshToken,
          token_type: "bearer",
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: ownerAuth,
        }));
        return;
      }
      if (url.pathname === "/auth/v1/user" && request.method === "GET") {
        const token = (request.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        const user = sessions.get(token);
        if (!user) {
          response.writeHead(403).end(JSON.stringify({ error: "invalid_token", error_description: "Invalid JWT" }));
          return;
        }
        response.writeHead(200).end(JSON.stringify(user));
        return;
      }
      if (url.pathname === "/auth/v1/logout" && request.method === "POST") {
        const token = (request.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        sessions.delete(token);
        response.writeHead(204).end();
        return;
      }
      if (url.pathname === "/rest/v1/rpc/increment_agent_rate_limit" && request.method === "POST") {
        const body = await readBody(request) as { p_token_id?: string };
        const key = `${body.p_token_id}:${Math.floor(Date.now() / 300000)}`;
        const count = (rateLimits.get(key) ?? 0) + 1;
        rateLimits.set(key, count);
        response.writeHead(200).end(JSON.stringify(count));
        return;
      }
      if (url.pathname === "/rest/v1/rpc/get_channel_member_agent_ids" && request.method === "POST") {
        const body = await readBody(request) as { p_channel_id?: string };
        const channel = (database.get("channels") ?? []).find((row) => row.id === body.p_channel_id);
        let agentIds: string[] = [];
        if (channel?.kind === "general") agentIds = agents.map((agent) => agent.id);
        if (channel?.kind === "division" && channel.agent_id) agentIds = [String(channel.agent_id)];
        if (channel?.kind === "project") {
          const userIds = (database.get("channel_members") ?? [])
            .filter((row) => row.channel_id === channel.id)
            .map((row) => row.user_id);
          agentIds = (database.get("users") ?? [])
            .filter((row) => userIds.includes(row.id) && row.agent_id)
            .map((row) => String(row.agent_id));
        }
        response.writeHead(200).end(JSON.stringify(agentIds.map((agent_id) => ({ agent_id }))));
        return;
      }
      if (url.pathname === "/rest/v1/rpc/list_dm_targets" && request.method === "POST") {
        response.writeHead(200).end(JSON.stringify(agents.map((agent) => ({
          target_key: agent.slug,
          display_name: agent.name,
          subtitle: agent.division,
          brand_color: agent.brand_color,
          is_owner: false,
          is_orchestrator: false,
          dm_slug: `dm-owner-${agent.slug}`,
        }))));
        return;
      }
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        response.writeHead(400).end(JSON.stringify({ message: "RPC lokal belum diimplementasikan." }));
        return;
      }
      if (!url.pathname.startsWith("/rest/v1/")) {
        response.writeHead(404).end(JSON.stringify({ message: "Not found" }));
        return;
      }

      const table = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
      const rows = database.get(table) ?? [];
      if (!database.has(table)) database.set(table, rows);
      if (request.method === "GET" || request.method === "HEAD") {
        const result = queryRows(database, table, url);
        const wantsObject = String(request.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
        const payload = wantsObject ? result.rows[0] ?? null : result.rows;
        if (url.searchParams.get("count") === "exact") {
          response.setHeader("Content-Range", `0-${Math.max(0, result.rows.length - 1)}/${result.count}`);
        }
        response.writeHead(200).end(JSON.stringify(payload));
        return;
      }
      if (request.method === "POST") {
        const body = await readBody(request) as Row | Row[];
        const incoming = Array.isArray(body) ? body : [body];
        const inserted: Row[] = [];
        for (const input of incoming) {
          const row = defaultRow(table, input);
          const mergeDuplicates = String(request.headers.prefer ?? "").includes("resolution=merge-duplicates");
          const conflictKeys = table === "agent_channel_activity"
            ? ["agent_id", "channel_id"]
            : table === "user_presence"
              ? ["user_id"]
              : ["id"];
          const existing = mergeDuplicates
            ? rows.find((candidate) => conflictKeys.every((key) => candidate[key] === row[key]))
            : null;
          if (existing) Object.assign(existing, row, { id: existing.id });
          else rows.push(row);
          inserted.push(existing ?? row);
          if (table === "tasks") {
            const inbox = {
              id: randomUUID(),
              agent_id: row.agent_id,
              source_type: "task",
              source_id: row.id,
              project_id: row.project_id,
              task_id: row.id,
              status: "unread",
              read_at: null,
              completed_at: null,
              created_at: nowIso(),
              updated_at: nowIso(),
            };
            database.get("agent_inbox_items")?.push(inbox);
          }
        }
        const result = inserted.map((row) => selectRow(row, url.searchParams.get("select"), database));
        const wantsObject = String(request.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
        response.writeHead(201).end(JSON.stringify(wantsObject ? result[0] ?? null : result));
        return;
      }
      if (request.method === "PATCH") {
        const body = await readBody(request) as Row;
        const updated: Row[] = [];
        for (const row of rows) {
          const matches = [...url.searchParams].every(([key, value]) =>
            ["select", "order", "limit", "offset"].includes(key) || matchesFilter(row, key, value)
          );
          if (matches) {
            Object.assign(row, clone(body), { updated_at: nowIso() });
            updated.push(row);
          }
        }
        const result = updated.map((row) => selectRow(row, url.searchParams.get("select"), database));
        const wantsObject = String(request.headers.accept ?? "").includes("application/vnd.pgrst.object+json");
        response.writeHead(200).end(JSON.stringify(wantsObject ? result[0] ?? null : result));
        return;
      }
      response.writeHead(405).end(JSON.stringify({ message: "Method not allowed" }));
    } catch (error) {
      response.writeHead(400).end(JSON.stringify({
        message: error instanceof Error ? error.message : "Permintaan lokal tidak valid",
      }));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Port backend lokal tidak tersedia.");
  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      if (!server.listening) return;
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}

async function freePort() {
  const server = createNetServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Port aplikasi lokal tidak tersedia.");
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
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
  const timeout = setTimeout(() => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
      else child.kill("SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }, 5000);
  await exited;
  clearTimeout(timeout);
}

export interface StandupHarness {
  baseUrl: string;
  agents: LocalAgent[];
  projectId: string;
  ownerEmail: string;
  ownerPassword: string;
  sendAgentMessage: (agent: LocalAgent, content: string) => Promise<void>;
  readInbox: (agent: LocalAgent) => Promise<Record<string, unknown>>;
  nextLogs: () => string;
  close: () => Promise<void>;
}

export async function startStandupHarness(): Promise<StandupHarness> {
  const agents = makeAgents();
  const backend = await startBackend(agents);
  let child: NextProcess | null = null;
  let logs = "";
  try {
    const port = await freePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [
      path.join(ROOT, "node_modules/next/dist/bin/next"),
      "start",
      "--hostname", "127.0.0.1",
      "--port", String(port),
    ], {
      cwd: ROOT,
      detached: process.platform !== "win32",
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        NEXT_PUBLIC_SUPABASE_URL: backend.url,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const nextProcess = child;
    const appendLog = (chunk: Buffer) => {
      logs = `${logs}${chunk.toString()}`.slice(-20000);
    };
    nextProcess.stdout.on("data", appendLog);
    nextProcess.stderr.on("data", appendLog);

    let ready = false;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (nextProcess.exitCode !== null) throw new Error(`Server Next.js berhenti lebih awal.\n${logs}`);
      try {
        const response = await fetch(`${baseUrl}/login`, { signal: AbortSignal.timeout(2000) });
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {
        // Server produksi lokal mungkin belum selesai membuka port.
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error(`Server Next.js tidak siap dalam 30 detik.\n${logs}`);

    const agentRequest = async (agent: LocalAgent, pathname: string, init?: RequestInit) => {
      const response = await fetch(`${baseUrl}${pathname}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${agent.token}`,
          "Content-Type": "application/json",
          ...init?.headers,
        },
        signal: AbortSignal.timeout(15000),
      });
      const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
      if (!response.ok) throw new Error(`API agent ${agent.slug} gagal dengan HTTP ${response.status}: ${JSON.stringify(payload)}`);
      return payload;
    };

    return {
      baseUrl,
      agents,
      projectId: PROJECT_ID,
      ownerEmail: OWNER_EMAIL,
      ownerPassword: OWNER_PASSWORD,
      sendAgentMessage: async (agent, content) => {
        await agentRequest(agent, "/api/agent/messages", {
          method: "POST",
          body: JSON.stringify({ channel_slug: "umum", content }),
        });
      },
      readInbox: (agent) => agentRequest(agent, "/api/agent/inbox"),
      nextLogs: () => logs,
      close: async () => {
        await stopProcess(child);
        await backend.close();
      },
    };
  } catch (error) {
    await stopProcess(child);
    await backend.close();
    throw error;
  }
}

export async function loginOwnerApi(harness: StandupHarness): Promise<string> {
  const loginPage = await fetch(`${harness.baseUrl}/login`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!loginPage.ok) throw new Error(`Halaman login gagal dengan HTTP ${loginPage.status}.`);
  const html = await loginPage.text();
  const hiddenInputs = new Map<string, string>();
  for (const match of html.matchAll(/<input\b[^>]*>/g)) {
    const tag = match[0];
    if (!/type="hidden"/.test(tag)) continue;
    const name = /name="([^"]+)"/.exec(tag)?.[1];
    if (!name) continue;
    const value = /value="([^"]*)"/.exec(tag)?.[1] ?? "";
    hiddenInputs.set(name, value.replaceAll("&quot;", "\"").replaceAll("&amp;", "&"));
  }
  if (!hiddenInputs.has("$ACTION_REF_1")) throw new Error("Aksi formulir login tidak ditemukan.");
  const response = await fetch(`${harness.baseUrl}/login`, {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data; boundary=standupLoginBoundary" },
    body: `--standupLoginBoundary\r\nContent-Disposition: form-data; name="email"\r\n\r\n${harness.ownerEmail}\r\n--standupLoginBoundary\r\nContent-Disposition: form-data; name="password"\r\n\r\n${harness.ownerPassword}\r\n${[...hiddenInputs].map(([name, value]) => `--standupLoginBoundary\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join("")}--standupLoginBoundary--\r\n`,
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== 303 && response.status !== 307 && response.status !== 308) {
    throw new Error(`Login Owner gagal dengan HTTP ${response.status}.`);
  }
  const cookies = response.headers.getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .filter(Boolean);
  if (cookies.length === 0) throw new Error("Sesi Owner tidak diterbitkan setelah login.");
  return cookies.join("; ");
}

export async function loginOwnerAndOpenRoom(
  page: import("@playwright/test").Page,
  harness: StandupHarness,
) {
  await page.goto(`${harness.baseUrl}/login`);
  await page.getByLabel("Email", { exact: true }).fill(harness.ownerEmail);
  await page.getByLabel("Kata sandi", { exact: true }).fill(harness.ownerPassword);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL(/\/dashboard$/);
  await page.getByTestId("owner-dashboard").waitFor();
  await page.getByTestId("dashboard-standup-link").click();
  await page.waitForURL(/\/standup$/);
  await page.getByTestId("standup-room").waitFor();
}

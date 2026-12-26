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

interface QueryLogEntry {
  method: string;
  pathname: string;
  search: string;
}

const ROOT = path.resolve(process.cwd());
const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const SAM_USER_ID = "00000000-0000-4000-8000-000000000002";
const OWNER_EMAIL = "owner@museos.local";
const SAM_EMAIL = "sam@museos.local";
const TEST_PASSWORD = "Password123!";
const ANON_KEY = `museos_${createHash("sha256").update("notif-read-all-anon").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("notif-read-all-service").digest("hex")}`;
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
    if (hint.includes("recipient_agent_id")) return "recipient_agent_id";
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

function getTodayWitaYmd() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "12";
  const d = parts.find((p) => p.type === "day")?.value ?? "12";
  return `${y}-${m}-${d}`;
}

interface NotificationsHarness {
  baseUrl: string;
  projectId: string;
  samAgentId: string;
  queryLog: QueryLogEntry[];
  clearQueryLog: () => void;
  resetNotifications: (rows: Row[]) => void;
  getNotifications: () => Row[];
  close: () => Promise<void>;
}

function buildSeedNotifications(params: {
  projectId: string;
  samAgentId: string;
  ownerCompletedCount: number;
  ownerUrgentCount: number;
  samUrgentCount: number;
}): Row[] {
  const baseMs = Date.now();
  const rows: Row[] = [];

  for (let i = 0; i < params.ownerCompletedCount; i += 1) {
    const ts = new Date(baseMs - i * 60_000).toISOString();
    rows.push({
      id: randomUUID(),
      recipient_user_id: OWNER_ID,
      recipient_agent_id: params.samAgentId,
      task_id: randomUUID(),
      project_id: params.projectId,
      kind: "task_completed",
      title: `Tugas Selesai #${i + 1}`,
      body: `Sam menyelesaikan tugas #${i + 1} di proyek Proyek Operasi.`,
      is_read: false,
      read_at: null,
      created_at: ts,
    });
  }

  for (let i = 0; i < params.ownerUrgentCount; i += 1) {
    const ts = new Date(baseMs - (params.ownerCompletedCount + i) * 60_000).toISOString();
    rows.push({
      id: randomUUID(),
      recipient_user_id: OWNER_ID,
      recipient_agent_id: params.samAgentId,
      task_id: randomUUID(),
      project_id: params.projectId,
      kind: "marked_urgent",
      title: `Tugas Ditandai Urgen #${i + 1}`,
      body: `Tugas urgen #${i + 1} perlu segera ditindaklanjuti.`,
      is_read: false,
      read_at: null,
      created_at: ts,
    });
  }

  for (let i = 0; i < params.samUrgentCount; i += 1) {
    const ts = new Date(baseMs - i * 60_000).toISOString();
    rows.push({
      id: randomUUID(),
      recipient_user_id: SAM_USER_ID,
      recipient_agent_id: params.samAgentId,
      task_id: randomUUID(),
      project_id: params.projectId,
      kind: "urgent_assigned",
      title: `Tugas Urgen Sam #${i + 1}`,
      body: `Anda mendapat penugasan urgen #${i + 1} di proyek Proyek Operasi.`,
      is_read: false,
      read_at: null,
      created_at: ts,
    });
  }

  return rows;
}

async function startHarness(): Promise<NotificationsHarness> {
  const createdAt = nowIso();
  const todayWita = getTodayWitaYmd();
  const samAgentId = randomUUID();
  const projectId = randomUUID();
  const generalChannelId = randomUUID();
  const samChannelId = randomUUID();
  const projectChannelId = randomUUID();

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
      is_archived: false,
      created_by: OWNER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: samChannelId,
      slug: "engineering-sam",
      name: "engineering-sam",
      description: "Kanal divisi Sam",
      kind: "division",
      agent_id: samAgentId,
      project_id: null,
      is_archived: false,
      created_by: OWNER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
    {
      id: projectChannelId,
      slug: "proyek-operasi",
      name: "Proyek Operasi",
      description: "Kanal proyek operasi",
      kind: "project",
      agent_id: null,
      project_id: projectId,
      is_archived: false,
      created_by: OWNER_ID,
      created_at: createdAt,
      updated_at: createdAt,
    },
  ];

  const db = new Map<string, Row[]>([
    ["agents", agents],
    ["users", users],
    ["channels", channels],
    [
      "channel_members",
      [
        {
          channel_id: generalChannelId,
          user_id: OWNER_ID,
          role: "owner",
          created_at: createdAt,
        },
        {
          channel_id: generalChannelId,
          user_id: SAM_USER_ID,
          role: "member",
          created_at: createdAt,
        },
        {
          channel_id: projectChannelId,
          user_id: SAM_USER_ID,
          role: "member",
          created_at: createdAt,
        },
      ],
    ],
    ["messages", []],
    [
      "projects",
      [
        {
          id: projectId,
          name: "Proyek Operasi",
          description: "Proyek pengujian notifikasi",
          status: "active",
          channel_id: projectChannelId,
          created_by: OWNER_ID,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
    [
      "project_members",
      [
        {
          project_id: projectId,
          agent_id: samAgentId,
          created_at: createdAt,
        },
      ],
    ],
    [
      "user_presence",
      [
        {
          user_id: OWNER_ID,
          last_seen: createdAt,
          updated_at: createdAt,
        },
        {
          user_id: SAM_USER_ID,
          last_seen: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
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
    ["agent_channel_activity", []],
    [
      "daily_reports",
      [
        {
          id: randomUUID(),
          agent_id: samAgentId,
          user_id: SAM_USER_ID,
          report_date: todayWita,
          completed_today: "Selesai",
          in_progress: "Pantau",
          plan_tomorrow: "Lanjut",
          blockers_text: "Menunggu akses staging",
          summary: "Laporan harian uji",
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
          agent_id: samAgentId,
          project_id: projectId,
          task_id: null,
          requested_by: SAM_USER_ID,
          decided_by: null,
          title: "Persetujuan Uji Lonceng",
          category: "product_release",
          description: "Satu persetujuan menunggu untuk verifikasi attention.ts.",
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
    [
      "urgent_notifications",
      buildSeedNotifications({
        projectId,
        samAgentId,
        ownerCompletedCount: 50,
        ownerUrgentCount: 2,
        samUrgentCount: 5,
      }),
    ],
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
        const rows: Array<{ channel_id: string; agent_id: string }> = [];
        for (const cm of db.get("channel_members") ?? []) {
          const chId = String(cm.channel_id);
          if (!requested.has(chId)) continue;
          const u = userById.get(String(cm.user_id));
          if (!u || u.role !== "operator" || !u.is_active || !u.agent_id) continue;
          rows.push({ channel_id: chId, agent_id: String(u.agent_id) });
        }
        res.writeHead(200).end(JSON.stringify(rows));
        return;
      }

      if (url.pathname === "/rest/v1/rpc/list_dm_targets" && req.method === "POST") {
        res.writeHead(200).end(JSON.stringify([]));
        return;
      }

      if (!url.pathname.startsWith("/rest/v1/")) {
        res.writeHead(404).end(JSON.stringify({ message: "Not found" }));
        return;
      }

      const table = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
      if (!db.has(table)) db.set(table, []);

      const sessionUser = resolveSessionUser(req);
      const apiKey = req.headers.apikey ?? "";
      const isService = apiKey === SERVICE_KEY;
      const me = !isService ? users.find((u) => u.id === sessionUser?.id) : null;

      if (req.method === "GET" || req.method === "HEAD") {
        let scopedDb = db;
        if (!isService) {
          scopedDb = new Map(db);
          if (table === "urgent_notifications") {
            scopedDb.set(
              "urgent_notifications",
              (db.get("urgent_notifications") ?? []).filter(
                (n) => me && n.recipient_user_id === me.id
              )
            );
          }
          if (me && me.role === "operator" && table === "approvals") {
            scopedDb.set("approvals", []);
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
          // Simulasi RLS ketat pada urgent_notifications: hanya milik pengguna aktif
          if (table === "urgent_notifications" && !isService) {
            if (!me || row.recipient_user_id !== me.id) continue;
          }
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
        if (String(req.headers.prefer ?? "").includes("count=exact")) {
          res.setHeader(
            "Content-Range",
            `0-${Math.max(0, updated.length - 1)}/${updated.length}`
          );
        }
        const selectParam = url.searchParams.get("select");
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        const projected = updated.map((r) => projectRow(db, table, r, selectParam));
        res.writeHead(200).end(
          JSON.stringify(wantsObject ? (projected[0] ?? null) : projected)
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
      // belum siap
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  return {
    baseUrl,
    projectId,
    samAgentId,
    queryLog,
    clearQueryLog: () => {
      queryLog.length = 0;
    },
    resetNotifications: (rows: Row[]) => {
      db.set("urgent_notifications", clone(rows));
    },
    getNotifications: () => clone(db.get("urgent_notifications") ?? []),
    close: async () => {
      nextProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 400));
      if (!nextProc.killed) nextProc.kill("SIGKILL");
      await new Promise<void>((resolve) => backendServer.close(() => resolve()));
    },
  };
}

let harness: NotificationsHarness | undefined;
let browser: Browser | undefined;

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

async function loginViaUi(page: Page, baseUrl: string, email: string) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 20_000,
  });
}

test("Mobile Owner: tombol Tandai Semua Terbaca di Tugas Selesai dan header menurunkan lonceng dan perhatian dalam satu batch", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");

  // Seed: 50 task_completed + 2 marked_urgent untuk Owner, 5 urgent_assigned untuk Sam
  // Plus: 1 pending approval + 1 report blocker (agent Sam online -> offlineAgents = 0)
  // Maka badge lonceng awal = 1 (approval) + 1 (blocker) + 52 (unread) = 54
  harness.resetNotifications(
    buildSeedNotifications({
      projectId: harness.projectId,
      samAgentId: harness.samAgentId,
      ownerCompletedCount: 50,
      ownerUrgentCount: 2,
      samUrgentCount: 5,
    })
  );

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();

  try {
    await loginViaUi(page, harness.baseUrl, OWNER_EMAIL);
    await page.goto(`${harness.baseUrl}/notifications`, {
      waitUntil: "networkidle",
    });

    // Pastikan tidak ada em dash atau en dash di halaman Aktivitas/Notifikasi
    const pageText = (await page.locator("main").textContent()) ?? "";
    expect(FORBIDDEN_DASH_RE.test(pageText)).toBe(false);

    // Header & tombol mobile terlihat jelas dengan hitungan akurat (52 total, 50 tugas selesai)
    await expect(page.getByTestId("notifications-unread-summary")).toHaveText(
      "52 Belum Dibaca"
    );
    const headerBtn = page.getByTestId("mark-all-notifications-read");
    await expect(headerBtn).toBeVisible();
    await expect(headerBtn).toHaveText("Tandai Semua Terbaca (52)");

    // Pastikan tombol muat nyaman di layar mobile tanpa overflow horizontal
    const headerBox = await headerBtn.boundingBox();
    assert.ok(headerBox && headerBox.height >= 36 && headerBox.x + headerBox.width <= 390);

    // Pastikan 6 tab Pusat Tugas tampil lengkap
    for (const tabId of ["all", "unread", "todo", "running", "review", "done"]) {
      await expect(page.getByTestId(`activity-task-tab-${tabId}`)).toBeVisible();
    }

    // Pindah ke tab Selesai untuk menguji Tandai Selesai Terbaca
    await page.getByTestId("activity-task-tab-done").click();
    const completionsBtn = page.getByTestId("mark-all-completions-read");
    await expect(completionsBtn).toBeVisible();
    await expect(completionsBtn).toHaveText("Tandai Selesai Terbaca (50)");

    const completionsBox = await completionsBtn.boundingBox();
    assert.ok(
      completionsBox &&
        completionsBox.height >= 36 &&
        completionsBox.x + completionsBox.width <= 390
    );

    // Badge lonceng awal sesuai attention.ts: 1 approval + 1 blocker + 52 unread = 54
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("54");

    // 1. Klik Tandai Semua Terbaca di bagian Tugas Selesai (50 item -> 1 batch PATCH saja)
    harness.clearQueryLog();
    await completionsBtn.click();

    await expect(completionsBtn).toHaveCount(0);
    await expect(page.getByTestId("notifications-unread-summary")).toHaveText(
      "2 Belum Dibaca"
    );
    await expect(headerBtn).toHaveText("Tandai Semua Terbaca (2)");
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("4");
    await expect(page.getByTestId("notifications-status-message")).toHaveText(
      "50 pemberitahuan tugas selesai ditandai terbaca."
    );

    const completionsPatchCalls = harness.queryLog.filter(
      (q) =>
        q.method === "PATCH" && q.pathname === "/rest/v1/urgent_notifications"
    );
    expect(completionsPatchCalls.length).toBe(1);

    // Semua kartu Tugas Selesai yang tampil langsung berubah menjadi terbaca tanpa refresh
    const unreadCompletionCards = page.locator(
      '[data-testid^="notification-completion-"][data-read="false"]'
    );
    await expect(unreadCompletionCards).toHaveCount(0);

    // Notifikasi milik Sam tidak ikut tersentuh
    const afterCompletionsRows = harness.getNotifications();
    const samUnreadAfter1 = afterCompletionsRows.filter(
      (r) => r.recipient_user_id === SAM_USER_ID && r.is_read === false
    );
    expect(samUnreadAfter1.length).toBe(5);

    // 2. Klik Tandai Semua Terbaca di header untuk menandai sisa 2 notifikasi urgen
    harness.clearQueryLog();
    await headerBtn.click();

    await expect(headerBtn).toHaveCount(0);
    await expect(page.getByTestId("notifications-unread-summary")).toHaveText(
      "0 Belum Dibaca"
    );
    // Badge lonceng turun ke 2 (1 approval + 1 blocker, 0 unread)
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("2");
    await expect(page.getByTestId("notifications-status-message")).toHaveText(
      "2 pemberitahuan ditandai terbaca."
    );

    const headerPatchCalls = harness.queryLog.filter(
      (q) =>
        q.method === "PATCH" && q.pathname === "/rest/v1/urgent_notifications"
    );
    expect(headerPatchCalls.length).toBe(1);

    // Reload halaman: tombol tidak tampil lagi karena semua sudah terbaca
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("notifications-unread-summary")).toHaveText(
      "0 Belum Dibaca"
    );
    await expect(page.getByTestId("mark-all-notifications-read")).toHaveCount(0);
    await expect(page.getByTestId("mark-all-completions-read")).toHaveCount(0);

    // Cek Dashboard Owner: angka Butuh Perhatian tidak lagi memuat notifikasi belum dibaca
    await page.goto(`${harness.baseUrl}/dashboard`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("attention-chip-unread")).toHaveCount(0);
    await expect(page.getByTestId("needs-attention-total")).toHaveText("1");
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("2");
  } finally {
    await context.close();
  }
});

test("Desktop Owner: satu klik Tandai Semua Terbaca di header menandai semua 52 pemberitahuan sekaligus", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");

  harness.resetNotifications(
    buildSeedNotifications({
      projectId: harness.projectId,
      samAgentId: harness.samAgentId,
      ownerCompletedCount: 50,
      ownerUrgentCount: 2,
      samUrgentCount: 5,
    })
  );

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  try {
    await loginViaUi(page, harness.baseUrl, OWNER_EMAIL);
    await page.goto(`${harness.baseUrl}/notifications`, {
      waitUntil: "networkidle",
    });

    // Pastikan sidebar Aktivitas hanya berisi dua menu: Persetujuan dan Tugas
    await expect(page.getByTestId("activity-sidebar-tab-persetujuan")).toBeVisible();
    await expect(page.getByTestId("activity-sidebar-tab-tugas")).toBeVisible();
    await expect(page.getByTestId("activity-sidebar-tab-belum-dibaca")).toHaveCount(0);

    const headerBtn = page.getByTestId("mark-all-notifications-read");
    await expect(headerBtn).toBeVisible();
    await expect(headerBtn).toHaveText("Tandai Semua Terbaca (52)");
    await page.getByTestId("activity-task-tab-done").click();
    const completionsBtn = page.getByTestId("mark-all-completions-read");
    await expect(completionsBtn).toBeVisible();
    await expect(completionsBtn).toHaveText("Tandai Selesai Terbaca (50)");
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("54");

    harness.clearQueryLog();
    await headerBtn.click();

    // Sekali klik langsung menandai semua (50 tugas selesai + 2 urgen) dalam 1 PATCH DB
    await expect(headerBtn).toHaveCount(0);
    await expect(completionsBtn).toHaveCount(0);
    await expect(page.getByTestId("notifications-unread-summary")).toHaveText(
      "0 Belum Dibaca"
    );
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("2");
    await expect(page.getByTestId("notifications-status-message")).toHaveText(
      "52 pemberitahuan ditandai terbaca."
    );

    const patchCalls = harness.queryLog.filter(
      (q) =>
        q.method === "PATCH" && q.pathname === "/rest/v1/urgent_notifications"
    );
    expect(patchCalls.length).toBe(1);

    // Pastikan semua 52 baris Owner di DB benar-benar is_read = true, sementara 5 milik Sam tetap false
    const allRows = harness.getNotifications();
    const ownerUnread = allRows.filter(
      (r) => r.recipient_user_id === OWNER_ID && r.is_read === false
    );
    const samUnread = allRows.filter(
      (r) => r.recipient_user_id === SAM_USER_ID && r.is_read === false
    );
    expect(ownerUnread.length).toBe(0);
    expect(samUnread.length).toBe(5);
  } finally {
    await context.close();
  }
});

test("Keamanan API dan Operator: hanya menandai notifikasi milik sendiri dan menolak request tidak sah", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");

  // 1. Tanpa sesi -> 401
  const unauthRes = await fetch(`${harness.baseUrl}/api/notifications/read-all`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "all" }),
  });
  expect(unauthRes.status).toBe(401);

  // Seed ulang: Owner punya 4 belum dibaca, Operator Sam punya 5 belum dibaca
  harness.resetNotifications(
    buildSeedNotifications({
      projectId: harness.projectId,
      samAgentId: harness.samAgentId,
      ownerCompletedCount: 4,
      ownerUrgentCount: 0,
      samUrgentCount: 5,
    })
  );

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();

  try {
    await loginViaUi(page, harness.baseUrl, SAM_EMAIL);
    const cookies = await context.cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");

    // 2. Scope tidak valid -> 400
    const badScopeRes = await fetch(`${harness.baseUrl}/api/notifications/read-all`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader,
      },
      body: JSON.stringify({ scope: "semua_pengguna" }),
    });
    expect(badScopeRes.status).toBe(400);

    // 3. Operator buka /notifications: tombol header tampil (5), tombol Tugas Selesai tidak tampil (0)
    await page.goto(`${harness.baseUrl}/notifications`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("notifications-unread-summary")).toHaveText(
      "5 Belum Dibaca"
    );
    await expect(page.getByTestId("header-notifications-badge")).toHaveText("5");
    const headerBtn = page.getByTestId("mark-all-notifications-read");
    await expect(headerBtn).toHaveText("Tandai Semua Terbaca (5)");
    await expect(page.getByTestId("mark-all-completions-read")).toHaveCount(0);

    // Klik Tandai Semua Terbaca sebagai Operator Sam
    await headerBtn.click();

    await expect(headerBtn).toHaveCount(0);
    await expect(page.getByTestId("notifications-unread-summary")).toHaveText(
      "0 Belum Dibaca"
    );
    await expect(page.getByTestId("header-notifications-badge")).toHaveCount(0);

    // Pastikan notifikasi milik Owner tetap belum dibaca (4)
    const rows = harness.getNotifications();
    const ownerUnread = rows.filter(
      (r) => r.recipient_user_id === OWNER_ID && r.is_read === false
    );
    const samUnread = rows.filter(
      (r) => r.recipient_user_id === SAM_USER_ID && r.is_read === false
    );
    expect(ownerUnread.length).toBe(4);
    expect(samUnread.length).toBe(0);
  } finally {
    await context.close();
  }
});

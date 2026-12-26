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
const ELSA_EMAIL = "elsa@museos.local";
const SAM_EMAIL = "sam@museos.local";
const TEST_PASSWORD = "Password123!";
const ANON_KEY = `museos_${createHash("sha256").update("channels-e2e-anon").digest("hex")}`;
const SERVICE_KEY = `museos_${createHash("sha256").update("channels-e2e-service").digest("hex")}`;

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
  if (
    [
      "sender_user",
      "actor_user",
      "requester",
      "decider",
      "author",
      "created_by_user",
      "updated_by_user",
    ].includes(alias)
  ) {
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
              : alias === "created_by_user"
                ? row["created_by"]
                : alias === "updated_by_user"
                  ? row["updated_by"]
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
    if (["select", "order", "limit", "offset", "head", "count", "on_conflict"].includes(key)) {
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

interface ChannelsHarness {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startHarness(): Promise<ChannelsHarness> {
  const createdAt = nowIso();

  const agents: Row[] = [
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

  const users: Row[] = [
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
      email: `${String(ag.slug)}@museos.local`,
      full_name: `Operator ${String(ag.name)}`,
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

  const channels: Row[] = [
    {
      id: umumId,
      slug: "umum",
      name: "umum",
      description: "Ruang bersama tim dan agent.",
      kind: "general",
      agent_id: null,
      project_id: null,
      owner_only_write: false,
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
      owner_only_write: false,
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
      owner_only_write: false,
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
      owner_only_write: false,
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
      owner_only_write: false,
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
      owner_only_write: false,
      is_archived: false,
      created_by: OWNER_ID,
    },
    {
      id: projChId,
      slug: "proyek-beta",
      name: "Proyek Beta",
      description: "Kanal proyek uji.",
      kind: "project",
      agent_id: null,
      project_id: projectId,
      owner_only_write: false,
      is_archived: false,
      created_by: OWNER_ID,
    },
  ];

  const operatorUsers = users.filter((u) => u.role === "operator");
  const channelMembers: Row[] = [
    ...operatorUsers.map((u) => ({
      id: randomUUID(),
      channel_id: umumId,
      user_id: u.id,
      member_role: "member",
      role_label: null,
    })),
    ...operatorUsers.map((u) => ({
      id: randomUUID(),
      channel_id: pengumumanId,
      user_id: u.id,
      member_role: "member",
      role_label: null,
    })),
    { id: randomUUID(), channel_id: divElsaId, user_id: operatorUsers[0].id, member_role: "member", role_label: null },
    { id: randomUUID(), channel_id: divSamId, user_id: operatorUsers[1].id, member_role: "member", role_label: null },
    { id: randomUUID(), channel_id: divDevaId, user_id: operatorUsers[2].id, member_role: "member", role_label: null },
    { id: randomUUID(), channel_id: divLuluId, user_id: operatorUsers[3].id, member_role: "member", role_label: null },
    ...operatorUsers.map((u) => ({
      id: randomUUID(),
      channel_id: projChId,
      user_id: u.id,
      member_role: "member",
      role_label: null,
    })),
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
          description: "Proyek uji.",
          status: "active",
          lead_agent_id: agents[1].id,
          created_by: OWNER_ID,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
    ["messages", []],
    ["message_attachments", []],
    ["agent_api_tokens", []],
    [
      "user_presence",
      operatorUsers.map((u) => ({
        user_id: u.id,
        agent_id: u.agent_id,
        last_seen: createdAt,
      })),
    ],
    ["agent_channel_activity", []],
    ["daily_reports", []],
    ["approvals", []],
    ["approval_audit_logs", []],
    ["agent_inbox_items", []],
    ["tasks", []],
    ["task_handoffs", []],
    ["project_activities", []],
    ["urgent_notifications", []],
    ["app_error_logs", []],
    [
      "shared_context_entries",
      [
        {
          id: randomUUID(),
          title: "Panduan Gaya Komunikasi Muse",
          category: "sop",
          content: "Gunakan bahasa Indonesia yang jelas dan ringkas.",
          created_by: OWNER_ID,
          updated_by: OWNER_ID,
          created_at: createdAt,
          updated_at: createdAt,
        },
      ],
    ],
  ]);

  const sessions = new Map<string, Row>();

  function resolveSessionUser(req: IncomingMessage): Row | null {
    const authHeader = req.headers.authorization ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    return sessions.get(token) ?? null;
  }

  const backendServer: Server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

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
          const pair = `${chId}:${String(u.agent_id)}`;
          if (seen.has(pair)) continue;
          seen.add(pair);
          rows.push({ channel_id: chId, agent_id: String(u.agent_id) });
        }
        res.writeHead(200).end(JSON.stringify(rows));
        return;
      }

      if (url.pathname === "/rest/v1/rpc/list_dm_targets" && req.method === "POST") {
        const sessionUser = resolveSessionUser(req);
        const me = users.find((u) => u.id === sessionUser?.id);
        const meKey =
          me?.role === "operator"
            ? String(agents.find((a) => a.id === me.agent_id)?.slug ?? "elsa")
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
          if (String(ag.slug) === meKey) continue;
          list.push({
            target_key: ag.slug,
            display_name: ag.name,
            subtitle: ag.division,
            brand_color: ag.brand_color,
            is_owner: false,
            is_orchestrator: ag.is_orchestrator,
            dm_slug: canonical(meKey, String(ag.slug)),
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
        const sessionUser = resolveSessionUser(req);
        const apiKey = req.headers.apikey ?? "";
        const isService = apiKey === SERVICE_KEY;
        const me = !isService ? users.find((u) => u.id === sessionUser?.id) : null;

        let scopedDb = db;
        if (me && me.role === "operator") {
          scopedDb = new Map(db);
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
                  (c.kind === "general" &&
                    (c.slug === "umum" ||
                      c.slug === "pengumuman" ||
                      myMemberChannelIds.has(String(c.id)))) ||
                  (c.kind === "division" &&
                    (c.agent_id === me.agent_id ||
                      myMemberChannelIds.has(String(c.id)))) ||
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
        const prefer = String(req.headers.prefer ?? "");
        const isUpsert = prefer.includes("resolution=merge-duplicates");
        const onConflictCols = (url.searchParams.get("on_conflict") ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

        const inserted: Row[] = [];
        for (const item of list) {
          const nextItem: Row = {
            id: randomUUID(),
            created_at: nowIso(),
            updated_at: nowIso(),
            ...clone(item),
          };
          if (isUpsert && onConflictCols.length > 0) {
            const existing = rows.find((r) =>
              onConflictCols.every((col) => r[col] === nextItem[col])
            );
            if (existing) {
              Object.assign(existing, clone(item), { updated_at: nowIso() });
              inserted.push(existing);
              continue;
            }
          }
          rows.push(nextItem);
          inserted.push(nextItem);
        }
        db.set(table, rows);

        const select = url.searchParams.get("select");
        const mapped = inserted.map((r) => selectRow(r, select, db));
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        res.writeHead(201).end(JSON.stringify(wantsObject ? mapped[0] : mapped));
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
        const select = url.searchParams.get("select");
        const mapped = updated.map((r) => selectRow(r, select, db));
        const wantsObject = String(req.headers.accept ?? "").includes(
          "application/vnd.pgrst.object+json"
        );
        res.writeHead(200).end(JSON.stringify(wantsObject ? (mapped[0] ?? null) : mapped));
        return;
      }

      if (req.method === "DELETE") {
        const rows = db.get(table) ?? [];
        const kept: Row[] = [];
        const removed: Row[] = [];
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
            removed.push(row);
          } else {
            kept.push(row);
          }
        }
        db.set(table, kept);
        res.writeHead(200).end(JSON.stringify(removed));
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
      // menunggu server siap
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  return {
    baseUrl,
    close: async () => {
      nextProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 400));
      if (!nextProc.killed) nextProc.kill("SIGKILL");
      await new Promise<void>((resolve) => backendServer.close(() => resolve()));
    },
  };
}

async function loginViaUi(page: Page, baseUrl: string, email: string) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 20_000,
  });
}

let harness: ChannelsHarness | undefined;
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

test("Empat catatan Owner: divisi multi-agent, kanal umum baru, tambah anggota & rename inline, Konteks Bersama, serta izin non-owner ditolak", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");
  const forbiddenDashRe = /[\u2013\u2014]/;

  // =========================================================================
  // BAGIAN A: PENGUJIAN OWNER (ITEM 1, 2, 3, 4)
  // =========================================================================
  const ownerCtx = await browser.newContext();
  const ownerPage = await ownerCtx.newPage();

  try {
    await loginViaUi(ownerPage, harness.baseUrl, OWNER_EMAIL);
    await expect(ownerPage.getByTestId("owner-dashboard")).toBeVisible();

    // -----------------------------------------------------------------------
    // ITEM 4: Konteks Bersama berada di bawah bagian Umum (bukan di Lainnya)
    // -----------------------------------------------------------------------
    const generalList = ownerPage.getByTestId("sidebar-channels-general");
    await expect(generalList.getByTestId("channel-link-umum")).toBeVisible();
    await expect(generalList.getByTestId("channel-link-pengumuman")).toBeVisible();
    const contextLink = generalList.getByTestId("sidebar-context-link");
    await expect(contextLink).toBeVisible();
    await expect(contextLink).toContainText("#konteks-bersama");

    await ownerPage.getByTestId("nav-rail-more-button").click();
    const moreMenu = ownerPage.getByTestId("nav-rail-more-menu");
    await expect(moreMenu).toBeVisible();
    await expect(moreMenu.getByTestId("sidebar-context-link")).toHaveCount(0);
    await expect(moreMenu.getByText(/Konteks/i)).toHaveCount(0);
    await ownerPage.keyboard.press("Escape");

    await contextLink.click();
    await ownerPage.waitForURL((u) => u.pathname === "/context", {
      timeout: 20_000,
    });
    await expect(ownerPage.getByTestId("shared-context")).toBeVisible();
    await expect(
      ownerPage.getByTestId("sidebar-channels-general").getByTestId("sidebar-context-link")
    ).toHaveAttribute("data-active", "true");

    // -----------------------------------------------------------------------
    // ITEM 1: Buat Divisi multi-agent (Divisi Konten: Deva + Elsa + peran)
    // -----------------------------------------------------------------------
    await ownerPage.getByTestId("sidebar-division-create-btn").click();
    const divDialog = ownerPage.getByTestId("division-dialog");
    await expect(divDialog).toBeVisible();
    expect(forbiddenDashRe.test((await divDialog.textContent()) ?? "")).toBe(false);

    await ownerPage.getByTestId("division-name-input").fill("Divisi Konten");
    await ownerPage
      .getByTestId("division-description-input")
      .fill("Kolaborasi konten mingguan agency.");
    await ownerPage.getByTestId("division-agent-picker-toggle").click();
    await ownerPage.getByTestId("division-agent-picker-deva").click();
    await ownerPage.getByTestId("division-agent-picker-elsa").click();
    await ownerPage.getByTestId("division-agent-picker-done").click();
    await ownerPage.getByTestId("division-agent-role-deva").fill("Lead Konten");
    await ownerPage.getByTestId("division-agent-role-elsa").fill("Reviewer");

    await ownerPage.getByTestId("division-dialog-submit-btn").click();
    await ownerPage.waitForURL((u) => u.pathname === "/channels/divisi-konten", {
      timeout: 20_000,
    });

    const divLink = ownerPage.getByTestId("channel-link-divisi-konten");
    await expect(divLink).toBeVisible();
    await expect(divLink).toContainText("#divisi-konten");

    // Cek anggota & peran di dropdown info kanal
    await ownerPage.getByTestId("header-channel-info-button").click();
    const divDropdown = ownerPage.getByTestId("header-channel-info");
    await expect(divDropdown).toBeVisible();
    await expect(divDropdown.getByTestId("channel-info-members-count")).toHaveText("2");
    await expect(divDropdown.getByTestId("channel-info-member-deva")).toBeVisible();
    await expect(divDropdown.getByTestId("channel-info-member-role-deva")).toHaveText(
      "Lead Konten"
    );
    await expect(divDropdown.getByTestId("channel-info-member-elsa")).toBeVisible();
    await expect(divDropdown.getByTestId("channel-info-member-role-elsa")).toHaveText(
      "Reviewer"
    );
    await ownerPage.keyboard.press("Escape");

    // -----------------------------------------------------------------------
    // ITEM 2: Buat Kanal Umum baru (rules, deskripsi, pilih anggota, hanya Owner menulis)
    // -----------------------------------------------------------------------
    await ownerPage.getByTestId("sidebar-general-create-btn").click();
    const generalDialog = ownerPage.getByTestId("create-general-channel-dialog");
    await expect(generalDialog).toBeVisible();
    expect(forbiddenDashRe.test((await generalDialog.textContent()) ?? "")).toBe(false);

    await ownerPage.getByTestId("general-channel-name-input").fill("rules");
    await ownerPage
      .getByTestId("general-channel-description-input")
      .fill("Aturan dasar kerja tim Muse Agency.");
    // Hapus Sam dan Lulu dari anggota agar hanya Elsa dan Deva yang terpilih
    await ownerPage.getByTestId("general-channel-agent-chip-toggle").click();
    await ownerPage.getByTestId("general-channel-agent-chip-sam").click();
    await ownerPage.getByTestId("general-channel-agent-chip-lulu").click();
    await ownerPage.getByTestId("general-channel-owner-only-checkbox").check();

    await ownerPage.getByTestId("general-channel-submit-btn").click();
    await ownerPage.waitForURL((u) => u.pathname === "/channels/rules", {
      timeout: 20_000,
    });

    const rulesLink = ownerPage.getByTestId("channel-link-rules");
    await expect(rulesLink).toBeVisible();
    await expect(rulesLink).toContainText("rules");

    // Owner bisa melihat badge Hanya Owner menulis & mengirim pesan di #rules
    await ownerPage.getByTestId("header-channel-info-button").click();
    const rulesDropdown = ownerPage.getByTestId("header-channel-info");
    await expect(rulesDropdown.getByTestId("channel-info-owner-only-badge")).toBeVisible();
    await expect(rulesDropdown.getByTestId("channel-info-members-count")).toHaveText("2");
    await ownerPage.keyboard.press("Escape");

    await ownerPage.getByTestId("chat-input").fill("Aturan nomor 1: lapor harian tepat waktu.");
    await ownerPage.getByTestId("chat-send-btn").click();
    await expect(
      ownerPage
        .getByTestId("chat-message-content")
        .filter({ hasText: "Aturan nomor 1: lapor harian tepat waktu." })
    ).toBeVisible();

    // -----------------------------------------------------------------------
    // ITEM 3A: Ikon tambah anggota di baris kanal divisi (hanya muncul saat hover)
    // -----------------------------------------------------------------------
    const divRow = ownerPage.getByTestId("division-row-divisi-konten");
    const addMemberBtn = ownerPage.getByTestId("division-add-member-btn-divisi-konten");
    await expect(divRow).toBeVisible();
    await ownerPage.mouse.move(10, 10);
    await expect
      .poll(async () =>
        addMemberBtn.evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe("0");
    await divRow.hover();
    await expect
      .poll(async () =>
        addMemberBtn.evaluate((el) => getComputedStyle(el).opacity)
      )
      .toBe("1");
    await addMemberBtn.click();

    const membersModal = ownerPage.getByTestId("division-members-modal");
    await expect(membersModal).toBeVisible();
    expect(forbiddenDashRe.test((await membersModal.textContent()) ?? "")).toBe(false);

    await ownerPage.getByTestId("division-members-checkbox-sam").check();
    await ownerPage.getByTestId("division-members-role-sam").fill("Editor Video");
    await ownerPage.getByTestId("division-members-done-btn").click();
    await expect(membersModal).toHaveCount(0);

    // Buka #Divisi Konten dan pastikan Sam sudah menjadi anggota dengan perannya
    await ownerPage.getByTestId("channel-link-divisi-konten").click();
    await ownerPage.waitForURL((u) => u.pathname === "/channels/divisi-konten", {
      timeout: 20_000,
    });
    await ownerPage.getByTestId("header-channel-info-button").click();
    const updatedDivDropdown = ownerPage.getByTestId("header-channel-info");
    await expect(updatedDivDropdown.getByTestId("channel-info-members-count")).toHaveText("3");
    await expect(updatedDivDropdown.getByTestId("channel-info-member-sam")).toBeVisible();
    await expect(updatedDivDropdown.getByTestId("channel-info-member-role-sam")).toHaveText(
      "Editor Video"
    );
    await ownerPage.keyboard.press("Escape");

    // -----------------------------------------------------------------------
    // ITEM 3B: Ganti judul kanal inline (double-click & klik kanan) untuk
    // umum, divisi, proyek - slug tidak berubah!
    // -----------------------------------------------------------------------
    // 1. Kanal Umum (#rules) via double-click
    await ownerPage.getByTestId("channel-link-rules").dblclick();
    const rulesRenameInput = ownerPage.getByTestId("channel-rename-input-rules");
    await expect(rulesRenameInput).toBeVisible();
    await rulesRenameInput.fill("Aturan Tim");
    await rulesRenameInput.press("Enter");
    await expect(ownerPage.getByTestId("channel-link-rules")).toContainText("#aturan-tim");

    // 2. Kanal Divisi (#divisi-konten) via klik kanan
    await ownerPage.getByTestId("channel-link-divisi-konten").click({ button: "right" });
    const divRenameInput = ownerPage.getByTestId("channel-rename-input-divisi-konten");
    await expect(divRenameInput).toBeVisible();
    await divRenameInput.fill("Tim Konten Kreatif");
    await divRenameInput.press("Enter");
    await expect(ownerPage.getByTestId("channel-link-divisi-konten")).toContainText(
      "#tim-konten-kreatif"
    );
    await expect(ownerPage.getByTestId("header-channel-title")).toHaveText(
      "#Tim Konten Kreatif"
    );
    expect(new URL(ownerPage.url()).pathname).toBe("/channels/divisi-konten");

    // 3. Kanal Proyek (#proyek-beta) via double-click
    await ownerPage.getByTestId("channel-link-proyek-beta").dblclick();
    const projRenameInput = ownerPage.getByTestId("channel-rename-input-proyek-beta");
    await expect(projRenameInput).toBeVisible();
    await projRenameInput.fill("Proyek Beta V2");
    await projRenameInput.press("Enter");
    await expect(ownerPage.getByTestId("channel-link-proyek-beta")).toContainText(
      "#proyek-beta-v2"
    );
  } finally {
    await ownerCtx.close();
  }

  // =========================================================================
  // BAGIAN B: PENGUJIAN NON-OWNER (OPERATOR ELSA & SAM) - IZIN DITOLAK
  // =========================================================================
  const elsaCtx = await browser.newContext();
  const elsaPage = await elsaCtx.newPage();

  try {
    await loginViaUi(elsaPage, harness.baseUrl, ELSA_EMAIL);
    await elsaPage.goto(`${harness.baseUrl}/channels/rules`, {
      waitUntil: "networkidle",
    });

    // Elsa anggota #rules: bisa melihat pesan Owner tetapi tidak bisa menulis
    await expect(
      elsaPage
        .getByTestId("chat-message-content")
        .filter({ hasText: "Aturan nomor 1: lapor harian tepat waktu." })
    ).toBeVisible();
    await expect(elsaPage.getByTestId("chat-input")).toHaveCount(0);
    await expect(elsaPage.getByTestId("chat-readonly-notice")).toContainText(
      "Hanya Owner yang bisa menulis"
    );

    // Elsa juga melihat Konteks Bersama di bawah Umum dan tidak di Lainnya
    await expect(
      elsaPage.getByTestId("sidebar-channels-general").getByTestId("sidebar-context-link")
    ).toBeVisible();

    // Semua tombol aksi khusus Owner TIDAK tampil untuk Operator
    await expect(elsaPage.getByTestId("sidebar-general-create-btn")).toHaveCount(0);
    await expect(elsaPage.getByTestId("sidebar-division-create-btn")).toHaveCount(0);
    await expect(elsaPage.getByTestId("division-add-member-btn-divisi-konten")).toHaveCount(0);

    // Double-click & klik kanan tidak membuka ubah nama inline bagi Operator
    await elsaPage.getByTestId("channel-link-rules").dblclick();
    await expect(elsaPage.getByTestId("channel-rename-input-rules")).toHaveCount(0);
    await elsaPage.getByTestId("channel-link-divisi-konten").click({ button: "right" });
    await expect(elsaPage.getByTestId("channel-rename-input-divisi-konten")).toHaveCount(0);

    // Uji langsung API dengan cookie Operator -> semua aksi khusus Owner harus 403
    const elsaCookies = await elsaCtx.cookies();
    const elsaCookieHeader = elsaCookies.map((c) => `${c.name}=${c.value}`).join("; ");

    const createDivRes = await fetch(`${harness.baseUrl}/api/channels`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: elsaCookieHeader,
      },
      body: JSON.stringify({
        kind: "division",
        name: "Divisi Ilegal",
        members: [{ agent_id: "10000000-0000-4000-8000-000000000001" }],
      }),
    });
    assert.equal(createDivRes.status, 403);

    const createGeneralRes = await fetch(`${harness.baseUrl}/api/channels`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: elsaCookieHeader,
      },
      body: JSON.stringify({
        kind: "general",
        name: "kanal-ilegal",
      }),
    });
    assert.equal(createGeneralRes.status, 403);

    const renameRes = await fetch(`${harness.baseUrl}/api/channels/rules`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: elsaCookieHeader,
      },
      body: JSON.stringify({ name: "Ganti Nama Ilegal" }),
    });
    assert.equal(renameRes.status, 403);

    const addMemberRes = await fetch(
      `${harness.baseUrl}/api/channels/divisi-konten/members`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: elsaCookieHeader,
        },
        body: JSON.stringify({
          members: [{ agent_id: "10000000-0000-4000-8000-000000000004" }],
        }),
      }
    );
    assert.equal(addMemberRes.status, 403);

    const writeOwnerOnlyRes = await fetch(
      `${harness.baseUrl}/api/channels/rules/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: elsaCookieHeader,
        },
        body: JSON.stringify({ content: "Operator mencoba menulis di kanal khusus Owner." }),
      }
    );
    assert.equal(writeOwnerOnlyRes.status, 403);
  } finally {
    await elsaCtx.close();
  }

  // Sam yang bukan anggota #rules tidak melihat #rules, tetapi melihat #divisi-konten
  // setelah ditambahkan lewat ikon tambah anggota
  const samCtx = await browser.newContext();
  const samPage = await samCtx.newPage();

  try {
    await loginViaUi(samPage, harness.baseUrl, SAM_EMAIL);
    await samPage.goto(`${harness.baseUrl}/channels/divisi-konten`, {
      waitUntil: "networkidle",
    });
    await expect(samPage.getByTestId("header-channel-title")).toHaveText(
      "#Tim Konten Kreatif"
    );
    await expect(samPage.getByTestId("channel-link-rules")).toHaveCount(0);
  } finally {
    await samCtx.close();
  }
});

test("Ikon hover tambah anggota (desktop & mobile/touch) dan accordion sidebar (Divisi, Proyek, Pesan Pribadi, DM Antar Agent)", async () => {
  if (!harness || !browser) throw new Error("Harness belum siap.");

  // 1. Desktop: ikon hover + accordion 4 bagian + persistensi sesi + Umum tetap
  const desktopCtx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await desktopCtx.newPage();

  try {
    await loginViaUi(page, harness.baseUrl, OWNER_EMAIL);
    await expect(page.getByTestId("owner-dashboard")).toBeVisible();

    // Bagian Umum tidak punya tombol accordion di baris judulnya
    const generalSection = page.locator('section[aria-labelledby="sidebar-general-heading"]');
    const generalHeader = generalSection.getByTestId("sidebar-general-header");
    await expect(generalHeader.locator("button[aria-expanded]")).toHaveCount(0);

    // Di judul bagian Proyek, Divisi, Rutinitas, Umum: Kelola tersembunyi sebelum hover dan tampil saat hover baris judul
    const manageProjectLink = page.getByTestId("sidebar-projects-manage-link");
    const createProjectBtn = page.getByTestId("sidebar-project-quick-create-btn");
    const manageBox = await manageProjectLink.boundingBox();
    const createBox = await createProjectBtn.boundingBox();
    expect(manageBox).not.toBeNull();
    expect(createBox).not.toBeNull();
    expect(manageBox!.x).toBeLessThan(createBox!.x);

    await page.mouse.move(10, 10);
    await expect
      .poll(async () => manageProjectLink.evaluate((el) => getComputedStyle(el).opacity))
      .toBe("0");
    await page.getByTestId("sidebar-project-toggle").hover();
    await expect
      .poll(async () => manageProjectLink.evaluate((el) => getComputedStyle(el).opacity))
      .toBe("1");

    const manageDivisionLink = page.getByTestId("sidebar-division-manage-link");
    await page.mouse.move(10, 10);
    await expect
      .poll(async () => manageDivisionLink.evaluate((el) => getComputedStyle(el).opacity))
      .toBe("0");
    await page.getByTestId("sidebar-division-toggle").hover();
    await expect
      .poll(async () => manageDivisionLink.evaluate((el) => getComputedStyle(el).opacity))
      .toBe("1");

    // Kanal bawaan sistem tidak punya tombol hapus di menu titik tiga
    await expect(page.getByTestId("general-channel-menu-btn-umum")).toHaveCount(0);
    await expect(page.getByTestId("general-channel-menu-btn-pengumuman")).toHaveCount(0);

    // Ikon tambah anggota pada baris divisi tersembunyi sebelum hover, tampil saat hover
    const divRow = page.getByTestId("division-row-bisnis-elsa");
    const addBtn = page.getByTestId("division-add-member-btn-bisnis-elsa");
    await page.mouse.move(10, 10);
    await expect
      .poll(async () => addBtn.evaluate((el) => getComputedStyle(el).opacity))
      .toBe("0");
    await expect
      .poll(async () =>
        addBtn.evaluate((el) => getComputedStyle(el).pointerEvents)
      )
      .toBe("none");

    await divRow.hover();
    await expect
      .poll(async () => addBtn.evaluate((el) => getComputedStyle(el).opacity))
      .toBe("1");
    await expect
      .poll(async () =>
        addBtn.evaluate((el) => getComputedStyle(el).pointerEvents)
      )
      .toBe("auto");

    // Uji 4 bagian accordion: Divisi, Proyek, Pesan Pribadi, DM Antar Agent
    const sections = [
      {
        key: "division",
        toggleId: "sidebar-division-toggle",
        chevronId: "sidebar-division-chevron",
        contentId: "sidebar-channels-division",
      },
      {
        key: "project",
        toggleId: "sidebar-project-toggle",
        chevronId: "sidebar-project-chevron",
        contentId: "sidebar-channels-project",
      },
      {
        key: "dm",
        toggleId: "sidebar-dm-toggle",
        chevronId: "sidebar-dm-chevron",
        contentId: "sidebar-dm-list",
      },
      {
        key: "agentDm",
        toggleId: "sidebar-agent-dm-toggle",
        chevronId: "sidebar-agent-dm-chevron",
        contentId: "sidebar-agent-dm-empty",
      },
    ];

    for (const sec of sections) {
      const toggle = page.getByTestId(sec.toggleId);
      const chevron = page.getByTestId(sec.chevronId);
      const titleSpan = toggle.locator("span").first();
      const content = page.getByTestId(sec.contentId);

      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(content).toBeVisible();

      // Posisi chevron di sebelah kiri judul
      const chevronBox = await chevron.boundingBox();
      const titleBox = await titleSpan.boundingBox();
      expect(chevronBox).not.toBeNull();
      expect(titleBox).not.toBeNull();
      expect(chevronBox!.x).toBeLessThan(titleBox!.x);

      // Sebelum hover judul: chevron tidak terlihat
      await page.mouse.move(10, 10);
      await expect
        .poll(async () => chevron.evaluate((el) => getComputedStyle(el).opacity))
        .toBe("0");

      // Saat hover judul: chevron terlihat
      await toggle.hover();
      await expect
        .poll(async () => chevron.evaluate((el) => getComputedStyle(el).opacity))
        .toBe("1");

      // Klik judul/chevron melipat daftar di bawahnya
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(content).toHaveCount(0);
    }

    // Keadaan lipat tersimpan selama sesi saat berpindah halaman
    await page.getByTestId("sidebar-context-link").click();
    await page.waitForURL((u) => u.pathname === "/context", { timeout: 20_000 });
    await expect(page.getByTestId("sidebar-division-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await expect(page.getByTestId("sidebar-project-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await expect(page.getByTestId("sidebar-dm-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await expect(page.getByTestId("sidebar-agent-dm-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );

    // Pindah ke konteks Chat/DM: Pesan Pribadi & DM Antar Agent tetap terlipat
    await page.getByTestId("nav-rail-chat-link").click();
    await page.waitForURL((u) => u.pathname === "/dm", { timeout: 20_000 });
    await expect(page.getByTestId("sidebar-dm-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await expect(page.getByTestId("sidebar-dm-list")).toHaveCount(0);
    await page.getByTestId("sidebar-dm-toggle").click();
    await expect(page.getByTestId("sidebar-dm-toggle")).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    await expect(page.getByTestId("sidebar-dm-list")).toBeVisible();

    // Kembali ke Home dan buka kembali Divisi & Proyek
    await page.getByTestId("sidebar-dashboard-link").click();
    await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 20_000 });
    await expect(page.getByTestId("sidebar-dm-toggle")).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    await page.getByTestId("sidebar-division-toggle").click();
    await expect(page.getByTestId("sidebar-channels-division")).toBeVisible();
    await page.getByTestId("sidebar-project-toggle").click();
    await expect(page.getByTestId("sidebar-channels-project")).toBeVisible();
  } finally {
    await desktopCtx.close();
  }

  // 2. Mobile/touch: ikon tambah anggota tampil samar dan dapat diklik tanpa hover
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const mobilePage = await mobileCtx.newPage();

  try {
    await loginViaUi(mobilePage, harness.baseUrl, OWNER_EMAIL);
    await mobilePage.getByTestId("mobile-menu-btn").click();
    const drawer = mobilePage.getByTestId("mobile-drawer");
    await expect(drawer).toBeVisible();

    const mobileAddBtn = drawer.getByTestId("division-add-member-btn-bisnis-elsa");
    await expect(mobileAddBtn).toBeVisible();
    const mobileOpacity = await mobileAddBtn.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).opacity)
    );
    expect(mobileOpacity).toBeGreaterThan(0);
    const mobilePointerEvents = await mobileAddBtn.evaluate(
      (el) => getComputedStyle(el).pointerEvents
    );
    expect(mobilePointerEvents).toBe("auto");

    await mobileAddBtn.click();
    await expect(mobilePage.getByTestId("division-members-modal")).toBeVisible();
  } finally {
    await mobileCtx.close();
  }
});

import { expect, test } from "@playwright/test";
import type { ChatMessage } from "../../src/lib/workspace/messages.ts";
import {
  createStandupTurnId,
  getStandupReply,
  readStandupTurnId,
  stripStandupTurnMarker,
  type StandupFloor,
  type StandupTranscriptEntry,
} from "../../src/lib/standup-floor.ts";
import { buildStandupSummaryTaskPlans } from "../../src/lib/standup-summary.ts";
import {
  loginOwnerApi,
  startStandupHarness,
  type StandupHarness,
} from "./harness.ts";

let harness: StandupHarness | undefined;

test.beforeAll(async () => {
  harness = await startStandupHarness();
});

test.afterAll(async () => {
  await harness?.close();
});

test("harness lokal memuat modul dan menjalankan jalur API empat agent sampai inbox", async () => {
  test.setTimeout(180_000);
  if (!harness) throw new Error("Harness lokal belum siap.");
  const localHarness = harness;
  const cookie = await loginOwnerApi(localHarness);

  const ownerRequest = async (pathname: string, init?: RequestInit) => {
    const response = await fetch(`${localHarness.baseUrl}${pathname}`, {
      ...init,
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        ...init?.headers,
      },
      signal: AbortSignal.timeout(15000),
    });
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new Error(`${pathname} gagal dengan HTTP ${response.status}: ${JSON.stringify(payload)}`);
    return payload;
  };

  const dashboard = await fetch(`${localHarness.baseUrl}/dashboard`, {
    headers: { Cookie: cookie },
    signal: AbortSignal.timeout(15000),
  });
  expect(dashboard.status).toBe(200);
  expect(await dashboard.text()).toContain('data-testid="owner-dashboard"');
  const room = await fetch(`${localHarness.baseUrl}/standup`, {
    headers: { Cookie: cookie },
    signal: AbortSignal.timeout(15000),
  });
  expect(room.status).toBe(200);
  expect(await room.text()).toContain('data-testid="standup-room"');

  const health = await ownerRequest("/api/standup");
  expect(health.error).toBeNull();
  expect(health.agents).toHaveLength(4);
  expect((health.agents as Array<{ status: string }>).every((agent) => agent.status === "connected")).toBe(true);
  const projectList = await ownerRequest("/api/projects");
  const project = (projectList.projects as Array<{ id: string; code: string; member_agent_ids: string[] }>).find(
    (item) => item.id === localHarness.projectId,
  );
  expect(project?.code).toBe("PRJ-RUANGS-0B6D");
  expect(project?.member_agent_ids).toHaveLength(4);

  const transcripts: StandupTranscriptEntry[] = [];
  const turnIds: string[] = [];
  for (const agent of localHarness.agents) {
    const turnId = createStandupTurnId();
    turnIds.push(turnId);
    const started = await ownerRequest("/api/standup/messages", {
      method: "POST",
      body: JSON.stringify({
        action: "start",
        turn_id: turnId,
        agent_id: agent.id,
        agent_name: agent.name,
        question: "Apa hasil kerja dan hambatan untuk penerimaan hari ini?",
      }),
    }) as { message: { created_at: string; sender_user: { role: string } } };
    expect(started.message.sender_user.role).toBe("owner");
    await localHarness.sendAgentMessage(agent, `[Standup ${turnId}] ${agent.name} siap menerima hasil penerimaan.`);
    const latest = await ownerRequest("/api/standup/messages");
    const messages = latest.messages as Array<{
      id: string;
      sender_agent_id: string | null;
      sender_user_id: string | null;
      sender_agent: { name: string } | null;
      content: string;
      created_at: string;
    }>;
    const reply = messages.find((message) =>
      message.sender_agent_id === agent.id && readStandupTurnId(message.content) === turnId,
    );
    expect(reply).toBeDefined();
    const completeReply = {
      ...reply!,
      channel_id: "",
      message_type: "text",
      sender_user: null,
      sender_agent: { ...agent, id: agent.id, slug: agent.slug, name: agent.name, division: agent.division, brand_color: agent.brand_color },
      attachments: [],
      parent_message_id: null,
      reply_to: null,
      quote_context: null,
    } satisfies ChatMessage;
    const floor: StandupFloor = {
      status: "waiting",
      queueIds: [agent.id],
      activeAgentId: agent.id,
      activeTurnId: turnId,
      requestCreatedAt: started.message.created_at,
      lastError: null,
    };
    const transcript = getStandupReply(completeReply, floor);
    expect(transcript?.text).toBe(stripStandupTurnMarker(reply!.content));
    expect(transcript?.speakerName).toBe(agent.name);
    if (transcript) transcripts.push(transcript);
  }
  expect(new Set(turnIds).size).toBe(4);
  expect(transcripts).toHaveLength(4);

  const decision = "Jalur API lulus. Owner melanjutkan penerimaan bersama empat agent.";
  const assignments = Object.fromEntries(localHarness.agents.map((agent) => [agent.id, `Periksa hasil penerimaan ${agent.name}.`]));
  const plans = buildStandupSummaryTaskPlans({ agents: localHarness.agents, decision, assignments });
  for (const plan of plans) {
    const result = await ownerRequest(`/api/projects/${localHarness.projectId}/tasks`, {
      method: "POST",
      body: JSON.stringify({
        title: plan.title,
        description: plan.description,
        agentId: plan.agentId,
        priority: "medium",
      }),
    }) as { task: { id: string; description: string } };
    expect(result.task.id).toBeTruthy();
    expect(result.task.description).toContain(decision);
  }
  for (const agent of localHarness.agents) {
    const inbox = await localHarness.readInbox(agent);
    expect(inbox.unreadCount).toBe(1);
    const items = inbox.items as Array<{ source_type: string; task: { title: string; description?: string } | null }>;
    expect(items).toHaveLength(1);
    expect(items[0].source_type).toBe("task");
    expect(items[0].task?.title).toContain(`Periksa hasil penerimaan ${agent.name}.`);
  }
  const logs = localHarness.nextLogs();
  expect(logs).not.toContain("TypeError");
  expect(logs).not.toContain("Cannot find module");
});

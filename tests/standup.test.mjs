import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const browser = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/standup",
});
globalThis.window = browser.window;
globalThis.document = browser.window.document;
for (const name of [
  "Node",
  "Element",
  "HTMLElement",
  "HTMLTextAreaElement",
  "HTMLInputElement",
  "Text",
  "Document",
  "DocumentFragment",
  "Event",
  "EventTarget",
  "DOMException",
  "navigator",
]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: browser.window[name] });
}
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: browser.window.navigator,
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement, createRef } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createRoot } = await import("react-dom/client");
const { useImperativeHandle } = await import("react");
const { useStandupSpeech } = await import("../src/components/use-standup-speech.ts");
const { StandupRoom } = await import("../src/components/standup-room.tsx");
const {
  mergeStandupAgents,
  standupPresenceLabel,
  standupStatusLabel,
} = await import("../src/lib/standup.ts");
const { computeAgentHealth } = await import("../src/lib/workspace/agent-health.ts");
const { computePresenceState } = await import("../src/lib/workspace/presence.ts");
const {
  buildStandupStopMessage,
  buildStandupTurnMessage,
  createInitialStandupFloor,
  formatStandupDuration,
  getStandupRemainingMs,
  getStandupReply,
  isStandupOwnerFloorMessage,
  mergeStandupMessages,
  readStandupTurnId,
  shouldRetryStandupPoll,
  STANDUP_DURATION_MS,
  STANDUP_MAX_TURN_REPLY_MS,
  stripStandupTurnMarker,
} = await import("../src/lib/standup-floor.ts");
const {
  getDictationErrorMessage,
  getMicrophoneErrorMessage,
  joinDictationText,
} = await import("../src/lib/browser-speech.ts");
const { subscribeStandupRealtime } = await import("../src/lib/standup-realtime.ts");
const {
  getStandupVoiceProfile,
  getStandupSpeechTimeoutMs,
  selectStandupVoice,
} = await import("../src/lib/standup-speech.ts");
const {
  buildStandupSummaryTaskPlans,
  STANDUP_SUMMARY_PROJECT_CODE,
} = await import("../src/lib/standup-summary.ts");

const agents = [
  {
    id: "agent-elsa",
    slug: "elsa",
    name: "Elsa",
    division: "Business Development & Internal",
    brand_color: "#7C3AED",
  },
  {
    id: "agent-sam",
    slug: "sam",
    name: "Sam",
    division: "Product Development (App & Web)",
    brand_color: "#2563EB",
  },
];

function healthItem(agent, overrides = {}) {
  return {
    agent: {
      id: agent.id,
      slug: agent.slug,
      name: agent.name,
      brand_color: agent.brand_color,
    },
    status: "offline",
    reason: "tidak ada sinyal",
    operatorLastSeenAt: null,
    latestSignalWita: null,
    ...overrides,
  };
}

async function withRoomHarness(initialData, callback, options = {}) {
  const originalFetch = globalThis.fetch;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const fetchCalls = [];
  const pendingRequests = [];
  const agentViews = initialData.agents;
  const requestMessage = (turnId, agent, question) => ({
    id: `request-${turnId}`,
    channel_id: "channel-umum",
    sender_user_id: "owner-1",
    sender_agent_id: null,
    content: buildStandupTurnMessage({ turnId, agentName: agent.name, question }),
    message_type: "text",
    created_at: "2026-12-05T02:00:01.000Z",
    sender_user: { id: "owner-1", full_name: "Owner Muse", role: "owner" },
    sender_agent: null,
    attachments: [],
  });

  globalThis.fetch = async (url, requestOptions = {}) => {
    const method = requestOptions.method ?? "GET";
    fetchCalls.push({ url, method, options: requestOptions });
    if (url === "/api/standup/messages" && method === "POST") {
      const body = JSON.parse(requestOptions.body);
      const agent = agentViews.find((item) => item.id === body.agent_id);
      if (body.action === "start") {
        return await new Promise((resolve) => {
          pendingRequests.push({
            body,
            action: "start",
            fail: () => resolve({ ok: false, status: 500, json: async () => ({ error: "Jaringan gagal" }) }),
            respond: () => resolve({
              ok: true,
              status: 201,
              json: async () => ({ message: requestMessage(body.turn_id, agent, body.question) }),
            }),
          });
        });
      }
      return await new Promise((resolve) => {
        pendingRequests.push({
          body,
          action: "stop",
          fail: () => resolve({ ok: false, status: 500, json: async () => ({ error: "Jaringan gagal" }) }),
          respond: () => resolve({
            ok: true,
            status: 201,
            json: async () => ({
              message: {
                ...requestMessage(body.turn_id, { name: "Agent" }, ""),
                id: `stop-${body.turn_id}`,
                content: buildStandupStopMessage(body.turn_id),
                created_at: "2026-12-05T02:00:02.000Z",
              },
            }),
          }),
        });
      });
    }
    if (url === "/api/projects" && method === "GET") {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          projects: options.projects ?? [
            {
              id: "project-standup",
              code: STANDUP_SUMMARY_PROJECT_CODE,
              name: "Ruang Standup Video Call",
              status: "active",
              member_agent_ids: agentViews.map((agent) => agent.id),
            },
          ],
        }),
      };
    }
    if (url.startsWith("/api/projects/") && url.endsWith("/tasks") && method === "POST") {
      const body = JSON.parse(requestOptions.body);
      const projectId = url.split("/")[3];
      const deliveryResult = options.createTask?.({ url, projectId, body, fetchCalls }) ?? {};
      return {
        ok: deliveryResult.ok ?? true,
        status: deliveryResult.status ?? 201,
        json: async () =>
          deliveryResult.ok === false
            ? { error: deliveryResult.error ?? "Pengiriman gagal" }
            : { task: { id: deliveryResult.taskId ?? `task-${body.agentId}`, ...body } },
      };
    }
    const messages = options.getMessages?.(fetchCalls) ?? [];
    return {
      ok: true,
      status: 200,
      json: async () =>
        url.startsWith("/api/standup/messages") ? { messages } : { messages: [] },
    };
  };

  try {
    await act(async () => {
      root.render(createElement(StandupRoom, { ownerName: "Owner Muse", initialData }));
    });
    return await callback({
      container,
      root,
      fetchCalls,
      pendingRequests,
      click: async (selector) => {
        const element = container.querySelector(selector);
        assert.ok(element, `Elemen ${selector} tersedia`);
        await act(async () => {
          if (!element.disabled) {
            const result = element.click();
            if (result && typeof result.then === "function") await result;
            await Promise.resolve();
            await Promise.resolve();
          }
        });
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      },
      setValue: async (selector, value) => {
        const element = container.querySelector(selector);
        assert.ok(element, `Elemen ${selector} tersedia`);
        await act(async () => {
          const valueSetter = Object.getOwnPropertyDescriptor(element, "value")?.set;
          const prototypeSetter = Object.getOwnPropertyDescriptor(
            Object.getPrototypeOf(element),
            "value"
          )?.set;
          if (valueSetter && prototypeSetter && valueSetter !== prototypeSetter) {
            prototypeSetter.call(element, value);
          } else {
            element.value = value;
          }
          element.dispatchEvent(new window.Event("input", { bubbles: true }));
          element.dispatchEvent(new window.Event("change", { bubbles: true }));
        });
      },
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    globalThis.fetch = originalFetch;
  }
}

test("grid memakai data agent asli dan tidak mengarang agent pengganti", () => {
  const nowMs = Date.parse("2026-12-05T02:00:00.000Z");
  const result = mergeStandupAgents(
    agents,
    [
      healthItem(agents[0], {
        status: "connected",
        reason: null,
        operatorLastSeenAt: "2026-12-05T01:59:00.000Z",
        latestSignalWita: "09.59 WITA",
      }),
    ],
    nowMs
  );

  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map((agent) => agent.name),
    ["Elsa", "Sam"]
  );
  assert.equal(result[0].status, "connected");
  assert.equal(result[0].presenceState, "active");
  assert.equal(result[0].lastSeenWita, "09.59 WITA");
  assert.equal(result[1].status, "offline");
  assert.equal(result[1].presenceState, "offline");
});

test("presence operator memakai last_seen dari data kesehatan", () => {
  const nowMs = Date.parse("2026-12-05T02:00:00.000Z");
  const result = mergeStandupAgents(
    agents,
    [
      healthItem(agents[0], {
        status: "connected",
        reason: null,
        operatorLastSeenAt: "2026-12-05T01:55:00.000Z",
        latestSignalWita: "09.58 WITA",
      }),
      healthItem(agents[1], {
        status: "offline",
        operatorLastSeenAt: "2026-12-04T02:00:00.000Z",
        latestSignalWita: "4 Des, 10.00 WITA",
      }),
    ],
    nowMs
  );

  assert.equal(result[0].presenceState, "recent");
  assert.equal(result[1].presenceState, "offline");
  assert.equal(result[1].status, "offline");
});

test("agent tanpa token atau sinyal selalu offline", () => {
  const now = new Date("2026-12-05T02:00:00.000Z");
  assert.deepEqual(
    computeAgentHealth({
      hasActiveToken: false,
      latestSignalAt: now.toISOString(),
      now,
    }),
    { status: "offline", reason: "token" }
  );
  assert.deepEqual(
    computeAgentHealth({ hasActiveToken: true, latestSignalAt: null, now }),
    { status: "offline", reason: "tidak ada sinyal" }
  );

  const merged = mergeStandupAgents(agents, [], now.getTime());
  assert.ok(merged.every((agent) => agent.status === "offline"));
  assert.ok(merged.every((agent) => agent.presenceState === "offline"));
});

test("label kesehatan dan presence berbeda dan jujur", () => {
  const nowMs = Date.parse("2026-12-05T02:00:00.000Z");
  assert.equal(
    computePresenceState("2026-12-05T01:59:00.000Z", nowMs),
    "active"
  );
  assert.equal(
    computePresenceState("2026-12-05T01:55:00.000Z", nowMs),
    "recent"
  );
  assert.equal(
    computePresenceState("2026-12-05T01:00:00.000Z", nowMs),
    "offline"
  );
  assert.equal(standupStatusLabel("connected"), "Terhubung");
  assert.equal(standupStatusLabel("idle"), "Diam");
  assert.equal(standupStatusLabel("offline"), "Offline");
  assert.equal(standupPresenceLabel("recent"), "Baru saja");
});

test("maksimal empat agent tampil di grid", () => {
  const manyAgents = Array.from({ length: 6 }, (_, index) => ({
    ...agents[0],
    id: `agent-${index}`,
    slug: `agent-${index}`,
    name: `Agent ${index}`,
  }));
  assert.equal(mergeStandupAgents(manyAgents, []).length, 4);
});

describe("lantai bicara dan transkrip Fase 2", () => {
  const request = {
    id: "owner-request-1",
    channel_id: "channel-umum",
    sender_user_id: "owner-1",
    sender_agent_id: null,
    content: "",
    message_type: "text",
    created_at: "2026-12-05T02:00:00.000Z",
    sender_user: { id: "owner-1", full_name: "Owner Muse", role: "owner" },
    sender_agent: null,
    attachments: [],
  };
  const waitingFloor = {
    ...createInitialStandupFloor(),
    status: "waiting",
    queueIds: ["agent-sam", "agent-elsa"],
    activeAgentId: "agent-sam",
    activeTurnId: "turn_test_123456",
    requestCreatedAt: request.created_at,
  };
  const reply = {
    ...request,
    id: "agent-reply-1",
    sender_user_id: null,
    sender_agent_id: "agent-sam",
    content: "[Standup turn_test_123456] Build selesai, tidak ada hambatan.",
    created_at: "2026-12-05T02:00:08.000Z",
    sender_user: null,
    sender_agent: {
      id: "agent-sam",
      slug: "sam",
      name: "Sam",
      division: "Product Development",
      brand_color: "#2563EB",
    },
  };

  test("pesan giliran menargetkan agent dan membawa ID yang dapat dilacak", () => {
    const content = buildStandupTurnMessage({
      turnId: "turn_test_123456",
      agentName: "Sam",
      question: "Apa hambatannya?",
    });
    assert.match(content, /untuk Sam/);
    assert.match(content, /Agent lain tetap diam/);
    assert.match(content, /lewat API agent/);
    assert.match(content, /Pertanyaan Owner: Apa hambatannya\?/);
    assert.equal(readStandupTurnId(content), "turn_test_123456");
    assert.equal(readStandupTurnId(buildStandupStopMessage("turn_test_123456")), "turn_test_123456");
    assert.doesNotMatch(content, /[\u2013\u2014]/);
  });

  test("hanya jawaban agent aktif dengan ID giliran yang sama yang diterima", () => {
    const entry = getStandupReply(
      reply,
      waitingFloor,
      Date.parse("2026-12-05T02:00:10.000Z")
    );
    assert.deepEqual(entry, {
      id: "agent-reply-1",
      source: "agent",
      speakerName: "Sam • Agent Muse",
      agentId: "agent-sam",
      turnId: "turn_test_123456",
      text: "Build selesai, tidak ada hambatan.",
      createdAt: "2026-12-05T02:00:08.000Z",
    });
    assert.equal(
      getStandupReply(
        { ...reply, sender_agent_id: "agent-elsa" },
        waitingFloor
      ),
      null
    );
    assert.equal(
      getStandupReply(
        { ...reply, sender_user_id: "operator-sam" },
        waitingFloor
      ),
      null
    );
    assert.equal(
      getStandupReply(
        { ...reply, content: "Build selesai tanpa penanda giliran." },
        waitingFloor
      ),
      null
    );
    assert.equal(
      getStandupReply(
        { ...reply, content: "[Standup turn_lain_123456] Jawaban lama." },
        waitingFloor
      ),
      null
    );
    assert.equal(
      getStandupReply(reply, { ...waitingFloor, status: "stopped" }),
      null
    );  });

  test("hanya pesan Stop dari Owner yang dapat menutup giliran", () => {
    const stop = {
      ...request,
      content: buildStandupStopMessage("turn_test_123456"),
    };
    assert.equal(isStandupOwnerFloorMessage(stop, "turn_test_123456"), true);
    assert.equal(isStandupOwnerFloorMessage(stop, "turn_lain_123456"), false);
    assert.equal(
      isStandupOwnerFloorMessage(
        { ...stop, sender_user: { ...stop.sender_user, role: "operator" } },
        "turn_test_123456"
      ),
      false
    );
    assert.equal(
      isStandupOwnerFloorMessage(
        { ...stop, sender_agent_id: "agent-sam" },
        "turn_test_123456"
      ),
      false
    );
  });

  test("jawaban lama, kosong, dan kedaluwarsa tidak mengambil lantai", () => {
    const now = Date.parse("2026-12-05T02:00:10.000Z");
    assert.equal(
      getStandupReply(
        { ...reply, created_at: "2026-12-05T01:59:59.000Z" },
        waitingFloor,
        now
      ),
      null
    );
    assert.equal(
      getStandupReply(
        { ...reply, content: "[Standup turn_test_123456]" },
        waitingFloor,
        now
      ),
      null
    );
    assert.equal(
      getStandupReply(
        reply,
        waitingFloor,
        Date.parse(waitingFloor.requestCreatedAt) + STANDUP_MAX_TURN_REPLY_MS + 1
      ),
      null
    );
    assert.equal(stripStandupTurnMarker(reply.content), "Build selesai, tidak ada hambatan.");
  });

  test("pesan duplikat tidak menggandakan transkrip dan urutan tetap kronologis", () => {
    const first = mergeStandupMessages([], [reply, request]);
    assert.deepEqual(first.messages.map((message) => message.id), [request.id, reply.id]);
    assert.equal(first.added.length, 2);
    const second = mergeStandupMessages(first.messages, [reply, request]);
    assert.equal(second.messages, first.messages);
    assert.equal(second.added.length, 0);
  });

  test("timer sepuluh menit berhenti di nol dan format stabil", () => {
    const startedAt = Date.parse("2026-12-05T02:00:00.000Z");
    assert.equal(STANDUP_DURATION_MS, 600000);
    assert.equal(getStandupRemainingMs(null, startedAt), 600000);
    assert.equal(getStandupRemainingMs(startedAt, startedAt + 61000), 539000);
    assert.equal(getStandupRemainingMs(startedAt, startedAt + 600001), 0);
    assert.equal(getStandupRemainingMs(startedAt, startedAt - 1000), 600000);
    assert.equal(formatStandupDuration(600000), "10:00");
    assert.equal(formatStandupDuration(539000), "08:59");
    assert.equal(formatStandupDuration(1), "00:01");
    assert.equal(formatStandupDuration(0), "00:00");
  });

  test("fallback ketik dan galat mikrofon selalu punya pesan yang jelas", () => {
    assert.equal(joinDictationText("Halo", "tim"), "Halo tim");
    assert.equal(joinDictationText("Halo ", "tim"), "Halo tim");
    assert.equal(joinDictationText("Halo", " "), "Halo");
    assert.match(getMicrophoneErrorMessage(new DOMException("Ditolak", "NotAllowedError")), /belum diizinkan/);
    assert.match(getMicrophoneErrorMessage(new DOMException("Kosong", "NotFoundError")), /tidak ditemukan/);
    assert.match(getDictationErrorMessage("network"), /tidak terjangkau/);
    assert.match(getDictationErrorMessage("audio-capture"), /tidak ditemukan/);
  });

  test("status polling berhenti pada sesi atau kanal yang tidak sah", () => {
    assert.equal(shouldRetryStandupPoll(500), true);
    assert.equal(shouldRetryStandupPoll(429), true);
    assert.equal(shouldRetryStandupPoll(401), false);
    assert.equal(shouldRetryStandupPoll(403), false);
    assert.equal(shouldRetryStandupPoll(404), false);
  });
});

describe("interaksi lantai dan transkrip Fase 2", { concurrency: false }, () => {
  test("Stop selama pengiriman menutup antrean dan mengirim pembatalan setelah giliran tersimpan", async () => {
    const initialData = {
      agents: mergeStandupAgents(
        [agents[0]],
        [healthItem(agents[0], { status: "connected", reason: null })]
      ),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    await withRoomHarness(initialData, async ({ click, pendingRequests, fetchCalls, container }) => {
      await click('[data-testid="standup-floor-select-elsa"]');
      assert.equal(pendingRequests.length, 1);
      assert.equal(fetchCalls.filter((call) => call.method === "POST").length, 1);
      await click('[data-testid="standup-floor-stop"]');
      assert.equal(container.querySelector('[data-testid="standup-floor-status"]').textContent, "Giliran dihentikan");
      assert.equal(pendingRequests[0].body.agent_id, "agent-elsa");
      await act(async () => {
        pendingRequests[0].respond();
        await Promise.resolve();
      });
      const posts = fetchCalls.filter((call) => call.method === "POST");
      assert.equal(posts.length, 2);
      assert.equal(JSON.parse(posts[1].options.body).action, "stop");
      await act(async () => {
        pendingRequests[1].respond();
        await Promise.resolve();
      });
      assert.equal(JSON.parse(posts[1].options.body).turn_id, pendingRequests[0].body.turn_id);
      assert.equal(container.querySelector('[data-testid="standup-floor-stop"]').disabled, false);
      assert.doesNotMatch(container.textContent, /Antrean:/);
    });
  });

  test("Stop setelah respons giliran gagal tetap mengirim pembatalan", async () => {
    const initialData = {
      agents: mergeStandupAgents(
        [agents[0]],
        [healthItem(agents[0], { status: "connected", reason: null })]
      ),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    await withRoomHarness(initialData, async ({ click, pendingRequests, container }) => {
      await click('[data-testid="standup-floor-select-elsa"]');
      await act(async () => {
        pendingRequests[0].fail();
        await Promise.resolve();
      });
      assert.match(container.textContent, /Tekan Stop untuk membatalkan sebelum mencoba lagi/);
      await click('[data-testid="standup-floor-stop"]');
      assert.equal(pendingRequests[1].action, "stop");
      assert.equal(pendingRequests[1].body.turn_id, pendingRequests[0].body.turn_id);
      await act(async () => {
        pendingRequests[1].respond();
        await Promise.resolve();
      });
      assert.equal(container.querySelector('[data-testid="standup-floor-status"]').textContent, "Giliran dihentikan");
    });
  });

  test("kegagalan Stop dapat dicoba ulang dengan ID giliran yang sama", async () => {
    const initialData = {
      agents: mergeStandupAgents(
        [agents[0]],
        [healthItem(agents[0], { status: "connected", reason: null })]
      ),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    await withRoomHarness(initialData, async ({ click, pendingRequests, fetchCalls, container }) => {
      await click('[data-testid="standup-floor-select-elsa"]');
      await act(async () => {
        pendingRequests[0].respond();
        await Promise.resolve();
      });
      await click('[data-testid="standup-floor-stop"]');
      assert.equal(pendingRequests[1].action, "stop");
      const turnId = pendingRequests[0].body.turn_id;
      await act(async () => {
        pendingRequests[1].fail();
        await Promise.resolve();
      });
      assert.match(container.textContent, /pesan Stop belum terkirim/);
      await click('[data-testid="standup-floor-stop"]');
      assert.equal(pendingRequests.length, 3);
      assert.equal(pendingRequests[2].body.turn_id, turnId);
      await act(async () => {
        pendingRequests[2].respond();
        await Promise.resolve();
      });
      assert.equal(fetchCalls.filter((call) => call.method === "POST").length, 3);
      assert.equal(container.querySelector('[data-testid="standup-floor-stop"]').disabled, false);
      assert.doesNotMatch(container.textContent, /pesan Stop belum terkirim/);
    });
  });

  test("hasil suara dan ketikan masuk ke transkrip berlabel tanpa kebocoran mikrofon", async () => {
    const initialData = {
      agents: mergeStandupAgents([agents[0]], []),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const originalRecognition = window.SpeechRecognition;
    const track = { stopCalls: 0, stop() { this.stopCalls += 1; } };
    class Recognition {
      start() { this.started = true; }
      stop() { this.stopped = true; }
      constructor() { window.__testRecognition = this; }
    }
    window.SpeechRecognition = Recognition;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => ({ getTracks: () => [track] }) },
    });
    try {
      await withRoomHarness(initialData, async ({ click, setValue, container }) => {
        assert.equal(container.querySelector('[data-testid="standup-microphone-toggle"]').disabled, false);
        await click('[data-testid="standup-microphone-toggle"]');
        assert.equal(container.querySelector('[data-testid="standup-microphone-toggle"]').getAttribute("aria-pressed"), "true");
        const activeRecognition = window.__testRecognition;
        assert.ok(activeRecognition);
        await act(async () => {
          activeRecognition.onresult({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "Keputusan hari ini sudah jelas." }, length: 1 }],
          });
        });
        assert.match(container.querySelector('[data-testid="standup-transcript-list"]').textContent, /Keputusan hari ini sudah jelas\./);
        assert.match(container.querySelector('[data-testid="standup-transcript-list"]').textContent, /Suara Owner/);
        await setValue('[data-testid="standup-typed-input"]', "Catatan cadangan Owner.");
        assert.equal(container.querySelector('[data-testid="standup-typed-input"]').value, "Catatan cadangan Owner.");
        assert.equal(container.querySelector('[data-testid="standup-typed-save"]').disabled, false);
        await click('[data-testid="standup-typed-save"]');
        assert.match(container.querySelector('[data-testid="standup-transcript-list"]').textContent, /Catatan cadangan Owner\./);
        assert.match(container.querySelector('[data-testid="standup-transcript-list"]').textContent, /Ketikan Owner/);
        assert.equal(container.querySelector('[data-testid="standup-typed-input"]').value, "");
        await click('[data-testid="standup-microphone-toggle"]');
        assert.equal(track.stopCalls, 1);
        assert.equal(activeRecognition.stopped, true);
      });
    } finally {
      if (originalMediaDevices) Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
      else delete navigator.mediaDevices;
      if (originalRecognition) window.SpeechRecognition = originalRecognition;
      else delete window.SpeechRecognition;
      delete window.__testRecognition;
    }
  });

  test("konstruktor pengenal suara yang gagal melepas mikrofon dan mengizinkan retry", async () => {
    const initialData = { agents: [], checkedAt: "2026-12-05T02:00:00.000Z", error: null };
    const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    const originalRecognition = window.SpeechRecognition;
    const track = { stopCalls: 0, stop() { this.stopCalls += 1; } };
    window.SpeechRecognition = class {
      constructor() { throw new Error("Konstruktor gagal"); }
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => ({ getTracks: () => [track] }) },
    });
    try {
      await withRoomHarness(initialData, async ({ click, container }) => {
        await click('[data-testid="standup-microphone-toggle"]');
        assert.equal(track.stopCalls, 1);
        assert.equal(container.querySelector('[data-testid="standup-microphone-toggle"]').getAttribute("aria-pressed"), "false");
        assert.match(container.textContent, /tetap dapat mengetik transkrip/);
        await click('[data-testid="standup-microphone-toggle"]');
        assert.equal(track.stopCalls, 2);
      });
    } finally {
      if (originalMediaDevices) Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
      else delete navigator.mediaDevices;
      if (originalRecognition) window.SpeechRecognition = originalRecognition;
      else delete window.SpeechRecognition;
    }
  });

  test("timer dapat dimulai dan diatur ulang melalui tombol", async () => {
    const initialData = { agents: [], checkedAt: "2026-12-05T02:00:00.000Z", error: null };
    await withRoomHarness(initialData, async ({ click, container }) => {
      assert.match(container.querySelector('[data-testid="standup-timer"]').textContent, /10:00/);
      await click('[data-testid="standup-timer-toggle"]');
      assert.match(container.querySelector('[data-testid="standup-timer"]').textContent, /Timer berjalan/);
      await click('[data-testid="standup-timer-toggle"]');
      assert.match(container.querySelector('[data-testid="standup-timer"]').textContent, /10:00/);
      assert.match(container.querySelector('[data-testid="standup-timer"]').textContent, /Timer 10 menit/);
    });
  });
});

describe("sinyal ruangan Fase 2", () => {
  test("Realtime yang berhasil memicu muat ulang dan memilih mode langsung", () => {
    const events = [];
    const client = {
      channel: () => client,
      on: () => client,
      subscribe: (callback) => {
        callback("SUBSCRIBED");
        return client;
      },
      removeChannel: async () => "ok",
    };
    const cleanup = subscribeStandupRealtime({
      createClient: () => client,
      onModeChange: (mode) => events.push(mode),
      onMessage: () => events.push("message"),
    });
    assert.deepEqual(events, ["connecting", "realtime", "message"]);
    cleanup();
  });

  test("Realtime yang error segera kembali ke polling", () => {
    const events = [];
    let removed = false;
    const client = {
      channel: () => client,
      on: () => client,
      subscribe: (callback) => {
        callback("CHANNEL_ERROR");
        return client;
      },
      removeChannel: async () => {
        removed = true;
        return "ok";
      },
    };
    const cleanup = subscribeStandupRealtime({
      createClient: () => client,
      onModeChange: (mode) => events.push(mode),
      onMessage: () => events.push("message"),
    });
    assert.deepEqual(events, ["connecting", "polling"]);
    assert.equal(removed, true);
    cleanup();
  });

  test("Realtime tanpa respons kembali ke polling sesudah batas waktu", async () => {
    const events = [];
    const client = {
      channel: () => client,
      on: () => client,
      subscribe: () => client,
      removeChannel: async () => "ok",
    };
    const cleanup = subscribeStandupRealtime({
      createClient: () => client,
      timeoutMs: 10,
      onModeChange: (mode) => events.push(mode),
      onMessage: () => events.push("message"),
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(events, ["connecting", "polling"]);
    cleanup();
  });

  test("SUBSCRIBED yang terlambat tidak mengaktifkan kanal setelah fallback", async () => {
    const events = [];
    let subscribeCallback;
    const client = {
      channel: () => client,
      on: () => client,
      subscribe: (callback) => {
        subscribeCallback = callback;
        return client;
      },
      removeChannel: async () => "ok",
    };
    const cleanup = subscribeStandupRealtime({
      createClient: () => client,
      timeoutMs: 5,
      onModeChange: (mode) => events.push(mode),
      onMessage: () => events.push("message"),
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    subscribeCallback("SUBSCRIBED");
    assert.deepEqual(events, ["connecting", "polling"]);
    cleanup();
  });

  test("konfigurasi browser yang tidak tersedia tidak memutus polling", () => {
    const events = [];
    const cleanup = subscribeStandupRealtime({
      createClient: () => {
        throw new Error("Konfigurasi tidak tersedia");
      },
      onModeChange: (mode) => events.push(mode),
      onMessage: () => events.push("message"),
    });
    assert.deepEqual(events, ["connecting", "polling"]);
    cleanup();
  });
});

function createSpeechHarness() {
  const originalSynthesis = Object.getOwnPropertyDescriptor(window, "speechSynthesis");
  const originalUtterance = Object.getOwnPropertyDescriptor(window, "SpeechSynthesisUtterance");
  const originalGlobalUtterance = Object.getOwnPropertyDescriptor(globalThis, "SpeechSynthesisUtterance");
  const spoken = [];
  let cancelCalls = 0;
  const synthesis = {
    getVoices: () => [{ lang: "id-ID", localService: true, default: true }],
    speak: (utterance) => spoken.push(utterance),
    cancel: () => { cancelCalls += 1; },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  class Utterance {
    constructor(text) {
      this.text = text;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    }
  }
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synthesis });
  Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: Utterance });
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", { configurable: true, value: Utterance });
  return {
    spoken,
    get cancelCalls() { return cancelCalls; },
    restore() {
      if (originalSynthesis) Object.defineProperty(window, "speechSynthesis", originalSynthesis);
      else delete window.speechSynthesis;
      if (originalUtterance) Object.defineProperty(window, "SpeechSynthesisUtterance", originalUtterance);
      else delete window.SpeechSynthesisUtterance;
      if (originalGlobalUtterance) Object.defineProperty(globalThis, "SpeechSynthesisUtterance", originalGlobalUtterance);
      else delete globalThis.SpeechSynthesisUtterance;
    },
  };
}

const SpeechHarness = function SpeechHarness({ controllerRef, agents: speechAgents, onSettled }) {
  const speech = useStandupSpeech({ agents: speechAgents, onSettled });
  useImperativeHandle(controllerRef, () => speech, [speech]);
  return null;
};

async function withSpeechHarness(callback, installSpeech = true) {
  const originalSynthesis = Object.getOwnPropertyDescriptor(window, "speechSynthesis");
  const originalUtterance = Object.getOwnPropertyDescriptor(window, "SpeechSynthesisUtterance");
  if (!installSpeech) {
    delete window.speechSynthesis;
    delete window.SpeechSynthesisUtterance;
  }
  const speechHarness = installSpeech ? createSpeechHarness() : null;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const controllerRef = createRef();
  const settled = [];
  const speechAgents = [
    ...agents,
    { ...agents[0], id: "agent-deva", slug: "deva", name: "Deva" },
    { ...agents[0], id: "agent-lulu", slug: "lulu", name: "Lulu" },
  ];
  try {
    await act(async () => {
      root.render(createElement(SpeechHarness, {
        controllerRef,
        agents: speechAgents,
        onSettled: (id) => settled.push(id),
      }));
    });
    await callback({ getController: () => controllerRef.current, settled, speechHarness });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    speechHarness?.restore();
    if (originalSynthesis) Object.defineProperty(window, "speechSynthesis", originalSynthesis);
    else delete window.speechSynthesis;
    if (originalUtterance) Object.defineProperty(window, "SpeechSynthesisUtterance", originalUtterance);
    else delete window.SpeechSynthesisUtterance;
  }
}

function speechEntry(agent, id, text) {
  return {
    id,
    source: "agent",
    speakerName: agent.name,
    agentId: agent.id,
    turnId: "turn_test_123456",
    text,
    createdAt: "2026-12-05T02:00:03.000Z",
  };
}

function agentReply(turnId, agent, id, text) {
  return {
    id,
    channel_id: "channel-umum",
    sender_user_id: null,
    sender_agent_id: agent.id,
    content: `[Standup ${turnId}] ${text}`,
    message_type: "text",
    created_at: "2026-12-05T02:00:03.000Z",
    sender_user: null,
    sender_agent: {
      id: agent.id,
      slug: agent.slug,
      name: agent.name,
      division: agent.division,
      brand_color: agent.brand_color,
    },
    attachments: [],
  };
}

async function settleTurnRequest(pendingRequests) {
  await act(async () => {
    pendingRequests[0].respond();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("suara jawaban agent Fase 3", { concurrency: false }, () => {
  test("setiap agent punya nada dan kecepatan suara yang berbeda", () => {
    const profiles = ["elsa", "sam", "deva", "lulu"].map(getStandupVoiceProfile);
    assert.equal(new Set(profiles.map((profile) => profile.pitch)).size, 4);
    assert.equal(new Set(profiles.map((profile) => profile.rate)).size, 4);
    for (const profile of profiles) {
      assert.ok(profile.pitch >= 0 && profile.pitch <= 2);
      assert.ok(profile.rate >= 0.1 && profile.rate <= 10);
    }
    assert.deepEqual(getStandupVoiceProfile("SAM"), getStandupVoiceProfile("sam"));
    assert.deepEqual(getStandupVoiceProfile("agent-baru"), { pitch: 1, rate: 1 });
    assert.equal(getStandupSpeechTimeoutMs(""), 15000);
    assert.equal(getStandupSpeechTimeoutMs("x".repeat(4000)), 120000);
    assert.ok(getStandupSpeechTimeoutMs("Jawaban singkat.") >= 15000);
  });

  test("memilih suara Indonesia lokal bila tersedia", () => {
    const english = { lang: "en-US", default: true, localService: true };
    const remote = { lang: "id-ID", default: false, localService: false };
    const local = { lang: "id_ID", default: false, localService: true };
    assert.equal(selectStandupVoice([english, remote, local]), local);
    assert.equal(selectStandupVoice([english, remote]), remote);
    assert.equal(selectStandupVoice([]), null);
  });

  test("antrean memakai profil suara berbeda dan menunggu audio selesai", async () => {
    await withSpeechHarness(async ({ getController, settled, speechHarness }) => {
      await act(async () => {
        assert.equal(getController().enqueue(speechEntry(agents[0], "elsa-1", "Jawaban Elsa.")), true);
        assert.equal(getController().enqueue(speechEntry(agents[1], "sam-1", "Jawaban Sam.")), true);
      });
      const { spoken } = speechHarness;
      assert.equal(spoken.length, 1);
      assert.equal(spoken[0].text, "Jawaban Elsa.");
      assert.deepEqual({ pitch: spoken[0].pitch, rate: spoken[0].rate }, getStandupVoiceProfile("elsa"));
      assert.deepEqual(settled, []);
      await act(async () => spoken[0].onend());
      assert.deepEqual(settled, ["elsa-1"]);
      assert.equal(spoken.length, 2);
      assert.equal(spoken[1].text, "Jawaban Sam.");
      assert.deepEqual({ pitch: spoken[1].pitch, rate: spoken[1].rate }, getStandupVoiceProfile("sam"));
      await act(async () => spoken[1].onend());
      assert.deepEqual(settled, ["elsa-1", "sam-1"]);
      assert.equal(getController().speechState, "idle");
    });
  });

  test("Stop dan mute membatalkan audio tanpa mengunci antrean berikutnya", async () => {
    await withSpeechHarness(async ({ getController, settled, speechHarness }) => {
      await act(async () => {
        getController().enqueue(speechEntry(agents[0], "elsa-stop", "Jawaban yang dihentikan."));
      });
      assert.equal(speechHarness.spoken.length, 1);
      await act(async () => getController().cancelSpeech());
      assert.equal(speechHarness.cancelCalls, 1);
      assert.deepEqual(settled, ["elsa-stop"]);
      assert.equal(speechHarness.spoken[0].onend, null);
      await act(async () => {
        getController().enqueue(speechEntry(agents[0], "elsa-mute", "Jawaban yang dibisukan."));
      });
      assert.equal(speechHarness.spoken.length, 2);
      await act(async () => getController().toggleEnabled());
      assert.deepEqual(settled, ["elsa-stop", "elsa-mute"]);
      assert.equal(getController().enabled, false);
      await act(async () => {
        assert.equal(getController().enqueue(speechEntry(agents[1], "sam-sunyi", "Tetap dibaca sebagai teks.")), false);
      });
      assert.deepEqual(settled, ["elsa-stop", "elsa-mute", "sam-sunyi"]);
      assert.equal(speechHarness.spoken.length, 2);
    });
  });

  test("browser tanpa TTS melepas antrean dan tetap menyediakan transkrip", async () => {
    await withSpeechHarness(async ({ getController, settled, speechHarness }) => {
      assert.equal(speechHarness, null);
      assert.equal(getController().supported, false);
      await act(async () => {
        assert.equal(getController().enqueue(speechEntry(agents[0], "tanpa-tts", "Tetap tampil sebagai teks.")), false);
      });
      assert.deepEqual(settled, ["tanpa-tts"]);
      assert.equal(getController().speechState, "idle");
    }, false);
  });

  test("TTS yang tidak merespons melepas antrean setelah batas waktu", async () => {
    const originalSetTimeout = globalThis.setTimeout;
    const timeouts = [];
    globalThis.setTimeout = (callback, delay) => {
      timeouts.push({ callback, delay });
      return timeouts.length;
    };
    try {
      await withSpeechHarness(async ({ getController, settled, speechHarness }) => {
        await act(async () => {
          getController().enqueue(speechEntry(agents[0], "tts-macet", "Audio tidak merespons."));
        });
        const timeout = timeouts.find((item) => item.delay === 15000);
        assert.ok(timeout);
        await act(async () => timeout.callback());
        assert.deepEqual(settled, ["tts-macet"]);
        assert.equal(getController().error, "Suara jawaban berhenti merespons. Transkrip tetap tersedia.");
        assert.equal(getController().speechState, "idle");
        assert.equal(speechHarness.cancelCalls, 1);
      });
    } finally {
      globalThis.setTimeout = originalSetTimeout;
    }
  });

  test("error TTS melepas jawaban agar lantai dapat berlanjut", async () => {
    await withSpeechHarness(async ({ getController, settled, speechHarness }) => {
      await act(async () => {
        getController().enqueue(speechEntry(agents[0], "elsa-error", "Jawaban tetap tersedia."));
      });
      await act(async () => speechHarness.spoken[0].onerror());
      assert.deepEqual(settled, ["elsa-error"]);
      assert.match(getController().error, /Transkrip tetap tersedia/);
      assert.equal(getController().speechState, "idle");
    });
  });

  test("jawaban dibacakan, transkrip tetap berlabel, dan tile mengikuti suara", async () => {
    const initialData = {
      agents: mergeStandupAgents(
        [agents[0]],
        [healthItem(agents[0], { status: "connected", reason: null })]
      ),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    const speechHarness = createSpeechHarness();
    const { spoken } = speechHarness;
    let reply = null;
    try {
      await withRoomHarness(initialData, async ({ click, pendingRequests, container }) => {
        await click('[data-testid="standup-floor-select-elsa"]');
        await settleTurnRequest(pendingRequests);
        const turnId = pendingRequests[0].body.turn_id;
        reply = agentReply(turnId, agents[0], "reply-elsa-fase-3", "Build selesai dan tidak ada hambatan.");
        await click('[data-testid="standup-messages-refresh"]');
        assert.equal(container.querySelector('[data-testid="standup-floor-status"]').textContent, "Menunggu jawaban");
        assert.ok(container.querySelector('[data-testid="standup-transcript-reply-elsa-fase-3"]'));
        assert.equal(container.querySelector('[data-testid="standup-speech-toggle"]').disabled, false);
        assert.equal(spoken.length, 1);
        assert.equal(spoken[0].text, "Build selesai dan tidak ada hambatan.");
        assert.equal(spoken[0].lang, "id-ID");
        assert.deepEqual(
          { pitch: spoken[0].pitch, rate: spoken[0].rate },
          getStandupVoiceProfile("elsa")
        );
        assert.ok(spoken[0].voice);
        const tile = container.querySelector('[data-testid="standup-agent-tile-elsa"]');
        assert.equal(tile.getAttribute("data-floor-state"), "speaking");
        assert.equal(tile.getAttribute("data-speaking"), "true");
        assert.match(tile.textContent, /Sedang membacakan jawaban/);
        const entry = container.querySelector('[data-testid="standup-transcript-reply-elsa-fase-3"]');
        assert.match(entry.textContent, /Elsa/);
        assert.match(entry.textContent, /Transkrip jawaban/);
        assert.match(entry.textContent, /Build selesai dan tidak ada hambatan\./);
        assert.doesNotMatch(entry.textContent, /\[Standup/);
        assert.equal(entry.getAttribute("data-speaking"), "true");
        await act(async () => {
          spoken[0].onstart();
          spoken[0].onend();
        });
        assert.equal(tile.getAttribute("data-floor-state"), "quiet");
        assert.equal(tile.getAttribute("data-speaking"), "false");
        assert.ok(container.querySelector('[data-testid="standup-transcript-reply-elsa-fase-3"]'));
        assert.doesNotMatch(container.textContent, /Sedang dibacakan/);
      }, { getMessages: () => reply ? [reply] : [] });
    } finally {
      speechHarness.restore();
    }
  });

  test("agent berikutnya mendapat giliran setelah suara jawaban sebelumnya selesai", async () => {
    const initialData = {
      agents: mergeStandupAgents(
        agents,
        agents.map((agent) => healthItem(agent, { status: "connected", reason: null }))
      ),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    const speechHarness = createSpeechHarness();
    const replies = [];
    try {
      await withRoomHarness(initialData, async ({ click, pendingRequests, container }) => {
        await click('[data-testid="standup-floor-all"]');
        await settleTurnRequest(pendingRequests);
        replies.push(agentReply(pendingRequests[0].body.turn_id, agents[0], "reply-queue-elsa", "Jawaban Elsa selesai."));
        await click('[data-testid="standup-messages-refresh"]');
        assert.equal(speechHarness.spoken.length, 1);
        assert.equal(container.querySelector('[data-testid="standup-agent-tile-elsa"]').getAttribute("data-speaking"), "true");
        assert.match(container.textContent, /Antrean: Sam/);
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
        });
        assert.equal(pendingRequests.length, 1);
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 2020));
        });
        assert.equal(pendingRequests.length, 1);
        await act(async () => speechHarness.spoken[0].onend());
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 2020));
        });
        assert.equal(pendingRequests.length, 2);
        assert.equal(pendingRequests[1].body.agent_id, "agent-sam");
        await act(async () => {
          pendingRequests[1].respond();
          await Promise.resolve();
          await Promise.resolve();
        });
        replies.push(agentReply(pendingRequests[1].body.turn_id, agents[1], "reply-queue-sam", "Jawaban Sam selesai."));
        await click('[data-testid="standup-messages-refresh"]');
        assert.equal(speechHarness.spoken.length, 2);
        assert.deepEqual(
          { pitch: speechHarness.spoken[1].pitch, rate: speechHarness.spoken[1].rate },
          getStandupVoiceProfile("sam")
        );
        assert.equal(container.querySelector('[data-testid="standup-agent-tile-elsa"]').getAttribute("data-floor-state"), "quiet");
        assert.equal(container.querySelector('[data-testid="standup-agent-tile-sam"]').getAttribute("data-speaking"), "true");
      }, { getMessages: () => replies });
    } finally {
      speechHarness.restore();
    }
  });

  test("Stop giliran membatalkan suara dan highlight tanpa menghapus transkrip", async () => {
    const initialData = {
      agents: mergeStandupAgents(
        [agents[0]],
        [healthItem(agents[0], { status: "connected", reason: null })]
      ),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    const speechHarness = createSpeechHarness();
    let reply = null;
    try {
      await withRoomHarness(initialData, async ({ click, pendingRequests, container }) => {
        await click('[data-testid="standup-floor-select-elsa"]');
        await settleTurnRequest(pendingRequests);
        reply = agentReply(pendingRequests[0].body.turn_id, agents[0], "reply-stop-fase-3", "Jawaban ini dihentikan.");
        await click('[data-testid="standup-messages-refresh"]');
        assert.equal(speechHarness.spoken.length, 1);
        assert.equal(container.querySelector('[data-testid="standup-agent-tile-elsa"]').getAttribute("data-speaking"), "true");
        await click('[data-testid="standup-floor-stop"]');
        assert.equal(speechHarness.cancelCalls, 1);
        assert.equal(speechHarness.spoken[0].onend, null);
        assert.equal(container.querySelector('[data-testid="standup-agent-tile-elsa"]').getAttribute("data-floor-state"), "quiet");
        assert.equal(container.querySelector('[data-testid="standup-agent-tile-elsa"]').getAttribute("data-speaking"), "false");
        assert.match(container.querySelector('[data-testid="standup-transcript-reply-stop-fase-3"]').textContent, /Transkrip jawaban/);
        assert.equal(container.querySelector('[data-testid="standup-floor-status"]').textContent, "Semua agent diam");
        assert.doesNotMatch(container.textContent, /Antrean:/);
      }, { getMessages: () => reply ? [reply] : [] });
    } finally {
      speechHarness.restore();
    }
  });
});

describe("ringkasan penutup dan pengiriman inbox Fase 4", { concurrency: false }, () => {
  test("ringkasan memuat keputusan dan tugas lengkap untuk setiap agent", () => {
    const plans = buildStandupSummaryTaskPlans({
      agents,
      decision: "  Rilis menunggu verifikasi Sam.  ",
      assignments: {
        "agent-elsa": "  Susun laporan hasil.  ",
        "agent-sam": "",
      },
    });

    assert.equal(plans.length, 2);
    assert.equal(plans[0].agentId, "agent-elsa");
    assert.equal(plans[0].title, "Standup: Susun laporan hasil.");
    assert.match(plans[0].description, /Keputusan Owner:\nRilis menunggu verifikasi Sam\./);
    assert.match(plans[0].description, /Tugas untuk Elsa:\nSusun laporan hasil\./);
    assert.match(plans[0].description, /- Sam: Tidak ada tugas baru\./);
    assert.match(plans[1].description, /Tugas untuk Sam:\nTidak ada tugas baru\./);
    assert.match(plans[1].description, /- Elsa: Susun laporan hasil\./);
    assert.ok(plans.every((plan) => plan.title.length <= 200 && plan.description.length <= 2000));
    assert.throws(
      () =>
        buildStandupSummaryTaskPlans({
          agents: Array.from({ length: 4 }, (_, index) => ({
            id: `agent-${index}`,
            name: `Nama agent panjang ${"x".repeat(100)}`,
          })),
          decision: "x".repeat(700),
          assignments: Object.fromEntries(
            Array.from({ length: 4 }, (_, index) => [`agent-${index}`, "x".repeat(180)])
          ),
        }),
      /Ringkasan terlalu panjang/
    );
    for (const plan of plans) {
      assert.doesNotMatch(`${plan.title}\n${plan.description}`, /[\u2013\u2014]/);
    }
  });

  test("tombol mengirim keputusan dan tugas ke inbox semua agent, termasuk yang offline", async () => {
    const initialData = {
      agents: mergeStandupAgents(
        agents,
        [healthItem(agents[0], { status: "connected", reason: null })]
      ),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    await withRoomHarness(initialData, async ({ click, setValue, container, fetchCalls }) => {
      assert.equal(container.querySelector('[data-testid="standup-summary-project"]').value, "project-standup");
      assert.equal(container.querySelector('[data-testid="standup-summary-send"]').disabled, true);
      await setValue('[data-testid="standup-summary-decision"]', "Fokus verifikasi sebelum rilis.");
      await setValue('[data-testid="standup-summary-task-elsa"]', "Tulis laporan akhir.");
      await setValue('[data-testid="standup-summary-task-sam"]', "Verifikasi build lokal.");
      assert.match(container.querySelector('[data-testid="standup-summary-preview"]').textContent, /Fokus verifikasi sebelum rilis\./);
      assert.match(container.querySelector('[data-testid="standup-summary-preview"]').textContent, /Sam: Verifikasi build lokal\./);
      await click('[data-testid="standup-summary-send"]');

      const requests = fetchCalls.filter((call) => call.method === "POST" && call.url.startsWith("/api/projects/"));
      assert.equal(requests.length, 2);
      assert.ok(requests.every((call) => call.url === "/api/projects/project-standup/tasks"));
      const bodies = requests.map((call) => JSON.parse(call.options.body));
      assert.deepEqual(bodies.map((body) => body.agentId), ["agent-elsa", "agent-sam"]);
      assert.equal(bodies[0].title, "Standup: Tulis laporan akhir.");
      assert.equal(bodies[1].title, "Standup: Verifikasi build lokal.");
      for (const body of bodies) {
        assert.match(body.description, /Fokus verifikasi sebelum rilis\./);
        assert.match(body.description, /Tugas semua agent:/);
        assert.equal(body.priority, "medium");
      }
      assert.equal(container.querySelector('[data-testid="standup-summary-status-elsa"]').getAttribute("data-delivery-status"), "sent");
      assert.equal(container.querySelector('[data-testid="standup-summary-status-sam"]').getAttribute("data-delivery-status"), "sent");
      assert.equal(container.querySelector('[data-testid="standup-summary-status-sam"]').getAttribute("data-task-id"), "task-agent-sam");
      assert.match(container.querySelector('[data-testid="standup-summary-result"]').textContent, /inbox semua agent/);
      assert.equal(container.querySelector('[data-testid="standup-summary-send"]').disabled, true);
      await click('[data-testid="standup-summary-send"]');
      assert.equal(fetchCalls.filter((call) => call.method === "POST" && call.url.startsWith("/api/projects/")).length, 2);
      assert.doesNotMatch(container.querySelector('[data-testid="standup-closing"]').textContent, /[\u2013\u2014]/);
    });
  });

  test("kegagalan satu agent tidak menggandakan hasil yang sudah terkirim saat dicoba lagi", async () => {
    const initialData = {
      agents: mergeStandupAgents(agents, []),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    let elsaAttempts = 0;
    let samAttempts = 0;
    await withRoomHarness(initialData, async ({ click, setValue, container, fetchCalls }) => {
      await setValue('[data-testid="standup-summary-decision"]', "Keputusan dicatat untuk semua.");
      await setValue('[data-testid="standup-summary-task-elsa"]', "Perbaiki catatan.");
      await setValue('[data-testid="standup-summary-task-sam"]', "Periksa hasil.");
      await click('[data-testid="standup-summary-send"]');

      assert.equal(elsaAttempts, 1);
      assert.equal(samAttempts, 1);
      assert.equal(container.querySelector('[data-testid="standup-summary-status-elsa"]').getAttribute("data-delivery-status"), "error");
      assert.match(container.querySelector('[data-testid="standup-summary-status-elsa"]').parentElement.parentElement.textContent, /Inbox agent belum tersedia/);
      assert.equal(container.querySelector('[data-testid="standup-summary-status-sam"]').getAttribute("data-delivery-status"), "sent");
      assert.match(container.querySelector('[data-testid="standup-summary-result"]').textContent, /Sebagian hasil belum terkirim/);
      assert.equal(container.querySelector('[data-testid="standup-summary-task-sam"]').disabled, true);
      assert.equal(container.querySelector('[data-testid="standup-summary-task-elsa"]').disabled, false);

      await click('[data-testid="standup-summary-send"]');
      assert.equal(elsaAttempts, 2);
      assert.equal(samAttempts, 1);
      const requests = fetchCalls.filter((call) => call.method === "POST" && call.url.startsWith("/api/projects/"));
      assert.equal(requests.length, 3);
      assert.equal(container.querySelector('[data-testid="standup-summary-status-elsa"]').getAttribute("data-delivery-status"), "sent");
      assert.match(container.querySelector('[data-testid="standup-summary-result"]').textContent, /inbox semua agent/);
    }, {
      createTask: ({ body }) => {
        if (body.agentId === "agent-elsa") {
          elsaAttempts += 1;
          if (elsaAttempts === 1) {
            return { ok: false, status: 500, error: "Inbox agent belum tersedia." };
          }
        } else {
          samAttempts += 1;
        }
        return {};
      },
    });
  });

  test("pengiriman diblokir dengan pesan jelas bila tidak ada proyek yang memuat semua agent", async () => {
    const initialData = {
      agents: mergeStandupAgents(agents, []),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    await withRoomHarness(initialData, async ({ setValue, container, fetchCalls }) => {
      await setValue('[data-testid="standup-summary-decision"]', "Keputusan menunggu keanggotaan proyek.");
      assert.equal(container.querySelector('[data-testid="standup-summary-project"]').value, "");
      assert.match(container.querySelector('[data-testid="standup-summary-project-ineligible"]').textContent, /seluruh peserta sebagai anggota/);
      assert.equal(container.querySelector('[data-testid="standup-summary-send"]').disabled, true);
      assert.equal(fetchCalls.filter((call) => call.method === "POST" && call.url.startsWith("/api/projects/")).length, 0);
    }, {
      projects: [
        { id: "project-partial", code: STANDUP_SUMMARY_PROJECT_CODE, name: "Ruang Standup Video Call", status: "active", member_agent_ids: [agents[0].id] },
      ],
    });
  });

  test("proyek standup dipilih otomatis dan agent tanpa tugas tetap mendapat ringkasan", async () => {
    const initialData = {
      agents: mergeStandupAgents([agents[0]], []),
      checkedAt: "2026-12-05T02:00:00.000Z",
      error: null,
    };
    await withRoomHarness(initialData, async ({ click, setValue, container, fetchCalls }) => {
      const select = container.querySelector('[data-testid="standup-summary-project"]');
      assert.equal(select.value, "project-standup");
      assert.equal(select.querySelectorAll("option").length, 2);
      await setValue('[data-testid="standup-summary-decision"]', "Tidak ada pekerjaan tambahan hari ini.");
      await click('[data-testid="standup-summary-send"]');
      const request = fetchCalls.find((call) => call.method === "POST" && call.url.startsWith("/api/projects/"));
      const body = JSON.parse(request.options.body);
      assert.equal(body.title, "Ringkasan standup untuk Elsa");
      assert.match(body.description, /Tugas untuk Elsa:\nTidak ada tugas baru\./);
      assert.equal(container.querySelector('[data-testid="standup-summary-status-elsa"]').getAttribute("data-delivery-status"), "sent");
    }, {
      projects: [
        { id: "project-other", code: "PRJ-LAIN-1234", name: "Proyek Lain", status: "active", member_agent_ids: [] },
        { id: "project-standup", code: STANDUP_SUMMARY_PROJECT_CODE, name: "Ruang Standup Video Call", status: "active", member_agent_ids: [agents[0].id] },
      ],
    });
  });
});

describe("render ruangan Fase 1 dan Fase 2", () => {
  const fourAgents = [
    ...agents,
    { ...agents[0], id: "agent-deva", slug: "deva", name: "Deva" },
    { ...agents[0], id: "agent-lulu", slug: "lulu", name: "Lulu" },
  ];
  const roomAgents = mergeStandupAgents(
    fourAgents,
    [
      healthItem(agents[0], { status: "connected", reason: null }),
      healthItem(agents[1], { status: "idle", reason: null }),
    ],
    Date.parse("2026-12-05T02:00:00.000Z")
  );

  test("merender Owner, empat tile agent, kamera, dan link ruangan", () => {
    const html = renderToStaticMarkup(
      createElement(StandupRoom, {
        ownerName: "Owner Muse",
        initialData: {
          agents: roomAgents,
          checkedAt: "2026-12-05T02:00:00.000Z",
          error: null,
        },
      })
    );

    assert.match(html, /data-testid="standup-owner-tile"/);
    assert.match(html, /data-testid="standup-owner-video"/);
    assert.match(html, /data-testid="standup-camera-toggle"/);
    assert.match(html, /data-testid="standup-copy-link"/);
    for (const slug of ["elsa", "sam", "deva", "lulu"]) {
      assert.match(html, new RegExp(`data-testid="standup-agent-tile-${slug}"`));
    }
    assert.match(html, />Offline</);
    assert.match(html, />Diam</);
    assert.match(html, />Terhubung</);
    assert.doesNotMatch(html, /[\u2014\u2013]/);
  });

  test("menyediakan timer, lantai, mikrofon, dan fallback ketik", () => {
    const html = renderToStaticMarkup(
      createElement(StandupRoom, {
        ownerName: "Owner Muse",
        initialData: {
          agents: roomAgents,
          checkedAt: "2026-12-05T02:00:00.000Z",
          error: null,
        },
      })
    );

    assert.match(html, /data-testid="standup-timer"/);
    assert.match(html, />10:00</);
    assert.match(html, /data-testid="standup-floor-start"/);
    assert.match(html, /data-testid="standup-floor-all"/);
    assert.match(html, /data-testid="standup-floor-stop"/);
    assert.match(html, /data-testid="standup-speech-toggle"/);
    assert.match(html, /Suara jawaban agent/);
    assert.match(html, /Transkrip tetap tersedia/);
    assert.match(html, /data-testid="standup-messages-refresh"/);
    assert.match(html, /data-testid="standup-microphone-toggle"/);
    assert.match(html, /data-testid="standup-typed-input"/);
    assert.match(html, /data-testid="standup-typed-save"/);
    assert.match(html, /data-testid="standup-transcript-empty"/);
    assert.match(html, /Semua agent diam/);
    assert.match(html, /Agent lain tetap diam/);
    assert.doesNotMatch(html, /[\u2013\u2014]/);
  });

  test("agent offline tidak mendapat tombol giliran", () => {
    const html = renderToStaticMarkup(
      createElement(StandupRoom, {
        ownerName: "Owner Muse",
        initialData: {
          agents: roomAgents,
          checkedAt: "2026-12-05T02:00:00.000Z",
          error: null,
        },
      })
    );
    assert.match(html, /data-testid="standup-floor-select-elsa"/);
    assert.doesNotMatch(html, /data-testid="standup-floor-select-sam"/);
    assert.doesNotMatch(html, /data-testid="standup-floor-select-deva"/);
    assert.match(html, /<option value="agent-elsa">Elsa • Agent Muse<\/option>/);
    assert.doesNotMatch(html, /<option value="agent-sam">/);
  });

  test("tidak mengarang tile saat data agent kosong atau gagal", () => {
    const html = renderToStaticMarkup(
      createElement(StandupRoom, {
        ownerName: "Owner Muse",
        initialData: { agents: [], checkedAt: "2026-12-05T02:00:00.000Z", error: "Gagal" },
      })
    );
    assert.match(html, /Baru 0 dari 4 agent aktif/);
    assert.match(html, /Sebagian sinyal kesehatan atau kehadiran belum dapat dimuat/);
    assert.doesNotMatch(html, /standup-agent-tile-/);
  });
});

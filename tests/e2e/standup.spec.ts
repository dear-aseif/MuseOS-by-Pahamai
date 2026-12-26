import { expect, test } from "@playwright/test";
import {
  loginOwnerAndOpenRoom,
  startStandupHarness,
  type StandupHarness,
} from "./harness.ts";

const replies: Record<string, string> = {
  elsa: "Elsa selesai menyiapkan jalur penerimaan, tidak ada hambatan.",
  sam: "Sam selesai memeriksa worker lokal, tidak ada hambatan.",
  deva: "Deva selesai memeriksa empat giliran, tidak ada hambatan.",
  lulu: "Lulu selesai menyiapkan ringkasan, tidak ada hambatan.",
};

const assignments: Record<string, string> = {
  elsa: "Verifikasi kehadiran agent pada penerimaan.",
  sam: "Verifikasi build worker dan pengiriman.",
  deva: "Periksa hasil E2E dan keempat inbox.",
  lulu: "Siapkan catatan hasil penerimaan Owner.",
};

let harness: StandupHarness | undefined;
let turnRequests: string[] = [];

test.beforeAll(async () => {
  harness = await startStandupHarness();
});

test.afterAll(async () => {
  await harness?.close();
});

test("E2E penuh Fase 5 dari login sampai empat ringkasan masuk inbox", async ({ page }) => {
  test.setTimeout(180_000);
  if (!harness) throw new Error("Harness lokal belum siap.");
  const localHarness = harness;
  turnRequests = [];
  const browserErrors: string[] = [];

  page.on("pageerror", (error) => browserErrors.push(error.message));
  await page.addInitScript(() => {
    class TestRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      onresult: unknown = null;
      onerror: unknown = null;
      onend: unknown = null;
      start() {}
      stop() {
        if (typeof this.onend === "function") this.onend();
      }
    }
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: TestRecognition,
    });

    const utterances: Array<{ text: string; lang: string; pitch: number; rate: number }> = [];
    Object.defineProperty(window, "__standupTestUtterances", {
      configurable: true,
      value: utterances,
    });
    class TestUtterance {
      text: string;
      lang = "";
      pitch = 1;
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: TestUtterance,
    });
    let cancelled = false;
    const synthesis = {
      getVoices: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
      cancel: () => {
        cancelled = true;
      },
      speak: (utterance: {
        text: string;
        lang: string;
        pitch: number;
        rate: number;
        onstart: (() => void) | null;
        onend: (() => void) | null;
      }) => {
        utterances.push({
          text: utterance.text,
          lang: utterance.lang,
          pitch: utterance.pitch,
          rate: utterance.rate,
        });
        cancelled = false;
        setTimeout(() => {
          if (cancelled) return;
          utterance.onstart?.();
        }, 10);
        setTimeout(() => {
          if (cancelled) return;
          utterance.onend?.();
        }, 1500);
      },
    };
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: synthesis,
    });
  });
  await page.context().grantPermissions(["camera", "microphone"], {
    origin: localHarness.baseUrl,
  });

  await loginOwnerAndOpenRoom(page, localHarness);
  await expect(page.getByTestId("standup-grid").locator("article")).toHaveCount(5);
  await expect(page.getByTestId("standup-connected-count")).toHaveText("4 dari 4 agent terhubung");
  for (const agent of localHarness.agents) {
    await expect(page.getByTestId(`standup-agent-tile-${agent.slug}`)).toHaveAttribute("data-health-status", "connected");
    await expect(page.getByTestId(`standup-agent-tile-${agent.slug}`)).toContainText(agent.division);
  }

  await page.getByTestId("standup-camera-toggle").click();
  await expect(page.getByTestId("standup-owner-tile")).toHaveAttribute("data-camera-state", "active");
  await expect.poll(() => page.getByTestId("standup-owner-video").evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(0);
  await page.getByTestId("standup-timer-toggle").click();
  await expect(page.getByTestId("standup-timer")).toContainText("Timer berjalan");
  await page.getByTestId("standup-typed-input").fill("Standup penerimaan dimulai. Semua agent menjawab satu per satu.");
  await page.getByTestId("standup-typed-save").click();
  await expect(page.getByTestId("standup-transcript-list")).toContainText("Ketikan Owner");
  await expect(page.getByTestId("standup-transcript-list")).toContainText("Standup penerimaan dimulai.");

  await page.getByTestId("standup-floor-question").fill("Apa hasil kerja dan hambatan untuk penerimaan hari ini?");
  await page.getByTestId("standup-floor-all").click();
  await expect(page.getByTestId("standup-floor-select-elsa")).toBeDisabled();
  await expect(page.getByTestId("standup-floor-start")).toBeDisabled();

  for (let index = 0; index < localHarness.agents.length; index += 1) {
    const agent = localHarness.agents[index];
    const tile = page.getByTestId(`standup-agent-tile-${agent.slug}`);
    await expect(tile).toHaveAttribute("data-floor-state", "speaking", { timeout: 20_000 });
    await expect.poll(() => turnRequests.length, { timeout: 20_000 }).toBe(index + 1);
    const request = JSON.parse(turnRequests[index]) as { agent_id: string; turn_id: string };
    expect(request.agent_id).toBe(agent.id);
    await localHarness.sendAgentMessage(agent, `[Standup ${request.turn_id}] ${replies[agent.slug]}`);
    const transcriptEntry = page.locator(`[data-testid="standup-transcript-list"] li[data-speaker="${agent.name}"]`);
    await expect(transcriptEntry).toHaveCount(1, { timeout: 20_000 });
    await expect(transcriptEntry).toContainText(replies[agent.slug]);
    await expect(transcriptEntry).toContainText("Transkrip jawaban");
    await expect(tile).toHaveAttribute("data-speaking", "true", { timeout: 20_000 });
    await expect(tile).toHaveAttribute("data-speaking", "false", { timeout: 20_000 });
    await expect(transcriptEntry).not.toContainText(`[Standup ${request.turn_id}]`);
  }

  await expect(page.getByTestId("standup-floor-status")).toHaveText("Semua agent diam", { timeout: 20_000 });
  expect(turnRequests).toHaveLength(4);
  expect(JSON.parse(turnRequests[0]).turn_id).not.toBe(JSON.parse(turnRequests[1]).turn_id);
  expect(await page.evaluate(() => (window as unknown as {
    __standupTestUtterances: Array<{ text: string; lang: string; pitch: number; rate: number }>;
  }).__standupTestUtterances.map((item) => item.text))).toEqual(localHarness.agents.map((agent) => replies[agent.slug]));
  expect(await page.evaluate(() => (window as unknown as {
    __standupTestUtterances: Array<{ lang: string }>;
  }).__standupTestUtterances.every((item) => item.lang === "id-ID"))).toBe(true);
  await expect(page.getByTestId("standup-transcript-list").locator("li[data-source='agent']")).toHaveCount(4);
  await expect(page.getByTestId("standup-speech-status")).toContainText("Suara siap");

  const decision = "E2E lokal lulus. Owner melanjutkan penerimaan bersama empat agent.";
  await expect(page.getByTestId("standup-summary-project")).toHaveValue(localHarness.projectId);
  await page.getByTestId("standup-summary-decision").fill(decision);
  for (const agent of localHarness.agents) {
    await page.getByTestId(`standup-summary-task-${agent.slug}`).fill(assignments[agent.slug]);
  }
  await expect(page.getByTestId("standup-summary-preview")).toContainText(decision);
  const taskRequests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith(`/api/projects/${localHarness.projectId}/tasks`)) {
      taskRequests.push(request.postData() ?? "");
    }
  });
  await page.getByTestId("standup-summary-send").click();
  await expect(page.getByTestId("standup-summary-result")).toContainText("Ringkasan terkirim ke inbox semua agent.");
  for (const agent of localHarness.agents) {
    await expect(page.getByTestId(`standup-summary-status-${agent.slug}`)).toHaveAttribute("data-delivery-status", "sent");
    const inbox = await localHarness.readInbox(agent);
    expect(inbox.unreadCount).toBe(1);
    const items = inbox.items as Array<{ source_type: string; task_id: string; task: { title: string } | null }>;
    expect(items).toHaveLength(1);
    expect(items[0].source_type).toBe("task");
    expect(items[0].task?.title).toContain(agent.slug === "lulu" ? "Siapkan catatan" : assignments[agent.slug].split(" ").slice(0, 2).join(" "));
    await expect(page.getByTestId(`standup-summary-status-${agent.slug}`)).toHaveAttribute("data-task-id", items[0].task_id);
  }
  expect(taskRequests).toHaveLength(4);
  for (let index = 0; index < localHarness.agents.length; index += 1) {
    const agent = localHarness.agents[index];
    const body = JSON.parse(taskRequests[index]) as { agentId: string; description: string };
    expect(body.agentId).toBe(agent.id);
    expect(body.description).toContain(decision);
    expect(body.description).toContain(`Tugas untuk ${agent.name}:`);
    expect(body.description).toContain(assignments[agent.slug]);
    for (const other of localHarness.agents) {
      expect(body.description).toContain(`- ${other.name}: ${assignments[other.slug]}`);
    }
  }

  await page.getByTestId("standup-camera-toggle").click();
  await expect(page.getByTestId("standup-owner-tile")).toHaveAttribute("data-camera-state", "off");
  expect(browserErrors).toEqual([]);
});

test.beforeEach(async ({ page }) => {
  await page.route("**/api/standup/messages", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await route.continue();
      return;
    }
    const body = request.postDataJSON() as { action?: string };
    if (body.action === "start") turnRequests.push(request.postData() ?? "");
    await route.continue();
  });
});

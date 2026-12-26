import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  loginOwnerAndOpenRoom,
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

test("ruangan siap untuk penerimaan Owner bersama empat agent", async ({ page }, testInfo) => {
  if (!harness) throw new Error("Harness penerimaan belum siap.");
  const localHarness = harness;
  await page.addInitScript(() => {
    class AcceptanceRecognition {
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
      value: AcceptanceRecognition,
    });
    class AcceptanceUtterance {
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
      value: AcceptanceUtterance,
    });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        cancel: () => {},
        speak: (utterance: { onstart: (() => void) | null; onend: (() => void) | null }) => {
          setTimeout(() => utterance.onstart?.(), 10);
          setTimeout(() => utterance.onend?.(), 80);
        },
      },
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
  }
  await expect(page.getByTestId("standup-summary-project")).toHaveValue(localHarness.projectId);
  await page.getByTestId("standup-camera-toggle").click();
  await expect(page.getByTestId("standup-owner-tile")).toHaveAttribute("data-camera-state", "active");
  await page.getByTestId("standup-timer-toggle").click();
  await expect(page.getByTestId("standup-timer")).toContainText("Timer berjalan");
  await page.getByTestId("standup-floor-question").fill("Apa hasil kerja, rencana berikutnya, dan hambatan hari ini?");
  await page.getByTestId("standup-typed-input").fill("Ruang penerimaan siap. Owner dapat mulai dengan meminta kabar semua agent.");
  await page.getByTestId("standup-typed-save").click();
  await expect(page.getByTestId("standup-transcript-list")).toContainText("Ruang penerimaan siap.");
  await page.getByTestId("standup-floor-all").scrollIntoViewIfNeeded();

  const artifactDir = path.join(testInfo.project.outputDir, "penerimaan");
  await mkdir(artifactDir, { recursive: true });
  await page.screenshot({ path: path.join(artifactDir, "ruangan-owner-4-agent.png"), fullPage: true });
  await testInfo.attach("penerimaan-lokal.json", {
    body: JSON.stringify({
      mode: "lokal terisolasi, bukan produksi",
      roomPath: "/standup",
      agents: localHarness.agents.map(({ slug, name, division }) => ({ slug, name, division })),
      projectId: localHarness.projectId,
      readyChecks: [
        "Owner masuk melalui formulir login",
        "Lima tile tampil dalam satu ruangan",
        "Empat agent terhubung dari data kesehatan lokal",
        "Kamera browser tiruan aktif",
        "Timer sepuluh menit berjalan",
        "Proyek penerimaan siap untuk ringkasan",
      ],
      ownerSteps: [
        "Buka /standup setelah login Owner pada deployment yang diverifikasi Sam.",
        "Izinkan kamera dan mikrofon browser, lalu mulai timer sepuluh menit.",
        "Isi pertanyaan dan klik Minta kabar semua.",
        "Pastikan Elsa, Sam, Deva, dan Lulu menjawab bergiliran melalui API agent masing-masing.",
        "Isi keputusan dan tugas, lalu klik Kirim hasil ke inbox.",
        "Periksa empat inbox dan simpan bukti penerimaan.",
      ],
    }, null, 2),
    contentType: "application/json",
  });
  await testInfo.attach("ruangan-owner-4-agent.png", {
    path: path.join(artifactDir, "ruangan-owner-4-agent.png"),
    contentType: "image/png",
  });
});

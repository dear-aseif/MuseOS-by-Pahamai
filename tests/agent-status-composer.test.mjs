import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  agentDisplayStatusLabel,
  computeAgentDisplayStatus,
} from "../src/lib/workspace/agent-status.ts";
import { shouldSendOnEnter } from "../src/lib/composer.ts";
import {
  DICTATION_SILENCE_TIMEOUT_MS,
  getDictationErrorMessage,
} from "../src/lib/browser-speech.ts";
import { buildOwnMessageReadStatusText } from "../src/lib/workspace/channel-activity.ts";

const NOW = new Date("2026-12-15T00:30:00.000Z");
const ago = (seconds) => new Date(NOW.getTime() - seconds * 1000).toISOString();

describe("status agent jujur", () => {
  test("aktivitas segar berarti Bekerja", () => {
    const status = computeAgentDisplayStatus({
      hasActiveToken: true,
      latestAgentSignalAt: ago(30),
      lastActivityState: "working",
      lastActivityAt: ago(30),
      now: NOW,
    });
    assert.equal(status, "working");
    assert.equal(agentDisplayStatusLabel(status), "Bekerja");
  });

  test("sinyal doorbell segar tanpa aktivitas berarti Siaga", () => {
    const status = computeAgentDisplayStatus({
      hasActiveToken: true,
      latestAgentSignalAt: ago(60),
      lastActivityState: "idle",
      lastActivityAt: ago(3600),
      now: NOW,
    });
    assert.equal(status, "standby");
    assert.equal(agentDisplayStatusLabel(status), "Siaga");
  });

  test("aktivitas lama tidak lagi berarti Bekerja", () => {
    const status = computeAgentDisplayStatus({
      hasActiveToken: true,
      latestAgentSignalAt: ago(60),
      lastActivityState: "working",
      lastActivityAt: ago(600),
      now: NOW,
    });
    assert.equal(status, "standby");
  });

  test("sinyal basi berarti Tidak terhubung", () => {
    const status = computeAgentDisplayStatus({
      hasActiveToken: true,
      latestAgentSignalAt: ago(3600),
      lastActivityState: null,
      lastActivityAt: null,
      now: NOW,
    });
    assert.equal(status, "disconnected");
    assert.equal(agentDisplayStatusLabel(status), "Tidak terhubung");
  });

  test("tanpa token aktif berarti Tidak terhubung walau ada sinyal lama", () => {
    const status = computeAgentDisplayStatus({
      hasActiveToken: false,
      latestAgentSignalAt: ago(60),
      lastActivityState: "idle",
      lastActivityAt: ago(60),
      now: NOW,
    });
    assert.equal(status, "disconnected");
  });

  test("tanpa sinyal sama sekali berarti Tidak terhubung", () => {
    const status = computeAgentDisplayStatus({
      hasActiveToken: true,
      latestAgentSignalAt: null,
      lastActivityState: null,
      lastActivityAt: null,
      now: NOW,
    });
    assert.equal(status, "disconnected");
  });
});

describe("Enter di composer", () => {
  const base = { key: "Enter", shiftKey: false, isComposing: false };

  test("desktop: Enter mengirim", () => {
    assert.equal(
      shouldSendOnEnter({ ...base, isTouchPrimary: false }),
      true
    );
  });

  test("mobile: Enter membuat baris baru, bukan mengirim", () => {
    assert.equal(
      shouldSendOnEnter({ ...base, isTouchPrimary: true }),
      false
    );
  });

  test("Shift+Enter dan komposisi tidak pernah mengirim", () => {
    assert.equal(
      shouldSendOnEnter({ ...base, shiftKey: true, isTouchPrimary: false }),
      false
    );
    assert.equal(
      shouldSendOnEnter({ ...base, isComposing: true, isTouchPrimary: false }),
      false
    );
  });

  test("tombol lain tidak mengirim", () => {
    assert.equal(
      shouldSendOnEnter({ ...base, key: "a", isTouchPrimary: false }),
      false
    );
  });
});

describe("pesan error mikrofon", () => {
  test("izin ditolak diarahkan memeriksa izin browser", () => {
    assert.match(getDictationErrorMessage("not-allowed"), /izin mikrofon/);
  });

  test("tidak ada suara dibedakan dari izin", () => {
    assert.match(getDictationErrorMessage("no-speech"), /tidak terdengar/);
  });

  test("dikte mati sendiri sesudah 5 detik diam", () => {
    assert.equal(DICTATION_SILENCE_TIMEOUT_MS, 5000);
    const chat = readFileSync(
      new URL("../src/components/channel-chat.tsx", import.meta.url),
      "utf8"
    );
    assert.match(chat, /armDictationSilenceTimer/);
    assert.match(chat, /chat\.listening/);
    const i18n = readFileSync(
      new URL("../src/lib/i18n.ts", import.meta.url),
      "utf8"
    );
    assert.match(i18n, /berhenti sendiri sesudah 5 detik diam/);
  });

  test("layanan pengenal suara browser yang tidak ada dijelaskan jujur", () => {
    assert.match(getDictationErrorMessage("service-not-allowed"), /Chrome/);
    assert.match(getDictationErrorMessage("network"), /Chrome/);
  });

  test("header keamanan mengizinkan mikrofon situs sendiri", () => {
    const config = readFileSync(
      new URL("../next.config.ts", import.meta.url),
      "utf8"
    );
    assert.match(config, /microphone=\(self\)/);
    assert.doesNotMatch(config, /microphone=\(\)/);
  });
});

describe("status baca minimal pesan pengguna", () => {
  test("sudah terbaca menyebut nama agent dan jamnya", () => {
    assert.equal(
      buildOwnMessageReadStatusText([
        { agentName: "Sam", readTimeWita: "10.31" },
      ]),
      "Pesan terbaca oleh Sam 10.31"
    );
  });

  test("belum terbaca ditulis nyaman untuk user", () => {
    assert.equal(
      buildOwnMessageReadStatusText([]),
      "Pesan terkirim, menunggu balasan agent"
    );
  });

  test("beberapa agent terbaca semua disebut", () => {
    assert.equal(
      buildOwnMessageReadStatusText([
        { agentName: "Elsa", readTimeWita: "10.30" },
        { agentName: "Sam", readTimeWita: "10.31" },
      ]),
      "Pesan terbaca oleh Elsa 10.30, Sam 10.31"
    );
  });
});

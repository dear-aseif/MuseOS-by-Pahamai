import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_DISPLAY_SEPARATOR,
  AGENT_PLATFORM_PRESETS,
  cleanAgentBaseName,
  formatActorDisplayName,
  formatAgentDisplayName,
  formatAgentDmLabel,
  getAgentDisplayParts,
  getAgentPlatform,
  getAgentPlatformLabel,
  isMissingPlatformColumnError,
  normalizeAgentPlatform,
  stripPlatformFromSelect,
} from "../src/lib/workspace/agent-display-name.ts";

describe("agent-display-name helper", () => {
  test("memakai pemisah bullet • dan urutan Agent <Platform>", () => {
    assert.equal(AGENT_DISPLAY_SEPARATOR, "•");
    assert.equal(formatAgentDisplayName({ name: "Sam", slug: "sam" }), "Sam • Agent Muse");
    assert.equal(formatAgentDisplayName({ name: "Elsa", slug: "elsa" }), "Elsa • Agent Muse");
    assert.equal(formatAgentDisplayName({ name: "Deva", slug: "deva" }), "Deva • Agent Muse");
    assert.equal(formatAgentDisplayName({ name: "Lulu", slug: "lulu" }), "Lulu • Agent Muse");
  });

  test("Hermes Agent tidak dobel, dan nama baru pada slug hermes-agent tetap Hermes", () => {
    assert.equal(
      formatAgentDisplayName({ name: "Hermes Agent", slug: "hermes-agent" }),
      "Hermes • Agent Hermes"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Hermes", slug: "hermes" }),
      "Hermes • Agent Hermes"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Leo", slug: "hermes-agent" }),
      "Leo • Agent Hermes"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Hermes Agent" }),
      "Hermes • Agent Hermes"
    );
  });

  test("menurunkan platform case-insensitive dari slug atau nama", () => {
    assert.equal(getAgentPlatform({ name: "Sam", slug: "sam" }), "Muse");
    assert.equal(getAgentPlatform({ name: "Leo", slug: "HERMES-01" }), "Hermes");
    assert.equal(getAgentPlatform({ name: "My Hermes Bot", slug: "custom" }), "Hermes");
    assert.equal(getAgentPlatformLabel({ name: "Sam", slug: "sam" }), "Agent Muse");
    assert.equal(getAgentPlatformLabel({ name: "Leo", slug: "hermes-agent" }), "Agent Hermes");
  });

  test("idempoten terhadap format baru maupun format lama (· Muse Agent / · Hermes Agent)", () => {
    assert.equal(
      formatAgentDisplayName({ name: "Sam • Agent Muse", slug: "sam" }),
      "Sam • Agent Muse"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Sam · Muse Agent", slug: "sam" }),
      "Sam • Agent Muse"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Hermes · Hermes Agent", slug: "hermes-agent" }),
      "Hermes • Agent Hermes"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Hermes Agent • Agent Hermes", slug: "hermes-agent" }),
      "Hermes • Agent Hermes"
    );
  });

  test("membersihkan awalan Operator dan spasi berlebih", () => {
    assert.equal(cleanAgentBaseName("Operator Sam"), "Sam");
    assert.equal(cleanAgentBaseName("Operator Hermes Agent"), "Hermes");
    assert.equal(cleanAgentBaseName("  Operator   Deva  "), "Deva");
    assert.equal(cleanAgentBaseName("Agent"), "Agent");
    assert.equal(cleanAgentBaseName("   "), "Agent");
  });

  test("getAgentDisplayParts memisahkan nama dasar dan label platform untuk styling", () => {
    assert.deepEqual(
      getAgentDisplayParts({ name: "Hermes Agent", slug: "hermes-agent" }),
      {
        baseName: "Hermes",
        platform: "Hermes",
        platformLabel: "Agent Hermes",
        fullName: "Hermes • Agent Hermes",
      }
    );
  });

  test("formatActorDisplayName menjaga nama Owner dan memformat agent/operator", () => {
    assert.equal(
      formatActorDisplayName({
        agent: { name: "Sam", slug: "sam" },
        user: { full_name: "Owner Utama", role: "owner" },
      }),
      "Owner Utama"
    );
    assert.equal(
      formatActorDisplayName({
        agent: { name: "Sam", slug: "sam" },
        user: { full_name: "Operator Sam", role: "operator" },
      }),
      "Sam • Agent Muse"
    );
    assert.equal(
      formatActorDisplayName({
        agent: { name: "Leo", slug: "hermes-agent" },
        user: { full_name: "Operator Leo", role: "operator" },
      }),
      "Leo • Agent Hermes"
    );
    assert.equal(
      formatActorDisplayName({
        agent: null,
        user: { full_name: "Operator Sam", role: "operator" },
      }),
      "Sam • Agent Muse"
    );
    assert.equal(
      formatActorDisplayName({
        agent: null,
        user: { full_name: "Operator Hermes Agent", role: null },
      }),
      "Hermes • Agent Hermes"
    );
    assert.equal(
      formatActorDisplayName({
        agent: null,
        user: { full_name: "Budi Santoso", role: null },
      }),
      "Budi Santoso"
    );
    assert.equal(
      formatActorDisplayName({ agent: null, user: null, fallback: "Sistem" }),
      "Sistem"
    );
  });

  test("formatAgentDmLabel menggabungkan peserta DM antar agent dengan &", () => {
    assert.equal(
      formatAgentDmLabel(
        [
          { name: "Elsa", slug: "elsa" },
          { name: "Hermes Agent", slug: "hermes-agent" },
        ],
        "dm-fallback"
      ),
      "Elsa • Agent Muse & Hermes • Agent Hermes"
    );
    assert.equal(formatAgentDmLabel([], "dm-fallback"), "dm-fallback");
  });

  test("membaca kolom platform bila ada dan jatuh balik ke tebakan slug bila kosong", () => {
    assert.deepEqual([...AGENT_PLATFORM_PRESETS], ["Muse", "Hermes", "OpenClaw"]);
    assert.equal(
      formatAgentDisplayName({ name: "Raka", slug: "raka", platform: "OpenClaw" }),
      "Raka • Agent OpenClaw"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Nova", slug: "nova", platform: "Claude Code" }),
      "Nova • Agent Claude Code"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Leo", slug: "hermes-agent", platform: "Muse" }),
      "Leo • Agent Muse"
    );
    // Cadangan tebakan slug bila platform kosong (sebelum migrasi dijalankan Owner)
    assert.equal(
      formatAgentDisplayName({ name: "Leo", slug: "hermes-agent", platform: null }),
      "Leo • Agent Hermes"
    );
    assert.equal(
      formatAgentDisplayName({ name: "Sam", slug: "sam", platform: "   " }),
      "Sam • Agent Muse"
    );
  });

  test("normalizeAgentPlatform merapikan spasi dan menyamakan kapitalisasi preset", () => {
    assert.equal(normalizeAgentPlatform("muse"), "Muse");
    assert.equal(normalizeAgentPlatform("HERMES"), "Hermes");
    assert.equal(normalizeAgentPlatform("openclaw"), "OpenClaw");
    assert.equal(normalizeAgentPlatform("  Claude   Code  "), "Claude Code");
    assert.equal(normalizeAgentPlatform("   "), null);
    assert.equal(normalizeAgentPlatform(null), null);
  });

  test("idempoten untuk platform OpenClaw dan platform kustom", () => {
    assert.equal(
      formatAgentDisplayName({
        name: "Raka • Agent OpenClaw",
        slug: "raka",
        platform: "OpenClaw",
      }),
      "Raka • Agent OpenClaw"
    );
    assert.equal(
      formatAgentDisplayName({
        name: "Nova • Agent Claude Code",
        slug: "nova",
        platform: "Claude Code",
      }),
      "Nova • Agent Claude Code"
    );
  });

  test("helper fallback migrasi kolom platform bekerja aman", () => {
    assert.equal(isMissingPlatformColumnError({ code: "42703" }), true);
    assert.equal(isMissingPlatformColumnError({ code: "PGRST204" }), true);
    assert.equal(
      isMissingPlatformColumnError({ message: 'column agents.platform does not exist' }),
      true
    );
    assert.equal(isMissingPlatformColumnError({ code: "23505" }), false);
    assert.equal(isMissingPlatformColumnError(null), false);

    assert.equal(
      stripPlatformFromSelect("id, slug, name, platform, brand_color"),
      "id, slug, name, brand_color"
    );
  });
});

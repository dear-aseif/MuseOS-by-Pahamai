import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LOCALE,
  dictionaries,
  isLocale,
  translate,
} from "../src/lib/i18n.ts";
import { buildOwnMessageReadStatusText } from "../src/lib/workspace/channel-activity.ts";
import { getDictationErrorMessage } from "../src/lib/browser-speech.ts";

describe("kamus dua bahasa", () => {
  test("bawaan Indonesia untuk pasar lokal", () => {
    assert.equal(DEFAULT_LOCALE, "id");
    assert.equal(translate("id", "nav.activity"), "Aktivitas");
  });

  test("Inggris tersedia untuk permukaan prototype", () => {
    assert.equal(translate("en", "nav.activity"), "Activity");
    assert.equal(translate("en", "profile.signOut"), "Sign Out");
  });

  test("kedua bahasa punya kunci yang sama persis", () => {
    assert.deepEqual(
      Object.keys(dictionaries.en).sort(),
      Object.keys(dictionaries.id).sort()
    );
    for (const locale of ["id", "en"]) {
      for (const value of Object.values(dictionaries[locale])) {
        assert.ok(value.trim().length > 0);
      }
    }
  });

  test("dashboard dan chat dua bahasa dengan parameter", () => {
    assert.equal(translate("id", "dashboard.title"), "Dashboard Owner");
    assert.equal(translate("en", "dashboard.title"), "Owner Dashboard");
    assert.equal(
      translate("en", "chat.placeholderChannel", { name: "umum" }),
      "Write a message in #umum..."
    );
    assert.equal(
      translate("id", "dashboard.decisionsRemaining", { count: 2 }),
      "2 keputusan lain menunggu sesudah yang ini."
    );
    assert.equal(
      buildOwnMessageReadStatusText([], "en"),
      "Message sent, waiting for the agent's reply"
    );
    assert.equal(
      buildOwnMessageReadStatusText([]),
      "Pesan terkirim, menunggu balasan agent"
    );
    assert.match(getDictationErrorMessage("no-speech", "en"), /No voice/);
    assert.match(getDictationErrorMessage("no-speech"), /tidak terdengar/);
  });

  test("sidebar dan breadcrumb dua bahasa", () => {
    assert.equal(translate("id", "sidebar.general"), "Umum");
    assert.equal(translate("en", "sidebar.general"), "General");
    assert.equal(translate("en", "sidebar.divisions"), "Divisions");
    assert.equal(translate("en", "sidebar.routines"), "Routines");
    assert.equal(translate("en", "sidebar.projects"), "Projects");
    assert.equal(translate("en", "sidebar.directMessages"), "Direct Messages");
    assert.equal(translate("en", "sidebar.agentDms"), "Agent DMs");
    assert.equal(translate("en", "sidebar.channelGeneral"), "#general");
    assert.equal(translate("en", "sidebar.channelAnnouncements"), "#announcements");
    assert.equal(translate("id", "sidebar.channelGeneral"), "#ruang-umum");
    assert.equal(
      translate("en", "sidebar.noResultsFor", { query: "xyz" }),
      "No results for \u201cxyz\u201d."
    );
  });

  test("hanya id dan en yang diterima sebagai locale", () => {
    assert.equal(isLocale("id"), true);
    assert.equal(isLocale("en"), true);
    assert.equal(isLocale("fr"), false);
    assert.equal(isLocale(null), false);
  });
});

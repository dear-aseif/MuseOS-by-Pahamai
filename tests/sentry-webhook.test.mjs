import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildSentryApprovalTitle,
  buildSentryBriefingSummary,
  buildSentryChannelMessage,
  classifySentryCriticalCategory,
  computeSentrySignatureHex,
  extractSentryAlert,
  isSentryAlertCritical,
  normalizeSentryResource,
  sanitizeSentryUrl,
  verifySentrySignature,
} from "../src/lib/server/sentry-webhook.ts";

const encoder = new TextEncoder();

describe("sentry webhook verification & extraction", () => {
  test("verifikasi signature benar, salah, dan kosong", async () => {
    const secret = "client_secret_uji_sentry_123456";
    const raw = encoder.encode('{"action":"created","data":{"issue":{"id":"42"}}}');
    const validSig = await computeSentrySignatureHex(raw, secret);

    assert.equal(validSig.length, 64);
    assert.match(validSig, /^[0-9a-f]{64}$/);
    assert.equal(await verifySentrySignature(raw, validSig, secret), true);
    assert.equal(await verifySentrySignature(raw, "0".repeat(64), secret), false);
    assert.equal(await verifySentrySignature(raw, "", secret), false);
    assert.equal(await verifySentrySignature(raw, null, secret), false);
    assert.equal(await verifySentrySignature(raw, validSig, ""), false);
    assert.equal(await verifySentrySignature(raw, "bukan-hex", secret), false);
  });

  test("raw body wajib dipakai: reserialisasi JSON menghasilkan signature berbeda", async () => {
    const secret = "rahasia_client_sentry";
    const rawText = '{  "action" : "triggered",  "data": { "event": { "title": "Boom" } } }';
    const rawBytes = encoder.encode(rawText);
    const sigAtasRaw = await computeSentrySignatureHex(rawBytes, secret);

    const reserializedBytes = encoder.encode(JSON.stringify(JSON.parse(rawText)));

    assert.equal(await verifySentrySignature(rawBytes, sigAtasRaw, secret), true);
    assert.equal(
      await verifySentrySignature(reserializedBytes, sigAtasRaw, secret),
      false
    );
  });

  test("ekstraksi resource issue dan event_alert", async () => {
    const issuePayload = {
      action: "created",
      data: {
        issue: {
          id: "987654",
          title: "TypeError: Cannot read properties of undefined",
          culprit: "src/app/api/projects/route.ts",
          level: "error",
          permalink: "https://museos.sentry.io/issues/987654/",
          project: { slug: "museos-web" },
        },
      },
    };

    const issueAlert = await extractSentryAlert(issuePayload, "issue");
    assert.ok(issueAlert);
    assert.equal(issueAlert.dedupKey, "987654");
    assert.equal(issueAlert.sentryIssueId, "987654");
    assert.equal(issueAlert.projectSlug, "museos-web");
    assert.equal(issueAlert.level, "error");
    assert.equal(issueAlert.culprit, "src/app/api/projects/route.ts");
    assert.equal(issueAlert.sentryUrl, "https://museos.sentry.io/issues/987654/");

    const eventAlertPayload = {
      action: "triggered",
      data: {
        triggered_rule: "Error tinggi produksi",
        event: {
          event_id: "evt_abc123",
          issue_id: "555111",
          title: "Database timeout",
          culprit: "/api/agent/inbox",
          level: "fatal",
          web_url: "https://sentry.io/organizations/muse/issues/555111/events/evt_abc123/",
          project: "museos-worker",
        },
      },
    };

    const eventAlert = await extractSentryAlert(eventAlertPayload, "event_alert");
    assert.ok(eventAlert);
    assert.equal(eventAlert.dedupKey, "555111");
    assert.equal(eventAlert.level, "fatal");
    assert.equal(eventAlert.projectSlug, "museos-worker");
    assert.equal(eventAlert.title, "Database timeout");
    assert.equal(
      eventAlert.sentryUrl,
      "https://sentry.io/organizations/muse/issues/555111/events/evt_abc123/"
    );
  });

  test("tautan non-sentry atau non-https ditolak", () => {
    assert.equal(
      sanitizeSentryUrl("https://sentry.io/organizations/demo/issues/1/"),
      "https://sentry.io/organizations/demo/issues/1/"
    );
    assert.equal(
      sanitizeSentryUrl("https://acme.sentry.io/issues/2/"),
      "https://acme.sentry.io/issues/2/"
    );
    assert.equal(sanitizeSentryUrl("http://sentry.io/issues/1/"), null);
    assert.equal(sanitizeSentryUrl("https://evil.example.com/issues/1/"), null);
    assert.equal(sanitizeSentryUrl("https://sentry.io.evil.com/issues/1/"), null);
    assert.equal(sanitizeSentryUrl("https://user:pass@sentry.io/issues/1/"), null);
    assert.equal(sanitizeSentryUrl("javascript:alert(1)"), null);
  });

  test("rahasia di judul dan culprit diredaksi", async () => {
    const payload = {
      action: "created",
      data: {
        issue: {
          id: "777",
          title:
            "Gagal auth Bearer rahasiaABC123 museos_1234567890abcdef password=SandiKuat99 owner@contoh.id",
          culprit: "Key (token)=(sb_secret_abcdef123456) api_key=kunci999",
          level: "error",
        },
      },
    };

    const alert = await extractSentryAlert(payload, "issue");
    assert.ok(alert);
    assert.equal(alert.title.includes("rahasiaABC123"), false);
    assert.equal(alert.title.includes("museos_1234567890abcdef"), false);
    assert.equal(alert.title.includes("SandiKuat99"), false);
    assert.equal(alert.title.includes("owner@contoh.id"), false);
    assert.match(alert.title, /\[REDACTED/);
    assert.ok(alert.culprit);
    assert.equal(alert.culprit.includes("sb_secret_abcdef123456"), false);
    assert.equal(alert.culprit.includes("kunci999"), false);
  });

  test("dedup_key fallback: issue id -> fingerprint -> SHA256 project+title+culprit", async () => {
    const withFingerprint = await extractSentryAlert(
      {
        action: "triggered",
        data: {
          event: {
            title: "Timeout DB",
            fingerprint: ["fp-db-timeout", "extra"],
            level: "error",
          },
        },
      },
      "event_alert"
    );
    assert.ok(withFingerprint);
    assert.equal(withFingerprint.dedupKey, "fp-db-timeout");

    const withoutIdsA = await extractSentryAlert(
      {
        action: "triggered",
        data: {
          project_slug: "museos",
          title: "Error tanpa id",
          culprit: "/api/health",
          level: "error",
        },
      },
      "event_alert"
    );
    const withoutIdsB = await extractSentryAlert(
      {
        action: "triggered",
        data: {
          project_slug: "museos",
          title: "Error tanpa id",
          culprit: "/api/health",
          level: "error",
        },
      },
      "event_alert"
    );
    assert.ok(withoutIdsA && withoutIdsB);
    assert.match(withoutIdsA.dedupKey, /^[0-9a-f]{64}$/);
    assert.equal(withoutIdsA.dedupKey, withoutIdsB.dedupKey);
  });

  test("ambang kritis ACC: fatal, kategori database/auth/payment, atau 3 dalam 10 menit", () => {
    assert.equal(isSentryAlertCritical("fatal"), true);
    // Error biasa kejadian pertama dan kedua dalam jendela belum kritis.
    assert.equal(isSentryAlertCritical("error", { recentCount10Min: 1 }), false);
    assert.equal(isSentryAlertCritical("error", { recentCount10Min: 2 }), false);
    // Kejadian ketiga dalam 10 menit kritis.
    assert.equal(isSentryAlertCritical("error", { recentCount10Min: 3 }), true);
    assert.equal(isSentryAlertCritical("error", { recentCount10Min: 9 }), true);
    // Kategori kritis langsung kritis sejak kejadian pertama.
    assert.equal(
      isSentryAlertCritical("error", { criticalCategory: "database", recentCount10Min: 1 }),
      true
    );
    assert.equal(
      isSentryAlertCritical("error", { criticalCategory: "auth", recentCount10Min: 1 }),
      true
    );
    assert.equal(
      isSentryAlertCritical("error", { criticalCategory: "payment", recentCount10Min: 1 }),
      true
    );
    // Warning ke bawah tidak membuat kartu kritis walau berkategori/burst.
    assert.equal(
      isSentryAlertCritical("warning", { criticalCategory: "database", recentCount10Min: 10 }),
      false
    );
    assert.equal(isSentryAlertCritical("info", { recentCount10Min: 50 }), false);
  });

  test("klasifikasi kategori kritis database/auth/payment dari judul dan culprit", async () => {
    assert.equal(classifySentryCriticalCategory("Database timeout", "/api/agent/inbox"), "database");
    assert.equal(classifySentryCriticalCategory("Postgres connection pool exhausted", null), "database");
    assert.equal(classifySentryCriticalCategory("Gagal verifikasi JWT sesi", "/api/auth/session"), "auth");
    assert.equal(classifySentryCriticalCategory("Login gagal berulang", null), "auth");
    assert.equal(classifySentryCriticalCategory("Mayar payment webhook gagal", "/api/payments/callback"), "payment");
    assert.equal(classifySentryCriticalCategory("Checkout invoice tidak terbit", null), "payment");
    assert.equal(classifySentryCriticalCategory("TypeError: Cannot read properties", "src/app/page.tsx"), null);

    const alert = await extractSentryAlert(
      {
        action: "created",
        data: {
          issue: {
            id: "31337",
            title: "Supabase database tidak merespons",
            culprit: "src/lib/server/db.ts",
            level: "error",
          },
        },
      },
      "issue"
    );
    assert.ok(alert);
    assert.equal(alert.criticalCategory, "database");
    assert.equal(alert.safeSummary.critical_category, "database");
  });

  test("ringkasan Briefing Pagi: kosong jujur, terisi menyebut kritis terbuka", () => {
    assert.equal(
      buildSentryBriefingSummary({ windowHours: 24, totalOccurrences: 0, alerts: [] }),
      "Sentry 24 jam terakhir: tidak ada alert tercatat."
    );
    const summary = buildSentryBriefingSummary({
      windowHours: 24,
      totalOccurrences: 12,
      alerts: [
        {
          title: "Database timeout",
          level: "error",
          criticalCategory: "database",
          status: "open",
          occurrenceCount: 9,
          windowOccurrenceCount: 9,
          isCritical: true,
          lastSeenAt: "2026-12-19T22:12:00.000Z",
          sentryUrl: "https://museos.sentry.io/issues/1/",
        },
        {
          title: "TypeError kecil",
          level: "warning",
          criticalCategory: null,
          status: "resolved",
          occurrenceCount: 3,
          windowOccurrenceCount: 3,
          isCritical: false,
          lastSeenAt: "2026-12-19T20:00:00.000Z",
          sentryUrl: null,
        },
      ],
    });
    assert.match(summary, /2 alert, 12 kejadian, 1 kritis belum resolved/);
    assert.match(summary, /\[ERROR\/database\] Database timeout, 9x/);
    assert.match(summary, /06\.12 WITA/);
  });

  test("migrasi memuat ambang ACC 3-dalam-10-menit dan eskalasi ulang 60 menit", () => {
    const migration = readFileSync(
      new URL("../supabase/migrations/20261219000300_sentry_alerts.sql", import.meta.url),
      "utf8"
    );
    assert.match(migration, /sentry_alert_occurrences/);
    assert.match(migration, /critical_category/);
    assert.match(migration, /interval '10 minutes'/);
    assert.match(migration, /v_recent_10m >= 3/);
    assert.match(migration, /interval '60 minutes'/);
    assert.doesNotMatch(migration, /occurrence_count >= 5/);
  });

  test("normalisasi resource, judul kartu <= 200, dan format pesan kanal", () => {
    assert.equal(normalizeSentryResource("issue"), "issue");
    assert.equal(normalizeSentryResource("event_alert"), "event_alert");
    assert.equal(normalizeSentryResource("metric_alert"), "metric_alert");
    assert.equal(normalizeSentryResource("installation"), null);
    assert.equal(normalizeSentryResource(null), null);

    const longTitle = buildSentryApprovalTitle("X".repeat(300));
    assert.ok(longTitle.startsWith("[Sentry kritis] "));
    assert.ok(longTitle.length <= 200);

    const msg = buildSentryChannelMessage({
      level: "fatal",
      title: "Worker crash",
      occurrenceCount: 1,
      sentryUrl: "https://museos.sentry.io/issues/1/",
      approvalStatusLabel: "kartu kritis dibuat untuk Owner",
    });
    assert.match(msg, /\[Sentry FATAL\] Worker crash/);
    assert.match(msg, /Kejadian: 1 kali/);
    assert.match(msg, /https:\/\/museos\.sentry\.io\/issues\/1\//);

    const reescalated = buildSentryChannelMessage({
      level: "error",
      title: "Database timeout",
      occurrenceCount: 7,
      criticalCategory: "database",
      recentCount10Min: 3,
      isReescalation: true,
      sentryUrl: null,
      approvalStatusLabel: "sudah menunggu persetujuan Owner",
    });
    assert.match(reescalated, /\[Sentry ERROR\/database\] Database timeout \(eskalasi ulang/);
    assert.match(reescalated, /3 dalam 10 menit terakhir/);
  });
});

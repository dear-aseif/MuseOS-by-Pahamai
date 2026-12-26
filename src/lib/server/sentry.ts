import { getCloudflareContext } from "@opennextjs/cloudflare";

// S-07: redaksi lapis kedua sebelum pesan atau detail keluar ke Sentry, untuk
// pemanggil mana pun. Hanya source/route/status yang jadi tag, tanpa isi formulir.
export function redactSentryMessage(value: string): string {
  return value
    .replace(/\bKey\s*\([^)]*\)\s*=\s*\([^)]*\)/gi, "Key ([REDACTED])=([REDACTED])")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/\bmuseos_[A-Za-z0-9_-]{8,}/gi, "[REDACTED_TOKEN]")
    .replace(/\bmuse_ag_[A-Za-z0-9_-]+/gi, "[REDACTED_TOKEN]")
    .replace(/\bsb_secret_[A-Za-z0-9_-]+/gi, "[REDACTED_TOKEN]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{8,}){1,2}\b/g, "[REDACTED_JWT]")
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[REDACTED]@")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
    .replace(
      /(authorization|password|passwd|secret|service_role_key|api[_-]?key|token)\s*[:=]\s*([^\s,;]+)/gi,
      "$1=[REDACTED]"
    );
}

export interface SentryErrorInput {
  source: string;
  route: string;
  message: string;
  detail?: string | null;
  statusCode?: number | null;
}

export function buildSentryEvent(input: SentryErrorInput) {
  const cleanMessage = redactSentryMessage(input.message).slice(0, 500);
  const cleanRoute = redactSentryMessage(input.route).slice(0, 200);
  const cleanDetail =
    typeof input.detail === "string"
      ? redactSentryMessage(input.detail).trim().slice(0, 1000)
      : "";

  const event: {
    event_id: string;
    timestamp: number;
    platform: string;
    level: string;
    logger: string;
    message: { formatted: string };
    fingerprint: [string, string, string];
    tags: { source: string; route: string; status: string };
    extra?: { detail: string };
    environment: string;
  } = {
    event_id: crypto.randomUUID().replaceAll("-", ""),
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    logger: "museos",
    message: { formatted: cleanMessage },
    fingerprint: [input.source, cleanRoute, cleanMessage.slice(0, 200)],
    tags: {
      source: input.source,
      route: cleanRoute,
      status: String(input.statusCode ?? 500),
    },
    environment: process.env.NODE_ENV ?? "production",
  };

  if (cleanDetail) {
    event.extra = { detail: cleanDetail };
  }

  return event;
}

async function sendSentryEnvelope(
  input: SentryErrorInput,
  dsn: string
): Promise<boolean> {
  const u = new URL(dsn);
  // S-07: DSN wajib https agar kunci publik + pesan tidak jalan plaintext.
  if (u.protocol !== "https:") return false;
  const project = u.pathname.replaceAll("/", "");
  if (!project || !u.username) return false;
  const event = buildSentryEvent(input);
  const envelope = [
    JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString(), dsn }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
  const res = await fetch(
    `https://${u.host}/api/${encodeURIComponent(project)}/envelope/`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=museos/1.0, sentry_key=${u.username}`,
      },
      body: envelope,
      // S-07: jangan menggantung tanpa batas saat Sentry lambat.
      signal: AbortSignal.timeout(3000),
    }
  );
  return res.ok;
}

export async function captureSentryError(
  input: SentryErrorInput
): Promise<boolean> {
  try {
    let dsn = process.env.SENTRY_DSN;
    let waitUntil: ((promise: Promise<unknown>) => void) | null = null;
    try {
      const context = await getCloudflareContext({ async: true });
      if (!dsn) {
        dsn = (context.env as unknown as Record<string, string | undefined>).SENTRY_DSN;
      }
      const ctx = (context as { ctx?: { waitUntil?: unknown } }).ctx;
      if (ctx && typeof ctx.waitUntil === "function") {
        waitUntil = ctx.waitUntil.bind(ctx) as (promise: Promise<unknown>) => void;
      }
    } catch {
      // Di luar Workers tidak ada konteks Cloudflare; lanjut dengan process.env.
    }
    if (!dsn) return false;
    const sending = sendSentryEnvelope(input, dsn).catch(() => false);
    // S-07: daftarkan ke waitUntil agar Worker tidak memutus pengiriman
    // setelah respons selesai, lalu tetap tunggu hasilnya untuk pemanggil.
    if (waitUntil) waitUntil(sending);
    return await sending;
  } catch {
    return false;
  }
}

export const MAX_SENTRY_WEBHOOK_BYTES = 256 * 1024;

export type SentryAlertLevel =
  | "fatal"
  | "error"
  | "warning"
  | "info"
  | "debug"
  | "unknown";

export type SupportedSentryResource = "issue" | "event_alert" | "metric_alert";

/**
 * Kategori kritis menurut ambang ACC Owner: error database, auth, atau
 * payment langsung kritis sejak kejadian pertama.
 */
export type SentryCriticalCategory = "database" | "auth" | "payment";

/** Ambang ACC Owner: 3 kejadian dalam 10 menit berarti kritis. */
export const SENTRY_CRITICAL_BURST_COUNT = 3;
export const SENTRY_CRITICAL_BURST_WINDOW_MINUTES = 10;
/** Ambang ACC Owner: eskalasi ulang bila masih terjadi sesudah 60 menit. */
export const SENTRY_REESCALATE_AFTER_MINUTES = 60;

export interface ExtractedSentryAlert {
  resource: SupportedSentryResource;
  action: string | null;
  dedupKey: string;
  sentryIssueId: string | null;
  projectSlug: string | null;
  title: string;
  culprit: string | null;
  level: SentryAlertLevel;
  criticalCategory: SentryCriticalCategory | null;
  sentryUrl: string | null;
  safeSummary: Record<string, string | null>;
}

const PAYMENT_PATTERN =
  /\b(mayar|payment|pembayaran|checkout|invoice|billing|refund|qris|virtual account)\b/i;
const AUTH_PATTERN =
  /(\b(auth|authentication|authorization|unauthorized|login|sign[- ]?in|sign[- ]?up|session|jwt|password|otp)\b|\/auth\b|reset-password)/i;
const DATABASE_PATTERN =
  /(\b(database|postgres(?:ql)?|supabase|postgrest|pgrst\w*|sql|rls|row[- ]level security|connection pool|db|deadlock|foreign key|duplicate key|statement timeout)\b|relation .+ does not exist)/i;

/**
 * Mengklasifikasikan alert ke kategori kritis database/auth/payment dari
 * judul dan culprit yang sudah tersaring. Urutan payment, auth, database
 * agar culprit rute auth/payment tidak tertelan kata generik database.
 */
export function classifySentryCriticalCategory(
  title: string,
  culprit: string | null
): SentryCriticalCategory | null {
  const haystack = `${title} ${culprit ?? ""}`;
  if (PAYMENT_PATTERN.test(haystack)) {
    return "payment";
  }
  if (AUTH_PATTERN.test(haystack)) {
    return "auth";
  }
  if (DATABASE_PATTERN.test(haystack)) {
    return "database";
  }
  return null;
}

const SUPPORTED_RESOURCES = new Set<SupportedSentryResource>([
  "issue",
  "event_alert",
  "metric_alert",
]);

const VALID_LEVELS = new Set<SentryAlertLevel>([
  "fatal",
  "error",
  "warning",
  "info",
  "debug",
  "unknown",
]);

const textEncoder = new TextEncoder();

/**
 * Menyaring pola rahasia sebelum teks dari webhook Sentry disimpan ke database,
 * dikirim ke kanal, atau ditulis ke kartu persetujuan.
 */
export function redactWebhookText(value: string): string {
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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToHexLower(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Menghitung HMAC-SHA256 hex huruf kecil atas raw body bytes dengan Client Secret
 * integrasi Sentry apa adanya.
 */
export async function computeSentrySignatureHex(
  rawBytes: Uint8Array,
  secret: string
): Promise<string> {
  const keyBytes = textEncoder.encode(secret);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, toArrayBuffer(rawBytes));
  return bytesToHexLower(new Uint8Array(mac));
}

/**
 * Perbandingan string hex constant-time untuk mencegah kebocoran timing.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Memverifikasi header Sentry-Hook-Signature (atau fallback Sentry-App-Signature)
 * terhadap raw body bytes dan SENTRY_WEBHOOK_SECRET.
 */
export async function verifySentrySignature(
  rawBytes: Uint8Array,
  signatureHeader: string | null | undefined,
  secret: string
): Promise<boolean> {
  if (!secret || typeof signatureHeader !== "string") {
    return false;
  }
  const provided = signatureHeader.trim();
  if (!/^[0-9a-f]{64}$/i.test(provided)) {
    return false;
  }
  const expected = await computeSentrySignatureHex(rawBytes, secret);
  return constantTimeEqual(provided.toLowerCase(), expected);
}

export function normalizeSentryResource(
  resourceHeader: string | null | undefined
): SupportedSentryResource | null {
  if (typeof resourceHeader !== "string") {
    return null;
  }
  const normalized = resourceHeader.trim().toLowerCase();
  if (SUPPORTED_RESOURCES.has(normalized as SupportedSentryResource)) {
    return normalized as SupportedSentryResource;
  }
  return null;
}

export function normalizeSentryLevel(raw: unknown): SentryAlertLevel {
  if (typeof raw !== "string") {
    return "unknown";
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "critical") {
    return "fatal";
  }
  if (VALID_LEVELS.has(normalized as SentryAlertLevel)) {
    return normalized as SentryAlertLevel;
  }
  return "unknown";
}

/**
 * Hanya menerima tautan HTTPS ke sentry.io atau *.sentry.io tanpa kredensial
 * tertanam dan panjang maksimal 1000 karakter.
 */
export function sanitizeSentryUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "sentry.io" && !host.endsWith(".sentry.io")) {
    return null;
  }
  const safe = parsed.toString();
  return safe.length <= 1000 ? safe : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function readCleanString(value: unknown, maxLength: number): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value).slice(0, maxLength);
  }
  if (typeof value !== "string") {
    return null;
  }
  const cleaned = redactWebhookText(value).replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return null;
  }
  return cleaned.slice(0, maxLength);
}

function readFirstFingerprint(source: Record<string, unknown> | null): string | null {
  if (!source) {
    return null;
  }
  const fp = source.fingerprint;
  if (Array.isArray(fp)) {
    for (const item of fp) {
      const cleaned = readCleanString(item, 200);
      if (cleaned) {
        return cleaned;
      }
    }
  } else {
    const cleaned = readCleanString(fp, 200);
    if (cleaned) {
      return cleaned;
    }
  }
  return readCleanString(source.event_id, 200);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    toArrayBuffer(textEncoder.encode(value))
  );
  return bytesToHexLower(new Uint8Array(digest));
}

/**
 * Mengekstrak ringkasan aman dari payload webhook Sentry (issue, event_alert,
 * atau metric_alert). Tidak pernah menyimpan body mentah.
 */
export async function extractSentryAlert(
  body: unknown,
  resource: SupportedSentryResource
): Promise<ExtractedSentryAlert | null> {
  const root = asRecord(body);
  if (!root) {
    return null;
  }

  const action = readCleanString(root.action, 60);
  const data = asRecord(root.data) ?? root;
  const issue = asRecord(data.issue);
  const event = asRecord(data.event);
  const metricAlert = asRecord(data.metric_alert);
  const issueMeta = asRecord(issue?.metadata);
  const eventMeta = asRecord(event?.metadata);
  const issueProject = asRecord(issue?.project);
  const eventProject = asRecord(event?.project);

  const sentryIssueId =
    readCleanString(issue?.id, 120) ??
    readCleanString(event?.issue_id, 120) ??
    readCleanString(data.issue_id, 120) ??
    readCleanString(metricAlert?.id, 120);

  const projectSlug =
    readCleanString(issueProject?.slug, 120) ??
    readCleanString(issueProject?.name, 120) ??
    readCleanString(eventProject?.slug, 120) ??
    readCleanString(event?.project, 120) ??
    readCleanString(data.project_slug, 120) ??
    null;

  const title =
    readCleanString(issue?.title, 500) ??
    readCleanString(issueMeta?.title, 500) ??
    readCleanString(event?.title, 500) ??
    readCleanString(eventMeta?.title, 500) ??
    readCleanString(data.triggered_rule, 500) ??
    readCleanString(metricAlert?.title, 500) ??
    readCleanString(data.description_title, 500) ??
    readCleanString(data.title, 500) ??
    "Alert Sentry";

  const culprit =
    readCleanString(issue?.culprit, 500) ??
    readCleanString(event?.culprit, 500) ??
    readCleanString(data.culprit, 500) ??
    null;

  let level = normalizeSentryLevel(
    issue?.level ?? event?.level ?? data.level ?? null
  );
  if (level === "unknown" && resource === "metric_alert" && action) {
    level = normalizeSentryLevel(action);
  }
  if (level === "unknown" && resource === "event_alert") {
    level = "error";
  }

  const sentryUrl =
    sanitizeSentryUrl(issue?.permalink) ??
    sanitizeSentryUrl(issue?.web_url) ??
    sanitizeSentryUrl(event?.web_url) ??
    sanitizeSentryUrl(event?.issue_url) ??
    sanitizeSentryUrl(data.web_url) ??
    sanitizeSentryUrl(data.url) ??
    null;

  const firstFingerprint =
    readFirstFingerprint(event) ??
    readFirstFingerprint(issue) ??
    readFirstFingerprint(data);

  const dedupKey =
    sentryIssueId ??
    firstFingerprint ??
    (await sha256Hex(`${projectSlug ?? ""}|${title}|${culprit ?? ""}`));

  const triggeredRule = readCleanString(data.triggered_rule, 200);
  const criticalCategory = classifySentryCriticalCategory(title, culprit);

  return {
    resource,
    action,
    dedupKey,
    sentryIssueId,
    projectSlug,
    title,
    culprit,
    level,
    criticalCategory,
    sentryUrl,
    safeSummary: {
      resource,
      action,
      project_slug: projectSlug,
      level,
      critical_category: criticalCategory,
      sentry_issue_id: sentryIssueId,
      triggered_rule: triggeredRule,
    },
  };
}

/**
 * Aturan ambang kritis ACC Owner:
 * - level fatal selalu kritis;
 * - level error kategori database/auth/payment kritis sejak kejadian pertama;
 * - level error dengan 3 kejadian dalam 10 menit terakhir kritis.
 * Kejadian error yang menyebar pelan di luar jendela 10 menit tidak kritis
 * hanya karena jumlah totalnya, dan level warning ke bawah tidak membuat
 * kartu kritis.
 */
export function isSentryAlertCritical(
  level: SentryAlertLevel,
  options?: {
    criticalCategory?: SentryCriticalCategory | null;
    recentCount10Min?: number;
  }
): boolean {
  if (level === "fatal") {
    return true;
  }
  if (level !== "error") {
    return false;
  }
  if (options?.criticalCategory) {
    return true;
  }
  return (options?.recentCount10Min ?? 0) >= SENTRY_CRITICAL_BURST_COUNT;
}

export function buildSentryApprovalTitle(alertTitle: string): string {
  const prefix = "[Sentry kritis] ";
  const maxBody = 200 - prefix.length;
  const cleaned = redactWebhookText(alertTitle).replace(/\s+/g, " ").trim();
  const body = cleaned || "Alert Sentry";
  if (body.length <= maxBody) {
    return `${prefix}${body}`;
  }
  return `${prefix}${body.slice(0, maxBody - 3)}...`;
}

export function buildSentryApprovalDescription(input: {
  level: string;
  occurrenceCount: number;
  criticalCategory?: string | null;
  recentCount10Min?: number;
  culprit: string | null;
  sentryUrl: string | null;
  dedupKey: string;
}): string {
  const lines = [
    `Level: ${input.level}`,
    input.criticalCategory
      ? `Kategori kritis: ${input.criticalCategory}`
      : null,
    `Jumlah kejadian: ${input.occurrenceCount}`,
    typeof input.recentCount10Min === "number"
      ? `Kejadian 10 menit terakhir: ${input.recentCount10Min}`
      : null,
    input.culprit ? `Lokasi: ${input.culprit}` : null,
    input.sentryUrl ? `Tautan Sentry: ${input.sentryUrl}` : null,
    `Dedup key: ${input.dedupKey}`,
    "Keputusan Owner diminta: setujui bila perlu ditindaklanjuti perbaikannya, atau tolak bila ini noise.",
  ].filter((line): line is string => Boolean(line));
  return lines.join("\n");
}

export function buildSentryChannelMessage(input: {
  level: string;
  title: string;
  occurrenceCount: number;
  criticalCategory?: string | null;
  recentCount10Min?: number;
  isReescalation?: boolean;
  sentryUrl: string | null;
  approvalStatusLabel: string;
}): string {
  const categoryLabel = input.criticalCategory
    ? `/${input.criticalCategory}`
    : "";
  const reescalationLabel = input.isReescalation
    ? " (eskalasi ulang, masih terjadi sesudah 60 menit)"
    : "";
  const lines = [
    `[Sentry ${input.level.toUpperCase()}${categoryLabel}] ${input.title}${reescalationLabel}`,
    `Kejadian: ${input.occurrenceCount} kali${
      typeof input.recentCount10Min === "number"
        ? `, ${input.recentCount10Min} dalam 10 menit terakhir`
        : ""
    } | Kartu persetujuan: ${input.approvalStatusLabel}`,
    input.sentryUrl ? `Link Sentry: ${input.sentryUrl}` : null,
  ].filter((line): line is string => Boolean(line));
  return lines.join("\n");
}

export interface SentryBriefingAlert {
  title: string;
  level: string;
  criticalCategory: string | null;
  status: string;
  occurrenceCount: number;
  windowOccurrenceCount: number;
  isCritical: boolean;
  lastSeenAt: string;
  sentryUrl: string | null;
}

function formatWitaTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Makassar",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

/**
 * Ringkasan Sentry siap tempel ke Briefing Pagi 06.00 WITA di kanal umum.
 * Hanya menyebut alert yang tercatat; ketiadaan alert tidak diklaim sebagai
 * bukti sistem sehat.
 */
export function buildSentryBriefingSummary(input: {
  windowHours: number;
  totalOccurrences: number;
  alerts: SentryBriefingAlert[];
}): string {
  const { windowHours, totalOccurrences, alerts } = input;
  if (alerts.length === 0) {
    return `Sentry ${windowHours} jam terakhir: tidak ada alert tercatat.`;
  }
  const criticalOpen = alerts.filter(
    (alert) => alert.isCritical && alert.status !== "resolved"
  ).length;
  const lines = [
    `Sentry ${windowHours} jam terakhir: ${alerts.length} alert, ${totalOccurrences} kejadian, ${criticalOpen} kritis belum resolved.`,
  ];
  for (const alert of alerts.slice(0, 5)) {
    const categoryLabel = alert.criticalCategory
      ? `/${alert.criticalCategory}`
      : "";
    lines.push(
      `- [${alert.level.toUpperCase()}${categoryLabel}] ${alert.title}, ${alert.windowOccurrenceCount}x dalam jendela ini (total ${alert.occurrenceCount}x), terakhir ${formatWitaTime(alert.lastSeenAt)} WITA, status ${alert.status}.`
    );
  }
  if (alerts.length > 5) {
    lines.push(`- Dan ${alerts.length - 5} alert lain, detail di Sentry.`);
  }
  return lines.join("\n");
}

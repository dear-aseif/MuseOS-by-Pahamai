import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextResponse } from "next/server";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { runRondaShadow } from "@/lib/server/satpam";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };
const MIN_CRON_KEY_LENGTH = 32;

// Perbandingan constant-time: hash kedua sisi dulu agar panjang kunci
// tidak bocor lewat waktu, lalu XOR seluruh byte tanpa berhenti dini.
async function cronKeyMatches(
  provided: string,
  expected: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// Dipanggil cron trigger Worker tiap 1 menit lewat scheduled handler.
// Hanya mencatat temuan shadow, tidak mengetuk siapa pun.
async function handlePOST(request: Request) {
  let expected: string | null = null;
  try {
    const context = await getCloudflareContext({ async: true });
    const env = (context.env ?? {}) as Record<string, unknown>;
    expected =
      typeof env["SATPAM_CRON_KEY"] === "string"
        ? env["SATPAM_CRON_KEY"]
        : null;
  } catch {
    expected = process.env.SATPAM_CRON_KEY ?? null;
  }
  const expectedKey = (expected ?? "").trim();
  const providedKey = (request.headers.get("x-satpam-cron") ?? "").trim();
  if (
    expectedKey.length < MIN_CRON_KEY_LENGTH ||
    providedKey.length < MIN_CRON_KEY_LENGTH ||
    !(await cronKeyMatches(providedKey, expectedKey))
  ) {
    return NextResponse.json(
      { error: "tidak diizinkan" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }
  const result = await runRondaShadow();
  return NextResponse.json(
    { ok: true, recorded: result.recorded },
    { headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/satpam-ronda" },
  handlePOST
);

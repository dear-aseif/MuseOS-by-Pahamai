import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { captureSentryError } from "@/lib/server/sentry";

export const dynamic = "force-dynamic";

/**
 * POST /api/agent/sentry-test
 * Memicu satu event uji Sentry terkendali untuk membuktikan DSN produksi
 * terpasang dan event diterima Sentry. Pesan tetap, tanpa data pengguna,
 * tanpa isi pesan, tanpa identitas agent. Memerlukan token agent valid
 * dengan scope reports:write agar tidak bisa dipicu publik.
 * Respons sent=true berarti Sentry menerima envelope (HTTP 2xx).
 */
export async function POST(request: Request) {
  const auth = await authenticateAgentRequest(request, "reports:write");
  if (!auth.ok) return auth.response;

  const marker = `uji-sentry-${new Date().toISOString()}`;
  const sent = await captureSentryError({
    source: "sentry_test",
    route: "/api/agent/sentry-test",
    message: `Error uji Sentry terkendali MuseOS ${marker}`,
    statusCode: 500,
  });

  return NextResponse.json(
    { sent, marker },
    { status: sent ? 200 : 502, headers: NO_STORE_HEADERS }
  );
}

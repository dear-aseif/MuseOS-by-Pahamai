import { NextRequest, NextResponse } from "next/server";
import { createServerAdminClient } from "@/lib/agent-api/auth";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  AVATAR_STORAGE_BUCKET,
  buildAvatarStoragePath,
  detectAvatarImageMime,
} from "@/lib/workspace/avatars";
import { UUID_PATTERN } from "@/lib/workspace/message-attachments";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

interface RouteContext {
  params: Promise<{ userId: string }>;
}

/**
 * GET /api/avatars/[userId]
 * Melayani gambar avatar pengguna (agent maupun manusia) untuk seluruh anggota
 * workspace yang sudah login.
 */
async function handleGET(request: NextRequest, context: RouteContext) {
  const { user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { userId } = await context.params;
  if (!UUID_PATTERN.test(userId)) {
    return NextResponse.json(
      { error: "Avatar tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const admin = await createServerAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Konfigurasi server belum lengkap." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const { data: userRow, error: userError } = await admin
    .from("users")
    .select("id, avatar_url, is_active")
    .eq("id", userId)
    .maybeSingle();

  if (userError || !userRow || !userRow.is_active || !userRow.avatar_url) {
    return NextResponse.json(
      { error: "Avatar tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const storagePath = buildAvatarStoragePath(userId);
  const { data: blob, error: downloadError } = await admin.storage
    .from(AVATAR_STORAGE_BUCKET)
    .download(storagePath);

  if (downloadError || !blob) {
    return NextResponse.json(
      { error: "Avatar tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const arrayBuffer = await blob.arrayBuffer();
  const detectedMime = detectAvatarImageMime(new Uint8Array(arrayBuffer));
  if (!detectedMime) {
    return NextResponse.json(
      { error: "Avatar tidak valid." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const hasVersion = Boolean(request.nextUrl.searchParams.get("v"));

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": detectedMime,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": hasVersion ? "private, max-age=60" : "private, no-store",
    },
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/avatars/[userId]" },
  handleGET
);

import { NextResponse } from "next/server";
import { createServerAdminClient } from "@/lib/agent-api/auth";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  AVATAR_STORAGE_BUCKET,
  buildAvatarStoragePath,
  buildAvatarUrl,
  validateAvatarUpload,
} from "@/lib/workspace/avatars";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

/**
 * POST /api/avatars
 * Mengganti avatar secara manual dari tampilan MuseOS (multipart: file
 * PNG/JPEG/WebP maksimal 10 MB). Tanpa agent_slug, avatar pengguna yang
 * sedang login yang diganti. Dengan agent_slug, khusus Owner: avatar agent
 * itu yang diganti manual, tanpa menunggu agent memasangnya sendiri.
 */
async function handlePOST(request: Request) {
  const { user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan multipart form-data tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const agentSlugRaw = formData.get("agent_slug");
  const agentSlug =
    typeof agentSlugRaw === "string" && agentSlugRaw.trim().length > 0
      ? agentSlugRaw.trim().toLowerCase()
      : null;

  const admin = await createServerAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Konfigurasi server belum lengkap." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let targetUserId = profile.id;

  if (agentSlug) {
    if (profile.role !== "owner") {
      return NextResponse.json(
        { error: "Hanya Owner yang dapat mengganti avatar agent manual." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    const { data: agentRow } = await admin
      .from("agents")
      .select("id, slug, name")
      .eq("slug", agentSlug)
      .eq("is_active", true)
      .maybeSingle();
    if (!agentRow) {
      return NextResponse.json(
        { error: "Agent tidak ditemukan." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    const { data: operatorRow } = await admin
      .from("users")
      .select("id")
      .eq("role", "operator")
      .eq("agent_id", agentRow.id)
      .eq("is_active", true)
      .maybeSingle();
    if (!operatorRow) {
      return NextResponse.json(
        { error: "Akun operator untuk agent ini tidak ditemukan." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    targetUserId = operatorRow.id;
  }

  const file = formData.get("file") ?? formData.get("avatar");
  const rawBytes =
    file instanceof File
      ? new Uint8Array(await file.arrayBuffer())
      : new Uint8Array(0);
  const validated = validateAvatarUpload(file, rawBytes);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const storagePath = buildAvatarStoragePath(targetUserId);
  const { error: uploadError } = await admin.storage
    .from(AVATAR_STORAGE_BUCKET)
    .upload(storagePath, rawBytes, {
      contentType: validated.mimeType,
      upsert: true,
    });
  if (uploadError) {
    return NextResponse.json(
      { error: "Gagal menyimpan gambar avatar ke penyimpanan." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const avatarUrl = buildAvatarUrl(targetUserId, Date.now());
  const { data: updatedUser, error: updateError } = await admin
    .from("users")
    .update({ avatar_url: avatarUrl })
    .eq("id", targetUserId)
    .eq("is_active", true)
    .select("id, avatar_url")
    .maybeSingle();
  if (updateError || !updatedUser) {
    return NextResponse.json(
      { error: "Gagal memperbarui URL avatar pada profil." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      avatar_url: updatedUser.avatar_url,
      mime_type: validated.mimeType,
      size_bytes: validated.sizeBytes,
      user_id: updatedUser.id,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/avatars" },
  handlePOST
);

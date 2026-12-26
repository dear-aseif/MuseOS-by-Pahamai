import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { AGENT_API_SCOPES, type AgentApiScope } from "@/lib/agent-api/tokens";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  AVATAR_STORAGE_BUCKET,
  buildAvatarStoragePath,
  buildAvatarUrl,
  validateAvatarUpload,
} from "@/lib/workspace/avatars";

export const dynamic = "force-dynamic";

const ALL_ACTIVE_AGENT_SCOPES: AgentApiScope[] = AGENT_API_SCOPES.map(
  (item) => item.value
);

function readStringParam(
  formData: FormData,
  searchParams: URLSearchParams,
  key: string
): string | null {
  const fromQuery = searchParams.get(key);
  if (fromQuery !== null && fromQuery.trim().length > 0) {
    return fromQuery.trim();
  }
  const fromForm = formData.get(key);
  if (typeof fromForm === "string" && fromForm.trim().length > 0) {
    return fromForm.trim();
  }
  return null;
}

/**
 * POST /api/agent/avatar
 * Mengunggah atau menimpa gambar avatar milik agent pemilik token sendiri
 * (multipart/form-data: file berupa PNG, JPEG, atau WebP maksimal 10 MB).
 * Izin: setiap token API agent aktif yang valid (memiliki minimal satu izin resmi);
 * hanya dapat mengubah baris users milik agent pemanggil sendiri.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, ALL_ACTIVE_AGENT_SCOPES);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan multipart form-data tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const searchParams = new URL(request.url).searchParams;
  const requestedAgentSlug = readStringParam(formData, searchParams, "agent_slug");
  const requestedAgentId = readStringParam(formData, searchParams, "agent_id");
  const requestedUserId = readStringParam(formData, searchParams, "user_id");

  if (
    requestedAgentSlug !== null &&
    requestedAgentSlug.toLowerCase() !== ctx.agent.slug.toLowerCase()
  ) {
    return NextResponse.json(
      { error: "Agent hanya dapat mengganti avatar miliknya sendiri." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (
    requestedAgentId !== null &&
    requestedAgentId.toLowerCase() !== ctx.agent.id.toLowerCase()
  ) {
    return NextResponse.json(
      { error: "Agent hanya dapat mengganti avatar miliknya sendiri." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (
    requestedUserId !== null &&
    (!ctx.operatorUserId ||
      requestedUserId.toLowerCase() !== ctx.operatorUserId.toLowerCase())
  ) {
    return NextResponse.json(
      { error: "Agent hanya dapat mengganti avatar miliknya sendiri." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!ctx.operatorUserId) {
    return NextResponse.json(
      { error: "Akun operator untuk agent ini tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const file = formData.get("file") ?? formData.get("avatar");
  const rawBytes =
    file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
  const validated = validateAvatarUpload(file, rawBytes);

  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const storagePath = buildAvatarStoragePath(ctx.operatorUserId);
  const { error: uploadError } = await ctx.admin.storage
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

  const avatarUrl = buildAvatarUrl(ctx.operatorUserId, Date.now());
  const { data: updatedUser, error: updateError } = await ctx.admin
    .from("users")
    .update({ avatar_url: avatarUrl })
    .eq("id", ctx.operatorUserId)
    .eq("role", "operator")
    .eq("agent_id", ctx.agent.id)
    .eq("is_active", true)
    .select("id, avatar_url")
    .maybeSingle();

  if (updateError || !updatedUser) {
    return NextResponse.json(
      { error: "Gagal memperbarui URL avatar pada profil agent." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      avatar_url: updatedUser.avatar_url,
      mime_type: validated.mimeType,
      size_bytes: validated.sizeBytes,
      user_id: updatedUser.id,
      agent: {
        id: ctx.agent.id,
        slug: ctx.agent.slug,
        name: ctx.agent.name,
      },
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/avatar" },
  handlePOST
);

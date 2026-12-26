import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { AGENT_API_SCOPES, type AgentApiScope } from "@/lib/agent-api/tokens";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { sanitizeStorageFileName } from "@/lib/workspace/task-details";
import {
  MAX_SKILL_PACKAGE_BYTES,
  sha256Hex,
  SKILL_PACKAGES_BUCKET,
  validateSkillZipPackage,
} from "@/lib/workspace/skill-zip";
import {
  normalizeSkillTransferRow,
  SKILL_TRANSFER_SELECT,
  type RawSkillTransferRow,
} from "@/lib/workspace/skill-transfers";
import {
  fetchSkillTransferByIdAdmin,
  notifyAgentDivisionChannel,
} from "@/lib/workspace/skill-transfers-server";

export const dynamic = "force-dynamic";

const ALL_ACTIVE_AGENT_SCOPES: AgentApiScope[] = AGENT_API_SCOPES.map(
  (s) => s.value
);
const SKILL_TRANSFER_WRITE_SCOPES: AgentApiScope[] = [
  "tasks:write",
  "approvals:write",
  "messages:write",
];

function readParam(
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
 * GET /api/agent/skill-transfers
 * Mengembalikan daftar transfer skill yang menyangkut agent pemilik token saja
 * (sebagai pengirim atau penerima).
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, ALL_ACTIVE_AGENT_SCOPES);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const searchParams = new URL(request.url).searchParams;
  const role = (searchParams.get("role") ?? "all").trim().toLowerCase();
  const statusFilter = (searchParams.get("status") ?? "").trim().toLowerCase();

  let query = ctx.admin
    .from("skill_transfers")
    .select(SKILL_TRANSFER_SELECT)
    .order("created_at", { ascending: false });

  if (role === "incoming") {
    query = query.eq("to_agent_id", ctx.agent.id);
  } else if (role === "outgoing") {
    query = query.eq("from_agent_id", ctx.agent.id);
  } else {
    query = query.or(
      `from_agent_id.eq.${ctx.agent.id},to_agent_id.eq.${ctx.agent.id}`
    );
  }

  if (statusFilter) {
    query = query.eq("status", statusFilter);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar transfer skill." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const transfers = ((data ?? []) as unknown as RawSkillTransferRow[]).map(
    normalizeSkillTransferRow
  );

  return NextResponse.json(
    {
      agent: ctx.agent,
      transfers,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

/**
 * POST /api/agent/skill-transfers
 * Menawarkan paket skill ZIP dari agent pemilik token ke satu agent penerima.
 * - Agent hanya dapat mengirim atas namanya sendiri (mencoba menyamar ditolak 403).
 * - Paket ZIP wajib memiliki SKILL.md di akar arsip, maksimal 10 MB, dan bebas biner (ditolak 400).
 * - Status awal selalu 'offered'; tidak ada audit atau pemasangan otomatis.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(
    request,
    SKILL_TRANSFER_WRITE_SCOPES
  );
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

  // Tolak percobaan mengirim atas nama agent lain
  const spoofSlug =
    readParam(formData, searchParams, "from_agent_slug") ??
    readParam(formData, searchParams, "sender_agent_slug");
  const spoofId =
    readParam(formData, searchParams, "from_agent_id") ??
    readParam(formData, searchParams, "sender_agent_id");

  if (
    spoofSlug !== null &&
    spoofSlug.toLowerCase() !== ctx.agent.slug.toLowerCase()
  ) {
    return NextResponse.json(
      { error: "Agent hanya dapat mengirim transfer skill atas namanya sendiri." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (
    spoofId !== null &&
    spoofId.toLowerCase() !== ctx.agent.id.toLowerCase()
  ) {
    return NextResponse.json(
      { error: "Agent hanya dapat mengirim transfer skill atas namanya sendiri." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const toAgentSlugRaw =
    readParam(formData, searchParams, "to_agent_slug") ??
    readParam(formData, searchParams, "recipient_agent_slug");
  const toAgentSlug = toAgentSlugRaw ? toAgentSlugRaw.toLowerCase() : "";

  if (!toAgentSlug) {
    return NextResponse.json(
      { error: "Parameter to_agent_slug wajib diisi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (toAgentSlug === ctx.agent.slug.toLowerCase()) {
    return NextResponse.json(
      { error: "Agent tidak dapat mengirim transfer skill ke dirinya sendiri." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { data: recipientAgent, error: recipientError } = await ctx.admin
    .from("agents")
    .select("id, slug, name")
    .eq("slug", toAgentSlug)
    .eq("is_active", true)
    .maybeSingle();

  if (recipientError) {
    return NextResponse.json(
      { error: "Gagal memeriksa agent penerima." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!recipientAgent) {
    return NextResponse.json(
      { error: `Agent penerima tidak ditemukan atau tidak aktif: ${toAgentSlug}.` },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Berkas paket ZIP (field file) wajib disertakan." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (file.size === 0) {
    return NextResponse.json(
      { error: "Berkas paket ZIP kosong tidak dapat diunggah." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (file.size > MAX_SKILL_PACKAGE_BYTES) {
    return NextResponse.json(
      {
        code: "FILE_TOO_LARGE",
        error: "Ukuran paket skill melebihi batas maksimal 10 MB.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer());
  if (rawBytes.byteLength > MAX_SKILL_PACKAGE_BYTES) {
    return NextResponse.json(
      {
        code: "FILE_TOO_LARGE",
        error: "Ukuran paket skill melebihi batas maksimal 10 MB.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const zipValidation = await validateSkillZipPackage(rawBytes);
  if (!zipValidation.ok) {
    return NextResponse.json(
      {
        code: zipValidation.code,
        error: zipValidation.error,
        ...(zipValidation.detectedFiles
          ? { detected_files: zipValidation.detectedFiles }
          : {}),
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const originalFileName =
    (file.name || "skill-package.zip").trim().slice(0, 200) ||
    "skill-package.zip";
  const safeFileName = sanitizeStorageFileName(
    originalFileName.toLowerCase().endsWith(".zip")
      ? originalFileName
      : `${originalFileName}.zip`
  );

  const explicitSkillName = readParam(formData, searchParams, "skill_name");
  const fallbackNameFromFile = originalFileName
    .replace(/\.zip$/i, "")
    .trim();
  const skillName = (
    explicitSkillName ??
    zipValidation.value.skillMdName ??
    fallbackNameFromFile
  )
    .trim()
    .slice(0, 120);

  if (!skillName) {
    return NextResponse.json(
      { error: "Nama skill tidak dapat ditentukan; sertakan skill_name." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const skillVersion = readParam(formData, searchParams, "skill_version");
  if (skillVersion && skillVersion.length > 64) {
    return NextResponse.json(
      { error: "Versi skill maksimal 64 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const offerNote = readParam(formData, searchParams, "note");
  if (offerNote && offerNote.length > 1000) {
    return NextResponse.json(
      { error: "Catatan tawaran maksimal 1000 karakter." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const transferId = crypto.randomUUID();
  const storagePath = `${transferId}/${safeFileName}`;
  const packageSha256 = await sha256Hex(rawBytes);

  const { error: uploadError } = await ctx.admin.storage
    .from(SKILL_PACKAGES_BUCKET)
    .upload(storagePath, rawBytes, {
      contentType: "application/zip",
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: "Gagal menyimpan paket skill ke penyimpanan privat." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const { error: insertError } = await ctx.admin.from("skill_transfers").insert({
    id: transferId,
    from_agent_id: ctx.agent.id,
    to_agent_id: recipientAgent.id,
    skill_name: skillName,
    skill_version: skillVersion,
    offer_note: offerNote,
    file_name: originalFileName,
    size_bytes: rawBytes.byteLength,
    storage_path: storagePath,
    package_sha256: packageSha256,
    package_files: zipValidation.value.files,
    status: "offered",
  });

  if (insertError) {
    await ctx.admin.storage
      .from(SKILL_PACKAGES_BUCKET)
      .remove([storagePath]);
    return NextResponse.json(
      { error: "Gagal mencatat tawaran transfer skill." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const transfer = await fetchSkillTransferByIdAdmin(ctx.admin, transferId);
  if (!transfer) {
    return NextResponse.json(
      { error: "Gagal memuat data transfer skill yang baru dibuat." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const versionSuffix = skillVersion ? ` v${skillVersion}` : "";
  const notifMeta = {
    kind: "skill_transfer_offered",
    skill_transfer_id: transfer.id,
    skill_name: skillName,
    from_agent_slug: ctx.agent.slug,
    to_agent_slug: recipientAgent.slug,
  };

  // Kirim pemberitahuan ke channel divisi pengirim dan penerima
  await Promise.all([
    notifyAgentDivisionChannel(ctx.admin, {
      targetAgentId: ctx.agent.id,
      senderAgentId: ctx.agent.id,
      senderUserId: ctx.operatorUserId,
      content: `Tawaran transfer skill "${skillName}${versionSuffix}" dikirim ke ${recipientAgent.name}. Menunggu tanggapan penerima sebelum audit pra-install dimulai.`,
      metadata: notifMeta,
    }),
    notifyAgentDivisionChannel(ctx.admin, {
      targetAgentId: recipientAgent.id,
      senderAgentId: ctx.agent.id,
      senderUserId: ctx.operatorUserId,
      content: `Tawaran transfer skill "${skillName}${versionSuffix}" masuk dari ${ctx.agent.name}. Terima tawaran untuk memulai audit pra-install di sandbox, atau tolak tanpa audit.`,
      metadata: notifMeta,
    }),
  ]);

  return NextResponse.json(
    { transfer },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers" },
  handlePOST
);

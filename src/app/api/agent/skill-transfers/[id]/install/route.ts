import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import type { AgentApiScope } from "@/lib/agent-api/tokens";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { UUID_PATTERN } from "@/lib/workspace/message-attachments";
import { fetchSkillTransferByIdAdmin } from "@/lib/workspace/skill-transfers-server";

export const dynamic = "force-dynamic";

const SKILL_TRANSFER_WRITE_SCOPES: AgentApiScope[] = [
  "tasks:write",
  "approvals:write",
  "messages:write",
];

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/agent/skill-transfers/[id]/install
 * Agent penerima melaporkan hasil pemasangan paket skill di lingkungannya sendiri.
 * - TERKUNCI DI SERVER sampai:
 *   1) Caller adalah agent penerima (to_agent_id)
 *   2) Audit pra-install lolos tanpa biner dengan rekomendasi pasang
 *   3) Pengajuan persetujuan Owner (kategori 'skill_install') berstatus 'approved'
 * - outcome = 'installed': mencatat installed_version dan installed_path, status 'installed' (akhir).
 * - outcome = 'failed': mencatat install_error, status 'install_failed'; pemasangan ulang butuh
 *   pengajuan persetujuan Owner yang baru (tidak otomatis).
 */
async function handlePOST(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(
    request,
    SKILL_TRANSFER_WRITE_SCOPES
  );
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = rawBody as {
    outcome?: unknown;
    status?: unknown;
    installed_version?: unknown;
    version?: unknown;
    installed_path?: unknown;
    location?: unknown;
    error?: unknown;
    install_error?: unknown;
  };

  const rawOutcome =
    typeof body.outcome === "string"
      ? body.outcome.trim().toLowerCase()
      : typeof body.status === "string"
        ? body.status.trim().toLowerCase()
        : "installed";

  const isFailedOutcome =
    rawOutcome === "failed" || rawOutcome === "install_failed";
  const isInstalledOutcome = rawOutcome === "installed" || rawOutcome === "success";

  if (!isInstalledOutcome && !isFailedOutcome) {
    return NextResponse.json(
      { error: "Nilai outcome harus 'installed' atau 'failed'." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const existing = await fetchSkillTransferByIdAdmin(ctx.admin, id);
  if (!existing) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.to_agent_id !== ctx.agent.id) {
    return NextResponse.json(
      {
        error:
          "Hanya agent penerima yang dapat melaporkan hasil pemasangan transfer skill ini.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.status === "installed") {
    return NextResponse.json(
      { error: "Skill ini sudah tercatat terpasang." },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  if (
    existing.status === "declined" ||
    existing.status === "audit_failed" ||
    existing.status === "rejected"
  ) {
    return NextResponse.json(
      {
        code: "TRANSFER_CLOSED",
        error:
          "Transfer skill yang ditolak atau gagal audit tidak dapat dipasang. Jalurnya hanya tawaran baru.",
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.status === "install_failed") {
    return NextResponse.json(
      {
        code: "REAPPROVAL_REQUIRED",
        error:
          "Pemasangan sebelumnya gagal. Pemasangan ulang membutuhkan pengajuan persetujuan Owner yang baru.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  // Gerbang 1: Audit pra-install wajib lolos tanpa biner
  if (
    !existing.audit_passed ||
    existing.audit_has_binary ||
    existing.audit_recommendation !== "install"
  ) {
    return NextResponse.json(
      {
        code: "AUDIT_REQUIRED",
        error:
          "Pemasangan ditolak: paket skill wajib lolos gerbang audit pra-install tanpa biner terlebih dahulu.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  // Gerbang 2: Persetujuan Owner wajib berstatus 'approved'
  if (!existing.approval_id) {
    return NextResponse.json(
      {
        code: "APPROVAL_REQUIRED",
        error:
          "Pemasangan terkunci: persetujuan Owner kategori skill_install wajib disetujui sebelum pemasangan.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const { data: approvalRow, error: approvalFetchError } = await ctx.admin
    .from("approvals")
    .select("id, agent_id, category, status")
    .eq("id", existing.approval_id)
    .maybeSingle();

  if (
    approvalFetchError ||
    !approvalRow ||
    approvalRow.category !== "skill_install" ||
    approvalRow.agent_id !== ctx.agent.id ||
    approvalRow.status !== "approved"
  ) {
    return NextResponse.json(
      {
        code: "APPROVAL_REQUIRED",
        error:
          "Pemasangan terkunci: menunggu persetujuan Owner berstatus disetujui untuk transfer ini.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.status !== "approved") {
    return NextResponse.json(
      {
        code: "APPROVAL_REQUIRED",
        error:
          "Pemasangan terkunci: transfer skill belum berstatus disetujui Owner.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (isFailedOutcome) {
    const rawErr =
      typeof body.install_error === "string"
        ? body.install_error
        : typeof body.error === "string"
          ? body.error
          : "";
    const installError = rawErr.trim();
    if (!installError) {
      return NextResponse.json(
        { error: "Pesan kesalahan pemasangan (error) wajib diisi." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (installError.length > 1000) {
      return NextResponse.json(
        { error: "Pesan kesalahan pemasangan maksimal 1000 karakter." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: updated, error: updateError } = await ctx.admin
      .from("skill_transfers")
      .update({
        status: "install_failed",
        install_error: installError,
        installed_at: null,
      })
      .eq("id", existing.id)
      .eq("to_agent_id", ctx.agent.id)
      .eq("status", "approved")
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: "Gagal mencatat kegagalan pemasangan skill." },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const transfer = await fetchSkillTransferByIdAdmin(ctx.admin, existing.id);
    return NextResponse.json({ transfer }, { status: 200, headers: NO_STORE_HEADERS });
  }

  const rawVersion =
    typeof body.installed_version === "string"
      ? body.installed_version
      : typeof body.version === "string"
        ? body.version
        : "";
  const installedVersion = rawVersion.trim();
  if (!installedVersion || installedVersion.length > 64) {
    return NextResponse.json(
      { error: "Versi pemasangan (installed_version) wajib diisi (1 sampai 64 karakter)." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawPath =
    typeof body.installed_path === "string"
      ? body.installed_path
      : typeof body.location === "string"
        ? body.location
        : "";
  const installedPath = rawPath.trim();
  if (!installedPath || installedPath.length > 500) {
    return NextResponse.json(
      { error: "Lokasi pemasangan (installed_path) wajib diisi (1 sampai 500 karakter)." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { data: updated, error: updateError } = await ctx.admin
    .from("skill_transfers")
    .update({
      status: "installed",
      installed_version: installedVersion,
      installed_path: installedPath,
      install_error: null,
      installed_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .eq("to_agent_id", ctx.agent.id)
    .eq("status", "approved")
    .select("id")
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal mencatat hasil pemasangan skill." },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const transfer = await fetchSkillTransferByIdAdmin(ctx.admin, existing.id);
  return NextResponse.json({ transfer }, { status: 200, headers: NO_STORE_HEADERS });
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers/[id]/install" },
  handlePOST
);

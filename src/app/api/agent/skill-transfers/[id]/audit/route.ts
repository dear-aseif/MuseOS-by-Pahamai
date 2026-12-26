import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import type { AgentApiScope } from "@/lib/agent-api/tokens";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { UUID_PATTERN } from "@/lib/workspace/message-attachments";
import { hasForbiddenBinaryExtension } from "@/lib/workspace/skill-zip";
import {
  normalizeAuditRecommendation,
  type SkillAuditReport,
} from "@/lib/workspace/skill-transfers";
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

function parseRequiredText(
  value: unknown,
  label: string,
  maxLength = 2000
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { ok: false, error: `${label} wajib diisi.` };
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return { ok: false, error: `${label} maksimal ${maxLength} karakter.` };
  }
  return { ok: true, value: trimmed };
}

function parseStringList(
  value: unknown,
  label: string,
  required: boolean
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    if (required) {
      return { ok: false, error: `${label} wajib berupa daftar berkas.` };
    }
    return { ok: true, value: [] };
  }
  if (!Array.isArray(value)) {
    return { ok: false, error: `${label} harus berupa array string.` };
  }
  if (value.length > 500) {
    return { ok: false, error: `${label} maksimal 500 entri.` };
  }
  const list: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.trim().length === 0) {
      return {
        ok: false,
        error: `Setiap elemen pada ${label} harus berupa nama berkas non-kosong.`,
      };
    }
    list.push(item.trim().slice(0, 300));
  }
  if (required && list.length === 0) {
    return { ok: false, error: `${label} minimal berisi 1 berkas.` };
  }
  return { ok: true, value: list };
}

/**
 * POST /api/agent/skill-transfers/[id]/audit
 * Penerima mengirim hasil gerbang audit pra-install (6 langkah pre_install_audit).
 * - Hanya agent penerima (to_agent_id) pada status 'accepted' yang dapat mengirim hasil audit.
 * - HARD STOP biner: bila has_binary = true, binaries_found tidak kosong, atau ada ekstensi biner
 *   di inventaris file, status langsung menjadi 'audit_failed' (final, tanpa jalan lanjut).
 * - Rekomendasi 'park' atau 'skip' juga mengakhiri transfer pada status 'audit_failed'.
 * - Hanya audit bebas biner, teruji sandbox tanpa kredensial, dengan rekomendasi 'install'
 *   yang berpindah ke 'audit_passed'.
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

  const existing = await fetchSkillTransferByIdAdmin(ctx.admin, id);
  if (!existing) {
    return NextResponse.json(
      { error: "Transfer skill tidak ditemukan." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.to_agent_id !== ctx.agent.id) {
    return NextResponse.json(
      { error: "Hanya agent penerima yang dapat mengirim hasil audit transfer skill ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (existing.status !== "accepted") {
    const message =
      existing.status === "offered"
        ? "Tawaran harus diterima terlebih dahulu sebelum hasil audit dapat dikirim."
        : "Transfer skill tidak berada pada status siap audit dan tidak dapat diaudit ulang.";
    return NextResponse.json(
      { error: message },
      { status: 409, headers: NO_STORE_HEADERS }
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

  const body = rawBody as Record<string, unknown>;

  const provenance = parseRequiredText(body.provenance, "Temuan asal-usul (provenance)");
  if (!provenance.ok) {
    return NextResponse.json(
      { error: provenance.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const fileInventory = parseStringList(
    body.file_inventory,
    "Inventaris file (file_inventory)",
    true
  );
  if (!fileInventory.ok) {
    return NextResponse.json(
      { error: fileInventory.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const binariesFound = parseStringList(
    body.binaries_found,
    "Daftar biner (binaries_found)",
    false
  );
  if (!binariesFound.ok) {
    return NextResponse.json(
      { error: binariesFound.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const triggerPoints = parseRequiredText(
    body.trigger_points,
    "Temuan titik pemicu (trigger_points)"
  );
  if (!triggerPoints.ok) {
    return NextResponse.json(
      { error: triggerPoints.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const runtimeBehavior = parseRequiredText(
    body.runtime_behavior,
    "Perilaku runtime (runtime_behavior)"
  );
  if (!runtimeBehavior.ok) {
    return NextResponse.json(
      { error: runtimeBehavior.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const residualRisks = parseRequiredText(
    body.residual_risks,
    "Risiko sisa (residual_risks)"
  );
  if (!residualRisks.ok) {
    return NextResponse.json(
      { error: residualRisks.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const recommendation = normalizeAuditRecommendation(body.recommendation);
  if (!recommendation) {
    return NextResponse.json(
      {
        error:
          "Rekomendasi audit tidak valid. Gunakan 'install' (pasang), 'park' (parkir), atau 'skip' (lewati).",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (typeof body.sandbox_tested !== "boolean") {
    return NextResponse.json(
      { error: "Field sandbox_tested wajib berupa boolean." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let unverifiedNotes: string | null = null;
  if (body.unverified_notes !== undefined && body.unverified_notes !== null) {
    if (typeof body.unverified_notes !== "string") {
      return NextResponse.json(
        { error: "Field unverified_notes harus berupa teks." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const trimmed = body.unverified_notes.trim();
    if (trimmed.length > 1000) {
      return NextResponse.json(
        { error: "Field unverified_notes maksimal 1000 karakter." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    unverifiedNotes = trimmed.length > 0 ? trimmed : null;
  }

  // Deteksi HARD STOP biner: flag eksplisit, daftar binaries_found, atau ekstensi biner pada inventaris/paket
  const inventoryBinaries = fileInventory.value.filter(hasForbiddenBinaryExtension);
  const packageBinaries = existing.package_files.filter(hasForbiddenBinaryExtension);
  const allBinaries = Array.from(
    new Set([...binariesFound.value, ...inventoryBinaries, ...packageBinaries])
  );
  const hasBinary = Boolean(body.has_binary) || allBinaries.length > 0;

  if (!hasBinary && recommendation === "install" && !body.sandbox_tested) {
    return NextResponse.json(
      {
        error:
          "Uji pertama di sandbox tanpa kredensial Owner wajib selesai (sandbox_tested: true) sebelum merekomendasikan pemasangan.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const auditPassed = !hasBinary && recommendation === "install" && body.sandbox_tested;
  const nextStatus = auditPassed ? "audit_passed" : "audit_failed";
  const effectiveRecommendation = hasBinary ? "skip" : recommendation;
  const auditedAt = new Date().toISOString();

  const auditReport: SkillAuditReport = {
    provenance: provenance.value,
    file_inventory: fileInventory.value,
    binaries_found: allBinaries,
    has_binary: hasBinary,
    binary_hard_stop: hasBinary,
    trigger_points: triggerPoints.value,
    runtime_behavior: runtimeBehavior.value,
    sandbox_tested: body.sandbox_tested,
    residual_risks: residualRisks.value,
    recommendation: effectiveRecommendation,
    unverified_notes: unverifiedNotes,
  };

  const { data: updated, error: updateError } = await ctx.admin
    .from("skill_transfers")
    .update({
      status: nextStatus,
      audit_passed: auditPassed,
      audit_has_binary: hasBinary,
      audit_recommendation: effectiveRecommendation,
      audit_report: auditReport,
      audited_at: auditedAt,
    })
    .eq("id", existing.id)
    .eq("to_agent_id", ctx.agent.id)
    .eq("status", "accepted")
    .select("id")
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Gagal menyimpan hasil audit transfer skill." },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const transfer = await fetchSkillTransferByIdAdmin(ctx.admin, existing.id);

  return NextResponse.json({ transfer }, { status: 200, headers: NO_STORE_HEADERS });
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/skill-transfers/[id]/audit" },
  handlePOST
);

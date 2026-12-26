import type { SupabaseClient } from "@supabase/supabase-js";
import {
  normalizeSkillTransferRow,
  SKILL_AUDIT_RECOMMENDATION_LABELS,
  SKILL_TRANSFER_SELECT,
  type ApprovalSkillAuditPayload,
  type RawSkillTransferRow,
  type SkillAuditReport,
  type SkillTransferItem,
} from "@/lib/workspace/skill-transfers";

export async function fetchSkillTransferByIdAdmin(
  admin: SupabaseClient,
  transferId: string
): Promise<SkillTransferItem | null> {
  const { data, error } = await admin
    .from("skill_transfers")
    .select(SKILL_TRANSFER_SELECT)
    .eq("id", transferId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return normalizeSkillTransferRow(data as unknown as RawSkillTransferRow);
}

/**
 * Mengirim pemberitahuan pesan sistem ke channel divisi agent terkait (bila tersedia).
 * Bersifat best-effort: kegagalan kirim pesan tidak menggagalkan transaksi transfer skill.
 */
export async function notifyAgentDivisionChannel(
  admin: SupabaseClient,
  params: {
    targetAgentId: string;
    senderAgentId: string;
    senderUserId: string | null;
    content: string;
    metadata: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const { data: channel } = await admin
      .from("channels")
      .select("id")
      .eq("kind", "division")
      .eq("agent_id", params.targetAgentId)
      .eq("is_archived", false)
      .limit(1)
      .maybeSingle();

    if (!channel?.id) {
      return;
    }

    await admin.from("messages").insert({
      channel_id: channel.id,
      sender_user_id: params.senderUserId,
      sender_agent_id: params.senderAgentId,
      content: params.content,
      message_type: "system",
      metadata: params.metadata,
    });
  } catch {
    // Abaikan kegagalan pemberitahuan agar tidak mengganggu alur utama transfer skill.
  }
}

export function buildSkillApprovalDescription(params: {
  skillName: string;
  skillVersion: string | null;
  fromAgentName: string;
  toAgentName: string;
  fileName: string;
  report: SkillAuditReport;
  extraNote?: string | null;
}): string {
  const versionText = params.skillVersion ? ` v${params.skillVersion}` : "";
  const binarySummary = params.report.has_binary
    ? `Biner terdeteksi (${params.report.binaries_found.join(", ") || "ya"})`
    : "0 biner (seluruh berkas teks/skrip terbaca)";
  const lines = [
    `Transfer skill "${params.skillName}${versionText}" dari ${params.fromAgentName} ke ${params.toAgentName} (${params.fileName}).`,
    `Asal-usul: ${params.report.provenance}`,
    `Inventaris file (${params.report.file_inventory.length} berkas): ${binarySummary}`,
    `Titik pemicu: ${params.report.trigger_points}`,
    `Perilaku runtime: ${params.report.runtime_behavior}`,
    `Uji sandbox tanpa kredensial: ${params.report.sandbox_tested ? "Lulus" : "Belum dijalankan"}`,
    `Risiko sisa: ${params.report.residual_risks}`,
    `Rekomendasi audit: ${SKILL_AUDIT_RECOMMENDATION_LABELS[params.report.recommendation]}`,
  ];
  if (params.extraNote) {
    lines.push(`Catatan penerima: ${params.extraNote}`);
  }
  return lines.join("\n");
}

export function buildSkillApprovalPayload(
  transfer: SkillTransferItem,
  report: SkillAuditReport
): ApprovalSkillAuditPayload {
  return {
    kind: "skill_transfer",
    skill_transfer_id: transfer.id,
    skill_name: transfer.skill_name,
    skill_version: transfer.skill_version,
    from_agent: {
      id: transfer.from_agent?.id ?? transfer.from_agent_id,
      slug: transfer.from_agent?.slug ?? "",
      name: transfer.from_agent?.name ?? "Pengirim",
    },
    to_agent: {
      id: transfer.to_agent?.id ?? transfer.to_agent_id,
      slug: transfer.to_agent?.slug ?? "",
      name: transfer.to_agent?.name ?? "Penerima",
    },
    file_name: transfer.file_name,
    size_bytes: transfer.size_bytes,
    package_sha256: transfer.package_sha256,
    audit_summary: {
      provenance: report.provenance,
      file_inventory: report.file_inventory,
      file_count: report.file_inventory.length,
      binaries_found: report.binaries_found,
      has_binary: report.has_binary,
      trigger_points: report.trigger_points,
      runtime_behavior: report.runtime_behavior,
      sandbox_tested: report.sandbox_tested,
      residual_risks: report.residual_risks,
      recommendation: report.recommendation,
      audited_at: transfer.audited_at,
    },
  };
}

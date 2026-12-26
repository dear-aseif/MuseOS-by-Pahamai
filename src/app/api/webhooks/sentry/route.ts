import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextResponse } from "next/server";
import { createServerAdminClient, NO_STORE_HEADERS } from "@/lib/agent-api/auth";
import { notifyOwnersNewApproval } from "@/lib/server/push";
import {
  buildSentryApprovalDescription,
  buildSentryApprovalTitle,
  buildSentryChannelMessage,
  extractSentryAlert,
  MAX_SENTRY_WEBHOOK_BYTES,
  normalizeSentryResource,
  verifySentrySignature,
} from "@/lib/server/sentry-webhook";

export const dynamic = "force-dynamic";

interface RecordSentryAlertRow {
  id: string;
  dedup_key: string;
  sentry_issue_id: string | null;
  project_slug: string | null;
  title: string;
  culprit: string | null;
  level: string;
  critical_category: string | null;
  status: string;
  occurrence_count: number | string;
  escalation_count: number;
  approval_id: string | null;
  channel_message_id: string | null;
  sentry_url: string | null;
  is_new: boolean;
  is_duplicate_delivery: boolean;
  should_notify: boolean;
  is_critical: boolean;
  recent_count_10m: number | string;
  is_reescalation: boolean;
}

async function readSentryWebhookSecret(): Promise<string | null> {
  try {
    const context = await getCloudflareContext({ async: true });
    const cfVal = (
      context.env as unknown as Record<string, string | undefined>
    )?.SENTRY_WEBHOOK_SECRET;
    if (typeof cfVal === "string" && cfVal.trim()) {
      return cfVal;
    }
  } catch {
    // Di luar Cloudflare Workers, lanjut baca dari process.env.
  }
  const envVal = process.env.SENTRY_WEBHOOK_SECRET;
  if (typeof envVal === "string" && envVal.trim()) {
    return envVal;
  }
  return null;
}

/**
 * POST /api/webhooks/sentry
 * Menerima webhook resmi Sentry, memverifikasi tanda tangan HMAC-SHA256 atas
 * raw body bytes, melakukan dedup atomik lewat RPC record_sentry_alert,
 * mengirim ringkasan ke kanal umum, dan membuat kartu persetujuan kritis untuk
 * Owner bila memenuhi ambang ACC: fatal, error database/auth/payment sejak
 * kejadian pertama, atau 3 kejadian dalam 10 menit; eskalasi ulang sesudah
 * 60 menit bila masih terjadi.
 *
 * Sengaja TIDAK dibungkus withApiErrorLogging agar kegagalan 5xx pada endpoint
 * webhook ini tidak mengirim error baru ke Sentry yang bisa memicu loop.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const secret = await readSentryWebhookSecret();
    if (!secret) {
      return NextResponse.json(
        { error: "Webhook Sentry belum dikonfigurasi." },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredLength = Number.parseInt(contentLengthHeader, 10);
      if (
        Number.isFinite(declaredLength) &&
        declaredLength > MAX_SENTRY_WEBHOOK_BYTES
      ) {
        return NextResponse.json(
          { error: "Ukuran payload melebihi batas 256 KB." },
          { status: 413, headers: NO_STORE_HEADERS }
        );
      }
    }

    const rawBuffer = await request.arrayBuffer();
    const rawBytes = new Uint8Array(rawBuffer);
    if (rawBytes.byteLength > MAX_SENTRY_WEBHOOK_BYTES) {
      return NextResponse.json(
        { error: "Ukuran payload melebihi batas 256 KB." },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }

    const signatureHeader =
      request.headers.get("sentry-hook-signature") ??
      request.headers.get("sentry-app-signature");
    const signatureValid = await verifySentrySignature(
      rawBytes,
      signatureHeader,
      secret
    );
    if (!signatureValid) {
      return NextResponse.json(
        { error: "Tanda tangan webhook tidak valid." },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    let parsedBody: unknown;
    try {
      const rawText = new TextDecoder().decode(rawBytes);
      parsedBody = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: "Payload JSON tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const resource = normalizeSentryResource(
      request.headers.get("sentry-hook-resource")
    );
    if (!resource) {
      return NextResponse.json(
        { ok: true, ignored: true },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const extracted = await extractSentryAlert(parsedBody, resource);
    if (!extracted) {
      return NextResponse.json(
        { ok: true, ignored: true },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const admin = await createServerAdminClient();
    if (!admin) {
      console.error("[sentry-webhook] konfigurasi admin database tidak tersedia.");
      return NextResponse.json(
        { error: "Layanan database sementara tidak tersedia." },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const requestId = request.headers.get("request-id")?.trim() || null;

    const { data: rpcData, error: rpcError } = await admin.rpc(
      "record_sentry_alert",
      {
        p_dedup_key: extracted.dedupKey,
        p_sentry_issue_id: extracted.sentryIssueId,
        p_project_slug: extracted.projectSlug,
        p_title: extracted.title,
        p_culprit: extracted.culprit,
        p_level: extracted.level,
        p_critical_category: extracted.criticalCategory,
        p_sentry_url: extracted.sentryUrl,
        p_payload: extracted.safeSummary,
        p_request_id: requestId,
      }
    );

    const row = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as
      | RecordSentryAlertRow
      | undefined;

    if (rpcError || !row) {
      console.error(
        "[sentry-webhook] gagal mencatat alert via record_sentry_alert."
      );
      return NextResponse.json(
        { error: "Gagal mencatat alert Sentry." },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const occurrenceCount = Number(row.occurrence_count);
    const recentCount10Min = Number(row.recent_count_10m ?? 0);

    if (row.is_duplicate_delivery) {
      return NextResponse.json(
        {
          ok: true,
          dedup_key: row.dedup_key,
          occurrence_count: occurrenceCount,
          notified: false,
          critical: false,
          critical_category: row.critical_category,
          recent_count_10m: recentCount10Min,
          approval_created: false,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    let samAgentId: string | null = null;
    if (row.should_notify || row.is_critical) {
      const { data: samAgent } = await admin
        .from("agents")
        .select("id")
        .eq("slug", "sam")
        .maybeSingle();
      samAgentId = (samAgent as { id?: string } | null)?.id ?? null;
    }

    let approvalCreated = false;
    let approvalStatusLabel = "belum diperlukan";

    if (row.is_critical) {
      let existingStatus: string | null = null;
      if (row.approval_id) {
        const { data: existingApproval } = await admin
          .from("approvals")
          .select("status")
          .eq("id", row.approval_id)
          .maybeSingle();
        existingStatus =
          (existingApproval as { status?: string } | null)?.status ?? null;
      }

      if (existingStatus === "pending") {
        approvalStatusLabel = "sudah menunggu persetujuan Owner";
      } else {
        const shouldCreateApproval =
          !row.approval_id ||
          existingStatus === null ||
          (existingStatus !== "pending" && row.should_notify && row.is_critical);

        if (shouldCreateApproval && samAgentId) {
          try {
            const approvalTitle = buildSentryApprovalTitle(row.title);
            const approvalDescription = buildSentryApprovalDescription({
              level: row.level,
              occurrenceCount,
              criticalCategory: row.critical_category,
              recentCount10Min,
              culprit: row.culprit,
              sentryUrl: row.sentry_url,
              dedupKey: row.dedup_key,
            });

            const { data: insertedApproval, error: approvalError } = await admin
              .from("approvals")
              .insert({
                agent_id: samAgentId,
                category: "access_security",
                title: approvalTitle,
                description: approvalDescription,
                payload: {
                  kind: "sentry_alert",
                  dedup_key: row.dedup_key,
                  sentry_issue_id: row.sentry_issue_id,
                  level: row.level,
                  critical_category: row.critical_category,
                  occurrence_count: occurrenceCount,
                  recent_count_10m: recentCount10Min,
                },
                status: "pending",
              })
              .select("id")
              .maybeSingle();

            if (!approvalError && insertedApproval?.id) {
              approvalCreated = true;
              approvalStatusLabel = "kartu kritis dibuat untuk Owner";

              await admin.from("approval_audit_logs").insert({
                approval_id: insertedApproval.id,
                agent_id: samAgentId,
                actor_user_id: null,
                action: "submitted",
                note: "Diajukan otomatis oleh sistem monitor Sentry.",
              });

              await admin
                .from("sentry_alerts")
                .update({ approval_id: insertedApproval.id })
                .eq("id", row.id);

              await notifyOwnersNewApproval({
                id: insertedApproval.id,
                title: approvalTitle,
                category: "access_security",
              });
            } else {
              console.error(
                "[sentry-webhook] gagal membuat kartu persetujuan kritis."
              );
              approvalStatusLabel = "gagal membuat kartu persetujuan";
            }
          } catch {
            console.error(
              "[sentry-webhook] pengecualian saat membuat kartu persetujuan."
            );
            approvalStatusLabel = "gagal membuat kartu persetujuan";
          }
        } else if (!samAgentId) {
          console.error("[sentry-webhook] agent sam tidak ditemukan.");
          approvalStatusLabel = "agent sam tidak tersedia";
        } else {
          approvalStatusLabel = "sudah diputuskan sebelumnya";
        }
      }
    }

    let notified = false;
    if (row.should_notify) {
      try {
        const { data: channels } = await admin
          .from("channels")
          .select("id, slug")
          .in("slug", ["umum", "pengumuman"])
          .eq("is_archived", false);

        const channelList = (channels ?? []) as Array<{
          id: string;
          slug: string;
        }>;
        const targetChannel =
          channelList.find((ch) => ch.slug === "umum") ??
          channelList.find((ch) => ch.slug === "pengumuman") ??
          null;

        if (targetChannel && samAgentId) {
          const messageContent = buildSentryChannelMessage({
            level: row.level,
            title: row.title,
            occurrenceCount,
            criticalCategory: row.critical_category,
            recentCount10Min,
            isReescalation: row.is_reescalation,
            sentryUrl: row.sentry_url,
            approvalStatusLabel,
          });

          const { data: insertedMessage, error: messageError } = await admin
            .from("messages")
            .insert({
              channel_id: targetChannel.id,
              sender_agent_id: samAgentId,
              sender_user_id: null,
              content: messageContent,
              message_type: "system",
              metadata: {
                kind: "sentry_alert",
                dedup_key: row.dedup_key,
                occurrence_count: occurrenceCount,
                recent_count_10m: recentCount10Min,
                critical_category: row.critical_category,
                is_reescalation: row.is_reescalation,
                level: row.level,
                escalation_count: row.escalation_count,
              },
            })
            .select("id")
            .maybeSingle();

          if (!messageError && insertedMessage?.id) {
            notified = true;
            await admin
              .from("sentry_alerts")
              .update({ channel_message_id: insertedMessage.id })
              .eq("id", row.id);
          } else {
            console.error("[sentry-webhook] gagal mengirim pesan ke kanal umum.");
          }
        } else {
          console.error(
            "[sentry-webhook] kanal umum/pengumuman atau agent sam tidak ditemukan."
          );
        }
      } catch {
        console.error("[sentry-webhook] pengecualian saat mengirim pesan kanal.");
      }
    }

    return NextResponse.json(
      {
        ok: true,
        dedup_key: row.dedup_key,
        occurrence_count: occurrenceCount,
        notified,
        critical: row.is_critical,
        critical_category: row.critical_category,
        recent_count_10m: recentCount10Min,
        is_reescalation: row.is_reescalation,
        approval_created: approvalCreated,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    console.error("[sentry-webhook] kesalahan tak terduga saat memproses webhook.");
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses webhook Sentry." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

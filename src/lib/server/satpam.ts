import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createServerAdminClient } from "@/lib/agent-api/auth";

// Pilot Satpam GLM Flash + Ronda 3 menit, mode shadow.
// Label dan catatan hanya DICATAT. Tidak ada routing yang berubah,
// tidak ada event yang ditahan, kegagalan model berarti event lewat.

export * from "./satpam-core";
import {
  estimateNeurons,
  parseSatpamLabel,
  rondaThreshold,
  MODEL_TIMEOUT_MS,
  RESERVE_NEURONS,
  SATPAM_MODEL,
  type SatpamEvent,
  type SatpamLabel,
} from "./satpam-core";

interface AiBinding {
  run: (
    model: string,
    input: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
}

async function getAiBinding(): Promise<AiBinding | null> {
  try {
    const context = await getCloudflareContext({ async: true });
    const env = (context.env ?? {}) as Record<string, unknown>;
    const ai = env["AI"] as AiBinding | undefined;
    return ai && typeof ai.run === "function" ? ai : null;
  } catch {
    return null;
  }
}

type ReserveResult =
  | "ok"
  | "skipped_budget"
  | "skipped_daily"
  | "skipped_kill_switch";

async function reserve(
  admin: NonNullable<Awaited<ReturnType<typeof createServerAdminClient>>>
): Promise<ReserveResult> {
  const { data, error } = await admin.rpc("satpam_reserve", {
    p_neurons: RESERVE_NEURONS,
  });
  if (error || typeof data !== "string") return "skipped_kill_switch";
  return data as ReserveResult;
}

async function callModel(
  ai: AiBinding,
  prompt: string
): Promise<{ label: SatpamLabel | null; neurons: number; error: string | null }> {
  try {
    const result = await Promise.race([
      ai.run(SATPAM_MODEL, {
        messages: [
          {
            role: "system",
            content:
              "Kamu classifier event workspace agent. Balas HANYA JSON valid: " +
              '{"target_agent":"elsa|sam|deva|lulu|hermes|owner|tidak_ada",' +
              '"urgency":"mendesak|biasa|sepele","needs_wake":true|false,' +
              '"reason":"satu kalimat pendek Bahasa Indonesia"}',
          },
          { role: "user", content: prompt.slice(0, 2000) },
        ],
        max_tokens: 800,
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("timeout model")), MODEL_TIMEOUT_MS)
      ),
    ]);
    const usage = (result.usage ?? {}) as Record<string, unknown>;
    const promptTokens =
      typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 500;
    const completionTokens =
      typeof usage.completion_tokens === "number"
        ? usage.completion_tokens
        : 80;
    const neurons =
      typeof usage.neurons === "number"
        ? Math.max(1, Math.ceil(usage.neurons))
        : estimateNeurons(promptTokens, completionTokens);
    const choices = result.choices as
      | { message?: { content?: string; reasoning_content?: string } }[]
      | undefined;
    const rawText =
      typeof result.response === "string"
        ? result.response
        : choices?.[0]?.message?.content ||
          choices?.[0]?.message?.reasoning_content;
    const label = parseSatpamLabel(rawText ?? result);
    return {
      label,
      neurons,
      error: label
        ? null
        : `JSON label tidak valid dari model: ${String(rawText ?? "").slice(0, 160)}`,
    };
  } catch (err) {
    return {
      label: null,
      neurons: RESERVE_NEURONS,
      error: err instanceof Error ? err.message : "panggilan model gagal",
    };
  }
}

// Melabeli satu event dalam mode shadow. Tidak pernah melempar error,
// tidak pernah menahan event. Panggil dari after() agar respons tidak menunggu.
export async function labelEventShadow(event: SatpamEvent): Promise<void> {
  try {
    const admin = await createServerAdminClient();
    if (!admin) return;
    const gate = await reserve(admin);
    const preview = event.content.slice(0, 300);
    if (gate !== "ok") {
      await admin.from("satpam_labels").insert({
        event_type: event.eventType,
        event_id: event.eventId ?? null,
        channel_slug: event.channelSlug ?? null,
        sender_label: event.senderLabel ?? null,
        content_preview: preview,
        status: gate,
        neurons: 0,
      });
      return;
    }
    const ai = await getAiBinding();
    if (!ai) {
      await admin.rpc("satpam_adjust", { p_delta: -RESERVE_NEURONS });
      await admin.from("satpam_labels").insert({
        event_type: event.eventType,
        event_id: event.eventId ?? null,
        channel_slug: event.channelSlug ?? null,
        sender_label: event.senderLabel ?? null,
        content_preview: preview,
        status: "failed",
        error: "binding AI tidak tersedia",
        neurons: 0,
      });
      return;
    }
    const prompt =
      `Jenis event: ${event.eventType}\n` +
      `Kanal: ${event.channelSlug ?? "-"}\n` +
      `Pengirim: ${event.senderLabel ?? "-"}\n` +
      `Isi: ${event.content.slice(0, 1500)}`;
    const { label, neurons, error } = await callModel(ai, prompt);
    await admin.rpc("satpam_adjust", { p_delta: neurons - RESERVE_NEURONS });
    await admin.from("satpam_labels").insert({
      event_type: event.eventType,
      event_id: event.eventId ?? null,
      channel_slug: event.channelSlug ?? null,
      sender_label: event.senderLabel ?? null,
      content_preview: preview,
      target_agent: label?.target_agent ?? null,
      urgency: label?.urgency ?? null,
      needs_wake: label?.needs_wake ?? null,
      reason: label?.reason ?? null,
      neurons,
      status: label ? "ok" : "failed",
      error,
    });
  } catch {
    // Shadow tidak pernah mengganggu alur utama.
  }
}

interface InboxRow {
  id: string;
  agent_id: string;
  source_type: string;
  created_at: string;
  agent: { slug: string; name: string } | null;
  task: { title: string } | null;
}

// Satu putaran ronda: catat item inbox belum dibaca yang basi.
// Tidak mengetuk, tidak mengirim apa pun. Dedupe per ambang 3/15/60 menit
// ditegakkan constraint unik di database.
export async function runRondaShadow(): Promise<{ recorded: number }> {
  let recorded = 0;
  try {
    const admin = await createServerAdminClient();
    if (!admin) return { recorded };
    const cutoff = new Date(Date.now() - 3 * 60_000).toISOString();
    const { data } = await admin
      .from("agent_inbox_items")
      .select(
        "id, agent_id, source_type, created_at, agent:agents(slug, name), task:tasks(title)"
      )
      .eq("status", "unread")
      .lt("created_at", cutoff)
      .order("created_at", { ascending: true })
      .limit(50);
    const rows = (data ?? []) as unknown as InboxRow[];
    const now = new Date();
    const jam = now.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    });
    for (const row of rows) {
      const ageMinutes =
        (now.getTime() - new Date(row.created_at).getTime()) / 60_000;
      const threshold = rondaThreshold(ageMinutes);
      if (!threshold || !row.agent) continue;
      // Klaim dedupe SEBELUM memanggil model: sisipkan baris penanda dan
      // biarkan constraint unik (inbox_item_id, threshold_minutes) yang
      // memutuskan. Cek-lalu-sisip (TOCTOU) membuat dua ronda tumpang
      // tindih sama-sama membakar Neurons. Baris klaim berstatus failed
      // sampai diperbarui hasil akhir di bawah; bila proses mati di
      // tengah, klaim tetap ada dan model tidak dipanggil ulang.
      const claimNote =
        `seharusnya mengetuk ${row.agent.slug} pada ${jam} WITA karena ` +
        `item ${row.source_type} belum dibaca ${Math.floor(ageMinutes)} menit`;
      const { data: claim, error: claimError } = await admin
        .from("ronda_records")
        .insert({
          inbox_item_id: row.id,
          agent_slug: row.agent.slug,
          threshold_minutes: threshold,
          note: claimNote,
          urgency: null,
          reason: "klaim dedupe, penilaian belum selesai",
          neurons: 0,
          status: "failed",
        })
        .select("id")
        .single();
      if (claimError || !claim) continue; // sudah diklaim ronda lain

      const gate = await reserve(admin);
      let urgency: string | null = null;
      let reason: string | null = null;
      let neurons = 0;
      let status: string = gate;
      if (gate === "ok") {
        const ai = await getAiBinding();
        if (!ai) {
          await admin.rpc("satpam_adjust", { p_delta: -RESERVE_NEURONS });
          status = "failed";
          reason = "binding AI tidak tersedia";
        } else {
          const result = await callModel(
            ai,
            `Item inbox belum dibaca ${Math.floor(ageMinutes)} menit untuk agent ${row.agent.slug}. ` +
              `Jenis: ${row.source_type}. Judul tugas: ${row.task?.title ?? "-"}`
          );
          neurons = result.neurons;
          await admin.rpc("satpam_adjust", {
            p_delta: neurons - RESERVE_NEURONS,
          });
          urgency = result.label?.urgency ?? null;
          reason = result.label?.reason ?? result.error;
          status = result.label ? "ok" : "failed";
        }
      }
      const note = claimNote + (reason ? `: ${reason}` : "");
      const { error } = await admin
        .from("ronda_records")
        .update({ note, urgency, reason, neurons, status })
        .eq("id", claim.id);
      if (!error) recorded += 1;
    }
    await admin
      .from("satpam_pilot_state")
      .update({ last_ronda_at: now.toISOString() })
      .eq("id", 1);
  } catch {
    // Ronda shadow tidak pernah mengganggu alur utama.
  }
  return { recorded };
}

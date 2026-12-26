import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  getAgentAccessibleChannels,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  BUDGET_TOTAL_NEURONS,
  DAILY_LIMIT_NEURONS,
} from "@/lib/server/satpam-core";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

/**
 * GET /api/agent/satpam
 * Membaca data pilot Satpam + Ronda mode shadow untuk verifikasi dua sisi
 * antar agent: status enabled, penghitung Neurons, ronda terakhir, label
 * terakhir, dan catatan ronda terakhir.
 * Khusus baca. content_preview, reason, error, dan note TIDAK ikut dibuka,
 * jadi isi pesan tidak terbuka ke agent lain. Kill switch tetap khusus
 * Owner lewat halaman /satpam.
 * S-02: label hanya untuk kanal non-DM yang dapat diakses agent pemanggil
 * (plus kejadian tanpa kanal yang menyangkut agent ini sendiri), dan
 * catatan ronda hanya milik agent pemanggil. Metadata DM/divisi/proyek
 * lain tidak dibuka ke agent mana pun lewat endpoint ini.
 * Memerlukan salah satu scope: inbox:read atau tasks:write.
 * Disetujui Owner 13 Des 2026 lewat kartu persetujuan access_security.
 */
async function handleGET(request: Request) {
  const auth = await authenticateAgentRequest(request, [
    "inbox:read",
    "tasks:write",
  ]);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  // S-02: batasi label ke kanal yang memang dapat diakses agent pemanggil.
  // getAgentAccessibleChannels hanya mengembalikan kanal general/division/
  // project yang berhak diakses (DM tidak pernah ikut), jadi label DM lama
  // pun tidak bocor. Slug disaring ke pola aman sebelum masuk filter .or()
  // PostgREST agar tidak bisa menyisipkan predikat lain.
  const SAFE_SLUG = /^[a-z0-9_-]+$/i;
  const accessibleChannels = await getAgentAccessibleChannels(ctx);
  const accessibleSlugs = accessibleChannels
    .map((channel) => channel.slug)
    .filter((slug) => SAFE_SLUG.test(slug));
  const ownSlug = SAFE_SLUG.test(ctx.agent.slug) ? ctx.agent.slug : null;
  const labelFilters: string[] = [];
  if (accessibleSlugs.length > 0) {
    labelFilters.push(
      `channel_slug.in.(${accessibleSlugs.map((slug) => `"${slug}"`).join(",")})`
    );
  }
  if (ownSlug) {
    // Kejadian tanpa kanal (tugas baru, kartu persetujuan) hanya bila
    // pengirim atau targetnya agent pemanggil sendiri.
    labelFilters.push(
      `and(channel_slug.is.null,sender_label.eq.${ownSlug})`,
      `and(channel_slug.is.null,target_agent.eq.${ownSlug})`
    );
  }

  const labelsBaseQuery = ctx.admin
    .from("satpam_labels")
    .select(
      "id, event_type, channel_slug, sender_label, target_agent, urgency, needs_wake, model, neurons, status, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(30);
  // Tanpa kanal yang dapat diakses dan tanpa slug aman, jangan buka label
  // apa pun (fail closed), bukan seluruh tabel.
  const labelsQueryPromise =
    labelFilters.length > 0
      ? labelsBaseQuery.or(labelFilters.join(","))
      : Promise.resolve({ data: [], error: null });

  const [stateQuery, labelsQuery, rondaQuery] = await Promise.all([
    ctx.admin
      .from("satpam_pilot_state")
      .select(
        "enabled, total_neurons, daily_neurons, daily_date, budget_exhausted_at, last_ronda_at, updated_at"
      )
      .eq("id", 1)
      .maybeSingle(),
    labelsQueryPromise,
    ctx.admin
      .from("ronda_records")
      .select(
        "id, agent_slug, threshold_minutes, urgency, neurons, status, created_at"
      )
      .eq("agent_slug", ctx.agent.slug)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  if (stateQuery.error || labelsQuery.error || rondaQuery.error) {
    return NextResponse.json(
      { error: "Gagal memuat data pilot satpam." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const state = stateQuery.data;
  const totalNeurons = Number(state?.total_neurons ?? 0);

  return NextResponse.json(
    {
      agent: ctx.agent,
      mode: "shadow",
      state: {
        enabled: Boolean(state?.enabled ?? true),
        total_neurons: totalNeurons,
        daily_neurons: Number(state?.daily_neurons ?? 0),
        daily_date: state?.daily_date ?? null,
        budget_total_neurons: BUDGET_TOTAL_NEURONS,
        daily_limit_neurons: DAILY_LIMIT_NEURONS,
        total_usd: Number(((totalNeurons / 1000) * 0.011).toFixed(4)),
        budget_exhausted_at: state?.budget_exhausted_at ?? null,
        last_ronda_at: state?.last_ronda_at ?? null,
        updated_at: state?.updated_at ?? null,
      },
      labels: (labelsQuery.data ?? []).map((row) => ({
        ...row,
        neurons: Number(row.neurons),
      })),
      ronda_records: (rondaQuery.data ?? []).map((row) => ({
        ...row,
        neurons: Number(row.neurons),
      })),
    },
    { headers: NO_STORE_HEADERS }
  );
}

export const GET = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/satpam" },
  handleGET
);

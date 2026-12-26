import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const TARGET_KEY_PATTERN = /^[a-z0-9_-]+$/;
const DM_CHANNEL_DESCRIPTION = "Percakapan pesan pribadi antara dua pihak.";

/**
 * Identitas pasangan DM berbasis user id terurut (T-04).
 * Slug legacy dm-<key_a>-<key_b> ambigu karena slug agent boleh mengandung
 * '-': pasangan (a-b, c) dan (a, b-c) menghasilkan slug yang sama.
 * Channel baru memakai slug dm-<uuid_kecil>-<uuid_besar> dan dm_pair_key
 * '<uuid_kecil>:<uuid_besar>'; slug legacy hanya dipakai untuk menemukan
 * channel lama yang anggotanya terbukti subset dari pasangan peminta.
 */
function buildCanonicalDmKeys(
  meKey: string,
  targetKey: string,
  meUserId: string,
  targetUserId: string
): {
  firstKey: string;
  secondKey: string;
  legacySlug: string;
  pairSlug: string;
  pairKey: string;
  name: string;
} {
  const [firstKey, secondKey] =
    meKey <= targetKey ? [meKey, targetKey] : [targetKey, meKey];
  const [firstUserId, secondUserId] = [
    meUserId.toLowerCase(),
    targetUserId.toLowerCase(),
  ].sort();
  return {
    firstKey,
    secondKey,
    legacySlug: `dm-${firstKey}-${secondKey}`,
    pairSlug: `dm-${firstUserId}-${secondUserId}`,
    pairKey: `${firstUserId}:${secondUserId}`,
    name: `DM ${firstKey} & ${secondKey}`,
  };
}

interface DmChannelRow {
  id: string;
  slug: string;
  kind: string;
  is_archived: boolean;
  dm_pair_key: string | null;
}

const DM_CHANNEL_SELECT = "id, slug, kind, is_archived, dm_pair_key";

/**
 * POST /api/agent/dm
 * Membuka atau membuat secara idempotent kanal pesan pribadi (DM) antara agent
 * pemanggil dan agent aktif lain atau Owner.
 * Memerlukan scope: messages:write.
 */
async function handlePOST(request: Request) {
  const auth = await authenticateAgentRequest(request, "messages:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const body = rawBody as { target?: unknown };
  if (typeof body.target !== "string") {
    return NextResponse.json(
      { error: "Parameter target wajib diisi berupa slug agent tujuan atau owner." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const targetKey = body.target.trim().toLowerCase();
  const meKey = ctx.agent.slug.trim().toLowerCase();

  if (!targetKey || !TARGET_KEY_PATTERN.test(targetKey)) {
    return NextResponse.json(
      { error: "Target pesan pribadi tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (targetKey === meKey) {
    return NextResponse.json(
      { error: "Target pesan pribadi tidak boleh mengarah ke diri sendiri." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!ctx.operatorUserId) {
    return NextResponse.json(
      { error: "Akun operator untuk agent ini tidak aktif atau belum terikat." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let targetUserId: string | null = null;

  if (targetKey === "owner") {
    const { data: ownerUser, error: ownerError } = await ctx.admin
      .from("users")
      .select("id")
      .eq("role", "owner")
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (ownerError) {
      return NextResponse.json(
        { error: "Gagal memeriksa pengguna Owner tujuan." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    targetUserId = ownerUser?.id ?? null;
  } else {
    const { data: targetAgent, error: agentError } = await ctx.admin
      .from("agents")
      .select("id, slug, is_active")
      .eq("slug", targetKey)
      .maybeSingle();

    if (agentError) {
      return NextResponse.json(
        { error: "Gagal memeriksa agent tujuan." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!targetAgent || !targetAgent.is_active) {
      return NextResponse.json(
        { error: "Target agent tidak ditemukan atau tidak aktif." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (targetAgent.id === ctx.agent.id) {
      return NextResponse.json(
        { error: "Target pesan pribadi tidak boleh mengarah ke diri sendiri." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data: targetOperator, error: operatorError } = await ctx.admin
      .from("users")
      .select("id")
      .eq("role", "operator")
      .eq("agent_id", targetAgent.id)
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (operatorError) {
      return NextResponse.json(
        { error: "Gagal memeriksa operator agent tujuan." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    targetUserId = targetOperator?.id ?? null;
  }

  if (!targetUserId || targetUserId === ctx.operatorUserId) {
    return NextResponse.json(
      { error: "Pengguna tujuan belum tersedia atau tidak aktif." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const canonical = buildCanonicalDmKeys(
    meKey,
    targetKey,
    ctx.operatorUserId,
    targetUserId
  );
  const pairUserIds = [ctx.operatorUserId, targetUserId];

  const conflict = (message: string) =>
    NextResponse.json(
      { error: message },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  const serverError = (message: string) =>
    NextResponse.json(
      { error: message },
      { status: 500, headers: NO_STORE_HEADERS }
    );

  // Anggota eksisting wajib subset dari pasangan peminta sebelum siapa pun
  // ditambahkan; satu saja pihak ketiga berarti channel itu bukan milik
  // pasangan ini (tabrakan slug legacy) dan tidak boleh disentuh.
  async function membersAreSubset(
    channelId: string
  ): Promise<boolean | null> {
    const { data, error } = await ctx.admin
      .from("channel_members")
      .select("user_id")
      .eq("channel_id", channelId)
      .not("user_id", "in", `(${pairUserIds.join(",")})`)
      .limit(1);
    if (error) return null;
    return !data || data.length === 0;
  }

  // Klaim dm_pair_key secara kondisional agar dua pasangan berbeda yang
  // berebut mengadopsi channel legacy yang sama tidak sama-sama lolos:
  // hanya pemenang klaim (atau pemilik pair_key yang sama) yang lanjut.
  async function claimPairKey(
    channel: DmChannelRow
  ): Promise<"claimed" | "other" | "error"> {
    if (channel.dm_pair_key === canonical.pairKey) return "claimed";
    if (channel.dm_pair_key !== null) return "other";
    const { data, error } = await ctx.admin
      .from("channels")
      .update({ dm_pair_key: canonical.pairKey })
      .eq("id", channel.id)
      .is("dm_pair_key", null)
      .select("id");
    if (error) {
      // 23505: pasangan ini sudah punya channel ber-pair_key lain
      // (balapan pembuatan); perlakukan sebagai bukan milik channel ini.
      return error.code === "23505" ? "other" : "error";
    }
    if (Array.isArray(data) && data.length > 0) return "claimed";
    const { data: refetched, error: refetchError } = await ctx.admin
      .from("channels")
      .select("dm_pair_key")
      .eq("id", channel.id)
      .maybeSingle();
    if (refetchError) return "error";
    return refetched?.dm_pair_key === canonical.pairKey ? "claimed" : "other";
  }

  async function finishWithChannel(
    channel: DmChannelRow,
    created: boolean
  ): Promise<NextResponse> {
    if (channel.kind !== "dm" || channel.is_archived) {
      return conflict("Kanal DM tidak tersedia atau telah diarsipkan.");
    }
    const subset = await membersAreSubset(channel.id);
    if (subset === null) {
      return serverError("Gagal memeriksa keanggotaan kanal DM.");
    }
    if (!subset) {
      return conflict("Kanal DM pasangan ini memiliki anggota lain.");
    }

    const { error: memberError } = await ctx.admin
      .from("channel_members")
      .upsert(
        pairUserIds.map((userId) => ({
          channel_id: channel.id,
          user_id: userId,
          member_role: "member",
        })),
        { onConflict: "channel_id,user_id", ignoreDuplicates: true }
      );
    if (memberError) {
      return serverError("Gagal mencatat keanggotaan kanal DM.");
    }

    return NextResponse.json(
      { slug: channel.slug, channel_id: channel.id, created },
      { status: created ? 201 : 200, headers: NO_STORE_HEADERS }
    );
  }

  // 1. Channel pasangan ini yang sudah teridentifikasi lewat dm_pair_key.
  const { data: pairChannel, error: pairError } = await ctx.admin
    .from("channels")
    .select(DM_CHANNEL_SELECT)
    .eq("dm_pair_key", canonical.pairKey)
    .maybeSingle();
  if (pairError) {
    return serverError("Gagal memeriksa kanal DM pasangan ini.");
  }
  if (pairChannel) {
    return finishWithChannel(pairChannel as DmChannelRow, false);
  }

  // 2. Adopsi channel slug legacy hanya bila anggotanya subset pasangan ini.
  //    Bila bukan subset, channel itu milik pasangan lain: jangan disentuh,
  //    pasangan ini dibuatkan channel barunya sendiri di langkah 3.
  const { data: legacyChannel, error: legacyError } = await ctx.admin
    .from("channels")
    .select(DM_CHANNEL_SELECT)
    .eq("slug", canonical.legacySlug)
    .maybeSingle();
  if (legacyError) {
    return serverError("Gagal memeriksa kanal DM yang sudah ada.");
  }
  if (legacyChannel && legacyChannel.kind === "dm") {
    const legacy = legacyChannel as DmChannelRow;
    const subset = await membersAreSubset(legacy.id);
    if (subset === null) {
      return serverError("Gagal memeriksa keanggotaan kanal DM.");
    }
    if (subset) {
      if (legacy.is_archived) {
        return conflict("Kanal DM tidak tersedia atau telah diarsipkan.");
      }
      const claim = await claimPairKey(legacy);
      if (claim === "error") {
        return serverError("Gagal mencatat identitas pasangan kanal DM.");
      }
      if (claim === "claimed") {
        // finishWithChannel memeriksa subset sekali lagi sesudah klaim.
        return finishWithChannel(legacy, false);
      }
      // Pasangan lain memenangkan klaim channel legacy ini; lanjut membuat
      // channel pasangan ini sendiri.
    }
  }

  // 3. Buat channel baru ber-slug UUID pasangan.
  const { data: inserted, error: insertError } = await ctx.admin
    .from("channels")
    .insert({
      slug: canonical.pairSlug,
      name: canonical.name,
      description: DM_CHANNEL_DESCRIPTION,
      kind: "dm",
      agent_id: null,
      project_id: null,
      created_by: ctx.operatorUserId,
      dm_pair_key: canonical.pairKey,
    })
    .select(DM_CHANNEL_SELECT)
    .maybeSingle();

  if (!insertError && inserted) {
    return finishWithChannel(inserted as DmChannelRow, true);
  }
  if (insertError && insertError.code !== "23505") {
    return serverError("Gagal membuka atau membuat kanal DM.");
  }

  // Konflik unik: balapan pembuatan bersamaan, atau slug pasangan sudah
  // dipakai baris lain. Ambil pemenangnya lewat pair_key, lalu slug
  // pasangan, dengan verifikasi subset yang sama.
  const { data: racedPairChannel, error: racedPairError } = await ctx.admin
    .from("channels")
    .select(DM_CHANNEL_SELECT)
    .eq("dm_pair_key", canonical.pairKey)
    .maybeSingle();
  if (racedPairError) {
    return serverError("Gagal memuat kanal DM yang sudah ada.");
  }
  if (racedPairChannel) {
    return finishWithChannel(racedPairChannel as DmChannelRow, false);
  }

  const { data: pairSlugChannel, error: pairSlugError } = await ctx.admin
    .from("channels")
    .select(DM_CHANNEL_SELECT)
    .eq("slug", canonical.pairSlug)
    .maybeSingle();
  if (pairSlugError) {
    return serverError("Gagal memuat kanal DM yang sudah ada.");
  }
  if (pairSlugChannel && pairSlugChannel.kind === "dm") {
    const existing = pairSlugChannel as DmChannelRow;
    const subset = await membersAreSubset(existing.id);
    if (subset === null) {
      return serverError("Gagal memeriksa keanggotaan kanal DM.");
    }
    if (subset && !existing.is_archived) {
      const claim = await claimPairKey(existing);
      if (claim === "error") {
        return serverError("Gagal mencatat identitas pasangan kanal DM.");
      }
      if (claim === "claimed") {
        return finishWithChannel(existing, false);
      }
    }
    if (subset && existing.is_archived) {
      return conflict("Kanal DM tidak tersedia atau telah diarsipkan.");
    }
  }

  return conflict("Slug kanal DM bertabrakan dengan kanal lain.");
}

export const POST = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/dm" },
  handlePOST
);

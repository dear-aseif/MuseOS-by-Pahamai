import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AGENT_TOKEN_PUBLIC_SELECT,
  AGENT_TOKEN_PUBLIC_SELECT_LEGACY,
  generateAgentTokenSecret,
  normalizeExpiresInDaysInput,
  normalizeScopesInput,
  normalizeTokenRow,
  type AgentApiScope,
  type AllowedTokenExpiryDays,
} from "@/lib/agent-api/tokens";
import { createServerAdminClient } from "@/lib/agent-api/auth";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import {
  AGENT_OPERATOR_EMAIL_DOMAIN,
  buildCandidateOperatorEmails,
  generateTemporaryPassword,
  validateRegisterAgentInput,
} from "@/lib/workspace/agent-registration";
import type { AgentRow } from "@/types/database";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

function isAuthDuplicateEmailError(error: {
  status?: number;
  code?: string;
  message?: string;
}): boolean {
  const code = (error.code ?? "").toLowerCase();
  const message = (error.message ?? "").toLowerCase();
  return (
    code === "email_exists" ||
    code === "user_already_exists" ||
    message.includes("already been registered") ||
    message.includes("already exists") ||
    message.includes("duplicate")
  );
}

async function rollbackCreatedResources(params: {
  ownerClient: SupabaseClient;
  adminClient: SupabaseClient;
  authUserId: string | null;
  agentId: string | null;
}) {
  const { ownerClient, adminClient, authUserId, agentId } = params;

  // Hapus keanggotaan dan profil user terlebih dahulu agar tidak melanggar FK users.agent_id (ON DELETE RESTRICT).
  if (authUserId) {
    try {
      const { error } = await ownerClient
        .from("channel_members")
        .delete()
        .eq("user_id", authUserId);
      if (error) {
        await adminClient
          .from("channel_members")
          .delete()
          .eq("user_id", authUserId);
      }
    } catch {
      // Lanjutkan pembersihan sumber daya lain.
    }

    try {
      const { error } = await ownerClient
        .from("users")
        .delete()
        .eq("id", authUserId);
      if (error) {
        await adminClient.from("users").delete().eq("id", authUserId);
      }
    } catch {
      // Lanjutkan pembersihan sumber daya lain.
    }
  }

  if (agentId) {
    try {
      const { error } = await ownerClient
        .from("agents")
        .delete()
        .eq("id", agentId);
      if (error) {
        await adminClient.from("agents").delete().eq("id", agentId);
      }
    } catch {
      // Lanjutkan pembersihan akun Auth.
    }
  }

  if (authUserId) {
    try {
      await adminClient.auth.admin.deleteUser(authUserId);
    } catch {
      // Kegagalan cleanup terbaik tidak boleh menutupi error utama.
    }
  }
}

/**
 * POST /api/agents
 * Mendaftarkan agent baru beserta akun operator dan keanggotaan channel umum (KHUSUS Owner).
 * Penyisipan baris tabel aplikasi menggunakan klien sesi Owner di bawah RLS;
 * pembuatan dan pembatalan akun Supabase Auth menggunakan klien admin sisi server.
 * Kata sandi sementara hanya dikembalikan SATU KALI di respons ini dan tidak disimpan di tabel aplikasi.
 */
async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mendaftarkan agent baru." },
      { status: 403, headers: NO_STORE }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE }
    );
  }

  const validated = validateRegisterAgentInput(rawBody);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE }
    );
  }

  const {
    name,
    slug,
    platform,
    division,
    description,
    brand_color,
    operator_email: requestedEmail,
    auto_resolve_email,
  } = validated.data;

  // Validasi opsional token pertama sebelum menyentuh Auth atau DB.
  const rawBodyRecord = rawBody as Record<string, unknown>;
  let initialTokenConfig: {
    label: string;
    scopes: AgentApiScope[];
    expiresInDays: AllowedTokenExpiryDays;
  } | null = null;

  if (rawBodyRecord.token !== undefined && rawBodyRecord.token !== null) {
    if (
      typeof rawBodyRecord.token !== "object" ||
      Array.isArray(rawBodyRecord.token)
    ) {
      return NextResponse.json(
        { error: "Konfigurasi token awal tidak valid." },
        { status: 400, headers: NO_STORE }
      );
    }
    const tokenObj = rawBodyRecord.token as Record<string, unknown>;
    const rawLabel =
      typeof tokenObj.label === "string" ? tokenObj.label.trim() : "";
    const label = rawLabel || `Token utama ${name}`;
    if (label.length > 120) {
      return NextResponse.json(
        { error: "Label token maksimal 120 karakter." },
        { status: 400, headers: NO_STORE }
      );
    }

    const { scopes, error: scopeError } = normalizeScopesInput(tokenObj.scopes);
    if (scopeError) {
      return NextResponse.json(
        { error: scopeError },
        { status: 400, headers: NO_STORE }
      );
    }

    const { expiresInDays, error: expiryError } = normalizeExpiresInDaysInput(
      tokenObj.expires_in_days
    );
    if (expiryError) {
      return NextResponse.json(
        { error: expiryError },
        { status: 400, headers: NO_STORE }
      );
    }

    initialTokenConfig = { label, scopes, expiresInDays };
  }

  // Cek keunikan slug dan email operator lebih awal sebelum menyentuh Supabase Auth.
  const candidateEmails = auto_resolve_email
    ? Array.from(new Set([requestedEmail, ...buildCandidateOperatorEmails(slug)]))
    : [requestedEmail];

  const [existingAgentRes, existingUsersRes] = await Promise.all([
    supabase.from("agents").select("id").eq("slug", slug).maybeSingle(),
    supabase.from("users").select("email").in("email", candidateEmails),
  ]);

  if (existingAgentRes.error) {
    return NextResponse.json(
      { error: "Gagal memeriksa ketersediaan slug agent." },
      { status: 500, headers: NO_STORE }
    );
  }
  if (existingAgentRes.data) {
    return NextResponse.json(
      {
        error: `Slug "${slug}" sudah dipakai agent lain. Gunakan slug yang berbeda.`,
      },
      { status: 409, headers: NO_STORE }
    );
  }

  if (existingUsersRes.error) {
    return NextResponse.json(
      { error: "Gagal memeriksa ketersediaan email operator." },
      { status: 500, headers: NO_STORE }
    );
  }

  const takenEmails = new Set(
    ((existingUsersRes.data ?? []) as Array<{ email: string }>).map((row) =>
      row.email.toLowerCase()
    )
  );

  let operatorEmail = requestedEmail;
  if (takenEmails.has(operatorEmail)) {
    if (!auto_resolve_email) {
      return NextResponse.json(
        {
          error: `Email operator "${operatorEmail}" sudah terdaftar pada akun lain.`,
        },
        { status: 409, headers: NO_STORE }
      );
    }
    const availableCandidate = candidateEmails.find(
      (candidate) => !takenEmails.has(candidate)
    );
    if (availableCandidate) {
      operatorEmail = availableCandidate;
    } else {
      const randBytes = new Uint8Array(2);
      crypto.getRandomValues(randBytes);
      const suffix = Array.from(randBytes)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      operatorEmail = `${slug}-${suffix}@${AGENT_OPERATOR_EMAIL_DOMAIN}`;
    }
  }

  const admin = await createServerAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Konfigurasi server belum lengkap (SUPABASE_SERVICE_ROLE_KEY tidak tersedia).",
      },
      { status: 503, headers: NO_STORE }
    );
  }

  const temporaryPassword = generateTemporaryPassword(20);
  const operatorFullName = `Operator ${name}`;

  let createdAuthUserId: string | null = null;
  let createdAgentId: string | null = null;

  // Langkah (a): buat user Supabase Auth lewat client admin dengan email terkonfirmasi.
  // Bila auto_resolve_email aktif dan Auth masih melaporkan bentrok email, coba akhiran berikutnya.
  let authData: { user: { id: string } | null } | null = null;
  let authError: { status?: number; code?: string; message?: string } | null =
    null;
  const maxAuthAttempts = auto_resolve_email ? 4 : 1;

  for (let attempt = 0; attempt < maxAuthAttempts; attempt += 1) {
    const res = await admin.auth.admin.createUser({
      email: operatorEmail,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: {
        full_name: operatorFullName,
        agent_slug: slug,
      },
    });
    authData = res.data;
    authError = res.error;

    if (!authError && authData?.user?.id) {
      break;
    }

    if (
      auto_resolve_email &&
      authError &&
      isAuthDuplicateEmailError(authError) &&
      attempt < maxAuthAttempts - 1
    ) {
      takenEmails.add(operatorEmail);
      const nextCandidate = candidateEmails.find(
        (candidate) => !takenEmails.has(candidate)
      );
      if (nextCandidate) {
        operatorEmail = nextCandidate;
      } else {
        const randBytes = new Uint8Array(2);
        crypto.getRandomValues(randBytes);
        const suffix = Array.from(randBytes)
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        operatorEmail = `${slug}-${suffix}@${AGENT_OPERATOR_EMAIL_DOMAIN}`;
      }
      continue;
    }
    break;
  }

  if (authError || !authData?.user?.id) {
    if (authError && isAuthDuplicateEmailError(authError)) {
      return NextResponse.json(
        {
          error: `Email operator "${operatorEmail}" sudah terdaftar di autentikasi.`,
        },
        { status: 409, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Gagal membuat akun autentikasi untuk operator agent baru." },
      { status: 500, headers: NO_STORE }
    );
  }

  createdAuthUserId = authData.user.id;

  // Langkah (b): sisipkan baris agents (client sesi Owner di bawah RLS).
  // Fallback tanpa kolom platform bila migrasi belum dijalankan Owner.
  const { data: createdAgent, error: agentError } =
    await withPlatformColumnFallback(
      () =>
        supabase
          .from("agents")
          .insert({
            slug,
            name,
            platform,
            division,
            description,
            brand_color,
            is_orchestrator: false,
            is_active: true,
          })
          .select(
            "id, slug, name, platform, division, description, brand_color, is_orchestrator, is_active, created_at, updated_at"
          )
          .maybeSingle(),
      () =>
        supabase
          .from("agents")
          .insert({
            slug,
            name,
            division,
            description,
            brand_color,
            is_orchestrator: false,
            is_active: true,
          })
          .select(
            "id, slug, name, division, description, brand_color, is_orchestrator, is_active, created_at, updated_at"
          )
          .maybeSingle()
    );

  if (agentError || !createdAgent) {
    await rollbackCreatedResources({
      ownerClient: supabase,
      adminClient: admin,
      authUserId: createdAuthUserId,
      agentId: null,
    });
    if (agentError?.code === "23505") {
      return NextResponse.json(
        {
          error: `Slug "${slug}" sudah dipakai agent lain. Gunakan slug yang berbeda.`,
        },
        { status: 409, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Gagal menyimpan data agent baru." },
      { status: 500, headers: NO_STORE }
    );
  }

  const agentRow = createdAgent as AgentRow;
  createdAgentId = agentRow.id;

  // Langkah (c): sisipkan baris users dengan role operator dan agent_id agent baru.
  // Tandai must_change_password = true agar operator wajib mengganti kata sandi sementara saat login pertama.
  let userInsertRes = await supabase
    .from("users")
    .insert({
      id: createdAuthUserId,
      email: operatorEmail,
      full_name: operatorFullName,
      role: "operator",
      agent_id: agentRow.id,
      is_active: true,
      must_change_password: true,
    })
    .select("id, email, full_name, role, agent_id, is_active")
    .maybeSingle();

  if (userInsertRes.error?.code === "42703") {
    userInsertRes = await supabase
      .from("users")
      .insert({
        id: createdAuthUserId,
        email: operatorEmail,
        full_name: operatorFullName,
        role: "operator",
        agent_id: agentRow.id,
        is_active: true,
      })
      .select("id, email, full_name, role, agent_id, is_active")
      .maybeSingle();
  }

  const { data: createdUser, error: userError } = userInsertRes;

  if (userError || !createdUser) {
    await rollbackCreatedResources({
      ownerClient: supabase,
      adminClient: admin,
      authUserId: createdAuthUserId,
      agentId: createdAgentId,
    });
    if (userError?.code === "23505") {
      return NextResponse.json(
        {
          error: `Email operator "${operatorEmail}" sudah terdaftar pada akun lain.`,
        },
        { status: 409, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Gagal menyimpan profil operator untuk agent baru." },
      { status: 500, headers: NO_STORE }
    );
  }

  // Langkah (d): gabungkan operator baru ke seluruh channel umum (kind = 'general').
  // Trigger database trg_users_sync_default_channels juga menyinkronkan keanggotaan ini,
  // sehingga upsert dengan ignoreDuplicates menjamin idempoten dan pasti tergabung.
  const { data: generalChannels, error: generalChannelsError } = await supabase
    .from("channels")
    .select("id")
    .eq("kind", "general")
    .eq("is_archived", false);

  if (generalChannelsError) {
    await rollbackCreatedResources({
      ownerClient: supabase,
      adminClient: admin,
      authUserId: createdAuthUserId,
      agentId: createdAgentId,
    });
    return NextResponse.json(
      { error: "Gagal memuat daftar channel umum untuk operator baru." },
      { status: 500, headers: NO_STORE }
    );
  }

  if ((generalChannels ?? []).length > 0) {
    const memberships = (generalChannels ?? []).map((channel) => ({
      channel_id: channel.id,
      user_id: createdAuthUserId,
      member_role: "member" as const,
    }));

    const { error: memberError } = await supabase
      .from("channel_members")
      .upsert(memberships, {
        onConflict: "channel_id,user_id",
        ignoreDuplicates: true,
      });

    if (memberError) {
      await rollbackCreatedResources({
        ownerClient: supabase,
        adminClient: admin,
        authUserId: createdAuthUserId,
        agentId: createdAgentId,
      });
      return NextResponse.json(
        { error: "Gagal menggabungkan operator baru ke channel umum." },
        { status: 500, headers: NO_STORE }
      );
    }
  }

  // Langkah (e) opsional: buat token API pertama secara atomik dalam tarikan yang sama.
  let createdTokenView: ReturnType<typeof normalizeTokenRow> | null = null;
  let createdRawToken: string | null = null;

  if (initialTokenConfig) {
    const expiresAt = new Date(
      Date.now() + initialTokenConfig.expiresInDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const { rawToken, tokenPrefix, tokenHash } =
      await generateAgentTokenSecret();

    const { data: insertedToken, error: tokenError } =
      await withPlatformColumnFallback(
        () =>
          supabase
            .from("agent_api_tokens")
            .insert({
              agent_id: agentRow.id,
              label: initialTokenConfig.label,
              token_prefix: tokenPrefix,
              token_hash: tokenHash,
              scopes: initialTokenConfig.scopes,
              is_active: true,
              created_by: user.id,
              expires_at: expiresAt,
            })
            .select(AGENT_TOKEN_PUBLIC_SELECT)
            .maybeSingle(),
        () =>
          supabase
            .from("agent_api_tokens")
            .insert({
              agent_id: agentRow.id,
              label: initialTokenConfig.label,
              token_prefix: tokenPrefix,
              token_hash: tokenHash,
              scopes: initialTokenConfig.scopes,
              is_active: true,
              created_by: user.id,
              expires_at: expiresAt,
            })
            .select(AGENT_TOKEN_PUBLIC_SELECT_LEGACY)
            .maybeSingle()
      );

    if (tokenError || !insertedToken) {
      await rollbackCreatedResources({
        ownerClient: supabase,
        adminClient: admin,
        authUserId: createdAuthUserId,
        agentId: createdAgentId,
      });
      return NextResponse.json(
        { error: "Gagal membuat token API pertama untuk agent baru." },
        { status: 500, headers: NO_STORE }
      );
    }

    createdTokenView = normalizeTokenRow(
      insertedToken as unknown as Parameters<typeof normalizeTokenRow>[0]
    );
    createdRawToken = rawToken;
  }

  return NextResponse.json(
    {
      agent: agentRow,
      operator: {
        id: createdUser.id,
        email: createdUser.email,
        full_name: createdUser.full_name,
      },
      operator_email: createdUser.email,
      temporary_password: temporaryPassword,
      ...(createdTokenView && createdRawToken
        ? {
            token: createdTokenView,
            raw_token: createdRawToken,
          }
        : {}),
    },
    { status: 201, headers: NO_STORE }
  );
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/agents" },
  handlePOST
);

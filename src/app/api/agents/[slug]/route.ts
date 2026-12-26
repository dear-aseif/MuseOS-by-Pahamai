import { NextResponse } from "next/server";
import { createServerAdminClient } from "@/lib/agent-api/auth";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { validateRenameAgentInput } from "@/lib/workspace/agent-registration";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Durasi blokir login Supabase Auth untuk operator agent yang dihapus
 * (100 tahun) agar tidak bisa masuk lagi tanpa menghapus baris auth.users
 * yang mungkin masih dirujuk riwayat kerja.
 */
const OPERATOR_AUTH_BAN_DURATION = "876000h";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

interface TargetAgentRow {
  id: string;
  slug: string;
  name: string;
  division: string;
  is_orchestrator: boolean;
  is_active: boolean;
}

interface OperatorUserRow {
  id: string;
  email: string;
  is_active: boolean;
}

function isConstraintBlockError(error: {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}): boolean {
  const code = (error.code ?? "").trim();
  if (code === "23503" || code === "23514" || code === "23001") {
    return true;
  }
  const combined = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    combined.includes("foreign key") ||
    combined.includes("violates") ||
    combined.includes("restrict") ||
    combined.includes("constraint")
  );
}

function buildArchivedSlug(baseSlug: string, withRandomSuffix = false): string {
  const timestamp = Date.now();
  if (!withRandomSuffix) {
    return `${baseSlug}-dihapus-${timestamp}`;
  }
  const randBytes = new Uint8Array(2);
  crypto.getRandomValues(randBytes);
  const randHex = Array.from(randBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${baseSlug}-dihapus-${timestamp}-${randHex}`;
}

/**
 * DELETE /api/agents/[slug]
 * Menghapus agent (KHUSUS Owner) dengan konfirmasi slug persis di body JSON.
 *
 * Urutan aman:
 * 1. Validasi sesi Owner, target agent aktif, tolak agent orkestrator, dan cocokan confirm_slug.
 * 2. Cabut lalu hapus semua token API agent (agent_api_tokens dan api_tokens terkait).
 * 3. Lepas keanggotaan kanal operator agent (channel_members) dan bersihkan jejak kehadiran/inbox
 *    operasional tanpa menghapus riwayat pesan sedikit pun.
 * 4. Nonaktifkan akun operator (users.is_active = false) dan blokir login Auth bila klien admin
 *    tersedia tanpa merusak data.
 * 5. Coba hapus baris public.agents. Bila terhalang FK restrict atau constraint riwayat yang wajib
 *    disimpan (users, tasks, approvals, daily_reports, task_handoffs, skill_transfers, kanal divisi, dll),
 *    lanjutkan dengan mode nonaktif tuntas: agents.is_active = false dan slug diganti suffix
 *    -dihapus-<timestamp> supaya slug lama bebas dipakai lagi.
 */
async function handleDELETE(request: Request, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat menghapus agent." },
      { status: 403, headers: NO_STORE }
    );
  }

  const { slug: rawSlug } = await context.params;
  let slug = "";
  try {
    slug = decodeURIComponent(rawSlug).trim();
  } catch {
    slug = rawSlug.trim();
  }

  if (!slug) {
    return NextResponse.json(
      { error: "Slug agent tidak valid." },
      { status: 400, headers: NO_STORE }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      {
        error:
          "Konfirmasi penghapusan tidak valid. Kirim slug agent yang ingin dihapus.",
      },
      { status: 400, headers: NO_STORE }
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      {
        error:
          "Konfirmasi penghapusan tidak valid. Kirim slug agent yang ingin dihapus.",
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const body = rawBody as Record<string, unknown>;
  const confirmSlug =
    typeof body.confirm_slug === "string" ? body.confirm_slug : "";

  // Cari agent target (hanya yang aktif; jangan sentuh agent lain).
  const { data: targetAgentRaw, error: targetAgentError } = await supabase
    .from("agents")
    .select("id, slug, name, division, is_orchestrator, is_active")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (targetAgentError) {
    return NextResponse.json(
      { error: "Gagal memeriksa data agent yang akan dihapus." },
      { status: 500, headers: NO_STORE }
    );
  }

  if (!targetAgentRaw) {
    return NextResponse.json(
      { error: "Agent tidak ditemukan atau sudah dihapus." },
      { status: 404, headers: NO_STORE }
    );
  }

  const targetAgent = targetAgentRaw as TargetAgentRow;

  // Agent orkestrator tidak boleh dihapus.
  if (targetAgent.is_orchestrator) {
    return NextResponse.json(
      {
        error:
          "Agent orkestrator tidak boleh dihapus karena berperan mengatur koordinasi tim.",
      },
      { status: 403, headers: NO_STORE }
    );
  }

  // Konfirmasi slug wajib cocok persis.
  if (confirmSlug !== targetAgent.slug) {
    return NextResponse.json(
      {
        error:
          "Konfirmasi slug tidak cocok. Ketik slug agent persis seperti tertulis.",
      },
      { status: 400, headers: NO_STORE }
    );
  }

  // Ambil daftar operator yang terikat khusus pada agent ini saja.
  const { data: operatorsRaw, error: operatorsError } = await supabase
    .from("users")
    .select("id, email, is_active")
    .eq("role", "operator")
    .eq("agent_id", targetAgent.id);

  if (operatorsError) {
    return NextResponse.json(
      { error: "Gagal memeriksa akun operator milik agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  const operators = (operatorsRaw ?? []) as OperatorUserRow[];
  const operatorUserIds = operators.map((op) => op.id);
  const admin = await createServerAdminClient();
  const nowIso = new Date().toISOString();

  // Langkah 1: cabut lalu hapus semua token API milik agent ini.
  const { error: revokeTokensError } = await supabase
    .from("agent_api_tokens")
    .update({ is_active: false, revoked_at: nowIso })
    .eq("agent_id", targetAgent.id)
    .is("revoked_at", null);

  if (revokeTokensError) {
    return NextResponse.json(
      { error: "Gagal mencabut token API milik agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  const { data: deletedTokensRaw, error: deleteTokensError } = await supabase
    .from("agent_api_tokens")
    .delete()
    .eq("agent_id", targetAgent.id)
    .select("id");

  if (deleteTokensError) {
    return NextResponse.json(
      { error: "Gagal membersihkan token API milik agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  const revokedTokensCount = (deletedTokensRaw ?? []).length;

  // Bersihkan juga tabel api_tokens lama bila ada baris milik agent/operator ini.
  try {
    await supabase
      .from("api_tokens")
      .update({ revoked_at: nowIso })
      .eq("agent_id", targetAgent.id)
      .is("revoked_at", null);
    await supabase.from("api_tokens").delete().eq("agent_id", targetAgent.id);
    if (operatorUserIds.length > 0) {
      await supabase
        .from("api_tokens")
        .update({ revoked_at: nowIso })
        .in("user_id", operatorUserIds)
        .is("revoked_at", null);
      await supabase
        .from("api_tokens")
        .delete()
        .in("user_id", operatorUserIds);
    }
  } catch {
    // Tabel legacy api_tokens bersifat opsional; jangan hentikan alur utama.
  }

  // Langkah 2: lepas keanggotaan kanal operator agent ini (tanpa menghapus pesan).
  let removedMembershipsCount = 0;
  if (operatorUserIds.length > 0) {
    const { data: removedMembersRaw, error: removeMembersError } =
      await supabase
        .from("channel_members")
        .delete()
        .in("user_id", operatorUserIds)
        .select("id");

    if (removeMembersError) {
      return NextResponse.json(
        { error: "Gagal melepas keanggotaan kanal milik agent." },
        { status: 500, headers: NO_STORE }
      );
    }

    removedMembershipsCount = (removedMembersRaw ?? []).length;
  }

  // Bersihkan status operasional sementara (aktivitas kanal, inbox agent, presence, push)
  // memakai klien admin bila tersedia; jangan pernah menyentuh tabel messages.
  if (admin) {
    try {
      await admin
        .from("agent_channel_activity")
        .delete()
        .eq("agent_id", targetAgent.id);
    } catch {
      // Lanjutkan pembersihan terbaik.
    }
    try {
      await admin
        .from("agent_inbox_items")
        .delete()
        .eq("agent_id", targetAgent.id);
    } catch {
      // Lanjutkan pembersihan terbaik.
    }
    if (operatorUserIds.length > 0) {
      try {
        await admin
          .from("user_presence")
          .delete()
          .in("user_id", operatorUserIds);
      } catch {
        // Lanjutkan pembersihan terbaik.
      }
      try {
        await admin
          .from("push_subscriptions")
          .delete()
          .in("user_id", operatorUserIds);
      } catch {
        // Lanjutkan pembersihan terbaik.
      }
    }
  }

  // Langkah 3: nonaktifkan akun operator di tabel users dan cegah login Supabase Auth.
  let authLoginBlockedCount = 0;
  if (operatorUserIds.length > 0) {
    const { error: deactivateOperatorsError } = await supabase
      .from("users")
      .update({ is_active: false })
      .eq("role", "operator")
      .eq("agent_id", targetAgent.id);

    if (deactivateOperatorsError) {
      return NextResponse.json(
        { error: "Gagal menonaktifkan akun operator milik agent." },
        { status: 500, headers: NO_STORE }
      );
    }

    if (admin) {
      for (const operatorId of operatorUserIds) {
        try {
          const { error: banError } = await admin.auth.admin.updateUserById(
            operatorId,
            { ban_duration: OPERATOR_AUTH_BAN_DURATION }
          );
          if (!banError) {
            authLoginBlockedCount += 1;
          }
        } catch {
          // Bila API admin Auth tidak mendukung ban_duration, users.is_active = false
          // tetap mencegah login aplikasi dan menolak akses RLS tanpa merusak data.
        }
      }
    }
  }

  // Langkah 4: coba hapus baris agent. Bila terhalang FK restrict / constraint riwayat,
  // lakukan mode nonaktif tuntas supaya tidak gagal separuh jalan.
  const { error: deleteAgentError } = await supabase
    .from("agents")
    .delete()
    .eq("id", targetAgent.id);

  if (!deleteAgentError) {
    return NextResponse.json(
      {
        deleted: true,
        mode: "deleted" as const,
        agent: {
          id: targetAgent.id,
          name: targetAgent.name,
          previous_slug: targetAgent.slug,
          archived_slug: null,
        },
        summary: {
          tokens_revoked: revokedTokensCount,
          memberships_removed: removedMembershipsCount,
          operators_deactivated: operatorUserIds.length,
          auth_login_blocked: authLoginBlockedCount,
        },
        message: `Agent "${targetAgent.name}" berhasil dihapus tuntas. Token dicabut, operator dinonaktifkan, keanggotaan kanal dilepas, dan slug "${targetAgent.slug}" kini bebas dipakai lagi.`,
      },
      { status: 200, headers: NO_STORE }
    );
  }

  if (!isConstraintBlockError(deleteAgentError)) {
    return NextResponse.json(
      { error: "Gagal menghapus baris agent dari database." },
      { status: 500, headers: NO_STORE }
    );
  }

  // Mode nonaktif tuntas: ganti slug ke <slug>-dihapus-<timestamp> agar slug lama
  // bebas dipakai lagi, dan tandai is_active = false.
  let archivedSlug = buildArchivedSlug(targetAgent.slug, false);
  let deactivateResult = await supabase
    .from("agents")
    .update({
      is_active: false,
      slug: archivedSlug,
    })
    .eq("id", targetAgent.id)
    .select("id, slug, name, is_active")
    .maybeSingle();

  if (deactivateResult.error?.code === "23505") {
    archivedSlug = buildArchivedSlug(targetAgent.slug, true);
    deactivateResult = await supabase
      .from("agents")
      .update({
        is_active: false,
        slug: archivedSlug,
      })
      .eq("id", targetAgent.id)
      .select("id, slug, name, is_active")
      .maybeSingle();
  }

  if (deactivateResult.error || !deactivateResult.data) {
    return NextResponse.json(
      {
        error:
          "Agent tidak dapat dihapus permanen karena riwayat terkait, dan proses penonaktifan gagal diselesaikan.",
      },
      { status: 500, headers: NO_STORE }
    );
  }

  // Arsipkan kanal divisi milik agent ini (bila ada) agar tidak tampil di sidebar,
  // tanpa menghapus riwayat pesan di dalamnya.
  try {
    await supabase
      .from("channels")
      .update({ is_archived: true })
      .eq("kind", "division")
      .eq("agent_id", targetAgent.id)
      .eq("is_archived", false);
  } catch {
    // Sidebar juga menyaring kanal divisi agent nonaktif.
  }

  return NextResponse.json(
    {
      deleted: true,
      mode: "deactivated" as const,
      agent: {
        id: targetAgent.id,
        name: targetAgent.name,
        previous_slug: targetAgent.slug,
        archived_slug: deactivateResult.data.slug,
      },
      summary: {
        tokens_revoked: revokedTokensCount,
        memberships_removed: removedMembershipsCount,
        operators_deactivated: operatorUserIds.length,
        auth_login_blocked: authLoginBlockedCount,
      },
      message: `Agent "${targetAgent.name}" dinonaktifkan tuntas karena masih memiliki riwayat atau akun terkait. Token dicabut, operator dinonaktifkan, keanggotaan kanal dilepas, dan slug "${targetAgent.slug}" kini bebas dipakai lagi.`,
    },
    { status: 200, headers: NO_STORE }
  );
}

function isMissingRenameRpcError(error: {
  code?: string | null;
  message?: string | null;
}): boolean {
  const code = (error.code ?? "").trim();
  if (code === "42883" || code === "PGRST202") {
    return true;
  }
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("rename_agent_display_name") &&
    (msg.includes("does not exist") || msg.includes("could not find"))
  );
}

/**
 * PATCH /api/agents/[slug]
 * Mengganti nama tampilan agent dan nama operator pendamping ("Operator <Nama>")
 * secara atomik melalui RPC `rename_agent_display_name` (KHUSUS Owner).
 * Slug dan platform TIDAK pernah diubah.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengganti nama agent." },
      { status: 403, headers: NO_STORE }
    );
  }

  const { slug: rawSlug } = await context.params;
  let slug = "";
  try {
    slug = decodeURIComponent(rawSlug).trim();
  } catch {
    slug = rawSlug.trim();
  }

  if (!slug) {
    return NextResponse.json(
      { error: "Slug agent tidak valid." },
      { status: 400, headers: NO_STORE }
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

  const validated = validateRenameAgentInput(rawBody);
  if (!validated.ok) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE }
    );
  }

  const nextName = validated.name;
  const operatorFullName = `Operator ${nextName}`;

  const rpcRes = await supabase.rpc("rename_agent_display_name", {
    p_slug: slug,
    p_new_name: nextName,
  });

  if (!rpcRes.error && rpcRes.data) {
    const payload = rpcRes.data as {
      agent_id?: string;
      slug?: string;
      name?: string;
      operator_full_name?: string;
      updated_operators?: number;
    };
    return NextResponse.json(
      {
        agent: {
          id: payload.agent_id ?? null,
          slug: payload.slug ?? slug,
          name: payload.name ?? nextName,
          operator_full_name: payload.operator_full_name ?? operatorFullName,
        },
        updated_operators: payload.updated_operators ?? 0,
      },
      { status: 200, headers: NO_STORE }
    );
  }

  if (rpcRes.error && !isMissingRenameRpcError(rpcRes.error)) {
    const code = (rpcRes.error.code ?? "").trim();
    if (code === "42501") {
      return NextResponse.json(
        { error: "Hanya Owner yang dapat mengganti nama agent." },
        { status: 403, headers: NO_STORE }
      );
    }
    if (code === "P0002") {
      return NextResponse.json(
        { error: "Agent tidak ditemukan atau sudah tidak aktif." },
        { status: 404, headers: NO_STORE }
      );
    }
    if (code === "22023") {
      return NextResponse.json(
        { error: rpcRes.error.message || "Nama agent tidak valid." },
        { status: 400, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { error: "Gagal mengganti nama agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  // Fallback sebelum migrasi RPC 20261224000200_rename_agent_rpc dijalankan Owner.
  const { data: targetAgent, error: findError } = await supabase
    .from("agents")
    .select("id, slug, name")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (findError) {
    return NextResponse.json(
      { error: "Gagal memeriksa data agent." },
      { status: 500, headers: NO_STORE }
    );
  }
  if (!targetAgent) {
    return NextResponse.json(
      { error: "Agent tidak ditemukan atau sudah tidak aktif." },
      { status: 404, headers: NO_STORE }
    );
  }

  const { error: updateAgentError } = await supabase
    .from("agents")
    .update({ name: nextName })
    .eq("id", targetAgent.id);

  if (updateAgentError) {
    return NextResponse.json(
      { error: "Gagal menyimpan nama baru agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  const { error: updateOperatorError } = await supabase
    .from("users")
    .update({ full_name: operatorFullName })
    .eq("role", "operator")
    .eq("agent_id", targetAgent.id);

  if (updateOperatorError) {
    // Kembalikan nama agent agar tidak setengah jadi.
    await supabase
      .from("agents")
      .update({ name: targetAgent.name })
      .eq("id", targetAgent.id);
    return NextResponse.json(
      { error: "Gagal menyinkronkan nama operator pendamping." },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      agent: {
        id: targetAgent.id,
        slug: targetAgent.slug,
        name: nextName,
        operator_full_name: operatorFullName,
      },
    },
    { status: 200, headers: NO_STORE }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/agents/[slug]" },
  handlePATCH
);

export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/agents/[slug]" },
  handleDELETE
);

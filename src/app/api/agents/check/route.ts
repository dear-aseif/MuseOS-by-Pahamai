import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";
import {
  AGENT_OPERATOR_EMAIL_DOMAIN,
  AGENT_SLUG_MAX_LENGTH,
  AGENT_SLUG_PATTERN,
  buildCandidateOperatorEmails,
  buildDefaultOperatorEmail,
} from "@/lib/workspace/agent-registration";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * GET /api/agents/check?slug=...
 * Endpoint ringan khusus Owner untuk memeriksa ketersediaan slug dan
 * menyarankan email operator otomatis yang tidak bentrok.
 * Tidak memanggil query layout shell mana pun.
 */
async function handleGET(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401, headers: NO_STORE }
    );
  }
  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat memeriksa ketersediaan slug agent." },
      { status: 403, headers: NO_STORE }
    );
  }

  const { searchParams } = new URL(request.url);
  const slug = (searchParams.get("slug") ?? "").trim();

  if (!slug) {
    return NextResponse.json(
      {
        slug: "",
        valid: false,
        available: false,
        reason: "Slug belum diisi.",
        suggested_operator_email: null,
        email_adjusted: false,
      },
      { headers: NO_STORE }
    );
  }

  if (slug.length > AGENT_SLUG_MAX_LENGTH) {
    return NextResponse.json(
      {
        slug,
        valid: false,
        available: false,
        reason: `Slug maksimal ${AGENT_SLUG_MAX_LENGTH} karakter.`,
        suggested_operator_email: null,
        email_adjusted: false,
      },
      { headers: NO_STORE }
    );
  }

  if (!AGENT_SLUG_PATTERN.test(slug)) {
    return NextResponse.json(
      {
        slug,
        valid: false,
        available: false,
        reason:
          "Gunakan huruf kecil (a-z), angka (0-9), tanda hubung (-), atau garis bawah (_).",
        suggested_operator_email: null,
        email_adjusted: false,
      },
      { headers: NO_STORE }
    );
  }

  const defaultEmail = buildDefaultOperatorEmail(slug);
  const candidates = buildCandidateOperatorEmails(slug, 20);

  const [existingAgentRes, existingUsersRes] = await Promise.all([
    supabase.from("agents").select("id").eq("slug", slug).maybeSingle(),
    supabase.from("users").select("email").in("email", candidates),
  ]);

  if (existingAgentRes.error || existingUsersRes.error) {
    return NextResponse.json(
      { error: "Gagal memeriksa ketersediaan slug agent." },
      { status: 500, headers: NO_STORE }
    );
  }

  const available = !existingAgentRes.data;
  const takenEmails = new Set(
    ((existingUsersRes.data ?? []) as Array<{ email: string }>).map((row) =>
      row.email.toLowerCase()
    )
  );

  let suggestedEmail =
    candidates.find((candidate) => !takenEmails.has(candidate)) ?? null;
  if (!suggestedEmail) {
    const randBytes = new Uint8Array(2);
    crypto.getRandomValues(randBytes);
    const suffix = Array.from(randBytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    suggestedEmail = `${slug}-${suffix}@${AGENT_OPERATOR_EMAIL_DOMAIN}`;
  }

  return NextResponse.json(
    {
      slug,
      valid: true,
      available,
      reason: available ? null : "Slug sudah dipakai agent lain.",
      suggested_operator_email: suggestedEmail,
      email_adjusted: suggestedEmail !== defaultEmail,
    },
    { headers: NO_STORE }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/agents/check" },
  handleGET
);

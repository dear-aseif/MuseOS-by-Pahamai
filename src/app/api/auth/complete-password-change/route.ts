import { NextResponse } from "next/server";
import { createServerAdminClient, NO_STORE_HEADERS } from "@/lib/agent-api/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;

function jsonError(error: string, status: number, code?: string) {
  return NextResponse.json(
    code ? { error, code } : { error },
    { status, headers: NO_STORE_HEADERS }
  );
}

/**
 * Mengganti kata sandi sesi saat ini DAN menghapus flag must_change_password.
 *
 * Penggantian kata sandi sengaja dilakukan di server dalam endpoint yang
 * sama, bukan di klien: bila endpoint ini hanya menghapus flag setelah
 * klien mengaku sudah mengganti kata sandi, pengguna ber-kata-sandi-
 * sementara bisa memanggilnya langsung tanpa mengganti apa pun dan flag
 * tetap terhapus (bypass T-01 lewat pintu baru). Flag hanya dihapus
 * (service_role, karena trigger DB mengunci kolom itu untuk non-Owner)
 * setelah auth.updateUser() terbukti sukses di sini.
 *
 * Middleware mengecualikan route ini dari gerbang must_change_password,
 * tetapi sesi tetap wajib ada dan akun nonaktif tetap ditolak di sini.
 * Kata sandi tidak pernah dicatat ke log.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    password?: unknown;
  } | null;
  const password = body?.password;
  if (
    typeof password !== "string" ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return jsonError(
      `Kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`,
      400,
      "weak_password"
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return jsonError("Belum login.", 401);
  }

  let profile: { is_active: boolean; must_change_password?: boolean } | null =
    null;
  const primary = await supabase
    .from("users")
    .select("is_active, must_change_password")
    .eq("id", user.id)
    .maybeSingle();
  if (primary.error?.code === "42703") {
    const fallback = await supabase
      .from("users")
      .select("is_active")
      .eq("id", user.id)
      .maybeSingle();
    if (fallback.error) {
      return jsonError("Gagal memeriksa status akun.", 503);
    }
    profile = fallback.data;
  } else if (primary.error) {
    return jsonError("Gagal memeriksa status akun.", 503);
  } else {
    profile = primary.data;
  }

  // Akun nonaktif tidak boleh menyelesaikan ganti kata sandi. Profil yang
  // belum terikat (tanpa baris users) tetap boleh mengganti kata sandinya
  // sendiri lewat alur pemulihan; tidak ada flag yang perlu dihapus.
  if (profile && profile.is_active !== true) {
    return jsonError("Akun tidak aktif.", 403, "account_inactive");
  }

  const mustClearFlag = profile?.must_change_password === true;
  // Pastikan jalur penghapusan flag siap SEBELUM kata sandi berubah, agar
  // tidak ada keadaan kata sandi sudah baru tetapi flag tidak bisa dihapus.
  const admin = mustClearFlag ? await createServerAdminClient() : null;
  if (mustClearFlag && !admin) {
    return jsonError("Konfigurasi server belum lengkap.", 503);
  }

  const { error: updateError } = await supabase.auth.updateUser({ password });
  if (updateError) {
    const lower = updateError.message.toLowerCase();
    if (lower.includes("same") || lower.includes("different")) {
      return jsonError(
        "Kata sandi baru harus berbeda dari kata sandi sebelumnya.",
        400,
        "same_password"
      );
    }
    if (lower.includes("weak") || lower.includes("length")) {
      return jsonError(
        `Kata sandi terlalu lemah. Gunakan minimal ${MIN_PASSWORD_LENGTH} karakter dengan kombinasi huruf dan angka.`,
        400,
        "weak_password"
      );
    }
    return jsonError(
      "Gagal menyimpan kata sandi baru. Pastikan sesi masih aktif lalu coba lagi.",
      400,
      "update_failed"
    );
  }

  if (mustClearFlag && admin) {
    const { error: flagError } = await admin
      .from("users")
      .update({ must_change_password: false })
      .eq("id", user.id);
    if (flagError) {
      return jsonError(
        "Kata sandi sudah berubah, tetapi status akun belum dapat diperbarui. Coba lagi dengan kata sandi lain atau hubungi Owner.",
        500,
        "flag_clear_failed"
      );
    }
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
}

import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface CurrentProfile {
  id: string;
  email: string;
  full_name: string;
  avatar_url?: string | null;
  role: "owner" | "operator";
  agent_id: string | null;
  is_active: boolean;
  must_change_password?: boolean;
  agent: {
    slug: string;
    name: string;
    platform?: string | null;
    division: string;
    brand_color: string;
  } | null;
}

/**
 * Akun nonaktif diperlakukan sama seperti belum terikat: profil dikembalikan
 * null agar seluruh pemanggil lama (halaman dan Web API, yang semuanya
 * menjaga `!profile` / `profile?.`) menolaknya tanpa perubahan per route.
 * Profil dengan must_change_password SENGAJA tetap dikembalikan, karena
 * layout workspace dan halaman root membutuhkannya untuk mengarahkan
 * pengguna ke /reset-password; penolakan Web API untuk status itu ditegakkan
 * di middleware (403) dan di RLS (current_user_role() null).
 */
function usableProfile(
  profile: CurrentProfile | null
): CurrentProfile | null {
  if (!profile || profile.is_active !== true) {
    return null;
  }
  return profile;
}

/**
 * Mengambil sesi dan profil pengguna saat ini memakai klien sesi (RLS berlaku).
 * Identitas divalidasi server lewat auth.getUser() dan di-dedupe per request
 * dengan React cache() agar layout dan halaman berbagi satu pembacaan saja.
 */
export const getCurrentProfile = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { supabase, user: null, profile: null as CurrentProfile | null };
  }

  const primary = await supabase
    .from("users")
    .select(
      "id, email, full_name, avatar_url, role, agent_id, is_active, must_change_password, agent:agents(slug, name, platform, division, brand_color)"
    )
    .eq("id", user.id)
    .maybeSingle();

  if (primary.error?.code === "42703") {
    const fallback = await supabase
      .from("users")
      .select(
        "id, email, full_name, avatar_url, role, agent_id, is_active, agent:agents(slug, name, division, brand_color)"
      )
      .eq("id", user.id)
      .maybeSingle();
    return {
      supabase,
      user,
      profile: usableProfile(
        (fallback.data ?? null) as unknown as CurrentProfile | null
      ),
    };
  }

  return {
    supabase,
    user,
    profile: usableProfile(
      (primary.data ?? null) as unknown as CurrentProfile | null
    ),
  };
});

"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface LoginState {
  error: string | null;
}

export async function signIn(
  _prev: LoginState,
  formData: FormData
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Email dan kata sandi wajib diisi." };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Konfigurasi server belum lengkap. Hubungi Owner." };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.user) {
    // Pesan generik: tidak membocorkan apakah email terdaftar. Tidak ada log kredensial.
    if (error?.status === 429) {
      return { error: "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi." };
    }
    if (error?.status === 400 || error?.status === 401 || error?.status === 422) {
      return { error: "Email atau kata sandi salah." };
    }
    return { error: "Tidak dapat masuk saat ini. Coba lagi beberapa saat." };
  }

  // Akun Auth harus sudah diikat Owner ke peran (baris users) dan aktif.
  let profileRes = await supabase
    .from("users")
    .select("id, is_active, must_change_password")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileRes.error?.code === "42703") {
    const fallbackRes = await supabase
      .from("users")
      .select("id, is_active")
      .eq("id", data.user.id)
      .maybeSingle();
    profileRes = {
      ...fallbackRes,
      data: fallbackRes.data
        ? { ...fallbackRes.data, must_change_password: false }
        : null,
    } as typeof profileRes;
  }

  const profile = profileRes.data;

  if (!profile || profile.is_active !== true) {
    await supabase.auth.signOut();
    return {
      error:
        "Akun Anda belum diaktifkan atau belum diikat ke peran. Hubungi Owner.",
    };
  }

  if (profile.must_change_password === true) {
    redirect("/reset-password?wajib=1");
  }

  redirect("/");
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

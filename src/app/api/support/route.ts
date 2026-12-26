import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";

const CATEGORIES = ["kendala", "bug", "pertanyaan", "saran"] as const;

async function handlePOST(request: Request) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    category?: string;
    title?: string;
    description?: string;
  } | null;
  const category = body?.category ?? "";
  const title = (body?.title ?? "").trim();
  const description = (body?.description ?? "").trim();
  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) {
    return NextResponse.json({ error: "Kategori tidak valid." }, { status: 400 });
  }
  if (title.length < 3 || title.length > 160) {
    return NextResponse.json({ error: "Judul 3 sampai 160 karakter." }, { status: 400 });
  }
  if (description.length < 3 || description.length > 4000) {
    return NextResponse.json({ error: "Deskripsi 3 sampai 4000 karakter." }, { status: 400 });
  }
  const { data, error } = await supabase
    .from("support_reports")
    .insert({ author_user_id: profile.id, category, title, description })
    .select("id, category, title, description, status, created_at")
    .single();
  if (error) {
    return NextResponse.json({ error: "Laporan gagal terkirim." }, { status: 500 });
  }
  return NextResponse.json({ report: data }, { status: 201 });
}

export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/support" },
  handlePOST
);

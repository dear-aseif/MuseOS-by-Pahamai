import { SupportView, type SupportReport } from "@/components/support-view";
import { getCurrentProfile } from "@/lib/auth/profile";

export const dynamic = "force-dynamic";

export default async function SupportPage() {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile) return null;

  const { data } = await supabase
    .from("support_reports")
    .select("id, category, title, description, status, created_at, author:users!support_reports_author_user_id_fkey(full_name)")
    .order("created_at", { ascending: false })
    .limit(50);

  const reports: SupportReport[] = (data ?? []).map((row) => {
    const author = row.author as { full_name?: string } | { full_name?: string }[] | null;
    return {
      id: row.id,
      category: row.category,
      title: row.title,
      description: row.description,
      status: row.status,
      created_at: row.created_at,
      author_name: Array.isArray(author) ? author[0]?.full_name : author?.full_name,
    };
  });

  return <SupportView initialReports={reports} />;
}

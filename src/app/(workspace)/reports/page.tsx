import { redirect } from "next/navigation";

interface ReportsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Laporan harian kini berumah di /rutinitas. Tautan lama diarahkan. */
export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  const params = await searchParams;
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") qs.set(key, value);
  }
  const query = qs.toString();
  redirect(`/rutinitas?view=laporan${query ? `&${query}` : ""}`);
}

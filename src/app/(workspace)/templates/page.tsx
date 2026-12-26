import { redirect } from "next/navigation";

interface TemplatesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Rutinitas terjadwal berumah di daftar /rutinitas. Tautan lama diarahkan. */
export default async function TemplatesPage({
  searchParams,
}: TemplatesPageProps) {
  const params = await searchParams;
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") qs.set(key, value);
  }
  const query = qs.toString();
  redirect(`/rutinitas${query ? `?${query}` : ""}`);
}

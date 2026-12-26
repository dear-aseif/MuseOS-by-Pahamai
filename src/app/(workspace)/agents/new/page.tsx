import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth/profile";

export const dynamic = "force-dynamic";

/**
 * Rute lama /agents/new dialihkan ke halaman Agent sambil membuka pop-up
 * pendaftaran 3 langkah agar hanya ada satu alur tambah agent.
 */
export default async function NewAgentPage() {
  const { profile } = await getCurrentProfile();
  if (profile?.role !== "owner") {
    redirect("/");
  }

  redirect("/agents?tambah=1");
}

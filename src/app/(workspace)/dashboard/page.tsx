import { Inter } from "next/font/google";
import { redirect } from "next/navigation";
import { OwnerDashboard } from "@/components/owner-dashboard";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchOwnerDashboardData } from "@/lib/workspace/dashboard";

const interDashboard = Inter({
  subsets: ["latin"],
  weight: ["400"],
  display: "swap",
});

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    redirect("/login");
  }

  // Khusus Owner: Operator yang membuka /dashboard langsung diarahkan ke halaman awalnya
  if (profile.role !== "owner") {
    redirect("/");
  }

  const initialData = await fetchOwnerDashboardData(supabase);

  return (
    <OwnerDashboard
      initialData={initialData}
      fontClassName={interDashboard.className}
    />
  );
}

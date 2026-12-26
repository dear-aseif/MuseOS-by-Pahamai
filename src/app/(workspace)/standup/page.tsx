import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StandupRoom } from "@/components/standup-room";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchStandupRoomData } from "@/lib/standup";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ruang Standup | MuseOS",
  description: "Ruangan standup Owner dan empat agent MuseOS.",
};

export default async function StandupPage() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    redirect("/login");
  }
  if (profile.role !== "owner") {
    redirect("/");
  }

  const initialData = await fetchStandupRoomData(supabase);

  return <StandupRoom ownerName={profile.full_name} initialData={initialData} />;
}

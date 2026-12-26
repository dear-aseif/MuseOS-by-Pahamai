import { redirect } from "next/navigation";
import { SharedCalendar } from "@/components/shared-calendar";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchCalendarData } from "@/lib/workspace/calendar";

export const dynamic = "force-dynamic";

/**
 * Kalender Bersama rumah sendiri: judul dan konteksnya kalender penuh,
 * tanpa tab rutinitas. Satu aksi utama: Tambah Acara.
 */
export default async function CalendarPage() {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    redirect("/login");
  }

  const calendarResult = await fetchCalendarData(supabase);

  return (
    <div className="w-full pb-12" data-testid="calendar-page">
      <SharedCalendar
        initialData={calendarResult.data}
        currentUserId={user.id}
        isOwner={profile.role === "owner"}
      />
    </div>
  );
}

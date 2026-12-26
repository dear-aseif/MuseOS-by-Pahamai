import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  isMissingColumnError,
  isSidebarOrderSection,
  SIDEBAR_ORDER_STEP,
  validateChannelSectionOrder,
  validateRoutinesSectionOrder,
} from "@/lib/workspace/sidebar-order";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

/**
 * PATCH /api/sidebar/order
 * Menyimpan urutan permanen item dalam satu bagian sidebar homepage
 * (general, division, project, atau routines).
 * - Hanya Owner yang boleh mengubah urutan.
 * - Validasi ketat di server agar item tidak dapat dipindahkan antar bagian.
 * - Fallback aman bila kolom sort_order belum dimigrasi.
 */
async function handlePATCH(request: NextRequest) {
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile || !profile.is_active) {
    return NextResponse.json(
      { error: "Belum login." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat mengubah urutan sidebar." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Format permintaan tidak valid." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const section = body.section;
  if (!isSidebarOrderSection(section)) {
    return NextResponse.json(
      { error: "Bagian sidebar tidak dikenal." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawOrderedIds = body.ordered_ids;
  if (
    !Array.isArray(rawOrderedIds) ||
    rawOrderedIds.some((id) => typeof id !== "string" || id.trim().length === 0)
  ) {
    return NextResponse.json(
      { error: "Daftar ID urutan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const orderedIds = rawOrderedIds.map((id) => (id as string).trim());

  if (section === "routines") {
    const { data: rows, error: fetchError } = await supabase
      .from("recurring_task_templates")
      .select("id")
      .in("id", orderedIds);

    if (fetchError) {
      return NextResponse.json(
        { error: "Gagal memverifikasi daftar rutinitas." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const validation = validateRoutinesSectionOrder(
      orderedIds,
      (rows ?? []) as Array<{ id: string }>
    );
    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    for (let index = 0; index < orderedIds.length; index += 1) {
      const id = orderedIds[index];
      const { error: updateErr } = await supabase
        .from("recurring_task_templates")
        .update({ sort_order: index * SIDEBAR_ORDER_STEP })
        .eq("id", id);

      if (updateErr) {
        if (isMissingColumnError(updateErr, "sort_order")) {
          return NextResponse.json(
            {
              ok: true,
              persisted: false,
              section,
              ordered_ids: orderedIds,
            },
            { status: 200, headers: NO_STORE_HEADERS }
          );
        }
        return NextResponse.json(
          { error: "Gagal menyimpan urutan rutinitas." },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
    }

    return NextResponse.json(
      { ok: true, persisted: true, section, ordered_ids: orderedIds },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  // Bagian berbasis tabel channels: general, division, project
  const { data: channelRows, error: fetchError } = await supabase
    .from("channels")
    .select("id, kind, is_archived")
    .in("id", orderedIds);

  if (fetchError) {
    return NextResponse.json(
      { error: "Gagal memverifikasi daftar kanal." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const validation = validateChannelSectionOrder(
    section,
    orderedIds,
    (channelRows ?? []) as Array<{
      id: string;
      kind: string;
      is_archived: boolean;
    }>
  );
  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  for (let index = 0; index < orderedIds.length; index += 1) {
    const id = orderedIds[index];
    const { error: updateErr } = await supabase
      .from("channels")
      .update({ sort_order: index * SIDEBAR_ORDER_STEP })
      .eq("id", id)
      .eq("kind", section);

    if (updateErr) {
      if (isMissingColumnError(updateErr, "sort_order")) {
        return NextResponse.json(
          {
            ok: true,
            persisted: false,
            section,
            ordered_ids: orderedIds,
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: "Gagal menyimpan urutan kanal." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
  }

  return NextResponse.json(
    { ok: true, persisted: true, section, ordered_ids: orderedIds },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/sidebar/order" },
  handlePATCH
);

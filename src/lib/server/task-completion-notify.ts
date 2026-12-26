import { createServerAdminClient } from "@/lib/agent-api/auth";
import { logAppError } from "@/lib/server/error-log";
import { notifyOwnersTaskCompleted } from "@/lib/server/push";

export interface TaskCompletedNotificationInput {
  taskId: string;
  projectId: string;
  taskTitle: string;
  projectName: string;
  agentId: string | null;
  agentName: string;
}

const LOG_ROUTE = "/lib/task-completion-notify";

/**
 * Menyisipkan satu baris pemberitahuan kind 'task_completed' ke tabel
 * public.urgent_notifications untuk setiap akun Owner aktif, lalu mengirim
 * notifikasi push ke HP Owner.
 *
 * Dijamin TIDAK PERNAH melempar error: kegagalan sisipan atau push ditangkap
 * dan dicatat lewat logAppError tanpa data sensitif agar pembaruan tugas
 * pemanggil tetap sukses.
 */
export async function notifyTaskCompleted(
  input: TaskCompletedNotificationInput
): Promise<void> {
  try {
    const taskTitle = input.taskTitle.trim() || "Tugas";
    const projectName = input.projectName.trim() || "Proyek";
    const agentName = input.agentName.trim() || "Agent";

    const admin = await createServerAdminClient();
    if (!admin) {
      await logAppError({
        source: "other",
        route: LOG_ROUTE,
        message: "Konfigurasi admin server belum tersedia saat mencatat notifikasi tugas selesai.",
        detail: "status=missing_admin_client",
        statusCode: 500,
        agentId: input.agentId,
      });
    } else {
      const { data: owners, error: ownersError } = await admin
        .from("users")
        .select("id")
        .eq("role", "owner")
        .eq("is_active", true);

      if (ownersError) {
        await logAppError({
          source: "other",
          route: LOG_ROUTE,
          message: "Gagal memuat daftar Owner penerima pemberitahuan tugas selesai.",
          detail: "status=owner_select_error",
          statusCode: 500,
          agentId: input.agentId,
        });
      } else if (owners && owners.length > 0) {
        const body = `${agentName} menyelesaikan tugas ini di proyek ${projectName}.`;
        const rows = (owners as Array<{ id: string }>).map((owner) => ({
          recipient_user_id: owner.id,
          recipient_agent_id: input.agentId,
          task_id: input.taskId,
          project_id: input.projectId,
          kind: "task_completed" as const,
          title: taskTitle,
          body,
          is_read: false,
        }));

        const { error: insertError } = await admin
          .from("urgent_notifications")
          .insert(rows);

        if (insertError) {
          await logAppError({
            source: "other",
            route: LOG_ROUTE,
            message: "Gagal menyimpan pemberitahuan tugas selesai untuk Owner.",
            detail: "status=db_insert_error",
            statusCode: 500,
            agentId: input.agentId,
          });
        }
      }
    }

    try {
      await notifyOwnersTaskCompleted({
        projectId: input.projectId,
        taskTitle,
        projectName,
        agentName,
      });
    } catch {
      await logAppError({
        source: "other",
        route: LOG_ROUTE,
        message: "Pengecualian saat memicu pengiriman push tugas selesai.",
        detail: "status=push_dispatch_error",
        statusCode: 500,
        agentId: input.agentId,
      });
    }
  } catch {
    await logAppError({
      source: "other",
      route: LOG_ROUTE,
      message: "Pengecualian tak terduga pada helper pemberitahuan tugas selesai.",
      detail: "status=unexpected_error",
      statusCode: 500,
      agentId: input.agentId,
    });
  }
}

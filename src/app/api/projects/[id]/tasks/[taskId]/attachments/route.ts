import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { recordProjectActivity } from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  ATTACHMENT_SELECT,
  MAX_ATTACHMENT_SIZE_BYTES,
  TASK_ATTACHMENTS_BUCKET,
  fetchProjectTaskById,
  fetchTaskAttachments,
  normalizeAttachmentRow,
  sanitizeStorageFileName,
} from "@/lib/workspace/task-details";
import { validateUploadFileType, validateUploadMagicBytes } from "@/lib/workspace/message-attachments";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string; taskId: string }>;
}

/**
 * GET /api/projects/[id]/tasks/[taskId]/attachments
 * Mengambil daftar lampiran pada satu tugas di bawah RLS.
 */
async function handleGET(_request: Request, context: RouteContext) {
  const { id: projectId, taskId } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  const { task } = await fetchProjectTaskById(supabase, projectId, taskId);
  if (!task) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan." },
      { status: 404 }
    );
  }

  const { attachments, error } = await fetchTaskAttachments(supabase, taskId);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar lampiran tugas." },
      { status: 500 }
    );
  }

  return NextResponse.json({ attachments });
}

/**
 * POST /api/projects/[id]/tasks/[taskId]/attachments
 * Mengunggah file lampiran (maks. 10 MB) ke bucket privat Supabase Storage
 * dan menyimpan metadatanya ke tabel public.files di bawah RLS pengguna aktif.
 */
async function handlePOST(request: Request, context: RouteContext) {
  const { id: projectId, taskId } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  if (project.status === "archived") {
    return NextResponse.json(
      { error: "Proyek yang diarsipkan tidak dapat menerima lampiran baru." },
      { status: 400 }
    );
  }

  const { task } = await fetchProjectTaskById(supabase, projectId, taskId);
  if (!task) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan." },
      { status: 404 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Format unggahan file tidak valid." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Pilih file terlebih dahulu untuk diunggah." },
      { status: 400 }
    );
  }

  if (file.size === 0) {
    return NextResponse.json(
      { error: "File kosong tidak dapat diunggah." },
      { status: 400 }
    );
  }

  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return NextResponse.json(
      { error: "Ukuran file melebihi batas maksimal 10 MB." },
      { status: 413 }
    );
  }

  const fileId = crypto.randomUUID();
  const originalName = (file.name || "lampiran").trim().slice(0, 200);
  const checkedType = validateUploadFileType(originalName, file.type);
  if (!checkedType.ok) return NextResponse.json({ error: checkedType.error }, { status: 415 });
  const safeName = sanitizeStorageFileName(originalName);
  const storagePath = `${projectId}/${taskId}/${fileId}-${safeName}`;
  const mimeType = checkedType.mimeType;

  const fileBytes = await file.arrayBuffer();
  const magic = validateUploadMagicBytes(originalName, new Uint8Array(fileBytes));
  if (!magic.ok) return NextResponse.json({ error: magic.error }, { status: 415 });

  const { error: uploadError } = await supabase.storage
    .from(TASK_ATTACHMENTS_BUCKET)
    .upload(storagePath, fileBytes, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: "Gagal mengunggah file ke penyimpanan." },
      { status: 500 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("files")
    .insert({
      id: fileId,
      agent_id: profile.agent_id,
      project_id: projectId,
      task_id: taskId,
      uploaded_by: user.id,
      storage_bucket: TASK_ATTACHMENTS_BUCKET,
      storage_path: storagePath,
      file_name: originalName,
      mime_type: mimeType,
      size_bytes: file.size,
    })
    .select(ATTACHMENT_SELECT)
    .single();

  if (insertError || !inserted) {
    // Rollback objek di Storage bila penyimpanan metadata gagal
    await supabase.storage
      .from(TASK_ATTACHMENTS_BUCKET)
      .remove([storagePath]);

    return NextResponse.json(
      { error: "Gagal menyimpan metadata lampiran tugas." },
      { status: 500 }
    );
  }

  await recordProjectActivity(supabase, {
    projectId,
    actorUserId: user.id,
    actorAgentId: profile.agent_id,
    eventType: "task_attachment_added",
    summary: `Melampirkan file "${originalName}" pada tugas "${task.title}".`,
    metadata: {
      task_id: taskId,
      file_id: fileId,
      file_name: originalName,
      size_bytes: file.size,
    },
  });

  return NextResponse.json(
    {
      attachment: normalizeAttachmentRow(
        inserted as unknown as Parameters<typeof normalizeAttachmentRow>[0]
      ),
    },
    { status: 201 }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]/attachments" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]/attachments" },
  handlePOST
);

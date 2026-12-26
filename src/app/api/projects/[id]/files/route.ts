import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchProjectFiles,
  normalizeProjectFileRow,
  PROJECT_FILE_SELECT,
} from "@/lib/workspace/project-files";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  MAX_ATTACHMENT_SIZE_BYTES,
  sanitizeStorageFileName,
  TASK_ATTACHMENTS_BUCKET,
} from "@/lib/workspace/task-details";
import { validateUploadFileType, validateUploadMagicBytes } from "@/lib/workspace/message-attachments";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/projects/[id]/files
 * Mengambil seluruh file proyek (lampiran tugas + file langsung proyek) di bawah RLS.
 */
async function handleGET(_request: Request, context: RouteContext) {
  const { id: projectId } = await context.params;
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

  const { files, error } = await fetchProjectFiles(supabase, projectId);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar file proyek." },
      { status: 500 }
    );
  }

  return NextResponse.json({ files });
}

/**
 * POST /api/projects/[id]/files
 * Mengunggah file langsung ke proyek (tanpa tugas, maks. 10 MB) ke bucket privat
 * Supabase Storage path "{projectId}/project/{fileId}-{safeName}" di bawah RLS.
 */
async function handlePOST(request: Request, context: RouteContext) {
  const { id: projectId } = await context.params;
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
      { error: "Proyek yang diarsipkan tidak dapat menerima file baru." },
      { status: 400 }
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
  const originalName = (file.name || "file-proyek").trim().slice(0, 200);
  const checkedType = validateUploadFileType(originalName, file.type);
  if (!checkedType.ok) return NextResponse.json({ error: checkedType.error }, { status: 415 });
  const safeName = sanitizeStorageFileName(originalName);
  const storagePath = `${projectId}/project/${fileId}-${safeName}`;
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
      { error: "Gagal mengunggah file proyek ke penyimpanan." },
      { status: 500 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("files")
    .insert({
      id: fileId,
      agent_id: profile.agent_id,
      project_id: projectId,
      task_id: null,
      uploaded_by: user.id,
      storage_bucket: TASK_ATTACHMENTS_BUCKET,
      storage_path: storagePath,
      file_name: originalName,
      mime_type: mimeType,
      size_bytes: file.size,
    })
    .select(PROJECT_FILE_SELECT)
    .single();

  if (insertError || !inserted) {
    await supabase.storage
      .from(TASK_ATTACHMENTS_BUCKET)
      .remove([storagePath]);

    return NextResponse.json(
      { error: "Gagal menyimpan metadata file proyek." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      file: normalizeProjectFileRow(
        inserted as unknown as Parameters<typeof normalizeProjectFileRow>[0]
      ),
    },
    { status: 201 }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/files" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/files" },
  handlePOST
);

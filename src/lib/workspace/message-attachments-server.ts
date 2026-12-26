import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServerEnv } from "@/lib/supabase/env";
import {
  MESSAGE_ATTACHMENTS_BUCKET,
  type ChatMessageAttachment,
} from "@/lib/workspace/message-attachments";

export interface PendingAttachmentRow {
  id: string;
  channel_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by_user_id: string | null;
  uploaded_by_agent_id: string | null;
  created_at: string;
}

export async function createSupabaseAdminClient(): Promise<SupabaseClient | null> {
  const env = await getSupabaseServerEnv();
  if (!env.url || !env.serviceRoleKey) {
    return null;
  }
  return createClient(env.url, env.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export type AttachmentOwnerFilter =
  | { kind: "user"; userId: string }
  | { kind: "agent"; agentId: string };

/**
 * Memeriksa apakah seluruh attachmentIds ada pada pending_message_attachments,
 * cocok dengan channel tujuan, dan dimiliki oleh pengirim yang sama.
 */
export async function verifyPendingAttachments(
  admin: SupabaseClient,
  params: {
    attachmentIds: string[];
    channelId: string;
    owner: AttachmentOwnerFilter;
  }
): Promise<
  | { ok: true; rows: PendingAttachmentRow[] }
  | { ok: false; error: string }
> {
  if (params.attachmentIds.length === 0) {
    return { ok: true, rows: [] };
  }

  const { data, error } = await admin
    .from("pending_message_attachments")
    .select(
      "id, channel_id, storage_path, file_name, mime_type, size_bytes, uploaded_by_user_id, uploaded_by_agent_id, created_at"
    )
    .in("id", params.attachmentIds);

  if (error) {
    return { ok: false, error: "Gagal memverifikasi lampiran." };
  }

  const rows = (data ?? []) as PendingAttachmentRow[];
  const byId = new Map<string, PendingAttachmentRow>();
  for (const row of rows) {
    byId.set(row.id.toLowerCase(), row);
  }

  const ordered: PendingAttachmentRow[] = [];
  for (const id of params.attachmentIds) {
    const row = byId.get(id.toLowerCase());
    if (!row) {
      return {
        ok: false,
        error: "Lampiran tidak ditemukan atau sudah digunakan pada pesan lain.",
      };
    }

    if (row.channel_id !== params.channelId) {
      return {
        ok: false,
        error: "Lampiran bukan untuk channel tujuan ini.",
      };
    }

    if (params.owner.kind === "user") {
      if (row.uploaded_by_user_id !== params.owner.userId) {
        return {
          ok: false,
          error: "Lampiran bukan milik pengguna ini.",
        };
      }
    } else {
      if (
        row.uploaded_by_agent_id !== params.owner.agentId ||
        row.uploaded_by_user_id !== null
      ) {
        return {
          ok: false,
          error: "Lampiran bukan milik agent ini.",
        };
      }
    }

    ordered.push(row);
  }

  return { ok: true, rows: ordered };
}

/**
 * Memindahkan lampiran dari pending_message_attachments ke message_attachments
 * secara aman setelah pesan dibuat.
 */
export async function claimAndAttachPendingAttachments(
  admin: SupabaseClient,
  params: {
    attachmentIds: string[];
    channelId: string;
    messageId: string;
    owner: AttachmentOwnerFilter;
  }
): Promise<
  | { ok: true; attachments: ChatMessageAttachment[] }
  | { ok: false; error: string; status: 400 | 500 }
> {
  if (params.attachmentIds.length === 0) {
    return { ok: true, attachments: [] };
  }

  let claimQuery = admin
    .from("pending_message_attachments")
    .delete()
    .in("id", params.attachmentIds)
    .eq("channel_id", params.channelId);

  if (params.owner.kind === "user") {
    claimQuery = claimQuery.eq("uploaded_by_user_id", params.owner.userId);
  } else {
    claimQuery = claimQuery
      .eq("uploaded_by_agent_id", params.owner.agentId)
      .is("uploaded_by_user_id", null);
  }

  const { data: claimedData, error: claimError } = await claimQuery.select(
    "id, channel_id, storage_path, file_name, mime_type, size_bytes, uploaded_by_user_id, uploaded_by_agent_id, created_at"
  );

  if (claimError) {
    return {
      ok: false,
      error: "Gagal menempelkan lampiran ke pesan.",
      status: 500,
    };
  }

  const claimed = (claimedData ?? []) as PendingAttachmentRow[];
  if (claimed.length !== params.attachmentIds.length) {
    // Kembalikan baris yang sempat terhapus bila terjadi balapan klaim
    if (claimed.length > 0) {
      await admin.from("pending_message_attachments").insert(claimed);
    }
    return {
      ok: false,
      error: "Lampiran tidak ditemukan, sudah terpakai, atau bukan untuk channel ini.",
      status: 400,
    };
  }

  const claimedById = new Map(claimed.map((r) => [r.id.toLowerCase(), r]));
  const insertRows = params.attachmentIds.map((id) => {
    const row = claimedById.get(id.toLowerCase())!;
    return {
      id: row.id,
      message_id: params.messageId,
      storage_path: row.storage_path,
      file_name: row.file_name,
      mime_type: row.mime_type,
      size_bytes: Number(row.size_bytes),
      uploaded_by_user_id: row.uploaded_by_user_id,
      uploaded_by_agent_id: row.uploaded_by_agent_id,
    };
  });

  const { data: insertedData, error: insertError } = await admin
    .from("message_attachments")
    .insert(insertRows)
    .select("id, file_name, mime_type, size_bytes, created_at");

  if (insertError || !insertedData) {
    // Kembalikan pending rows bila insert gagal
    await admin.from("pending_message_attachments").insert(claimed);
    return {
      ok: false,
      error: "Gagal menyimpan metadata lampiran pesan.",
      status: 500,
    };
  }

  const insertedById = new Map(
    (
      insertedData as Array<{
        id: string;
        file_name: string;
        mime_type: string;
        size_bytes: number;
        created_at: string;
      }>
    ).map((r) => [r.id.toLowerCase(), r])
  );

  const attachments: ChatMessageAttachment[] = params.attachmentIds
    .map((id) => insertedById.get(id.toLowerCase()))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => ({
      id: r.id,
      file_name: r.file_name,
      mime_type: r.mime_type,
      size_bytes: Number(r.size_bytes ?? 0),
    }));

  return { ok: true, attachments };
}

export async function uploadStagedMessageAttachment(
  admin: SupabaseClient,
  params: {
    attachmentId: string;
    channelId: string;
    storagePath: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    fileBytes: ArrayBuffer;
    uploadedByUserId: string | null;
    uploadedByAgentId: string | null;
  }
): Promise<
  | {
      ok: true;
      attachment: {
        id: string;
        channel_id: string;
        file_name: string;
        mime_type: string;
        size_bytes: number;
        created_at: string;
      };
    }
  | { ok: false; error: string }
> {
  const { error: uploadError } = await admin.storage
    .from(MESSAGE_ATTACHMENTS_BUCKET)
    .upload(params.storagePath, params.fileBytes, {
      contentType: params.mimeType,
      upsert: false,
    });

  if (uploadError) {
    return { ok: false, error: "Gagal mengunggah berkas ke penyimpanan." };
  }

  const { data: inserted, error: insertError } = await admin
    .from("pending_message_attachments")
    .insert({
      id: params.attachmentId,
      channel_id: params.channelId,
      storage_path: params.storagePath,
      file_name: params.fileName,
      mime_type: params.mimeType,
      size_bytes: params.sizeBytes,
      uploaded_by_user_id: params.uploadedByUserId,
      uploaded_by_agent_id: params.uploadedByAgentId,
    })
    .select("id, channel_id, file_name, mime_type, size_bytes, created_at")
    .single();

  if (insertError || !inserted) {
    await admin.storage
      .from(MESSAGE_ATTACHMENTS_BUCKET)
      .remove([params.storagePath]);
    return { ok: false, error: "Gagal menyimpan metadata lampiran." };
  }

  return {
    ok: true,
    attachment: {
      id: inserted.id,
      channel_id: inserted.channel_id,
      file_name: inserted.file_name,
      mime_type: inserted.mime_type,
      size_bytes: Number(inserted.size_bytes ?? 0),
      created_at: inserted.created_at,
    },
  };
}

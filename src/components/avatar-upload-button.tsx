"use client";

import { useRef, useState } from "react";
import { useAppRouter, useIsPreview } from "@/lib/preview/navigation-context";
import { UserAvatar } from "@/components/user-avatar";

function useAvatarUpload(agentSlug?: string) {
  const router = useAppRouter();
  const isPreview = useIsPreview();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (isPreview) return;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploading(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (agentSlug) {
        formData.append("agent_slug", agentSlug);
      }
      const res = await fetch("/api/avatars", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Gagal mengganti avatar. Coba lagi.");
        return;
      }
      setFeedback("Avatar berhasil diganti.");
      router.refresh();
    } catch {
      setErrorMsg("Gagal mengganti avatar. Periksa koneksi lalu coba lagi.");
    } finally {
      setUploading(false);
    }
  }

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      className="hidden"
      aria-hidden="true"
      tabIndex={-1}
      onChange={handleFileChange}
    />
  );

  return {
    uploading,
    errorMsg,
    feedback,
    fileInput,
    openPicker: () => inputRef.current?.click(),
  };
}

interface AvatarUploadButtonProps {
  /** Slug agent bila Owner mengganti avatar agent manual; kosong berarti
   * avatar pengguna yang sedang login. */
  agentSlug?: string;
  label: string;
  testId: string;
  className?: string;
}

/**
 * Tombol ganti avatar manual: pilih gambar PNG/JPG/WebP maksimal 10 MB,
 * unggah ke /api/avatars, lalu muat ulang data halaman supaya avatar baru
 * tampil di semua tempat.
 */
export function AvatarUploadButton({
  agentSlug,
  label,
  testId,
  className,
}: AvatarUploadButtonProps) {
  const { uploading, errorMsg, feedback, fileInput, openPicker } =
    useAvatarUpload(agentSlug);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={uploading}
        onClick={openPicker}
        data-testid={testId}
        className={
          className ??
          "inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        }
      >
        {uploading ? "Mengunggah..." : label}
      </button>
      {fileInput}
      {errorMsg ? (
        <span role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </span>
      ) : null}
      {feedback ? (
        <span role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedback}
        </span>
      ) : null}
    </span>
  );
}

interface AvatarChangeOverlayProps {
  name: string;
  avatarUrl?: string | null;
  brandColor?: string | null;
  agentSlug?: string;
  sizeClassName?: string;
  testId: string;
}

/**
 * Avatar yang bisa diklik untuk diganti: saat di-hover muncul lapisan
 * bertuliskan Change di atas gambar, klik membuka pemilih gambar.
 */
export function AvatarChangeOverlay({
  name,
  avatarUrl,
  brandColor,
  agentSlug,
  sizeClassName = "h-11 w-11 text-base",
  testId,
}: AvatarChangeOverlayProps) {
  const isPreview = useIsPreview();
  const { uploading, errorMsg, feedback, fileInput, openPicker } =
    useAvatarUpload(agentSlug);

  if (isPreview) {
    return (
      <span
        data-testid={testId}
        className="inline-flex shrink-0"
      >
        <UserAvatar
          name={name}
          avatarUrl={avatarUrl ?? null}
          brandColor={brandColor ?? null}
          sizeClassName={sizeClassName}
          roundedClassName="rounded-full"
          testId={`${testId}-image`}
        />
      </span>
    );
  }

  return (
    <span className="inline-flex shrink-0 flex-col items-start gap-1">
      <button
        type="button"
        disabled={uploading}
        onClick={openPicker}
        data-testid={testId}
        aria-label={`Ganti avatar ${name}`}
        title="Ganti avatar"
        className="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 disabled:cursor-not-allowed dark:focus-visible:ring-slate-400"
      >
        <UserAvatar
          name={name}
          avatarUrl={avatarUrl ?? null}
          brandColor={brandColor ?? null}
          sizeClassName={sizeClassName}
          roundedClassName="rounded-full"
          testId={`${testId}-image`}
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          {uploading ? "..." : "Change"}
        </span>
      </button>
      {fileInput}
      {errorMsg ? (
        <span role="alert" className="max-w-40 text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </span>
      ) : null}
      {feedback ? (
        <span role="status" className="max-w-40 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedback}
        </span>
      ) : null}
    </span>
  );
}

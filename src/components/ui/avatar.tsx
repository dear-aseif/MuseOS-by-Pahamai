"use client";

import { useState } from "react";
import { useIsPreview } from "@/lib/preview/navigation-context";

/**
 * Avatar resmi design system MuseOS. Satu-satunya cara menampilkan avatar
 * agent maupun manusia di seluruh workspace: selalu bundar, gambar asli
 * bila avatarUrl ada dan berhasil dimuat, jatuh balik ke inisial dengan
 * warna merek bila kosong atau gagal. Ukuran resmi: xs 20, sm 24, base 28,
 * lg 36, xl 44. Ubah di sini, semua tempat ikut berubah.
 */
export type AvatarSize = "xs" | "sm" | "base" | "lg" | "xl";

export const AVATAR_SIZE_CLASS: Record<AvatarSize, string> = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-6 w-6 text-[11px]",
  base: "h-7 w-7 text-[12px]",
  lg: "h-9 w-9 text-xs",
  xl: "h-11 w-11 text-base",
};

export interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  brandColor?: string | null;
  size?: AvatarSize;
  /** @deprecated pakai size; dipertahankan untuk pemanggil lama */
  sizeClassName?: string;
  /** @deprecated avatar selalu bundar, prop ini diabaikan */
  roundedClassName?: string;
  className?: string;
  fallbackBgClassName?: string;
  testId?: string;
  alt?: string;
}

export function Avatar({
  name,
  avatarUrl,
  brandColor,
  size = "base",
  sizeClassName,
  className = "",
  fallbackBgClassName = "bg-slate-900 dark:bg-slate-700",
  testId,
  alt,
}: AvatarProps) {
  const isPreview = useIsPreview();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = avatarUrl?.trim() || null;
  // S-13: avatar hanya dari endpoint sendiri; URL eksternal (tracking pixel
  // lewat avatar_url) tidak pernah dimuat, jatuh balik ke inisial.
  // Khusus mode pratinjau (/app-preview), aset lokal statis /preview-avatars/
  // untuk agent dummy juga diizinkan tanpa membuka jalur di luar pratinjau.
  const isValidUrl =
    trimmedUrl !== null &&
    (/^\/api\/avatars\/[A-Za-z0-9-]+(\?v=\d+)?$/.test(trimmedUrl) ||
      (isPreview &&
        /^\/preview-avatars\/[a-z0-9-]+\.(webp|png|jpg|jpeg)(\?v=\d+)?$/.test(
          trimmedUrl
        )));
  const normalizedUrl = isValidUrl ? trimmedUrl : null;
  const showImage = Boolean(normalizedUrl) && failedUrl !== normalizedUrl;
  const initial = (name.trim() || "?").slice(0, 1).toUpperCase();
  const sizeCls = sizeClassName ?? AVATAR_SIZE_CLASS[size];
  const base = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${sizeCls} ${brandColor ? "" : fallbackBgClassName} ${className}`;
  const style = brandColor ? { backgroundColor: brandColor } : undefined;

  if (showImage && normalizedUrl) {
    const imageWrapperClass = isPreview
      ? `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${sizeCls} ${className}`
      : base;
    return (
      <span
        className={imageWrapperClass}
        style={isPreview ? undefined : style}
        data-testid={testId}
        data-avatar-mode="image"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={normalizedUrl}
          alt={alt ?? `Avatar ${name}`}
          onError={() => setFailedUrl(normalizedUrl)}
          className="h-full w-full rounded-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      className={`${base} font-bold text-white`}
      style={style}
      data-testid={testId}
      data-avatar-mode="initials"
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

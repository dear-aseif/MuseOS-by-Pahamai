"use client";

import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import {
  usePathname as nextUsePathname,
  useRouter as nextUseRouter,
  useSearchParams as nextUseSearchParams,
} from "next/navigation";

export interface PreviewNavigationContextValue {
  /** Virtual pathname inside the live component tree (e.g. "/dashboard", "/channels/umum"). */
  pathname: string;
  /** Virtual query string without leading "?" (e.g. "q=Pixel+Dash&type=messages"). */
  search: string;
  /** Navigate internally within /app-preview. Unknown or disallowed routes are ignored. */
  navigate: (href: string, options?: { replace?: boolean }) => void;
  /** True when mounted inside /app-preview. */
  isPreview: true;
}

const PreviewNavigationContext =
  createContext<PreviewNavigationContextValue | null>(null);

export function PreviewNavigationProvider({
  value,
  children,
}: {
  value: PreviewNavigationContextValue;
  children: ReactNode;
}) {
  return (
    <PreviewNavigationContext.Provider value={value}>
      {children}
    </PreviewNavigationContext.Provider>
  );
}

export function usePreviewNavigation(): PreviewNavigationContextValue | null {
  return useContext(PreviewNavigationContext);
}

export function useIsPreview(): boolean {
  return useContext(PreviewNavigationContext) !== null;
}

/**
 * Atribut standar untuk tombol/kontrol aksi yang dinonaktifkan di /app-preview.
 * Menggunakan aria-disabled + data-preview-disabled (bukan native disabled)
 * agar klik nyata pengguna tetap tertangkap untuk menampilkan toast "Hanya lihat · Contoh"
 * sementara aksi asli diblokir sepenuhnya dan aksesibilitas tetap menandainya nonaktif.
 */
export function previewDisabledProps(isPreview: boolean): {
  "aria-disabled"?: true;
  "data-preview-disabled"?: "true";
} {
  if (!isPreview) return {};
  return {
    "aria-disabled": true,
    "data-preview-disabled": "true",
  };
}

/**
 * Drop-in replacement for next/navigation usePathname().
 * Outside /app-preview this returns the exact Next.js pathname untouched.
 */
export function useAppPathname(): string {
  const realPathname = nextUsePathname();
  const preview = useContext(PreviewNavigationContext);
  return preview ? preview.pathname : realPathname;
}

/**
 * Drop-in replacement for next/navigation useSearchParams().
 * Outside /app-preview this returns the exact Next.js ReadonlyURLSearchParams untouched.
 */
export function useAppSearchParams() {
  const realSearchParams = nextUseSearchParams();
  const preview = useContext(PreviewNavigationContext);
  const virtualParams = useMemo(
    () => (preview ? new URLSearchParams(preview.search) : null),
    [preview]
  );
  return virtualParams ?? realSearchParams;
}

/**
 * Drop-in replacement for next/navigation useRouter().
 * Outside /app-preview this returns the exact Next.js router untouched.
 */
export function useAppRouter() {
  const realRouter = nextUseRouter();
  const preview = useContext(PreviewNavigationContext);
  return useMemo(() => {
    if (!preview) return realRouter;
    return {
      push: (href: string) => preview.navigate(href, { replace: false }),
      replace: (href: string) => preview.navigate(href, { replace: true }),
      refresh: () => {},
      back: () => {},
      forward: () => {},
      prefetch: () => {},
    };
  }, [preview, realRouter]);
}

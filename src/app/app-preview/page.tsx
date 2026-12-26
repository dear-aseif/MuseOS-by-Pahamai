import { Suspense } from "react";
import type { Metadata } from "next";
import { AppPreviewClient } from "@/components/app-preview/app-preview-client";

export const metadata: Metadata = {
  title: "Pratinjau Workspace | MuseOS",
  description:
    "Pratinjau interaktif workspace MuseOS memakai komponen live asli dengan data dummy (tanpa login dan tanpa koneksi data produksi).",
  robots: {
    index: false,
    follow: false,
  },
};

export const dynamic = "force-dynamic";

interface AppPreviewPageProps {
  searchParams: Promise<{
    page?: string | string[];
    embed?: string | string[];
    theme?: string | string[];
  }>;
}

export default async function AppPreviewPage({
  searchParams,
}: AppPreviewPageProps) {
  const { page, embed, theme } = await searchParams;
  const initialPage = typeof page === "string" ? page : undefined;
  const isEmbed = embed === "1" || embed === "true";
  const forceDark = theme === "dark" || isEmbed;

  return (
    <Suspense fallback={null}>
      <AppPreviewClient
        initialPage={initialPage}
        embed={isEmbed}
        forceDark={forceDark}
      />
    </Suspense>
  );
}

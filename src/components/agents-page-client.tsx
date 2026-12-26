"use client";

import { buttonClasses } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { openAddAgentModal } from "@/components/add-agent-modal";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";

/**
 * Membuka pop-up tambah agent otomatis saat halaman /agents dibuka dengan ?tambah=1
 * (misalnya hasil pengalihan dari URL lama /agents/new), lalu membersihkan parameter URL.
 */
export function AgentsAutoOpenModal() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const shouldOpen = searchParams.get("tambah") === "1";

  useEffect(() => {
    if (!shouldOpen) return;
    openAddAgentModal();
    router.replace("/agents", { scroll: false });
  }, [shouldOpen, router]);

  return null;
}

interface DeletedAgentNoticeState {
  name: string;
  slug: string;
  mode: "deleted" | "deactivated";
}

function readDeletedNoticeFromParams(
  searchParams: ReturnType<typeof useSearchParams>
): DeletedAgentNoticeState | null {
  if (searchParams.get("dihapus") !== "1") {
    return null;
  }
  const name = (searchParams.get("nama") ?? "").trim() || "Agent";
  const slug = (searchParams.get("slug") ?? "").trim();
  const mode =
    searchParams.get("mode") === "deactivated" ? "deactivated" : "deleted";
  return { name, slug, mode };
}

/**
 * Menampilkan pesan hasil penghapusan agent di halaman /agents sesudah kembali
 * dari halaman detail agent, lalu membersihkan parameter URL tanpa mengganggu refresh sidebar.
 */
export function AgentsDeletedNotice() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const paramNotice = readDeletedNoticeFromParams(searchParams);
  const paramKey = paramNotice
    ? `${paramNotice.name}|${paramNotice.slug}|${paramNotice.mode}`
    : null;
  const [prevParamKey, setPrevParamKey] = useState<string | null>(paramKey);
  const [notice, setNotice] = useState<DeletedAgentNoticeState | null>(
    () => paramNotice
  );

  if (paramKey !== prevParamKey) {
    setPrevParamKey(paramKey);
    if (paramNotice) {
      setNotice(paramNotice);
    }
  }

  useEffect(() => {
    if (!paramKey) return;
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "/agents");
    }
    router.refresh();
  }, [paramKey, router]);

  if (!notice) {
    return null;
  }

  const displayName = formatAgentDisplayName({
    name: notice.name,
    slug: notice.slug,
  });

  const title =
    notice.mode === "deactivated"
      ? `Agent ${displayName} berhasil dinonaktifkan tuntas`
      : `Agent ${displayName} berhasil dihapus`;

  const slugText = notice.slug
    ? ` Slug "${notice.slug}" kini bebas dipakai lagi.`
    : "";

  const detail =
    notice.mode === "deactivated"
      ? `Agent masih memiliki riwayat atau akun terkait yang wajib disimpan, jadi dinonaktifkan penuh. Semua token dicabut, akun operator dinonaktifkan, dan keanggotaan kanal dilepas.${slugText}`
      : `Semua token API dicabut, akun operator dinonaktifkan, dan keanggotaan kanal dilepas.${slugText}`;

  return (
    <div
      role="status"
      data-testid="agent-deleted-banner"
      data-delete-mode={notice.mode}
      className="mt-5 flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-100"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-emerald-900/90 sm:text-sm dark:text-emerald-200/90">
          {detail}
        </p>
      </div>
      <button
        type="button"
        onClick={() => setNotice(null)}
        data-testid="agent-deleted-banner-close"
        className="inline-flex min-h-8 shrink-0 items-center rounded-lg border border-emerald-300 bg-white px-2.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
      >
        Tutup
      </button>
    </div>
  );
}

import {
  previewDisabledProps,
  useIsPreview,
} from "@/lib/preview/navigation-context";

export function OpenAddAgentButton({
  label = "Daftarkan Agent Baru",
  testId = "agents-empty-add-btn",
  className = "mt-4",
}: {
  label?: string;
  testId?: string;
  className?: string;
}) {
  const isPreview = useIsPreview();

  return (
    <button
      type="button"
      onClick={() => {
        if (isPreview) return;
        openAddAgentModal();
      }}
      {...previewDisabledProps(isPreview)}
      data-testid={testId}
      className={buttonClasses("primary", "base", "base", className)}
    >
      <span aria-hidden="true">+</span>
      <span>{label}</span>
    </button>
  );
}

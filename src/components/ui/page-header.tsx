import type { ReactNode } from "react";

export interface PageHeaderProps {
  icon: ReactNode;
  title: string;
  description: string;
  rightSlot?: ReactNode;
  testId?: string;
}

/**
 * Header standar halaman inti MuseOS (keputusan Owner 24 Des 2026):
 * ikon sebelum judul besar, deskripsi di bawahnya, dan blok kanan
 * (chip ringkasan / aksi) dengan jarak horizontal minimal 40px (gap-x-10).
 */
export function PageHeader({
  icon,
  title,
  description,
  rightSlot,
  testId,
}: PageHeaderProps) {
  return (
    <header
      data-testid={testId ?? "page-header"}
      className="flex flex-col gap-y-4 sm:flex-row sm:items-start sm:justify-between sm:gap-x-10"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-slate-700 shadow-2xs dark:bg-[var(--bg-rail)] dark:text-slate-200"
          >
            {icon}
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50">
            {title}
          </h1>
        </div>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          {description}
        </p>
      </div>
      {rightSlot ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {rightSlot}
        </div>
      ) : null}
    </header>
  );
}

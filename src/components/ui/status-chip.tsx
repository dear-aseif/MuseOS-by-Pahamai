import type { ReactNode } from "react";

/**
 * Chip status resmi design system (16 Des 2026).
 * Satu pemetaan warna untuk semua status, gaya Supabase: teks berwarna
 * redup, latar tint sangat tipis, border tipis. Bukan balok jenuh.
 * Lewat Tenggat merah bata (danger), Antrian abu netral, Berjalan biru
 * info (action), Review amber (warning), Selesai hijau (success).
 * Aktif hijau, Urgen merah bata, Nonaktif abu.
 */
export type StatusTone = "danger" | "neutral" | "info" | "warning" | "success";

const TONE_CLASSES: Record<StatusTone, string> = {
  danger:
    "border-[var(--danger-border)] bg-[var(--danger-surface)] text-[var(--danger)]",
  neutral:
    "border-[var(--border-subtle)] bg-[var(--bg-raised)] text-[var(--text-secondary)]",
  info: "border-[var(--action-border)] bg-[var(--action-surface)] text-[var(--action)]",
  warning:
    "border-[var(--warning-border)] bg-[var(--warning-surface)] text-[var(--warning)]",
  success:
    "border-[var(--success-border)] bg-[var(--success-surface)] text-[var(--success)]",
};

export function statusToneClasses(tone: StatusTone): string {
  return TONE_CLASSES[tone];
}

export function StatusChip({
  tone,
  children,
  className = "",
  testId,
}: {
  tone: StatusTone;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export const TASK_STATUS_META: Record<
  string,
  { label: string; tone: StatusTone }
> = {
  overdue: { label: "Lewat Tenggat", tone: "danger" },
  backlog: { label: "Antrian", tone: "neutral" },
  todo: { label: "Antrian", tone: "neutral" },
  in_progress: { label: "Berjalan", tone: "info" },
  running: { label: "Berjalan", tone: "info" },
  in_review: { label: "Review", tone: "warning" },
  review: { label: "Review", tone: "warning" },
  done: { label: "Selesai", tone: "success" },
};

export function TaskStatusChip({
  status,
  overdue = false,
  className = "",
  testId,
}: {
  status: string;
  overdue?: boolean;
  className?: string;
  testId?: string;
}) {
  const meta = overdue
    ? TASK_STATUS_META.overdue
    : (TASK_STATUS_META[status] ?? { label: status, tone: "neutral" as StatusTone });
  return (
    <StatusChip tone={meta.tone} className={className} testId={testId}>
      {meta.label}
    </StatusChip>
  );
}

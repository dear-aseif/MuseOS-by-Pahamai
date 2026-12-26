import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * Sistem tombol MuseOS.
 * Varian: primary, secondary, ghost, outline, destructive, secondary-destructive.
 * Ukuran: xs 20px, sm 26px, base 36px, lg 40px.
 * Primary hijau flat dan destructive oranye flat ala Supabase
 * (keputusan Owner 16 Des 2026), tanpa gradasi. Warna dari token
 * --btn-primary / --btn-destructive di globals.css dan design-tokens.ts,
 * jadi mengubah token mengubah semua tombol yang memakai komponen ini.
 */
export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "outline"
  | "destructive"
  | "secondary-destructive";
export type ButtonSize = "xs" | "sm" | "base" | "lg";
export type ButtonShape = "base" | "square" | "circle";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--btn-primary)] text-white shadow-none ring-1 ring-black/10 hover:bg-[var(--btn-primary-hover)] active:bg-[var(--btn-primary-active)] dark:ring-white/10 disabled:opacity-50",
  secondary:
    "bg-[var(--bg-card)] text-slate-800 ring-1 ring-slate-300 hover:bg-[var(--bg-page)] dark:bg-[var(--bg-rail)] dark:text-[var(--text-primary)] dark:ring-slate-700 dark:hover:bg-slate-800 disabled:opacity-60",
  ghost:
    "text-slate-700 shadow-none hover:bg-[var(--bg-raised)] dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-60",
  outline:
    "bg-transparent text-slate-700 ring-1 ring-slate-300 hover:bg-[var(--bg-page)] dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800 disabled:opacity-60",
  destructive:
    "bg-[var(--btn-destructive)] text-white shadow-none ring-1 ring-black/10 hover:bg-[var(--btn-destructive-hover)] active:bg-[var(--btn-destructive-active)] dark:ring-white/10 disabled:opacity-50",
  "secondary-destructive":
    "bg-[var(--bg-card)] text-rose-700 ring-1 ring-slate-300 hover:bg-rose-50 dark:bg-[var(--bg-rail)] dark:text-rose-300 dark:ring-slate-700 dark:hover:bg-rose-950/40 disabled:opacity-60",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "h-5 px-2 text-[12px] rounded",
  sm: "h-[26px] px-2.5 text-[13px] rounded-md",
  base: "h-9 px-3.5 text-[14px] rounded-lg",
  lg: "h-10 px-4 text-[14px] rounded-lg",
};

const SHAPE_CLASSES: Record<ButtonShape, string> = {
  base: "",
  square: "aspect-square px-0",
  circle: "aspect-square rounded-full px-0",
};

export function buttonClasses(
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "base",
  shape: ButtonShape = "base",
  extra = ""
): string {
  return [
    "inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--btn-primary)] focus-visible:ring-offset-1",
    "disabled:pointer-events-none",
    SIZE_CLASSES[size],
    VARIANT_CLASSES[variant],
    SHAPE_CLASSES[shape],
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = "secondary",
  size = "base",
  shape = "base",
  loading = false,
  icon,
  className = "",
  disabled,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={buttonClasses(variant, size, shape, className)}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        icon
      )}
      {children}
    </button>
  );
}

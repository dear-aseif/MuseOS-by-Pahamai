import type { SVGProps } from "react";

export type MuseOSLogoVariant =
  | "auto"
  | "adaptive"
  | "dark-on-light"
  | "light-on-dark"
  | "cream-on-dark"
  | "white-on-green"
  | "brand-green";

export const MUSEOS_HEAD_PATH =
  "M 26 42 C 26 24, 39 18, 56 30 L 86 52 C 95 58, 105 58, 114 52 L 144 30 C 161 18, 174 24, 174 42 L 174 146 C 174 166, 160 176, 138 176 L 62 176 C 40 176, 26 166, 26 146 Z";

export const MUSEOS_LEFT_EYE_PATH = "M 59 131 A 15 15 0 0 1 89 131";
export const MUSEOS_RIGHT_EYE_PATH = "M 111 131 A 15 15 0 0 1 141 131";

export function getMuseOSLogoColors(
  variant: Exclude<MuseOSLogoVariant, "auto" | "adaptive">
): { head: string; visor: string; eyes: string } {
  switch (variant) {
    case "light-on-dark":
    case "cream-on-dark":
      return { head: "#F7F5F0", visor: "#171717", eyes: "#F7F5F0" };
    case "white-on-green":
      return { head: "#FFFFFF", visor: "#14532D", eyes: "#FFFFFF" };
    case "brand-green":
      return { head: "#16A34A", visor: "#14532D", eyes: "#FFFFFF" };
    case "dark-on-light":
    default:
      return { head: "#171717", visor: "#F7F5F0", eyes: "#171717" };
  }
}

export interface MuseOSLogoProps
  extends Omit<SVGProps<SVGSVGElement>, "viewBox" | "children"> {
  variant?: MuseOSLogoVariant;
  /** Set true when the mark sits next to visible "MuseOS" text to avoid redundant screen-reader output. */
  decorative?: boolean;
  label?: string;
}

/**
 * Mark resmi MuseOS (kepala kucing/visor tersenyum) — satu sumber kebenaran
 * mengikuti geometri persis public/brand-guidelines.html.
 */
export function MuseOSLogo({
  variant = "adaptive",
  decorative = false,
  label = "MuseOS",
  className = "h-7 w-7 shrink-0",
  ...rest
}: MuseOSLogoProps) {
  const isAdaptive = variant === "adaptive" || variant === "auto";
  const colors = isAdaptive ? null : getMuseOSLogoColors(variant);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 200 200"
      className={`block ${className}`}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      {...rest}
    >
      <path
        d={MUSEOS_HEAD_PATH}
        fill={colors?.head}
        className={isAdaptive ? "fill-[#171717] dark:fill-[#F7F5F0]" : undefined}
      />
      <rect
        x="42"
        y="95"
        width="116"
        height="60"
        rx="30"
        fill={colors?.visor}
        className={isAdaptive ? "fill-[#F7F5F0] dark:fill-[#171717]" : undefined}
      />
      <path
        d={MUSEOS_LEFT_EYE_PATH}
        fill="none"
        stroke={colors?.eyes}
        strokeWidth={10}
        strokeLinecap="butt"
        className={
          isAdaptive ? "stroke-[#171717] dark:stroke-[#F7F5F0]" : undefined
        }
      />
      <path
        d={MUSEOS_RIGHT_EYE_PATH}
        fill="none"
        stroke={colors?.eyes}
        strokeWidth={10}
        strokeLinecap="butt"
        className={
          isAdaptive ? "stroke-[#171717] dark:stroke-[#F7F5F0]" : undefined
        }
      />
    </svg>
  );
}

export const MuseOSMark = MuseOSLogo;

export interface MuseOSLockupProps {
  variant?: MuseOSLogoVariant;
  className?: string;
  markClassName?: string;
  textClassName?: string;
  wordmark?: string;
  subLabel?: string;
  dividerClassName?: string;
  subLabelClassName?: string;
}

/**
 * Lockup horizontal resmi MuseOS (mark + wordmark, opsional subLabel seperti "by Pahamai").
 */
export function MuseOSLockup({
  variant = "adaptive",
  className = "inline-flex items-center gap-2.5",
  markClassName = "h-7 w-7 shrink-0",
  textClassName = "text-lg font-extrabold tracking-tight",
  wordmark = "MuseOS",
  subLabel,
  dividerClassName = "h-4 w-[1.5px] shrink-0 bg-[#16A34A]",
  subLabelClassName = "font-mono text-xs font-medium text-[#16A34A]",
}: MuseOSLockupProps) {
  const isAdaptive = variant === "adaptive" || variant === "auto";
  const textColorClass = isAdaptive
    ? "text-[#171717] dark:text-[#F7F5F0]"
    : variant === "light-on-dark" ||
        variant === "cream-on-dark" ||
        variant === "white-on-green"
      ? "text-[#F7F5F0]"
      : "text-[#171717]";

  return (
    <span className={className}>
      <MuseOSLogo variant={variant} className={markClassName} decorative />
      <span className={`${textColorClass} ${textClassName}`}>{wordmark}</span>
      {subLabel ? (
        <>
          <span aria-hidden="true" className={dividerClassName} />
          <span className={subLabelClassName}>{subLabel}</span>
        </>
      ) : null}
    </span>
  );
}

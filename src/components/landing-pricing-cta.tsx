"use client";

import { LANDING_SELECT_INTEREST_EVENT } from "@/lib/landing/content";
import type { LandingSignupInterest } from "@/lib/landing/signups";
import { LANDING_UI } from "@/lib/landing/ui";

/**
 * Varian CTA kartu harga yang membuka Signup_Popup (Requirement 5.3, 6.6, 29.3, 29.5, 29.6):
 * - `primary`: `btnPrimary` hijau, hanya "Beli Starter Pack" di Starter_Pack_Card.
 * - `outline`: `btnOutline` garis tepi gelap, "Dapatkan akses Pro gratis 3 bulan" di
 *   Pro_Card dan "Saya mau jasa pasang" di kartu Jasa Pasang.
 * CTA Download Mandiri adalah tautan putih ke Repo_Link di `landing-pricing.tsx`,
 * bukan komponen ini.
 */
export type LandingPricingCtaVariant = "primary" | "outline";

const VARIANT_CLASS: Record<LandingPricingCtaVariant, string> = {
  primary: LANDING_UI.btnPrimary,
  outline: LANDING_UI.btnOutline,
};

interface LandingPricingCtaProps {
  interest: LandingSignupInterest;
  label: string;
  variant: LandingPricingCtaVariant;
}

/**
 * Hanya mengirim LANDING_SELECT_INTEREST_EVENT. Komponen ini tidak menggulir
 * dan tidak mengubah hash: Signup_Popup yang membuka dirinya saat menerima
 * event ini (Requirement 8.4).
 */
export function LandingPricingCta({
  interest,
  label,
  variant,
}: LandingPricingCtaProps) {
  const handleClick = () => {
    window.dispatchEvent(
      new CustomEvent(LANDING_SELECT_INTEREST_EVENT, {
        detail: { interest },
      })
    );
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      data-testid={`landing-pricing-cta-${interest}`}
      // Kedua token sudah memuat min-h-11 (44 piksel, Requirement 17.5).
      className={`${VARIANT_CLASS[variant]} mt-6 w-full cursor-pointer`}
    >
      {label}
    </button>
  );
}

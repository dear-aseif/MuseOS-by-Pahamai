import { LandingHeadline, LandingMicroLabel } from "@/components/landing-headline";
import { LandingPricingCta, type LandingPricingCtaVariant } from "@/components/landing-pricing-cta";
import { isDirectBuyEnabled, LANDING_CONTENT, type LandingPricingPlan } from "@/lib/landing/content";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";
/**
 * Pricing_Section berjenjang (Requirement 6, 7), section 07 di Dark_Section #0B0F0C.
 * Section ini tanpa Raised_Panel (Requirement 19.5): Starter_Pack_Card memakai kartu
 * #111611 bertepi #16A34A/70, bukan `raisedPanel`, dan tidak punya `data-panel`.
 *
 * Hierarki (Requirement 6.5) terbaca dari tiga hal sekaligus:
 * - Ukuran: di lg Starter 7 kolom, Pro 5 kolom, lalu Mandiri dan Jasa Pasang masing-
 *   masing 6 kolom di baris kedua. Di md Starter dan Pro selebar grid, kedua
 *   Calm_Plan_Card berdampingan. Di bawah md satu kolom.
 * - Border: hijau 70 persen 1 piksel di kartu berisi #111611, hijau 60 persen 2 piksel
 *   di Pro_Card tanpa isi, lalu hairline white/[0.08] di Calm_Plan_Card.
 *
 * Warna CTA mengikuti niatnya, bukan hierarki kartu (Requirement 5.3, 5.7, 6.6, 29):
 * - Hijau `btnPrimary` hanya "Beli Starter Pack" (Mode B, membuka popup jalur Starter).
 * - Putih `btnLight` untuk tautan "Download gratis" Mandiri ke Repo_Link (`ctaHref`),
 *   tab baru dengan `rel="noopener noreferrer"`, tidak membuka popup.
 * - Garis tepi `btnOutline` untuk "Dapatkan akses Pro gratis 3 bulan" (jalur tester Pro)
 *   dan "Saya mau jasa pasang" (jalur Jasa Pasang). Keduanya `<button>` pembuka popup.
 *
 * `#harga` memakai `scroll-mt-6` supaya tautan nav tidak menempelkan heading ke tepi atas.
 * Urutan DOM mengikuti `ORDER` (Requirement 6.7), jadi urutan di HP sama dengan urutan
 * baca desktop. Harga, `priceNote`, `highlights`, catatan legal, dan `directBuy` dibaca
 * apa adanya dari `LANDING_CONTENT.pricing.plans` (Requirement 6.8, 7.3). Catatan legal
 * Starter Pack tampil utuh di dalam `<details>` berlabel `signupPopup.packageTermsLabel`.
 *
 * Mode B (Requirement 7): selama `isDirectBuyEnabled(plan)` false, kartu merender
 * `LandingPricingCta` plus `stagedNote` dan tidak ada tautan "Beli Langsung" sama
 * sekali. Tautan `landing-pricing-direct-buy-{id}` hanya muncul di Mode A.
 *
 * `data-testid` lama dipertahankan: `landing-pricing`, `landing-pricing-card-{id}`,
 * `landing-pricing-direct-buy-{id}`, dan `landing-pricing-cta-{interest}` (di CTA),
 * ditambah `landing-pricing-download-mandiri` untuk tautan Download Mandiri.
 */
const ORDER = ["starter-pack", "versi-pro", "mandiri", "dibantu-pasang"] as const;
type PlanId = (typeof ORDER)[number];
type Tier = "primary" | "secondary" | "calm";
const TIER_BY_ID: Record<PlanId, Tier> = {
  "starter-pack": "primary",
  "versi-pro": "secondary",
  mandiri: "calm",
  "dibantu-pasang": "calm",
};
const CTA_VARIANT: Record<Tier, LandingPricingCtaVariant> = {
  primary: "primary",
  secondary: "outline",
  calm: "outline",
};
const SECTION_FRAME = `${LANDING_UI.container} ${LANDING_UI.frameDark} ${LANDING_UI.sectionY}`;
const HEADING_ID = "landing-pricing-heading";
/**
 * Kelas tiap tier ditulis literal supaya pemindai Tailwind 4 menemukannya.
 * Pro_Card memakai radius `featureCardDark` dengan border 2 piksel hijau sebagai
 * pengganti border 1 piksel white/[0.08] milik token itu; dua kelas border yang
 * bertabrakan di satu elemen tidak dipakai karena urutan CSS-nya tidak dijamin.
 */
const TIER_CLASS: Record<
  Tier,
  { card: string; grid: string; name: string; badge: string; price: string }
> = {
  primary: {
    card: `${LANDING_UI.radiusFeature} border border-[#16A34A]/70 bg-[#111611] p-6 sm:p-8 lg:p-10`,
    grid: "md:col-span-2 lg:col-span-7",
    name: "text-xl font-semibold leading-snug text-white sm:text-2xl",
    badge: "rounded-full border border-[#16A34A]/60 px-2.5 py-0.5 text-[11px] font-medium text-[#16A34A]",
    price: "text-5xl font-semibold leading-none tracking-[-0.04em] text-white",
  },
  secondary: {
    card: "rounded-[20px] lg:rounded-[28px] border-2 border-[#16A34A]/60 p-6 sm:p-8",
    grid: "md:col-span-2 lg:col-span-5",
    name: LANDING_UI.h3,
    badge: `${LANDING_UI.chip} text-[#E8ECE9]`,
    price: "text-4xl font-semibold leading-none tracking-[-0.035em] text-white",
  },
  calm: {
    card: `${LANDING_UI.cardOutline} p-6`,
    grid: "lg:col-span-6",
    name: LANDING_UI.h3,
    badge: `rounded-full border px-2.5 py-0.5 text-[11px] font-medium text-[#B5BCB7] ${LANDING_UI.lineDark}`,
    price: "text-2xl font-semibold leading-none tracking-[-0.02em] text-white",
  },
};
function planById(id: PlanId): LandingPricingPlan {
  const plan = LANDING_CONTENT.pricing.plans.find((item) => item.id === id);
  if (!plan) throw new Error(`Paket "${id}" tidak ada di LANDING_CONTENT.pricing.plans.`);
  return plan;
}
/** Centang penanda isi paket (hijau sebagai penanda, Requirement 5.7). */
function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]"
    >
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function PlanHighlights({ plan, tier }: { plan: LandingPricingPlan; tier: Tier }) {
  const listClass =
    tier === "primary"
      ? "grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2"
      : "space-y-2.5";
  return (
    <ul className={`mt-6 ${listClass}`}>
      {plan.highlights.map((highlight) => (
        <li key={highlight} className={`flex min-w-0 items-start gap-2.5 break-words ${LANDING_UI.body}`}>
          {tier === "calm" ? (
            <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-white/30" />
          ) : (
            <CheckIcon />
          )}
          <span className="min-w-0">{highlight}</span>
        </li>
      ))}
    </ul>
  );
}
/**
 * CTA kartu. Mode A (alamat checkout terisi dan uji withdraw lulus) menampilkan tautan
 * "Beli Langsung". Paket dengan `ctaHref` (Mandiri) menampilkan tautan Download putih
 * ke Repo_Link. Selain itu `LandingPricingCta` pembuka popup, plus `stagedNote` bila
 * paket punya `directBuy` (Mode B, Requirement 7.1, 7.2, 29.4).
 */
function PlanCta({ plan, tier }: { plan: LandingPricingPlan; tier: Tier }) {
  const variant = CTA_VARIANT[tier];
  if (isDirectBuyEnabled(plan) && plan.directBuy) {
    const linkClass = variant === "primary" ? LANDING_UI.btnPrimary : LANDING_UI.btnOutline;
    return (
      <a
        href={plan.directBuy.checkoutUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-testid={`landing-pricing-direct-buy-${plan.id}`}
        className={`${linkClass} mt-6 w-full`}
      >
        {plan.directBuy.directBuyLabel}
      </a>
    );
  }
  if (plan.ctaHref) {
    return (
      <a
        href={plan.ctaHref}
        target="_blank"
        rel="noopener noreferrer"
        data-testid={`landing-pricing-download-${plan.id}`}
        className={`${LANDING_UI.btnLight} mt-6 w-full`}
      >
        {plan.ctaLabel}
      </a>
    );
  }
  return (
    <>
      <LandingPricingCta interest={plan.interest} label={plan.ctaLabel} variant={variant} />
      {plan.directBuy ? (
        <p className={`mt-3 text-center ${LANDING_UI.small}`}>{plan.directBuy.stagedNote}</p>
      ) : null}
    </>
  );
}
function PlanCard({ id }: { id: PlanId }) {
  const plan = planById(id);
  const tier = TIER_BY_ID[id];
  const tierClass = TIER_CLASS[tier];
  const { packageTermsLabel } = LANDING_CONTENT.signupPopup;
  return (
    <li className={`flex min-w-0 ${tierClass.grid}`}>
      <article
        data-testid={`landing-pricing-card-${plan.id}`}
        data-pricing-tier={tier}
        className={`flex w-full min-w-0 flex-col ${tierClass.card}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h3 className={tierClass.name}>{plan.name}</h3>
          <span className={tierClass.badge}>{plan.badge}</span>
        </div>
        <div className={tier === "primary" ? "mt-6" : "mt-5"}>
          <p className={tierClass.price}>{plan.price}</p>
          <p className={`mt-2 ${LANDING_UI.small}`}>{plan.priceNote}</p>
        </div>
        <p className={`mt-5 max-w-xl ${LANDING_UI.body}`}>{plan.summary}</p>
        <PlanHighlights plan={plan} tier={tier} />
        {plan.note && tier !== "primary" ? (
          <p
            className={
              tier === "secondary"
                ? `mt-6 rounded-xl border p-4 text-xs leading-relaxed text-[#B5BCB7] ${LANDING_UI.lineDark}`
                : `mt-5 ${LANDING_UI.small}`
            }
          >
            {plan.note}
          </p>
        ) : null}
        <div className="mt-auto pt-2">
          <PlanCta plan={plan} tier={tier} />
        </div>
        {plan.note && tier === "primary" ? (
          <details className={`group mt-6 border-t pt-2 ${LANDING_UI.lineDark}`}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl text-sm font-medium text-[#E8ECE9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 [&::-webkit-details-marker]:hidden">
              {packageTermsLabel}
              <span
                aria-hidden="true"
                className="text-lg leading-none text-[#8E9690] transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className={`pb-2 pt-2 ${LANDING_UI.small}`}>{plan.note}</p>
          </details>
        ) : null}
      </article>
    </li>
  );
}
export function LandingPricing() {
  const { pricing } = LANDING_CONTENT;
  const copy = LANDING_REDESIGN_COPY;
  return (
    <section
      id="harga"
      data-testid="landing-pricing"
      data-tone="dark"
      aria-labelledby={HEADING_ID}
      className={`scroll-mt-6 ${LANDING_UI.sectionDark}`}
    >
      <div className={SECTION_FRAME}>
        <LandingMicroLabel number="07" label={copy.sectionLabels.items.pricing} tone="dark" />
        <LandingHeadline
          id={HEADING_ID}
          copy={copy.headlines.items.pricing}
          tone="dark"
          className="mt-6 max-w-4xl"
        />
        <p className={`mt-6 max-w-2xl ${LANDING_UI.body}`}>{pricing.description}</p>
        <ul className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:mt-14 lg:grid-cols-12 lg:gap-5">
          {ORDER.map((id) => (
            <PlanCard key={id} id={id} />
          ))}
        </ul>
      </div>
    </section>
  );
}

"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { LandingHeadline, LandingMicroLabel } from "@/components/landing-headline";
import { LandingSignupForm } from "@/components/landing-signup-form";
import {
  LANDING_CONTENT,
  LANDING_SELECT_INTEREST_EVENT,
  type LandingPricingPlan,
} from "@/lib/landing/content";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { SIGNUP_HASH, isSignupHash, urlWithoutHash } from "@/lib/landing/signup-popup";
import { isValidLandingInterest, type LandingSignupInterest } from "@/lib/landing/signups";
import { LANDING_UI } from "@/lib/landing/ui";

/**
 * Signup_Popup landing MuseOS (Requirement 8 sampai 11, 29.9), khusus tiga jalur:
 * Starter Pack, tester Versi Pro, dan Jasa Pasang. CTA Download ke Repo_Link tidak
 * membuka popup ini.
 *
 * Tata letak (task 12.2): `<dialog>` native dengan nama aksesibel dari judul
 * Offer_Column. Header sticky berisi Micro_Label, tombol Reset (teks), dan tombol X
 * (garis tepi, `aria-label` "Tutup"). Keduanya bukan hijau (Requirement 5.3); hijau
 * di popup hanya tombol kirim di `LandingSignupForm` dan centang keuntungan.
 *
 * - Di bawah `sm` dialog selebar dan setinggi viewport (`w-screen h-dvh`). Satu
 *   kolom bergulir: header sticky, Offer_Column, lalu Form_Column (Requirement 11).
 * - Mulai `sm` panel #0F1410 berradius 28 piksel dengan border white/[0.12].
 * - Mulai `md` dua kolom: Offer_Column #0B0F0C kiri dan Form_Column kanan, tiap kolom
 *   bergulir sendiri di bawah header (Requirement 9.1).
 * - Setiap wadah gulir memakai `overscroll-contain`, jadi gulir di dalam popup tidak
 *   merambat ke halaman di belakangnya.
 *
 * Isi Offer_Column disusun dari teks `LANDING_CONTENT` yang sudah ada, tanpa kalimat
 * penawaran baru (Requirement 9.3): judul dari `LANDING_REDESIGN_COPY.popup.title`
 * (dibelah dari `signupForm.heading`), `signupForm.description`, keuntungan dari kartu
 * Starter Pack, Versi Pro, dan Jasa Pasang di `pricing.plans` serta
 * `signupForm.reasonLines`, dan kontak bantuan `contactEmail`.
 *
 * Kelas `dark` di `<dialog>` menjaga varian `dark:` field form tetap aktif walau
 * popup dirender di luar akar LandingPage (landing hanya dark mode).
 *
 * Form dimount saat popup pertama kali dibuka dan tetap terpasang sesudahnya. Reset
 * menaikkan `formKey`, jadi isian, galat, pesan sukses, dan widget Turnstile ikut
 * remount (Requirement 10.8).
 *
 * Kontroler buka dan tutup (task 12.3) ada di `useSignupPopupController`:
 * - Buka: hash `#daftar` saat mount (minat `starter_pack`), `hashchange` atau
 *   `popstate` ke `#daftar`, dan `LANDING_SELECT_INTEREST_EVENT` dari kartu harga
 *   (minat dibawa ke form, lalu `pushState` ke `#daftar`).
 * - Pembuka jalur dari server component (CTA sekunder Hero dan CTA Pro Closing_CTA)
 *   berupa `<a href="#daftar" data-signup-interest>`. Satu listener `click` fase
 *   capture di `document` menangkapnya: bila minatnya valid, klik dicegah lalu diubah
 *   menjadi `LANDING_SELECT_INTEREST_EVENT`, jadi jalurnya sama dengan kartu harga.
 *   Klik dengan tombol pengubah (Cmd, Ctrl, Shift, Alt) dibiarkan sebagai tautan biasa.
 *   Minat tidak valid diabaikan, dan tautan berjalan sebagai `#daftar` biasa.
 * - Tutup: tombol X, `cancel` (Escape), klik backdrop, dan tombol kembali. Hash
 *   dihapus lewat `replaceState` tanpa menggulir; tombol kembali tidak menyentuh URL.
 */

const TITLE_ID = "landing-signup-popup-title";
const DEFAULT_INTEREST: LandingSignupInterest = "starter_pack";

const { signupForm, signupPopup, pricing, contactEmail } = LANDING_CONTENT;

function findPlan(id: string): LandingPricingPlan {
  const plan = pricing.plans.find((item) => item.id === id);
  if (!plan) throw new Error(`Paket "${id}" tidak ada di LANDING_CONTENT.pricing.plans.`);
  return plan;
}

/** Memecah teks sumber per kalimat tanpa mengubah isinya. */
function splitSentences(text: string): string[] {
  return text
    .split(/(?<=\.)\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

interface OfferBenefit {
  id: string;
  title?: string;
  meta?: string;
  detail: string;
}

const STARTER_PACK = findPlan("starter-pack");
const VERSI_PRO = findPlan("versi-pro");
const JASA_PASANG = findPlan("dibantu-pasang");

const OFFER_BENEFITS: readonly OfferBenefit[] = [
  {
    id: STARTER_PACK.id,
    title: STARTER_PACK.name,
    meta: `${STARTER_PACK.price}, ${STARTER_PACK.priceNote}`,
    detail: splitSentences(STARTER_PACK.summary)[0] ?? STARTER_PACK.summary,
  },
  {
    id: VERSI_PRO.id,
    title: VERSI_PRO.name,
    meta: VERSI_PRO.badge,
    detail: VERSI_PRO.note ?? VERSI_PRO.summary,
  },
  {
    id: JASA_PASANG.id,
    title: JASA_PASANG.name,
    meta: `${JASA_PASANG.price}, ${JASA_PASANG.priceNote}`,
    detail: JASA_PASANG.summary,
  },
  ...signupForm.reasonLines.flatMap((line, lineIndex) =>
    splitSentences(line).map((sentence, index) => ({
      id: `reason-${lineIndex}-${index}`,
      detail: sentence,
    }))
  ),
];

const HEADER_TEXT_BUTTON_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full px-4 text-sm font-semibold text-[#E8ECE9] hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60";

const HEADER_CLOSE_BUTTON_CLASS =
  "inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] text-white hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60";

const CONTACT_LINK_CLASS =
  "rounded-sm text-sm font-medium text-white underline underline-offset-4 hover:text-[#E8ECE9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80";

/** Elemen yang bisa difokus lewat Tab, termasuk iframe Turnstile (Requirement 10.7). */
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  "iframe",
  "[tabindex]",
].join(",");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    // `tabIndex < 0` menyaring judul, honeypot, dan elemen `[tabindex="-1"]` lain;
    // tanpa kotak tata letak berarti tersembunyi.
    (element) => element.tabIndex >= 0 && element.getClientRects().length > 0
  );
}

/**
 * Buka dialog sebagai modal. Bila `showModal` tidak ada (browser lama), pakai
 * atribut `open`. Mengembalikan `true` bila dialog tampil sebagai modal native.
 */
function showDialog(dialog: HTMLDialogElement): boolean {
  if (dialog.hasAttribute("open")) return typeof dialog.showModal === "function";
  if (typeof dialog.showModal === "function") {
    try {
      dialog.showModal();
      return true;
    } catch {
      // Jatuh ke atribut `open` di bawah.
    }
  }
  dialog.setAttribute("open", "");
  return false;
}

function hideDialog(dialog: HTMLDialogElement) {
  if (!dialog.hasAttribute("open")) return;
  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

/** Hapus `#daftar` dari URL tanpa entri riwayat baru dan tanpa menggulir (Requirement 10.4). */
function removeSignupHash() {
  if (!isSignupHash(window.location.hash)) return;
  try {
    window.history.replaceState(window.history.state, "", urlWithoutHash(window.location));
  } catch {
    // URL dibiarkan; popup tetap tertutup.
  }
}

/** Tambah entri riwayat `#daftar` supaya tombol kembali menutup popup (Requirement 10.6). */
function pushSignupHash() {
  if (isSignupHash(window.location.hash)) return;
  try {
    window.history.pushState(null, "", SIGNUP_HASH);
  } catch {
    // URL dibiarkan; popup tetap terbuka.
  }
}

/** Pembuka jalur dari server component: `<a href="#daftar" data-signup-interest="...">`. */
const INTEREST_LINK_SELECTOR = "a[data-signup-interest]";

/**
 * Ubah klik pembuka jalur menjadi `LANDING_SELECT_INTEREST_EVENT`. Klik dengan tombol
 * pengubah dan klik selain tombol utama dibiarkan (buka tab baru tetap bisa).
 */
function handleInterestLinkClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const requested = target.closest<HTMLAnchorElement>(INTEREST_LINK_SELECTOR)?.dataset
    .signupInterest;
  if (!isValidLandingInterest(requested)) return;
  event.preventDefault();
  window.dispatchEvent(
    new CustomEvent(LANDING_SELECT_INTEREST_EVENT, { detail: { interest: requested } })
  );
}

/** Penjaga fokus Tab dan Shift+Tab melingkar di dalam dialog (Requirement 10.7). */
function trapTabKey(event: KeyboardEvent, dialog: HTMLDialogElement) {
  const focusables = getFocusableElements(dialog);
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  const isOutside = !(active instanceof Node) || !dialog.contains(active) || active === dialog;
  if (event.shiftKey) {
    if (isOutside || active === first) {
      event.preventDefault();
      last.focus();
    }
  } else if (isOutside || active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * State Signup_Popup: `isOpen`, `hasMountedForm`, `formKey`, `interest`, dan
 * `openerRef`, ditambah `dialogRef` dan `titleRef` dari komponen.
 *
 * `isOpenRef` mengikuti niat buka atau tutup secara sinkron, jadi opener tidak
 * tertimpa saat pemicu kedua datang sebelum render (misalnya `popstate` lalu
 * `hashchange` untuk satu klik anchor, atau effect ganda React StrictMode di dev).
 * Listener dipasang di effect dengan cleanup, jadi effect ganda tidak menggandakan
 * listener. `pushState` hanya terjadi di handler event minat dan hanya bila hash
 * belum `#daftar`, jadi tidak pernah dobel.
 */
function useSignupPopupController(
  dialogRef: RefObject<HTMLDialogElement | null>,
  titleRef: RefObject<HTMLHeadingElement | null>
) {
  const [isOpen, setIsOpen] = useState(false);
  const [hasMountedForm, setHasMountedForm] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [interest, setInterest] = useState<LandingSignupInterest>(DEFAULT_INTEREST);
  const openerRef = useRef<HTMLElement | null>(null);
  const isOpenRef = useRef(false);
  const backdropPointerRef = useRef(false);

  const openPopup = useCallback((nextInterest?: LandingSignupInterest) => {
    if (!isOpenRef.current) {
      const active = document.activeElement;
      openerRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;
    }
    isOpenRef.current = true;
    if (nextInterest) setInterest(nextInterest);
    setHasMountedForm(true);
    setIsOpen(true);
  }, []);

  /** Tutup tanpa menyentuh URL: dipakai saat hash sudah bukan `#daftar` (kembali). */
  const hidePopup = useCallback(() => {
    isOpenRef.current = false;
    setIsOpen(false);
  }, []);

  /** Tutup dari dalam popup (X, Escape, backdrop): hapus hash lalu tutup. */
  const closePopup = useCallback(() => {
    removeSignupHash();
    hidePopup();
  }, [hidePopup]);

  const resetForm = useCallback(() => {
    setFormKey((key) => key + 1);
  }, []);

  // Pemicu buka dari URL dan kartu harga, plus tutup lewat tombol kembali.
  useEffect(() => {
    const syncWithHash = () => {
      if (isSignupHash(window.location.hash)) openPopup();
      else if (isOpenRef.current) hidePopup();
    };
    const handleSelectInterest = (event: Event) => {
      const requested = (event as CustomEvent<{ interest?: unknown }>).detail?.interest;
      openPopup(isValidLandingInterest(requested) ? requested : undefined);
      pushSignupHash();
    };

    // Landing_Page dimuat dengan `#daftar` (Requirement 8.2).
    syncWithHash();
    window.addEventListener("hashchange", syncWithHash);
    window.addEventListener("popstate", syncWithHash);
    window.addEventListener(LANDING_SELECT_INTEREST_EVENT, handleSelectInterest);
    // Fase capture: berjalan sebelum navigasi hash bawaan tautan (Requirement 8.4).
    document.addEventListener("click", handleInterestLinkClick, true);
    return () => {
      window.removeEventListener("hashchange", syncWithHash);
      window.removeEventListener("popstate", syncWithHash);
      window.removeEventListener(LANDING_SELECT_INTEREST_EVENT, handleSelectInterest);
      document.removeEventListener("click", handleInterestLinkClick, true);
    };
  }, [openPopup, hidePopup]);

  // Menyelaraskan dialog native dengan `isOpen`: `showModal()` membawa dialog ke top
  // layer dan membuat konten di belakangnya inert; gulir halaman dikunci selama
  // terbuka, fokus pindah ke judul (bukan field, jadi keyboard layar HP tidak muncul),
  // lalu kembali ke pemicu saat tertutup.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    const isModal = showDialog(dialog);
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    titleRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        trapTabKey(event, dialog);
      } else if (event.key === "Escape" && !isModal) {
        // Fallback atribut `open` tidak punya event `cancel`.
        event.preventDefault();
        closePopup();
      }
    };
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      hideDialog(dialog);
      root.style.overflow = previousOverflow;
      const opener = openerRef.current;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen, dialogRef, titleRef, closePopup]);

  /** Escape: cegah tutup bawaan supaya semua jalur tutup lewat `closePopup`. */
  const handleCancel = useCallback(
    (event: SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault();
      closePopup();
    },
    [closePopup]
  );

  /**
   * Dialog tertutup oleh browser tanpa lewat `cancel` (misalnya close watcher Android
   * atau Escape kedua tanpa aktivasi pengguna). Event `close` berjalan asinkron, jadi
   * abaikan bila dialog sudah terbuka lagi (effect ganda StrictMode atau buka ulang).
   */
  const handleNativeClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.hasAttribute("open") || !isOpenRef.current) return;
    closePopup();
  }, [dialogRef, closePopup]);

  /**
   * Klik backdrop: target `click` adalah `<dialog>` itu sendiri dan titiknya di luar
   * kotak dialog. `pointerdown` juga harus mulai di backdrop, supaya seret teks dari
   * field ke luar panel tidak menutup popup.
   */
  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDialogElement>) => {
      backdropPointerRef.current = event.target === dialogRef.current;
    },
    [dialogRef]
  );

  const handleClick = useCallback(
    (event: ReactMouseEvent<HTMLDialogElement>) => {
      const dialog = dialogRef.current;
      const startedOnBackdrop = backdropPointerRef.current;
      backdropPointerRef.current = false;
      if (!dialog || event.target !== dialog || !startedOnBackdrop) return;
      const rect = dialog.getBoundingClientRect();
      const isInside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!isInside) closePopup();
    },
    [dialogRef, closePopup]
  );

  return {
    isOpen,
    hasMountedForm,
    formKey,
    interest,
    openPopup,
    closePopup,
    resetForm,
    handleCancel,
    handleNativeClose,
    handlePointerDown,
    handleClick,
  };
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="mt-0.5 size-5 shrink-0 text-[#16A34A]"
    >
      <path
        d="M4.5 10.5l3.5 3.5 7.5-8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-5">
      <path
        d="M5 5l10 10M15 5L5 15"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LandingSignupPopup({
  turnstileSiteKey,
}: {
  turnstileSiteKey?: string | null;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const popup = useSignupPopupController(dialogRef, titleRef);

  return (
    <dialog
      ref={dialogRef}
      data-testid="landing-signup-popup"
      aria-labelledby={TITLE_ID}
      aria-modal="true"
      onCancel={popup.handleCancel}
      onClose={popup.handleNativeClose}
      onPointerDown={popup.handlePointerDown}
      onClick={popup.handleClick}
      className="dark m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-white backdrop:bg-black/65 backdrop:backdrop-blur-md sm:m-auto sm:h-auto sm:max-h-[min(92dvh,880px)] sm:w-[min(1080px,calc(100vw-48px))]"
    >
      <div className="flex h-full flex-col overflow-y-auto overscroll-contain bg-[#0F1410] sm:max-h-[min(92dvh,880px)] sm:rounded-[28px] sm:border sm:border-white/[0.12] md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:grid-rows-[auto_minmax(0,1fr)] md:overflow-hidden">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/[0.12] bg-[#0F1410]/95 py-2 pr-3 pl-6 backdrop-blur-md md:col-span-2 md:pl-8">
          <LandingMicroLabel label={signupForm.eyebrow} tone="accent" />
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="landing-signup-popup-reset"
              onClick={popup.resetForm}
              className={HEADER_TEXT_BUTTON_CLASS}
            >
              {signupPopup.resetLabel}
            </button>
            <button
              type="button"
              data-testid="landing-signup-popup-close"
              aria-label={signupPopup.closeLabel}
              onClick={popup.closePopup}
              className={HEADER_CLOSE_BUTTON_CLASS}
            >
              <CloseIcon />
            </button>
          </div>
        </header>

        <aside
          data-testid="landing-signup-offer"
          className="flex flex-col bg-[#0B0F0C] px-6 py-8 md:overflow-y-auto md:overscroll-contain md:px-8 md:py-10"
        >
          <LandingHeadline
            ref={titleRef}
            id={TITLE_ID}
            copy={LANDING_REDESIGN_COPY.popup.title}
            tone="dark"
            size="popup"
            tabIndex={-1}
            className="outline-none"
          />
          <p className={`mt-4 ${LANDING_UI.body}`}>{signupForm.description}</p>

          <ul data-testid="landing-signup-benefits" className={`mt-8 border-b ${LANDING_UI.lineDark}`}>
            {OFFER_BENEFITS.map((benefit) => (
              <li
                key={benefit.id}
                data-benefit={benefit.id}
                className={`flex gap-3 border-t py-4 ${LANDING_UI.lineDark}`}
              >
                <CheckIcon />
                <div className="min-w-0 flex-1">
                  {benefit.title ? (
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className={LANDING_UI.h3}>{benefit.title}</span>
                      {benefit.meta ? (
                        <span className="text-xs font-medium text-[#8E9690]">{benefit.meta}</span>
                      ) : null}
                    </p>
                  ) : null}
                  <p className={benefit.title ? `mt-1 ${LANDING_UI.small}` : LANDING_UI.body}>
                    {benefit.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-auto pt-8">
            <LandingMicroLabel label={signupPopup.contactLabel} tone="dark" />
            <a
              href={`mailto:${contactEmail}`}
              data-testid="landing-signup-contact"
              className={`mt-2 inline-block ${CONTACT_LINK_CLASS}`}
            >
              {contactEmail}
            </a>
          </div>
        </aside>

        <section
          data-testid="landing-signup-form-column"
          className="px-6 py-8 md:overflow-y-auto md:overscroll-contain md:px-8 md:py-10"
        >
          {popup.hasMountedForm ? (
            <LandingSignupForm
              key={popup.formKey}
              initialInterest={popup.interest}
              turnstileSiteKey={turnstileSiteKey}
            />
          ) : null}
        </section>
      </div>
    </dialog>
  );
}

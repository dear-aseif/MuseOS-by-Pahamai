"use client";

import { useEffect, useRef, useState } from "react";

interface LandingPreviewIframeProps {
  src?: string;
  title?: string;
}

const LANDING_PREVIEW_BANNER_MESSAGES = [
  "Menampilkan komponen live MuseOS dengan data dummy.",
  "Tanpa koneksi server produksi, bebas dijelajahi.",
  "Aksi simpan, ubah, dan hapus dinonaktifkan.",
] as const;

/**
 * Bingkai pratinjau interaktif berdiri sendiri untuk menanamkan /app-preview
 * ke halaman landing lewat iframe same-origin secara seamless.
 *
 * Fitur utama:
 * - Lazy load: iframe baru dipasang ketika section mendekati viewport.
 * - Mode embed + tema gelap paksa: iframe memuat /app-preview?embed=1&theme=dark
 *   tanpa banner di dalam iframe dan tanpa mengubah preferensi tema pengguna asli.
 * - Banner Pratinjau Contoh · Hanya Lihat dan penjelasannya diletakkan di luar
 *   iframe tepat di atas bingkai agar layar iframe maksimal menampilkan dashboard.
 * - Mitigasi scroll dobel: sebelum diklik sekali, iframe tidak menangkap
 *   guliran landing (pointer-events-none) dan menampilkan petunjuk kecil;
 *   sesudah diklik, interaksi dan guliran masuk ke dalam bingkai.
 * - Klik di luar bingkai atau tekan Escape mengembalikan kunci gulir.
 */
export function LandingPreviewIframe({
  src = "/app-preview?embed=1&theme=dark",
  title = "Pratinjau interaktif workspace MuseOS",
}: LandingPreviewIframeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isInteractive, setIsInteractive] = useState(false);

  // Lazy load: muat iframe hanya ketika bingkai mendekati viewport.
  useEffect(() => {
    if (shouldLoad) return;
    const node = containerRef.current;
    if (!node) return;

    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setShouldLoad(true), 0);
      return () => window.clearTimeout(timer);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "20px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldLoad]);

  // Saat aktif, klik di luar bingkai atau tombol Escape menonaktifkan interaksi
  // agar pengguna mudah melanjutkan menggulir halaman landing.
  useEffect(() => {
    if (!isInteractive) return;

    const handlePointerDown = (event: PointerEvent) => {
      const node = containerRef.current;
      if (!node) return;
      if (!node.contains(event.target as Node)) {
        setIsInteractive(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsInteractive(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isInteractive]);

  return (
    <div
      ref={containerRef}
      data-testid="landing-preview-iframe-wrapper"
      data-interactive={isInteractive ? "true" : "false"}
      data-loaded={isLoaded ? "true" : "false"}
      role="region"
      aria-label="Pratinjau interaktif dashboard MuseOS"
      className="w-full"
    >
      {/* Banner penanda pratinjau di luar iframe, menyatu dengan latar section landing */}
      <div
        role="status"
        data-testid="landing-preview-banner"
        className="mb-3 flex flex-col items-center justify-center gap-1.5 px-4 text-center text-xs sm:mb-3.5 sm:flex-row sm:items-center sm:justify-center sm:gap-3"
      >
        <span
          data-testid="landing-preview-banner-badge"
          className="inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-orange-500/45 bg-orange-500/15 px-2.5 py-0.5 text-[11px] font-bold tracking-tight text-[#ff6b35]"
        >
          <span
            className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center"
            aria-hidden="true"
          >
            <span
              data-testid="landing-preview-banner-dot-ping"
              className="app-preview-dot-ping pointer-events-none absolute inset-0 inline-flex rounded-full border-2 border-[#ff5722] bg-[#ff5722]/35"
            />
            <span
              data-testid="landing-preview-banner-dot-ring"
              className="app-preview-dot-ring pointer-events-none absolute inset-0 inline-flex rounded-full border border-[#ff6b35]/85"
            />
            <span
              data-testid="landing-preview-banner-dot"
              className="app-preview-dot-core relative inline-flex h-2.5 w-2.5 rounded-full bg-[#ff521b]"
            />
          </span>
          Pratinjau Contoh · Hanya Lihat
        </span>
        <div
          data-testid="landing-preview-banner-ticker"
          className="app-preview-ticker-viewport w-full min-w-0 shrink-0 text-center text-[11.5px] font-medium text-slate-300 sm:w-auto sm:shrink sm:text-left sm:text-xs"
        >
          <div
            data-testid="landing-preview-banner-ticker-track"
            className="app-preview-ticker-track"
          >
            {LANDING_PREVIEW_BANNER_MESSAGES.map((line) => (
              <span key={line} className="app-preview-ticker-item">
                {line}
              </span>
            ))}
            <span
              aria-hidden="true"
              data-ticker-clone="true"
              className="app-preview-ticker-item"
            >
              {LANDING_PREVIEW_BANNER_MESSAGES[0]}
            </span>
          </div>
        </div>
      </div>

      {/* Area bingkai iframe seamless: tanpa shadow melayang, tanpa border tegas,
          lebar dan tinggi dimaksimalkan dalam section */}
      <div
        data-testid="landing-preview-iframe-stage"
        className="relative h-[min(82svh,700px)] w-full overflow-hidden bg-[#121212] sm:h-[min(82svh,760px)] sm:rounded-xl lg:h-[min(84svh,820px)]"
      >
        {shouldLoad ? (
          <iframe
            data-testid="landing-preview-iframe"
            src={src}
            title={title}
            loading="lazy"
            referrerPolicy="same-origin"
            onLoad={() => setIsLoaded(true)}
            tabIndex={isInteractive ? 0 : -1}
            className={`block h-full w-full border-0 bg-[#121212] ${
              isInteractive ? "pointer-events-auto" : "pointer-events-none"
            }`}
          />
        ) : (
          <div
            data-testid="landing-preview-iframe-placeholder"
            className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#121212] px-6 text-center text-xs text-slate-400"
          >
            <span
              className="h-2.5 w-2.5 rounded-full bg-emerald-500/80"
              aria-hidden="true"
            />
            <p>Pratinjau interaktif akan dimuat saat kamu menggulir ke bagian ini.</p>
          </div>
        )}

        {shouldLoad && !isLoaded ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#121212]/90 text-xs font-medium text-slate-300"
          >
            Memuat pratinjau interaktif...
          </div>
        ) : null}

        {/* Lapisan pelindung gulir: sebelum diklik sekali, guliran tetap milik landing. */}
        {!isInteractive ? (
          <button
            type="button"
            data-testid="landing-preview-activate-overlay"
            aria-label="Aktifkan pratinjau interaktif untuk klik dan gulir di dalam bingkai"
            onClick={() => {
              setShouldLoad(true);
              setIsInteractive(true);
            }}
            className="group absolute inset-0 z-10 flex cursor-pointer items-end justify-center bg-transparent p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400/80 sm:p-5"
          >
            <span
              data-testid="landing-preview-scroll-hint"
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#1a1a1c]/92 px-4 py-2 text-xs font-semibold text-white backdrop-blur-sm transition-transform duration-150 group-hover:scale-[1.02] group-hover:border-white/30 sm:text-[13px]"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
              <span>Klik untuk mencoba pratinjau</span>
            </span>
          </button>
        ) : null}
      </div>

      {/* Bar status tipis menyatu di bawah bingkai agar pengguna tahu status interaksi
          dan bisa melepas kunci gulir dengan satu klik. */}
      <div className="mt-2.5 flex items-center justify-between gap-3 px-4 text-[11px] text-slate-400 sm:px-1 sm:text-xs">
        <span data-testid="landing-preview-status-text" className="truncate">
          {isInteractive
            ? "Pratinjau aktif. Gulir dan klik langsung di dalam bingkai."
            : "Gulir halaman berjalan normal. Klik bingkai untuk mencoba isi pratinjau."}
        </span>
        {isInteractive ? (
          <button
            type="button"
            data-testid="landing-preview-deactivate-btn"
            onClick={() => setIsInteractive(false)}
            className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            Kembali gulir halaman
          </button>
        ) : null}
      </div>
    </div>
  );
}

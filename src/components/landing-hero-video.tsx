"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { HERO_COPY } from "@/lib/landing/hero-mockup-data";

const VIDEO_EDGE_MASK_STYLE: CSSProperties = {
  maskImage:
    "linear-gradient(to bottom, transparent 0%, black 7%, black 100%), linear-gradient(to right, transparent 0%, black 2%, black 98%, transparent 100%)",
  WebkitMaskImage:
    "linear-gradient(to bottom, transparent 0%, black 7%, black 100%), linear-gradient(to right, transparent 0%, black 2%, black 98%, transparent 100%)",
  maskComposite: "intersect",
  WebkitMaskComposite: "source-in",
};

const MEDIA_FRAME_CLASS =
  "block aspect-video w-full max-w-full bg-transparent object-cover object-bottom mix-blend-lighten md:h-full md:w-auto";

const LAYERED_VIDEO_CLASS =
  "block h-full w-full bg-transparent object-cover object-bottom transition-opacity duration-[250ms] ease-out";

export function LandingHeroVideo() {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const introVideoRef = useRef<HTMLVideoElement | null>(null);
  const loopVideoRef = useRef<HTMLVideoElement | null>(null);

  const introEndedRef = useRef(false);
  // Loop TIDAK diputar tersembunyi: frame pertamanya ditahan (paused, t=0)
  // karena pose frame awal loop identik dengan pose frame akhir intro.
  // Memutar loop lebih awal membuat posenya melompat saat crossfade.
  const loopPrimedRef = useRef(false);
  const loopPrimeSeekRef = useRef(false);
  const loopReleasedRef = useRef(false);
  const loopFailedRef = useRef(false);
  const isInViewportRef = useRef(true);
  const isCoveredBySectionTwoRef = useRef(false);
  const isTabVisibleRef = useRef(true);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isLoopActive, setIsLoopActive] = useState(false);
  const [isLoopPrimed, setIsLoopPrimed] = useState(false);

  // Siapkan loop: preload penuh, decode frame pertama, lalu tahan paused di t=0.
  const primeLoop = useCallback(() => {
    const loopVideo = loopVideoRef.current;
    if (!loopVideo || loopFailedRef.current || loopVideo.error || loopReleasedRef.current) return;
    loopVideo.muted = true;
    if (!loopVideo.paused) loopVideo.pause();
    if (loopVideo.readyState < HTMLMediaElement.HAVE_METADATA) return;
    if (!loopPrimeSeekRef.current) {
      loopPrimeSeekRef.current = true;
      // Seek mungil memaksa browser men-decode dan melukis frame pertama
      // selagi paused, tanpa menggeser pose (frame 0 berdurasi 33ms).
      try {
        loopVideo.currentTime = 0.001;
      } catch {
        // Abaikan; canplay berikutnya mencoba lagi lewat jalur primed di bawah.
      }
      return;
    }
    if (
      !loopVideo.seeking &&
      loopVideo.currentTime <= 0.04 &&
      loopVideo.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    ) {
      loopPrimedRef.current = true;
      setIsLoopPrimed(true);
    }
  }, []);

  const syncLoopPlayback = useCallback(() => {
    const loopVideo = loopVideoRef.current;
    if (!loopVideo) return;

    const hasLoopError =
      loopFailedRef.current ||
      Boolean(loopVideo.error) ||
      loopVideo.networkState === HTMLMediaElement.NETWORK_NO_SOURCE;

    if (prefersReducedMotion || hasLoopError) {
      if (hasLoopError) {
        loopFailedRef.current = true;
        loopReleasedRef.current = false;
        setIsLoopActive(false);
      }
      loopVideo.pause();
      return;
    }

    // Sebelum dilepas, loop wajib tetap paused di frame pertama.
    if (!loopReleasedRef.current) {
      primeLoop();
      return;
    }

    const shouldPlay =
      isTabVisibleRef.current &&
      isInViewportRef.current &&
      !isCoveredBySectionTwoRef.current;

    if (!shouldPlay) {
      if (!loopVideo.paused) loopVideo.pause();
      return;
    }

    if (!loopVideo.paused) return;

    loopVideo.muted = true;
    const playPromise = loopVideo.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        if (
          loopVideo.error ||
          loopVideo.networkState === HTMLMediaElement.NETWORK_NO_SOURCE
        ) {
          loopFailedRef.current = true;
          loopReleasedRef.current = false;
          setIsLoopActive(false);
        }
      });
    }
  }, [prefersReducedMotion, primeLoop]);

  // Lepas loop tepat di ujung intro: crossfade mulai dari frame pertama loop
  // yang posenya sama dengan frame akhir intro, lalu loop bergerak dari sana.
  const releaseLoop = useCallback(() => {
    const loopVideo = loopVideoRef.current;
    if (!loopVideo || loopFailedRef.current || loopVideo.error || loopReleasedRef.current) return;
    if (loopVideo.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      // Belum siap: frame akhir intro tetap tampil, dicoba lagi saat canplay.
      primeLoop();
      return;
    }
    if (loopVideo.currentTime > 0.04) {
      // Jaga-jaga: jangan pernah melepas loop dari pose tengah.
      loopVideo.pause();
      loopPrimeSeekRef.current = false;
      primeLoop();
      return;
    }
    loopReleasedRef.current = true;
    setIsLoopActive(true);
    syncLoopPlayback();
  }, [primeLoop, syncLoopPlayback]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const introVideo = introVideoRef.current;
    const loopVideo = loopVideoRef.current;

    if (prefersReducedMotion) {
      introVideo?.pause();
      loopVideo?.pause();
      return;
    }

    if (loopVideo) {
      loopVideo.muted = true;
    }

    if (!introVideo) return;

    introVideo.muted = true;

    primeLoop();
    if (introEndedRef.current || introVideo.ended) {
      introEndedRef.current = true;
      releaseLoop();
      return;
    }

    const playPromise = introVideo.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        // Autoplay bisa ditahan browser tertentu; poster tetap tampil rapi.
      });
    }
  }, [prefersReducedMotion, primeLoop, releaseLoop]);

  // Tahan loop di frame pertama selagi intro jalan. Crossfade dilepas pada
  // frame terakhir intro (sisa <= 34ms) atau saat intro ended, mana duluan.
  useEffect(() => {
    if (prefersReducedMotion || typeof window === "undefined") return;
    let raf = 0;
    const tick = () => {
      const introVideo = introVideoRef.current;
      if (introVideo && !loopFailedRef.current) {
        primeLoop();
        if (Number.isFinite(introVideo.duration) && introVideo.duration > 0) {
          const remaining = introVideo.duration - introVideo.currentTime;
          if (!loopReleasedRef.current && (remaining <= 0.034 || introVideo.ended)) {
            introEndedRef.current = true;
            releaseLoop();
          }
        }
      }
      if (!loopReleasedRef.current && !loopFailedRef.current) {
        raf = window.requestAnimationFrame(tick);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [prefersReducedMotion, primeLoop, releaseLoop]);

  useEffect(() => {
    if (prefersReducedMotion || typeof window === "undefined") return;

    const slotEl = slotRef.current;
    if (!slotEl) return;

    isTabVisibleRef.current = document.visibilityState === "visible";

    const updateSectionTwoCoverage = () => {
      const sectionTwo = document.querySelector<HTMLElement>(
        '[data-testid="landing-section-two"]'
      );
      if (!sectionTwo) {
        isCoveredBySectionTwoRef.current = false;
        return;
      }

      const slotRect = slotEl.getBoundingClientRect();
      const sectionTwoRect = sectionTwo.getBoundingClientRect();
      // Di desktop hero sticky berada di balik section kedua (z-20); anggap tertutup bila batas atas section kedua sudah menutupi slot video.
      isCoveredBySectionTwoRef.current = sectionTwoRect.top <= slotRect.top + 4;
    };

    const handleVisibilityChange = () => {
      isTabVisibleRef.current = document.visibilityState === "visible";
      syncLoopPlayback();
    };

    const handleScrollOrResize = () => {
      updateSectionTwoCoverage();
      syncLoopPlayback();
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          isInViewportRef.current = entry.isIntersecting;
          updateSectionTwoCoverage();
          syncLoopPlayback();
        },
        { threshold: 0.05 }
      );
      observer.observe(slotEl);
    }

    updateSectionTwoCoverage();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("scroll", handleScrollOrResize, { passive: true });
    window.addEventListener("resize", handleScrollOrResize, { passive: true });

    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("scroll", handleScrollOrResize);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [prefersReducedMotion, syncLoopPlayback]);

  const handleIntroEnded = () => {
    introEndedRef.current = true;
    if (loopFailedRef.current || loopVideoRef.current?.error) {
      return;
    }
    // Frame akhir intro ditahan apa adanya di bawah loop yang fade-in.
    releaseLoop();
  };

  const handleLoopReady = () => {
    primeLoop();
    if (introEndedRef.current && !loopReleasedRef.current) {
      releaseLoop();
    }
  };

  const handleLoopError = () => {
    loopFailedRef.current = true;
    loopReleasedRef.current = false;
    loopVideoRef.current?.pause();
    setIsLoopActive(false);
  };

  return (
    <div
      ref={slotRef}
      data-testid="landing-hero-video-slot"
      data-video-phase={prefersReducedMotion ? "poster" : isLoopActive ? "loop" : "intro"}
      data-loop-primed={isLoopPrimed ? "true" : "false"}
      className="relative mx-auto flex w-full max-w-[1104px] items-end justify-center overflow-hidden bg-[#0A0A0A] md:h-full md:max-h-[490px]"
    >
      {prefersReducedMotion ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={HERO_COPY.videoPoster}
          alt={HERO_COPY.videoAriaLabel}
          style={VIDEO_EDGE_MASK_STYLE}
          className={MEDIA_FRAME_CLASS}
        />
      ) : (
        <div
          style={VIDEO_EDGE_MASK_STYLE}
          className="relative aspect-video w-full max-w-full bg-transparent mix-blend-lighten md:h-full md:w-auto"
        >
          <video
            ref={introVideoRef}
            data-testid="landing-hero-intro-video"
            src={HERO_COPY.videoSrc}
            poster={HERO_COPY.videoPoster}
            autoPlay
            muted
            playsInline
            preload="auto"
            onEnded={handleIntroEnded}
            aria-label={HERO_COPY.videoAriaLabel}
            aria-hidden={isLoopActive}
            className={`${LAYERED_VIDEO_CLASS} ${isLoopActive ? "opacity-0" : "opacity-100"}`}
          />
          <video
            ref={loopVideoRef}
            data-testid="landing-hero-loop-video"
            src={HERO_COPY.loopVideoSrc}
            muted
            playsInline
            loop
            preload="auto"
            onLoadedData={handleLoopReady}
            onCanPlay={handleLoopReady}
            onSeeked={handleLoopReady}
            onError={handleLoopError}
            aria-label={HERO_COPY.videoAriaLabel}
            aria-hidden={!isLoopActive}
            className={`pointer-events-none absolute inset-0 ${LAYERED_VIDEO_CLASS} ${
              isLoopActive ? "opacity-100" : "opacity-0"
            }`}
          />
        </div>
      )}
    </div>
  );
}

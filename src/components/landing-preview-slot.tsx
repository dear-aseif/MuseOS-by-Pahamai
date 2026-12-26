"use client";

/**
 * Preview_Slot di Section_Two (Requirement 2.3 dan 25).
 *
 * Kontrak ukuran Preview_Viewport (sama untuk ketiga status, `overflow-hidden`):
 * - 1440 ke atas: 1104 x 690 (16:10), tinggi minimal 560.
 * - 1024 sampai 1439: lebar kontainer, 16:10, tinggi minimal 560.
 * - 768 sampai 1023: lebar kontainer, 16:10 (720 x 450 di 768), tinggi minimal 440.
 * - di bawah 768: lebar kontainer, 4:5 (358 x 447,5 di 390), tinggi minimal 440.
 * Ukuran hanya datang dari lebar kontainer, `aspect-ratio`, dan `min-height`. Semua
 * isi (placeholder, iframe, lapisan "Buka interaktif") `absolute inset-0`, jadi
 * pergantian status tidak menggeser tata letak (Requirement 25.9). Bilah atas 40
 * piksel dengan chip "Pratinjau, data contoh" tampil di ketiga status.
 *
 * Bingkai: `<figure>` adalah satu-satunya Raised_Panel di Section_Two
 * (`LANDING_UI.raisedPanel`, `data-panel="raised"`): bilah atas #1C241D, radius 20
 * dan 28 piksel, tepi `ring-1 ring-white/[0.12]`. Tepi itu box-shadow, jadi tidak
 * mengurangi lebar isi. Jangan memberi `border` pada `<figure>`, karena border 1
 * piksel membuat Preview_Viewport 1102 piksel, bukan 1104. Preview_Viewport dan
 * placeholder tetap #0B0F0C supaya area dashboard terbaca sebagai layar produk.
 *
 * Status (`data-preview-state`, alasan di `data-preview-reason`):
 * - `placeholder`: render server (`not-checked`), atau sesudah gagal (`redirect`,
 *   `status-<kode>`, `x-frame-options`, `frame-ancestors`, `network`, `load-check`).
 * - `loading`: sejak mount (`checking`), lalu iframe dipasang tersembunyi di bawah
 *   placeholder sesudah Preview_Check lulus (`frame-loading`).
 * - `live`: event `load` iframe terjadi dan dokumennya terbaca same-origin di path
 *   `/app-preview` (`ok`).
 *
 * Preview_Check: satu `fetch` `HEAD` same-origin (`cache: "no-store"`,
 * `redirect: "manual"`), satu `GET` pengganti hanya bila 405, lalu
 * `evaluatePreviewResponse` di `src/lib/landing/preview-frame-check.ts` (aturan
 * lengkap ada di sana). Lapis kedua: pemeriksaan `contentWindow.location` sesudah
 * `load`, karena header `HEAD` dan `GET` bisa berbeda dan browser tetap bisa
 * memblokir frame.
 *
 * Tanpa `sandbox`: route pratinjau satu origin dengan landing dan butuh JavaScript.
 * `allow-scripts allow-same-origin` pada frame same-origin tidak memberi isolasi
 * nyata (dokumen di dalam bisa menjangkau DOM induk dan melepas sandbox-nya), dan
 * tanpa `allow-same-origin` cookie, storage, fetch, serta pemeriksaan location
 * rusak. Keamanannya bergantung pada route itu sendiri (hanya data contoh).
 * `allow="microphone 'none'"` mencabut izin mikrofon `self` yang diwarisi dari
 * header `Permissions-Policy`.
 *
 * Header frame route `/app-preview` bukan wilayah landing: `csp.ts`,
 * `next.config.ts`, dan `public/_headers` tidak diubah. Lihat bagian "Catatan
 * serah terima" di `.kiro/specs/landing-section-redesign/design.md`. Begitu route
 * dan headernya ada, slot ini berpindah ke `live` tanpa perubahan kode.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { MOCKUP_DASHBOARD_DATA } from "@/lib/landing/hero-mockup-data";
import {
  evaluatePreviewResponse,
  PREVIEW_FRAME_PATH,
  PREVIEW_FRAME_SRC,
  type PreviewFailReason,
} from "@/lib/landing/preview-frame-check";
import { LANDING_REDESIGN_COPY } from "@/lib/landing/redesign-copy";
import { LANDING_UI } from "@/lib/landing/ui";

type PreviewState = "placeholder" | "loading" | "live";
type PreviewReason =
  | "not-checked"
  | "checking"
  | "frame-loading"
  | "ok"
  | "network"
  | "load-check"
  | PreviewFailReason;

type PreviewStatus = { state: PreviewState; reason: PreviewReason; frame: boolean };

const INITIAL_STATUS: PreviewStatus = { state: "placeholder", reason: "not-checked", frame: false };

const CHECK_OPTIONS = {
  cache: "no-store",
  credentials: "same-origin",
  redirect: "manual",
} as const satisfies RequestInit;

const PLACEHOLDER_GRID =
  "bg-[#0B0F0C] bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:48px_48px]";

export function LandingPreviewSlot({ className = "" }: { className?: string }) {
  const { previewSlot, previewSlotInteractive } = LANDING_REDESIGN_COPY;
  const [status, setStatus] = useState<PreviewStatus>(INITIAL_STATUS);
  const [activated, setActivated] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function runCheck() {
      setStatus({ state: "loading", reason: "checking", frame: false });
      try {
        const init = { ...CHECK_OPTIONS, signal: controller.signal };
        let response = await fetch(PREVIEW_FRAME_SRC, { ...init, method: "HEAD" });
        if (response.status === 405) {
          response = await fetch(PREVIEW_FRAME_SRC, { ...init, method: "GET" });
          void response.body?.cancel().catch(() => undefined);
        }
        if (cancelled) return;
        const result = evaluatePreviewResponse({
          type: response.type,
          status: response.status,
          redirected: response.redirected,
          xFrameOptions: response.headers.get("x-frame-options"),
          csp: response.headers.get("content-security-policy"),
        });
        setStatus(
          result.ok
            ? { state: "loading", reason: result.reason, frame: true }
            : { state: "placeholder", reason: result.reason, frame: false }
        );
      } catch {
        if (!cancelled) setStatus({ state: "placeholder", reason: "network", frame: false });
      }
    }

    void runCheck();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const verifyFrame = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) return;
    try {
      const location = frame.contentWindow?.location;
      if (!location) throw new Error("frame tanpa window");
      if (location.href === "about:blank") return;
      if (location.origin === window.location.origin && location.pathname === PREVIEW_FRAME_PATH) {
        setStatus({ state: "live", reason: "ok", frame: true });
        return;
      }
    } catch {
      // Dokumen lintas origin (halaman galat blokir frame) tidak bisa dibaca.
    }
    setStatus({ state: "placeholder", reason: "load-check", frame: false });
  }, []);

  const activate = useCallback(() => {
    setActivated(true);
    frameRef.current?.focus();
  }, []);

  const isLive = status.state === "live";
  const needsActivation = isLive && !activated;

  return (
    <figure
      data-testid="landing-preview-slot"
      data-panel="raised"
      data-preview-route={PREVIEW_FRAME_SRC}
      data-preview-state={status.state}
      data-preview-reason={status.reason}
      className={`${LANDING_UI.raisedPanel} overflow-hidden ${className}`}
    >
      <div
        data-testid="landing-preview-chrome"
        className={`flex h-10 items-center justify-between border-b px-4 ${LANDING_UI.lineDark}`}
      >
        <div aria-hidden="true" className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
        </div>
        <span className={`${LANDING_UI.chip} text-[#B5BCB7]`}>{MOCKUP_DASHBOARD_DATA.previewBadge}</span>
      </div>
      <div
        data-testid="landing-preview-viewport"
        className="relative isolate aspect-[4/5] min-h-[440px] w-full overflow-hidden bg-[#0B0F0C] md:aspect-[16/10] lg:min-h-[560px]"
      >
        {status.frame ? (
          <iframe
            ref={frameRef}
            src={PREVIEW_FRAME_SRC}
            title={previewSlotInteractive.frameTitle}
            loading="lazy"
            referrerPolicy="same-origin"
            allow="microphone 'none'"
            onLoad={verifyFrame}
            className={`absolute inset-0 h-full w-full border-0 ${isLive ? "" : "pointer-events-none opacity-0"} ${needsActivation ? "max-md:pointer-events-none" : ""}`}
          />
        ) : null}
        {isLive ? null : (
          <div
            data-testid="landing-preview-placeholder"
            className={`absolute inset-0 z-10 flex items-center justify-center ${PLACEHOLDER_GRID}`}
          >
            <p className={`${LANDING_UI.micro} ${LANDING_UI.microDark}`}>{previewSlot.label}</p>
          </div>
        )}
        {needsActivation ? (
          <button
            type="button"
            data-testid="landing-preview-activate"
            onClick={activate}
            className="absolute inset-0 z-10 flex items-center justify-center bg-[#0B0F0C]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#16A34A] md:hidden"
          >
            <span className="inline-flex min-h-11 items-center rounded-full border border-white/[0.12] bg-[#111611] px-6 text-sm font-semibold text-white">
              {previewSlotInteractive.activateLabel}
            </span>
          </button>
        ) : null}
      </div>
      <figcaption className="sr-only">{`${previewSlot.label}. ${MOCKUP_DASHBOARD_DATA.previewBadge}.`}</figcaption>
    </figure>
  );
}

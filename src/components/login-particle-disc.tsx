"use client";

import { useEffect, useRef } from "react";

interface Particle {
  ringNorm: number;
  baseAngle: number;
  radialJitter: number;
  isDot: boolean;
  dotRadius: number;
  lengthFactor: number;
  strokeWidth: number;
  color: string;
  minAlpha: number;
  maxAlpha: number;
  opacitySpeed: number;
  opacityPhase: number;
  radialDriftAmp: number;
  radialDriftSpeed: number;
  radialDriftPhase: number;
  angleDriftAmp: number;
  angleDriftSpeed: number;
  angleDriftPhase: number;
}

const MAX_DPR = 1.5;
const ROTATION_RAD_PER_SEC = (3.4 * Math.PI) / 180;
const TAU = Math.PI * 2;
const OUTER_RADIUS_VIEWPORT_HEIGHT_RATIO = 0.75;
const OUTER_RADIUS_VIEWPORT_WIDTH_RATIO = 1.15;
const INNER_HOLE_NORM = 0.34;
// Exponential smoothing time constant (seconds): ~85% at 3s, ~92% at 4s, ~96% at 5s, no overshoot
const FOLLOW_TIME_CONSTANT_SEC = 1.6;
const SNAP_EPSILON_PX = 0.25;

const SECTOR_PALETTE = {
  blue: ["#4285F4", "#1A73E8", "#5E97F6"],
  purple: ["#A142F4", "#9334E6", "#B366F9"],
  pink: ["#F439A0", "#EC407A", "#F06292"],
  orange: ["#FA7B17", "#FB8C00", "#FF9800"],
  yellow: ["#F9AB00", "#FBBC04", "#F4B400"],
} as const;

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickSectorColor(angleRad: number, rand: () => number): string {
  // Normalize angle to [0, 1) with a small soft boundary jitter
  const jitter = (rand() - 0.5) * 0.035;
  const norm = (((angleRad / TAU + jitter) % 1) + 1) % 1;

  // Dominant blue (38%), purple (17%), pink (15%), orange (15%), yellow (15%)
  let group: readonly string[];
  if (norm < 0.38) {
    group = SECTOR_PALETTE.blue;
  } else if (norm < 0.55) {
    group = SECTOR_PALETTE.purple;
  } else if (norm < 0.70) {
    group = SECTOR_PALETTE.pink;
  } else if (norm < 0.85) {
    group = SECTOR_PALETTE.orange;
  } else {
    group = SECTOR_PALETTE.yellow;
  }

  return group[Math.floor(rand() * group.length)] ?? group[0];
}

function createParticles(): Particle[] {
  const rand = createSeededRandom(20261125);
  const particles: Particle[] = [];

  // 11 concentric rings totaling 319 particles (around 300, max 350)
  const ringCounts = [12, 16, 20, 24, 28, 31, 34, 36, 38, 40, 40];
  const totalRings = ringCounts.length;

  for (let ringIndex = 0; ringIndex < totalRings; ringIndex += 1) {
    const count = ringCounts[ringIndex];
    const t = ringIndex / (totalRings - 1);
    const ringNorm = INNER_HOLE_NORM + t * (1 - INNER_HOLE_NORM);
    const ringPhaseOffset = (ringIndex * 0.37) % TAU;

    for (let i = 0; i < count; i += 1) {
      const slotAngle = (i / count) * TAU + ringPhaseOffset;
      const angleJitter = ((rand() - 0.5) * TAU) / (count * 2.2);
      const baseAngle = (((slotAngle + angleJitter) % TAU) + TAU) % TAU;

      const isDot = ringIndex <= 1 || rand() < 0.24;
      const color = pickSectorColor(baseAngle, rand);

      particles.push({
        ringNorm,
        baseAngle,
        radialJitter: (rand() - 0.5) * 0.032,
        isDot,
        dotRadius: 1.5 + rand() * 1.4,
        lengthFactor: 0.75 + rand() * 0.55,
        strokeWidth: 1.8 + ringNorm * 1.1 + rand() * 0.4,
        color,
        minAlpha: 0.09 + rand() * 0.07,
        maxAlpha: 0.28 + rand() * 0.16,
        opacitySpeed: 0.35 + rand() * 0.45,
        opacityPhase: rand() * TAU,
        radialDriftAmp: 2 + rand() * 4.5,
        radialDriftSpeed: 0.25 + rand() * 0.35,
        radialDriftPhase: rand() * TAU,
        angleDriftAmp: 0.008 + rand() * 0.014,
        angleDriftSpeed: 0.2 + rand() * 0.3,
        angleDriftPhase: rand() * TAU,
      });
    }
  }

  return particles;
}

const PARTICLES: readonly Particle[] = createParticles();

export function LoginParticleDisc() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionQuery.matches;
    let isDarkTheme = document.documentElement.classList.contains("dark");

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId: number | null = null;
    let lastTimestamp: number | null = null;
    let elapsedSec = 0;

    let initializedCenter = false;
    let hasPointerTarget = false;
    let currentX = 0;
    let currentY = 0;
    let targetX = 0;
    let targetY = 0;

    const drawFrame = (timeSec: number, animate: boolean) => {
      ctx.clearRect(0, 0, width, height);

      const cx = animate ? currentX : width * 0.5;
      const cy = animate ? currentY : height * 0.5;
      const outerRadius = Math.min(
        height * OUTER_RADIUS_VIEWPORT_HEIGHT_RATIO,
        width * OUTER_RADIUS_VIEWPORT_WIDTH_RATIO
      );
      const discRotation = animate ? timeSec * ROTATION_RAD_PER_SEC : 0;
      const lengthScale = Math.max(0.75, Math.min(1.2, outerRadius / 600));

      ctx.lineCap = "round";

      for (let i = 0; i < PARTICLES.length; i += 1) {
        const p = PARTICLES[i];
        const radialOffset = animate
          ? Math.sin(timeSec * p.radialDriftSpeed + p.radialDriftPhase) *
            p.radialDriftAmp
          : 0;
        const angleOffset = animate
          ? Math.sin(timeSec * p.angleDriftSpeed + p.angleDriftPhase) *
            p.angleDriftAmp
          : 0;

        const rNorm = Math.min(1, Math.max(INNER_HOLE_NORM, p.ringNorm + p.radialJitter));
        const radius = rNorm * outerRadius + radialOffset;
        const angle = p.baseAngle + discRotation + angleOffset;

        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        const alphaWave = animate
          ? 0.5 + 0.5 * Math.sin(timeSec * p.opacitySpeed + p.opacityPhase)
          : 0.65;
        const baseAlpha = p.minAlpha + (p.maxAlpha - p.minAlpha) * alphaWave;
        const alpha = isDarkTheme ? Math.min(0.68, baseAlpha * 1.45) : baseAlpha;

        ctx.globalAlpha = alpha;

        if (p.isDot) {
          const x = cx + cos * radius;
          const y = cy + sin * radius;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(x, y, p.dotRadius * lengthScale, 0, TAU);
          ctx.fill();
        } else {
          // Radial dash grows longer further from the inner hole
          const bandProgress = (rNorm - INNER_HOLE_NORM) / (1 - INNER_HOLE_NORM);
          const dashLength =
            (4 + Math.pow(bandProgress, 1.35) * 18) * p.lengthFactor * lengthScale;
          const halfLen = dashLength * 0.5;
          const rStart = Math.max(INNER_HOLE_NORM * outerRadius, radius - halfLen);
          const rEnd = radius + halfLen;

          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.strokeWidth * lengthScale;
          ctx.beginPath();
          ctx.moveTo(cx + cos * rStart, cy + sin * rStart);
          ctx.lineTo(cx + cos * rEnd, cy + sin * rEnd);
          ctx.stroke();
        }
      }

      ctx.globalAlpha = 1;
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTimestamp = null;
    };

    const tick = (now: number) => {
      if (document.hidden || reducedMotion) {
        stopLoop();
        return;
      }

      if (lastTimestamp !== null) {
        const dt = Math.min((now - lastTimestamp) / 1000, 0.1);
        elapsedSec += dt;

        const dx = targetX - currentX;
        const dy = targetY - currentY;
        if (Math.hypot(dx, dy) <= SNAP_EPSILON_PX) {
          currentX = targetX;
          currentY = targetY;
        } else {
          const factor = 1 - Math.exp(-dt / FOLLOW_TIME_CONSTANT_SEC);
          currentX += dx * factor;
          currentY += dy * factor;
        }
      }
      lastTimestamp = now;

      drawFrame(elapsedSec, true);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (reducedMotion) {
        stopLoop();
        currentX = width * 0.5;
        currentY = height * 0.5;
        targetX = width * 0.5;
        targetY = height * 0.5;
        hasPointerTarget = false;
        drawFrame(0, false);
        return;
      }
      if (document.hidden) {
        stopLoop();
        return;
      }
      if (rafId === null) {
        lastTimestamp = null;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const updateSize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!initializedCenter || reducedMotion) {
        currentX = width * 0.5;
        currentY = height * 0.5;
        targetX = width * 0.5;
        targetY = height * 0.5;
        initializedCenter = true;
      } else if (!hasPointerTarget) {
        targetX = width * 0.5;
        targetY = height * 0.5;
      }

      if (reducedMotion) {
        drawFrame(0, false);
      } else if (!document.hidden) {
        drawFrame(elapsedSec, true);
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (reducedMotion) {
        return;
      }
      if (event.pointerType === "touch" || event.pointerType === "pen") {
        hasPointerTarget = true;
        targetX = event.clientX;
        targetY = event.clientY;
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (reducedMotion) {
        return;
      }
      if (
        event.pointerType === "mouse" ||
        event.pointerType === "touch" ||
        event.pointerType === "pen"
      ) {
        hasPointerTarget = true;
        targetX = event.clientX;
        targetY = event.clientY;
      }
    };

    const handleTouch = (event: TouchEvent) => {
      if (reducedMotion || event.touches.length === 0) {
        return;
      }
      const touch = event.touches[0];
      hasPointerTarget = true;
      targetX = touch.clientX;
      targetY = touch.clientY;
    };

    const handlePointerLeave = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") {
        return;
      }
      hasPointerTarget = false;
      targetX = width * 0.5;
      targetY = height * 0.5;
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      startLoop();
    };

    const themeObserver = new MutationObserver(() => {
      const nextDark = document.documentElement.classList.contains("dark");
      if (nextDark !== isDarkTheme) {
        isDarkTheme = nextDark;
        if (reducedMotion) {
          drawFrame(0, false);
        } else if (!document.hidden) {
          drawFrame(elapsedSec, true);
        }
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    updateSize();
    startLoop();

    window.addEventListener("resize", updateSize);
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("touchstart", handleTouch, { passive: true });
    window.addEventListener("touchmove", handleTouch, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    motionQuery.addEventListener("change", handleMotionChange);

    return () => {
      stopLoop();
      themeObserver.disconnect();
      window.removeEventListener("resize", updateSize);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("touchstart", handleTouch);
      window.removeEventListener("touchmove", handleTouch);
      document.removeEventListener("pointerleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      motionQuery.removeEventListener("change", handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}

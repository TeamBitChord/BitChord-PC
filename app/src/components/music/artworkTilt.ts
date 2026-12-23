import { useEffect, useRef } from 'react';
import { useReducedMotion } from '@/data/spotify/canvas';
import { useUi } from '@/state/ui';

/** How far the artwork turns at its edge: subtle enough to stay readable. */
export const ARTWORK_TILT_MAX_DEG = 7;
export const ARTWORK_TILT_PERSPECTIVE_PX = 900;

/** A soft, translucent white sheen that tracks the pointer across the cover. */
export const ARTWORK_HIGHLIGHT_GRADIENT =
  'radial-gradient(circle closest-side at center, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.12) 32%, rgba(255, 255, 255, 0.045) 62%, rgba(255, 255, 255, 0) 100%)';
export const ARTWORK_HIGHLIGHT_MIN_OPACITY = 0.68;
export const ARTWORK_HIGHLIGHT_MAX_OPACITY = 0.96;

// A lightly underdamped spring: fast enough to feel attached to the cursor,
// with a touch of angular momentum and a soft settle.
const SPRING_STIFFNESS = 260;
const SPRING_DAMPING = 22;
const MAX_FRAME_SEC = 0.05;
const MAX_SUBSTEP_SEC = 1 / 60;
const REST_ANGLE_DEG = 0.02;
const REST_VELOCITY_DEG_PER_SEC = 0.15;
const FLAT_TRANSFORM = `perspective(${ARTWORK_TILT_PERSPECTIVE_PX}px) rotateX(0deg) rotateY(0deg)`;

// The highlight trails the pointer slightly and fades in/out softly.
const HIGHLIGHT_POSITION_TAU_SEC = 0.05;
const HIGHLIGHT_OPACITY_TAU_SEC = 0.08;
const REST_HIGHLIGHT_POSITION = 0.0005;
const REST_HIGHLIGHT_OPACITY = 0.002;

const clamp = (value: number) => Math.max(-1, Math.min(1, value));
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/** Angles for a pointer over an artwork rect: cursor right turns right, cursor up lifts the top. */
export function artworkTiltAngles(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): { rotateX: number; rotateY: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = clamp((clientX - (rect.left + rect.width / 2)) / (rect.width / 2));
  const y = clamp((clientY - (rect.top + rect.height / 2)) / (rect.height / 2));
  return { rotateX: (y === 0 ? 0 : -y) * ARTWORK_TILT_MAX_DEG, rotateY: x * ARTWORK_TILT_MAX_DEG };
}

export function artworkTiltTransform(rotateX: number, rotateY: number): string {
  return `perspective(${ARTWORK_TILT_PERSPECTIVE_PX}px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg)`;
}

/** Pointer position inside the artwork, normalized to 0..1 for the highlight centre. */
export function artworkHighlightPoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): { x: number; y: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: clamp01((clientX - rect.left) / rect.width),
    y: clamp01((clientY - rect.top) / rect.height),
  };
}

/** The sheen brightens gently as the poster tilts further away from flat. */
export function artworkHighlightOpacity(rotateX: number, rotateY: number): number {
  const strength = Math.min(
    1,
    Math.hypot(rotateX, rotateY) / (ARTWORK_TILT_MAX_DEG * Math.SQRT2),
  );
  return (
    ARTWORK_HIGHLIGHT_MIN_OPACITY +
    (ARTWORK_HIGHLIGHT_MAX_OPACITY - ARTWORK_HIGHLIGHT_MIN_OPACITY) * strength
  );
}

/** Translates the full-size sheen so its centre sits on the normalized pointer point. */
export function artworkHighlightTransform(x: number, y: number): string {
  const dx = (clamp01(x) - 0.5) * 100;
  const dy = (clamp01(y) - 0.5) * 100;
  return `translate3d(${dx.toFixed(2)}%, ${dy.toFixed(2)}%, 0)`;
}

/**
 * Pointer-following 3D tilt for the full-screen album artwork poster. A
 * requestAnimationFrame loop interpolates the poster toward the pointer's
 * target angles through a damped spring, so movement accelerates, carries
 * a little rotational inertia and eases back flat after the pointer leaves.
 * The same loop glides a soft white light reflection under the pointer and
 * fades it out on leave, so the highlight always follows the tilt.
 * Pointer coordinates stay in refs and styles are written directly, so
 * moving the cursor never re-renders React. Disabled by the appearance
 * setting or prefers-reduced-motion, and the elements are left untouched in
 * both cases.
 */
export function useArtworkTilt<T extends HTMLElement = HTMLDivElement>(allowed = true) {
  const enabled = useUi((s) => s.artworkTilt);
  const reducedMotion = useReducedMotion();
  const active = allowed && enabled && !reducedMotion;
  const ref = useRef<T>(null);
  const tiltRef = useRef<T>(null);
  const highlightRef = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    const target = tiltRef.current ?? el;
    const light = highlightRef.current;
    if (!el || !target) return;
    if (!active) {
      target.style.transform = '';
      target.style.transition = '';
      target.style.willChange = '';
      if (light) {
        light.style.transform = '';
        light.style.opacity = '';
        light.style.willChange = '';
      }
      return;
    }

    let hovering = false;
    let frame: number | null = null;
    let lastTime: number | null = null;
    let pending: { clientX: number; clientY: number } | null = null;
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let velocityX = 0;
    let velocityY = 0;
    let highlightX = 0.5;
    let highlightY = 0.5;
    let highlightOpacity = 0;
    let targetHighlightX = 0.5;
    let targetHighlightY = 0.5;
    let targetHighlightOpacity = 0;

    const stopFrame = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      lastTime = null;
    };

    const writeHighlight = () => {
      if (!light) return;
      light.style.transform = artworkHighlightTransform(highlightX, highlightY);
      light.style.opacity = highlightOpacity === 0 ? '0' : highlightOpacity.toFixed(3);
    };

    const atRest = () =>
      Math.abs(currentX) < REST_ANGLE_DEG &&
      Math.abs(currentY) < REST_ANGLE_DEG &&
      Math.abs(velocityX) < REST_VELOCITY_DEG_PER_SEC &&
      Math.abs(velocityY) < REST_VELOCITY_DEG_PER_SEC;

    const settleFlat = () => {
      stopFrame();
      pending = null;
      targetX = 0;
      targetY = 0;
      currentX = 0;
      currentY = 0;
      velocityX = 0;
      velocityY = 0;
      targetHighlightOpacity = 0;
      highlightOpacity = 0;
      highlightX = targetHighlightX;
      highlightY = targetHighlightY;
      target.style.transform = FLAT_TRANSFORM;
      target.style.willChange = '';
      writeHighlight();
      if (light) light.style.willChange = '';
    };

    const tick = (now: number) => {
      frame = null;
      const dt =
        lastTime === null ? 1 / 60 : Math.min(MAX_FRAME_SEC, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      if (pending) {
        const { clientX, clientY } = pending;
        pending = null;
        const rect = el.getBoundingClientRect();
        const angles = artworkTiltAngles(clientX, clientY, rect);
        if (angles) {
          targetX = angles.rotateX;
          targetY = angles.rotateY;
          targetHighlightOpacity = artworkHighlightOpacity(angles.rotateX, angles.rotateY);
        }
        const point = artworkHighlightPoint(clientX, clientY, rect);
        if (point) {
          targetHighlightX = point.x;
          targetHighlightY = point.y;
        }
      }

      // Sub-step long frames so the spring stays smooth and stable at any refresh rate.
      const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP_SEC));
      const step = dt / steps;
      for (let i = 0; i < steps; i++) {
        const ax = (targetX - currentX) * SPRING_STIFFNESS - velocityX * SPRING_DAMPING;
        const ay = (targetY - currentY) * SPRING_STIFFNESS - velocityY * SPRING_DAMPING;
        velocityX += ax * step;
        velocityY += ay * step;
        currentX += velocityX * step;
        currentY += velocityY * step;
      }

      // Frame-rate independent easing for the light reflection.
      const positionBlend = 1 - Math.exp(-dt / HIGHLIGHT_POSITION_TAU_SEC);
      const opacityBlend = 1 - Math.exp(-dt / HIGHLIGHT_OPACITY_TAU_SEC);
      highlightX += (targetHighlightX - highlightX) * positionBlend;
      highlightY += (targetHighlightY - highlightY) * positionBlend;
      highlightOpacity += (targetHighlightOpacity - highlightOpacity) * opacityBlend;

      const settled =
        Math.abs(targetX - currentX) < REST_ANGLE_DEG &&
        Math.abs(targetY - currentY) < REST_ANGLE_DEG &&
        Math.abs(velocityX) < REST_VELOCITY_DEG_PER_SEC &&
        Math.abs(velocityY) < REST_VELOCITY_DEG_PER_SEC;

      const highlightSettled =
        Math.abs(targetHighlightX - highlightX) < REST_HIGHLIGHT_POSITION &&
        Math.abs(targetHighlightY - highlightY) < REST_HIGHLIGHT_POSITION &&
        Math.abs(targetHighlightOpacity - highlightOpacity) < REST_HIGHLIGHT_OPACITY;

      if (settled) {
        currentX = targetX;
        currentY = targetY;
        velocityX = 0;
        velocityY = 0;
      }
      if (highlightSettled) {
        highlightX = targetHighlightX;
        highlightY = targetHighlightY;
        highlightOpacity = targetHighlightOpacity;
      }

      if (settled && highlightSettled) {
        target.style.transform = artworkTiltTransform(currentX, currentY);
        writeHighlight();
        if (!hovering && targetX === 0 && targetY === 0 && targetHighlightOpacity === 0) {
          settleFlat();
          return;
        }
        stopFrame();
        return;
      }

      target.style.transform = artworkTiltTransform(currentX, currentY);
      writeHighlight();
      frame = requestAnimationFrame(tick);
    };

    const ensureFrame = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(tick);
    };

    const reset = () => {
      hovering = false;
      pending = null;
      targetX = 0;
      targetY = 0;
      targetHighlightOpacity = 0;
      if (atRest() && Math.abs(highlightOpacity) < REST_HIGHLIGHT_OPACITY) {
        settleFlat();
        return;
      }
      target.style.willChange = 'transform';
      if (light) light.style.willChange = 'transform, opacity';
      ensureFrame();
    };

    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovering = true;
      target.style.willChange = 'transform';
      if (light) light.style.willChange = 'transform, opacity';
      pending = { clientX: event.clientX, clientY: event.clientY };
      ensureFrame();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!hovering || event.pointerType === 'touch') return;
      pending = { clientX: event.clientX, clientY: event.clientY };
      ensureFrame();
    };

    const onPointerLeave = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      reset();
    };

    const onWindowBlur = () => {
      if (hovering) reset();
    };

    writeHighlight();
    el.addEventListener('pointerenter', onPointerEnter);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerleave', onPointerLeave);
    el.addEventListener('pointercancel', onPointerLeave);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      stopFrame();
      el.removeEventListener('pointerenter', onPointerEnter);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('pointercancel', onPointerLeave);
      window.removeEventListener('blur', onWindowBlur);
      target.style.transform = '';
      target.style.transition = '';
      target.style.willChange = '';
      if (light) {
        light.style.transform = '';
        light.style.opacity = '';
        light.style.willChange = '';
      }
    };
  }, [active]);

  return { ref, tiltRef, highlightRef, active };
}

import { useEffect, useRef } from 'react';
import { useReducedMotion } from '@/data/spotify/canvas';
import { useUi } from '@/state/ui';

/** How far the artwork turns at its edge: subtle enough to stay readable. */
export const ARTWORK_TILT_MAX_DEG = 7;
export const ARTWORK_TILT_PERSPECTIVE_PX = 900;

const ACTIVE_TRANSITION = 'transform 110ms cubic-bezier(0.22, 1, 0.36, 1)';
const REST_TRANSITION = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
const FLAT_TRANSFORM = `perspective(${ARTWORK_TILT_PERSPECTIVE_PX}px) rotateX(0deg) rotateY(0deg)`;

const clamp = (value: number) => Math.max(-1, Math.min(1, value));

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

/**
 * Pointer-following 3D tilt for the full-screen album artwork poster. Pointer
 * coordinates stay in refs and styles are written directly, so moving the
 * cursor never re-renders React. Disabled by the appearance setting or
 * prefers-reduced-motion, and the element is left untouched in both cases.
 */
export function useArtworkTilt<T extends HTMLElement = HTMLDivElement>(allowed = true) {
  const enabled = useUi((s) => s.artworkTilt);
  const reducedMotion = useReducedMotion();
  const active = allowed && enabled && !reducedMotion;
  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!active) {
      el.style.transform = '';
      el.style.transition = '';
      el.style.willChange = '';
      return;
    }

    let hovering = false;
    let frame: number | null = null;
    let pending: { clientX: number; clientY: number } | null = null;

    const cancelFrame = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      pending = null;
    };

    const applyPending = () => {
      frame = null;
      if (!hovering || !pending) return;
      const { clientX, clientY } = pending;
      pending = null;
      const angles = artworkTiltAngles(clientX, clientY, el.getBoundingClientRect());
      if (!angles) return;
      el.style.transform = artworkTiltTransform(angles.rotateX, angles.rotateY);
    };

    const schedule = (clientX: number, clientY: number) => {
      pending = { clientX, clientY };
      if (frame !== null) return;
      frame = requestAnimationFrame(applyPending);
    };

    const reset = () => {
      hovering = false;
      cancelFrame();
      el.style.transition = REST_TRANSITION;
      el.style.transform = FLAT_TRANSFORM;
      el.style.willChange = '';
    };

    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovering = true;
      el.style.transition = ACTIVE_TRANSITION;
      el.style.willChange = 'transform';
      schedule(event.clientX, event.clientY);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!hovering || event.pointerType === 'touch') return;
      schedule(event.clientX, event.clientY);
    };

    const onPointerLeave = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      reset();
    };

    const onWindowBlur = () => {
      if (hovering) reset();
    };

    el.addEventListener('pointerenter', onPointerEnter);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerleave', onPointerLeave);
    el.addEventListener('pointercancel', onPointerLeave);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      cancelFrame();
      el.removeEventListener('pointerenter', onPointerEnter);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('pointercancel', onPointerLeave);
      window.removeEventListener('blur', onWindowBlur);
      el.style.transform = '';
      el.style.transition = '';
      el.style.willChange = '';
    };
  }, [active]);

  return { ref, active };
}

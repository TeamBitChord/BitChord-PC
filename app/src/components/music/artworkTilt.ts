import { useEffect, useRef } from 'react';
import { useReducedMotion } from '@/data/spotify/canvas';
import { useUi } from '@/state/ui';

/** How far the artwork turns at its edge: subtle enough to stay readable. */
export const ARTWORK_TILT_MAX_DEG = 7;
export const ARTWORK_TILT_PERSPECTIVE_PX = 900;

// A lightly underdamped spring: fast enough to feel attached to the cursor,
// with a touch of angular momentum and a soft settle.
const SPRING_STIFFNESS = 260;
const SPRING_DAMPING = 22;
const MAX_FRAME_SEC = 0.05;
const MAX_SUBSTEP_SEC = 1 / 60;
const REST_ANGLE_DEG = 0.02;
const REST_VELOCITY_DEG_PER_SEC = 0.15;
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
 * Pointer-following 3D tilt for the full-screen album artwork poster. A
 * requestAnimationFrame loop interpolates the poster toward the pointer's
 * target angles through a damped spring, so movement accelerates, carries
 * a little rotational inertia and eases back flat after the pointer leaves.
 * Pointer coordinates stay in refs and styles are written directly, so
 * moving the cursor never re-renders React. Disabled by the appearance
 * setting or prefers-reduced-motion, and the element is left untouched in
 * both cases.
 */
export function useArtworkTilt<T extends HTMLElement = HTMLDivElement>(allowed = true) {
  const enabled = useUi((s) => s.artworkTilt);
  const reducedMotion = useReducedMotion();
  const active = allowed && enabled && !reducedMotion;
  const ref = useRef<T>(null);
  const tiltRef = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    const target = tiltRef.current ?? el;
    if (!el || !target) return;
    if (!active) {
      target.style.transform = '';
      target.style.transition = '';
      target.style.willChange = '';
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

    const stopFrame = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      lastTime = null;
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
      target.style.transform = FLAT_TRANSFORM;
      target.style.willChange = '';
    };

    const tick = (now: number) => {
      frame = null;
      const dt =
        lastTime === null ? 1 / 60 : Math.min(MAX_FRAME_SEC, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      if (pending) {
        const { clientX, clientY } = pending;
        pending = null;
        const angles = artworkTiltAngles(clientX, clientY, el.getBoundingClientRect());
        if (angles) {
          targetX = angles.rotateX;
          targetY = angles.rotateY;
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

      const settled =
        Math.abs(targetX - currentX) < REST_ANGLE_DEG &&
        Math.abs(targetY - currentY) < REST_ANGLE_DEG &&
        Math.abs(velocityX) < REST_VELOCITY_DEG_PER_SEC &&
        Math.abs(velocityY) < REST_VELOCITY_DEG_PER_SEC;

      if (settled) {
        currentX = targetX;
        currentY = targetY;
        velocityX = 0;
        velocityY = 0;
        if (!hovering && targetX === 0 && targetY === 0) {
          settleFlat();
          return;
        }
        target.style.transform = artworkTiltTransform(currentX, currentY);
        stopFrame();
        return;
      }

      target.style.transform = artworkTiltTransform(currentX, currentY);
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
      if (atRest()) {
        settleFlat();
        return;
      }
      target.style.willChange = 'transform';
      ensureFrame();
    };

    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovering = true;
      target.style.willChange = 'transform';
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
    };
  }, [active]);

  return { ref, tiltRef, active };
}

// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockReduced } = vi.hoisted(() => ({ mockReduced: { value: false } }));

vi.mock('@/data/spotify/canvas', () => ({
  useReducedMotion: () => mockReduced.value,
}));

import { useUi } from '@/state/ui';
import {
  ARTWORK_HIGHLIGHT_GRADIENT,
  ARTWORK_HIGHLIGHT_MAX_OPACITY,
  ARTWORK_HIGHLIGHT_MIN_OPACITY,
  artworkHighlightOpacity,
  artworkHighlightPoint,
  artworkHighlightTransform,
  artworkTiltAngles,
  useArtworkTilt,
} from './artworkTilt';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let renderCount = 0;

function Harness({ allowed = true }: { allowed?: boolean }) {
  renderCount++;
  const { ref, tiltRef, highlightRef, active } = useArtworkTilt<HTMLDivElement>(allowed);
  return (
    <div ref={ref} data-testid="poster" data-tilt-active={active ? 'true' : 'false'}>
      <div ref={tiltRef} data-testid="poster-tilt">
        <div ref={highlightRef} data-testid="poster-highlight" />
      </div>
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;
let now: number;

/** Runs one browser frame at the current simulated time. */
const stepFrame = (dtMs = 1000 / 60) =>
  act(() => {
    now += dtMs;
    const pending = [...frames.entries()];
    frames.clear();
    for (const [, callback] of pending) callback(now);
  });

const stepFrames = (count: number, dtMs = 1000 / 60) => {
  for (let i = 0; i < count && frames.size > 0; i++) stepFrame(dtMs);
};

const runUntilSettled = (maxFrames = 180) => {
  for (let i = 0; i < maxFrames && frames.size > 0; i++) stepFrame();
};

const anglesOf = (transform: string) => {
  const match = /rotateX\((-?[0-9.]+)deg\) rotateY\((-?[0-9.]+)deg\)/.exec(transform);
  if (!match) throw new Error(`No tilt angles in: ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
};

const lightOffsetOf = (transform: string) => {
  const match = /translate3d\((-?[0-9.]+)%, (-?[0-9.]+)%, 0\)/.exec(transform);
  if (!match) throw new Error(`No highlight offset in: ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
};

const opacityOf = (element: HTMLElement) => Number.parseFloat(element.style.opacity || '0');

const pointer = (type: string, init: PointerEventInit = {}) =>
  new PointerEvent(type, { pointerType: 'mouse', bubbles: true, ...init });

beforeEach(() => {
  mockReduced.value = false;
  localStorage.clear();
  useUi.setState({ artworkTilt: true });
  frames = new Map();
  nextFrameId = 1;
  now = 0;
  renderCount = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames.delete(id);
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderPoster() {
  act(() => root.render(<Harness />));
  const poster = host.querySelector<HTMLDivElement>('[data-testid="poster"]')!;
  const target = host.querySelector<HTMLDivElement>('[data-testid="poster-tilt"]')!;
  const light = host.querySelector<HTMLDivElement>('[data-testid="poster-highlight"]')!;
  poster.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return { poster, target, light };
}

describe('artworkTiltAngles', () => {
  it('maps the pointer around the centre and clamps past the edges', () => {
    const rect = { left: 0, top: 0, width: 200, height: 200 };
    expect(artworkTiltAngles(100, 100, rect)).toEqual({ rotateX: 0, rotateY: 0 });
    expect(artworkTiltAngles(200, 0, rect)).toEqual({ rotateX: 7, rotateY: 7 });
    expect(artworkTiltAngles(0, 200, rect)).toEqual({ rotateX: -7, rotateY: -7 });
    expect(artworkTiltAngles(999, -999, rect)).toEqual({ rotateX: 7, rotateY: 7 });
    expect(artworkTiltAngles(100, 100, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });
});

describe('artworkHighlight', () => {
  it('normalizes and clamps the pointer position inside the artwork', () => {
    const rect = { left: 0, top: 0, width: 200, height: 200 };
    expect(artworkHighlightPoint(100, 100, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(artworkHighlightPoint(200, 0, rect)).toEqual({ x: 1, y: 0 });
    expect(artworkHighlightPoint(0, 200, rect)).toEqual({ x: 0, y: 1 });
    expect(artworkHighlightPoint(999, -999, rect)).toEqual({ x: 1, y: 0 });
    expect(artworkHighlightPoint(100, 100, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });

  it('scales the sheen position and intensity subtly with the cursor', () => {
    expect(artworkHighlightTransform(0.5, 0.5)).toBe('translate3d(0.00%, 0.00%, 0)');
    expect(artworkHighlightTransform(1, 0)).toBe('translate3d(50.00%, -50.00%, 0)');
    expect(artworkHighlightTransform(0, 1)).toBe('translate3d(-50.00%, 50.00%, 0)');
    expect(artworkHighlightTransform(2, -1)).toBe('translate3d(50.00%, -50.00%, 0)');

    const flat = artworkHighlightOpacity(0, 0);
    const edge = artworkHighlightOpacity(7, 0);
    const corner = artworkHighlightOpacity(7, 7);
    expect(flat).toBe(ARTWORK_HIGHLIGHT_MIN_OPACITY);
    expect(edge).toBeGreaterThan(flat);
    expect(corner).toBe(ARTWORK_HIGHLIGHT_MAX_OPACITY);
    expect(corner).toBeLessThanOrEqual(0.96);
    expect(artworkHighlightOpacity(-7, -7)).toBeCloseTo(corner, 5);

    expect(ARTWORK_HIGHLIGHT_GRADIENT).toContain('radial-gradient');
    expect(ARTWORK_HIGHLIGHT_GRADIENT).toContain('rgba(255, 255, 255, 0.22)');
    expect(ARTWORK_HIGHLIGHT_GRADIENT).toContain('rgba(255, 255, 255, 0)');
  });
});

describe('useArtworkTilt', () => {
  it('follows the cursor in every direction without re-rendering React', () => {
    const { poster, target, light } = renderPoster();
    expect(poster.dataset.tiltActive).toBe('true');
    const rendersBefore = renderCount;

    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 100, clientY: 100 })));
    expect(frames.size).toBe(1);
    stepFrame();
    expect(target.style.transform).toBe('perspective(900px) rotateX(0.00deg) rotateY(0.00deg)');

    const directions: [number, number, number, number][] = [
      [200, 100, 0, 7],
      [0, 100, 0, -7],
      [100, 0, 7, 0],
      [100, 200, -7, 0],
      [200, 0, 7, 7],
      [0, 200, -7, -7],
    ];
    for (const [clientX, clientY, rotateX, rotateY] of directions) {
      act(() => poster.dispatchEvent(pointer('pointermove', { clientX, clientY })));
      expect(frames.size).toBe(1);
      runUntilSettled();
      expect(anglesOf(target.style.transform)).toEqual({ x: rotateX, y: rotateY });
      expect(lightOffsetOf(light.style.transform)).toEqual({
        x: (clientX / 200 - 0.5) * 100,
        y: (clientY / 200 - 0.5) * 100,
      });
    }
    expect(renderCount).toBe(rendersBefore);
  });

  it('interpolates toward the pointer over frames with subtle rotational inertia', () => {
    const { poster, target } = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 100, clientY: 100 })));
    stepFrame();

    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 100 })));
    stepFrame();
    const first = anglesOf(target.style.transform).y;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(2); // eased, not snapped straight to 7

    let max = first;
    for (let i = 0; i < 120 && frames.size > 0; i++) {
      stepFrame();
      max = Math.max(max, anglesOf(target.style.transform).y);
    }
    // A light overshoot past the target is the spring's rotational inertia.
    expect(max).toBeGreaterThan(7);
    expect(max).toBeLessThan(7.5);
    expect(anglesOf(target.style.transform).y).toBeCloseTo(7, 2);
    expect(frames.size).toBe(0); // the loop rests once settled
    expect(target.style.willChange).toBe('transform');
  });

  it('coalesces rapid movement and responds to the latest target', () => {
    const { poster, target } = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 100, clientY: 100 })));
    stepFrame();
    runUntilSettled();
    expect(frames.size).toBe(0);

    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 150, clientY: 100 })));
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 100 })));
    expect(frames.size).toBe(1); // one loop, not one frame per event
    stepFrame();
    expect(anglesOf(target.style.transform).y).toBeGreaterThan(0);
    expect(anglesOf(target.style.transform).y).toBeLessThan(7);
    runUntilSettled();
    expect(anglesOf(target.style.transform).y).toBe(7);

    // Moving again restarts the loop from rest.
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 0, clientY: 100 })));
    expect(frames.size).toBe(1);
    runUntilSettled();
    expect(anglesOf(target.style.transform).y).toBe(-7);
  });

  it('smoothly returns to neutral and fades the highlight when the pointer leaves', () => {
    const { poster, target, light } = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 100 })));
    runUntilSettled();
    expect(anglesOf(target.style.transform).y).toBe(7);
    const highlightOpacity = opacityOf(light);
    expect(highlightOpacity).toBeGreaterThan(ARTWORK_HIGHLIGHT_MIN_OPACITY);

    act(() => poster.dispatchEvent(pointer('pointerleave', { clientX: 200, clientY: 100 })));
    expect(frames.size).toBe(1);
    expect(anglesOf(target.style.transform).y).toBe(7); // no instant snap
    expect(opacityOf(light)).toBe(highlightOpacity); // no instant vanish

    stepFrame();
    const mid = anglesOf(target.style.transform).y;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(7);
    const fading = opacityOf(light);
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(highlightOpacity);

    runUntilSettled();
    expect(target.style.transform).toBe('perspective(900px) rotateX(0deg) rotateY(0deg)');
    expect(frames.size).toBe(0);
    expect(target.style.willChange).toBe('');
    expect(light.style.opacity).toBe('0');
    expect(light.style.willChange).toBe('');

    // Pointer movement after leaving is ignored.
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 0, clientY: 100 })));
    expect(frames.size).toBe(0);
    expect(target.style.transform).toBe('perspective(900px) rotateX(0deg) rotateY(0deg)');
    expect(light.style.opacity).toBe('0');
  });

  it('glides a subtle white highlight under the cursor and follows the tilt', () => {
    const { poster, target, light } = renderPoster();
    expect(light.style.opacity).toBe('0');
    expect(lightOffsetOf(light.style.transform)).toEqual({ x: 0, y: 0 });

    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 100, clientY: 100 })));
    stepFrame();
    expect(opacityOf(light)).toBeGreaterThan(0);
    runUntilSettled();
    expect(lightOffsetOf(light.style.transform)).toEqual({ x: 0, y: 0 });
    const centerOpacity = opacityOf(light);
    expect(centerOpacity).toBeCloseTo(ARTWORK_HIGHLIGHT_MIN_OPACITY, 2);
    expect(frames.size).toBe(0);

    // Moving to the top-right corner eases the highlight there and brightens it slightly.
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 0 })));
    stepFrame();
    const midOffset = lightOffsetOf(light.style.transform);
    expect(midOffset.x).toBeGreaterThan(0);
    expect(midOffset.x).toBeLessThan(50);
    expect(midOffset.y).toBeLessThan(0);
    expect(midOffset.y).toBeGreaterThan(-50);
    expect(opacityOf(light)).toBeGreaterThan(centerOpacity);
    expect(opacityOf(light)).toBeLessThan(ARTWORK_HIGHLIGHT_MAX_OPACITY);

    runUntilSettled();
    expect(lightOffsetOf(light.style.transform)).toEqual({ x: 50, y: -50 });
    expect(opacityOf(light)).toBeCloseTo(ARTWORK_HIGHLIGHT_MAX_OPACITY, 2);
    expect(opacityOf(light)).toBeLessThanOrEqual(ARTWORK_HIGHLIGHT_MAX_OPACITY);
    expect(light.style.willChange).toBe('transform, opacity');
    expect(anglesOf(target.style.transform)).toEqual({ x: 7, y: 7 });
    expect(frames.size).toBe(0);
  });

  it('cancels a pending first frame when the pointer leaves before moving', () => {
    const { poster, target, light } = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(1);
    act(() => poster.dispatchEvent(pointer('pointerleave')));
    expect(frames.size).toBe(0);
    expect(target.style.transform).toBe('perspective(900px) rotateX(0deg) rotateY(0deg)');
    expect(light.style.opacity).toBe('0');
  });

  it('ignores touch pointers so taps and drags stay untouched', () => {
    const { poster, target, light } = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { pointerType: 'touch', clientX: 200, clientY: 0 })));
    act(() => poster.dispatchEvent(pointer('pointermove', { pointerType: 'touch', clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(target.style.transform).toBe('');
    expect(opacityOf(light)).toBe(0);
  });

  it('removes the interaction, stops the loop and clears styles when the setting is turned off', () => {
    const { poster, target, light } = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    stepFrames(4);
    expect(anglesOf(target.style.transform).y).toBeGreaterThan(0);
    expect(opacityOf(light)).toBeGreaterThan(0);

    act(() => useUi.setState({ artworkTilt: false }));
    expect(poster.dataset.tiltActive).toBe('false');
    expect(frames.size).toBe(0);
    expect(target.style.transform).toBe('');
    expect(target.style.transition).toBe('');
    expect(target.style.willChange).toBe('');
    expect(light.style.transform).toBe('');
    expect(light.style.opacity).toBe('');
    expect(light.style.willChange).toBe('');

    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(target.style.transform).toBe('');
    expect(light.style.opacity).toBe('');
  });

  it('keeps the highlight off with prefers-reduced-motion or non-artwork content', () => {
    mockReduced.value = true;
    const first = renderPoster();
    expect(first.poster.dataset.tiltActive).toBe('false');
    act(() => first.poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(first.target.style.transform).toBe('');
    expect(first.light.style.opacity).toBe('');
    expect(first.light.style.transform).toBe('');

    mockReduced.value = false;
    act(() => root.render(<Harness allowed={false} />));
    const poster = host.querySelector<HTMLDivElement>('[data-testid="poster"]')!;
    const target = host.querySelector<HTMLDivElement>('[data-testid="poster-tilt"]')!;
    const light = host.querySelector<HTMLDivElement>('[data-testid="poster-highlight"]')!;
    expect(poster.dataset.tiltActive).toBe('false');
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(target.style.transform).toBe('');
    expect(light.style.opacity).toBe('');
  });

  it('cancels the animation and clears tilt and highlight styles on unmount', () => {
    const { poster, target, light } = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    stepFrames(3);
    expect(frames.size).toBe(1);
    expect(opacityOf(light)).toBeGreaterThan(0);
    act(() => root.unmount());
    expect(frames.size).toBe(0);
    expect(target.style.transform).toBe('');
    expect(light.style.transform).toBe('');
    expect(light.style.opacity).toBe('');
    expect(light.style.willChange).toBe('');
    root = createRoot(host);
  });
});

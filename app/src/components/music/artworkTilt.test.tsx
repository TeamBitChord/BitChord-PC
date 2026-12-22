// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockReduced } = vi.hoisted(() => ({ mockReduced: { value: false } }));

vi.mock('@/data/spotify/canvas', () => ({
  useReducedMotion: () => mockReduced.value,
}));

import { useUi } from '@/state/ui';
import { artworkTiltAngles, useArtworkTilt } from './artworkTilt';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({ allowed = true }: { allowed?: boolean }) {
  const { ref, active } = useArtworkTilt<HTMLDivElement>(allowed);
  return <div ref={ref} data-testid="poster" data-tilt-active={active ? 'true' : 'false'} />;
}

let host: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;

const flushFrames = () =>
  act(() => {
    const pending = [...frames.entries()];
    frames.clear();
    for (const [, callback] of pending) callback(0);
  });

const pointer = (type: string, init: PointerEventInit = {}) =>
  new PointerEvent(type, { pointerType: 'mouse', bubbles: true, ...init });

beforeEach(() => {
  mockReduced.value = false;
  localStorage.clear();
  useUi.setState({ artworkTilt: true });
  frames = new Map();
  nextFrameId = 1;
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
  poster.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return poster;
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

describe('useArtworkTilt', () => {
  it('follows the cursor in every direction without re-rendering', () => {
    const poster = renderPoster();
    expect(poster.dataset.tiltActive).toBe('true');

    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 100, clientY: 100 })));
    expect(frames.size).toBe(1);
    flushFrames();
    expect(poster.style.transform).toBe('perspective(900px) rotateX(0.00deg) rotateY(0.00deg)');

    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 0 })));
    flushFrames();
    expect(poster.style.transform).toBe('perspective(900px) rotateX(7.00deg) rotateY(7.00deg)');

    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 0, clientY: 200 })));
    flushFrames();
    expect(poster.style.transform).toBe('perspective(900px) rotateX(-7.00deg) rotateY(-7.00deg)');

    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 200 })));
    flushFrames();
    expect(poster.style.transform).toBe('perspective(900px) rotateX(-7.00deg) rotateY(7.00deg)');
  });

  it('coalesces rapid movement into one frame and returns smoothly on leave', () => {
    const poster = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 100, clientY: 100 })));
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 150, clientY: 100 })));
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 100 })));
    expect(frames.size).toBe(1);
    flushFrames();
    expect(poster.style.transform).toContain('rotateY(7.00deg)');

    act(() => poster.dispatchEvent(pointer('pointerleave', { clientX: 200, clientY: 100 })));
    expect(poster.style.transform).toBe('perspective(900px) rotateX(0deg) rotateY(0deg)');
    expect(poster.style.transition).toContain('420ms');

    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 0, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(poster.style.transform).toBe('perspective(900px) rotateX(0deg) rotateY(0deg)');
  });

  it('cancels a pending frame when the pointer leaves', () => {
    const poster = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(1);
    act(() => poster.dispatchEvent(pointer('pointerleave')));
    expect(frames.size).toBe(0);
  });

  it('ignores touch pointers so taps and drags stay untouched', () => {
    const poster = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { pointerType: 'touch', clientX: 200, clientY: 0 })));
    act(() => poster.dispatchEvent(pointer('pointermove', { pointerType: 'touch', clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(poster.style.transform).toBe('');
  });

  it('removes the interaction and clears styles when the setting is turned off', () => {
    const poster = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    flushFrames();
    expect(poster.style.transform).toContain('rotateY(7.00deg)');

    act(() => useUi.setState({ artworkTilt: false }));
    expect(poster.dataset.tiltActive).toBe('false');
    expect(poster.style.transform).toBe('');
    expect(poster.style.transition).toBe('');
    expect(poster.style.willChange).toBe('');

    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    act(() => poster.dispatchEvent(pointer('pointermove', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(poster.style.transform).toBe('');
  });

  it('stays flat with prefers-reduced-motion', () => {
    mockReduced.value = true;
    const poster = renderPoster();
    expect(poster.dataset.tiltActive).toBe('false');
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(poster.style.transform).toBe('');
  });

  it('can be turned off for non-artwork content such as a music video', () => {
    act(() => root.render(<Harness allowed={false} />));
    const poster = host.querySelector<HTMLDivElement>('[data-testid="poster"]')!;
    expect(poster.dataset.tiltActive).toBe('false');
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(0);
    expect(poster.style.transform).toBe('');
  });

  it('cancels a pending frame and clears styles on unmount', () => {
    const poster = renderPoster();
    act(() => poster.dispatchEvent(pointer('pointerenter', { clientX: 200, clientY: 0 })));
    expect(frames.size).toBe(1);
    act(() => root.unmount());
    expect(frames.size).toBe(0);
    expect(poster.style.transform).toBe('');
    root = createRoot(host);
  });
});

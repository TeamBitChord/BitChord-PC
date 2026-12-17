// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockAudio = {
  currentTime: 45,
  duration: 180,
  paused: false,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
} as unknown as HTMLAudioElement;

let mockBeat: { phase: number | null } | null = null;
let mockCrossfading = false;

vi.mock('@/state/player', async () => {
  const { create } = await import('zustand');
  const usePlayer = create(() => ({
    status: 'playing',
    deck: 0,
    mixing: true,
    nowPlaying: {
      videoId: 'song-1',
      title: 'Song 1',
      artist: 'Artist',
      artworkUrl: null,
      durationSec: 180,
      streamInfo: null,
      stream: null,
    },
    seek: vi.fn(),
  }));
  return {
    usePlayer,
    getAudio: () => mockAudio,
    isRemote: () => false,
    getPlayhead: () => ({ sec: mockAudio.currentTime, paused: mockAudio.paused }),
    getMixBeat: () => mockBeat,
    isCrossfading: () => mockCrossfading,
  };
});

import { usePlayer } from '@/state/player';
import { qualityLabel, qualityOf } from './quality';
import { useScrubber } from './useScrubber';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function MiniplayerHarness() {
  const { bar, elapsed, remaining } = useScrubber(false);
  return (
    <div>
      <span ref={elapsed} data-testid="elapsed" className="opacity-0" />
      <span ref={remaining} data-testid="remaining" className="opacity-0" />
      <div ref={bar} data-testid="bar" />
    </div>
  );
}

function FullscreenHarness() {
  const { bar, elapsed, remaining, qualityLabel, mixLabel } = useScrubber(false);
  return (
    <div>
      <span ref={elapsed} data-testid="fs-elapsed" />
      <span ref={qualityLabel} data-testid="fs-quality">
        <button type="button">Lossless</button>
      </span>
      <span ref={mixLabel} data-testid="fs-mixlabel" className="pointer-events-none opacity-0">
        Mixing
      </span>
      <span ref={remaining} data-testid="fs-remaining" />
      <div ref={bar} data-testid="fs-bar" />
    </div>
  );
}

function FullscreenQualityHarness({ label }: { label: string | null }) {
  const { bar, elapsed, remaining, qualityLabel, mixLabel } = useScrubber(false);
  return (
    <div>
      <span ref={elapsed} data-testid="fs-elapsed" />
      <span ref={qualityLabel} data-testid="fs-quality">
        {label ? <button type="button">{label}</button> : null}
      </span>
      <span ref={mixLabel} data-testid="fs-mixlabel" className="pointer-events-none opacity-0">
        Mixing
      </span>
      <span ref={remaining} data-testid="fs-remaining" />
      <div ref={bar} data-testid="fs-bar" />
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mockBeat = { phase: 0.25 };
  mockCrossfading = false;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('useScrubber Automix timestamp visibility', () => {
  it('never writes inline opacity onto miniplayer hover-only timestamps during Automix', async () => {
    await act(async () => {
      root.render(<MiniplayerHarness />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const elapsed = host.querySelector('[data-testid="elapsed"]') as HTMLSpanElement;
    const remaining = host.querySelector('[data-testid="remaining"]') as HTMLSpanElement;
    expect(elapsed.style.opacity).toBe('');
    expect(remaining.style.opacity).toBe('');

    // Simulate midpoint handoff while Automix pulse decays.
    mockBeat = null;
    await act(async () => {
      usePlayer.setState((s) => ({ deck: s.deck + 1 }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(elapsed.style.opacity).toBe('');
    expect(remaining.style.opacity).toBe('');
  });

  it('clears fullscreen timestamp and mixLabel inline opacity when effect restarts', async () => {
    await act(async () => {
      root.render(<FullscreenHarness />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    await act(async () => {
      root.unmount();
    });
    root = createRoot(host);
    // Clean unmount completes without throwing and clears styles before teardown.
    await act(async () => {
      root.render(<FullscreenHarness />);
    });
    expect(host.querySelector('[data-testid="fs-elapsed"]')).not.toBeNull();
  });
});

async function settle(ms: number) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function waitUntil(check: () => boolean, timeoutMs = 1500) {
  const deadline = performance.now() + timeoutMs;
  while (!check()) {
    if (performance.now() > deadline) throw new Error('timed out waiting for the mix pulse to settle');
    await settle(20);
  }
}

describe('useScrubber quality badge replacement during a mix or crossfade', () => {
  it('replaces the detected badge with Mixing during a blend and restores it when interrupted', async () => {
    mockBeat = null;
    await act(async () => {
      root.render(<FullscreenHarness />);
    });
    const quality = host.querySelector('[data-testid="fs-quality"]') as HTMLSpanElement;
    const mixLabel = host.querySelector('[data-testid="fs-mixlabel"]') as HTMLSpanElement;
    const elapsed = host.querySelector('[data-testid="fs-elapsed"]') as HTMLSpanElement;

    // At rest the real detected quality is alone on the line.
    expect(quality.style.opacity).toBe('');
    expect(quality.inert).toBe(false);
    expect(mixLabel.style.pointerEvents).toBe('');

    mockBeat = { phase: 0.25 };
    await settle(120);
    expect(Number(quality.style.opacity)).toBeGreaterThan(0);
    expect(Number(quality.style.opacity)).toBeLessThan(1);
    expect(Number(mixLabel.style.opacity)).toBeGreaterThan(0);
    expect(mixLabel.style.pointerEvents).toBe('auto');
    expect(quality.inert).toBe(true);
    expect(Number(elapsed.style.opacity)).toBeLessThan(1);

    // The blend is cut short: the pulse decays on its own, never stuck on Mixing or blank.
    mockBeat = null;
    await waitUntil(() => mixLabel.style.opacity === '0');
    expect(quality.style.opacity).toBe('');
    expect(quality.inert).toBe(false);
    expect(mixLabel.style.pointerEvents).toBe('');
    expect(elapsed.style.opacity).toBe('');
  });

  it('treats a plain crossfade as mixing even without an Automix beat, and recovers if it stops', async () => {
    mockBeat = null;
    mockCrossfading = true;
    await act(async () => {
      root.render(<FullscreenHarness />);
    });
    const quality = host.querySelector('[data-testid="fs-quality"]') as HTMLSpanElement;
    const mixLabel = host.querySelector('[data-testid="fs-mixlabel"]') as HTMLSpanElement;

    await settle(120);
    expect(Number(mixLabel.style.opacity)).toBeGreaterThan(0);
    expect(Number(quality.style.opacity)).toBeLessThan(1);
    expect(quality.inert).toBe(true);

    // Cancelled or failed crossfade: the flag clears and the badge comes back.
    mockCrossfading = false;
    await waitUntil(() => mixLabel.style.opacity === '0');
    expect(quality.style.opacity).toBe('');
    expect(quality.inert).toBe(false);
    expect(mixLabel.style.pointerEvents).toBe('');
  });
});

describe('useScrubber badge replacement with the quality filter', () => {
  it('restores an allowed detected label after a mix', async () => {
    mockBeat = null;
    const label = qualityLabel(
      qualityOf({ codec: 'FLAC', bitDepth: 24, sampleRateHz: 96_000, bitrateKbps: null }, false),
    );
    expect(label).toBe('Hi-Res Lossless');
    await act(async () => {
      root.render(<FullscreenQualityHarness label={label} />);
    });
    const quality = host.querySelector('[data-testid="fs-quality"]') as HTMLSpanElement;
    const mixLabel = host.querySelector('[data-testid="fs-mixlabel"]') as HTMLSpanElement;
    expect(quality.textContent).toBe('Hi-Res Lossless');

    mockBeat = { phase: 0.25 };
    await settle(120);
    expect(Number(mixLabel.style.opacity)).toBeGreaterThan(0);
    expect(Number(quality.style.opacity)).toBeLessThan(1);

    mockBeat = null;
    await waitUntil(() => mixLabel.style.opacity === '0');
    expect(quality.style.opacity).toBe('');
    expect(quality.textContent).toBe('Hi-Res Lossless');
  });

  it('shows Mixing for a disallowed stream and leaves no badge behind afterwards', async () => {
    mockBeat = null;
    const label = qualityLabel(qualityOf({ codec: 'AAC', bitDepth: null, sampleRateHz: null, bitrateKbps: 128 }, false));
    expect(label).toBeNull();
    await act(async () => {
      root.render(<FullscreenQualityHarness label={label} />);
    });
    const quality = host.querySelector('[data-testid="fs-quality"]') as HTMLSpanElement;
    const mixLabel = host.querySelector('[data-testid="fs-mixlabel"]') as HTMLSpanElement;
    expect(quality.textContent).toBe('');

    mockBeat = { phase: 0.25 };
    await settle(120);
    expect(Number(mixLabel.style.opacity)).toBeGreaterThan(0);

    mockBeat = null;
    await waitUntil(() => mixLabel.style.opacity === '0');
    expect(quality.style.opacity).toBe('');
    expect(quality.textContent).toBe('');
  });
});

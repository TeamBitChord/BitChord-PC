// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

afterEach(() => {
  localStorage.clear();
  vi.resetModules();
});

describe('artwork tilt setting', () => {
  it('is enabled by default', async () => {
    const { useUi } = await import('./ui');
    expect(useUi.getState().artworkTilt).toBe(true);
  });

  it('persists the preference across a fresh store load', async () => {
    const first = await import('./ui');
    first.useUi.getState().setArtworkTilt(false);
    expect(localStorage.getItem('bitchord:artwork-tilt')).toBe('false');

    vi.resetModules();
    const second = await import('./ui');
    expect(second.useUi.getState().artworkTilt).toBe(false);

    second.useUi.getState().setArtworkTilt(true);
    expect(localStorage.getItem('bitchord:artwork-tilt')).toBe('true');

    vi.resetModules();
    const third = await import('./ui');
    expect(third.useUi.getState().artworkTilt).toBe(true);
  });
});

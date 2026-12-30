// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockConfigGet, mockConfigSet } = vi.hoisted(() => ({
  mockConfigGet: vi.fn(),
  mockConfigSet: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/desktop', () => ({
  desktop: {
    config: {
      get: (...args: unknown[]) => mockConfigGet(...args),
      set: (...args: unknown[]) => mockConfigSet(...args),
    },
  },
}));

import { startConfigSync } from './desktopConfigSync';
import { usePlayer } from './state/player';

beforeEach(() => {
  localStorage.clear();
  mockConfigGet.mockReset();
  mockConfigGet.mockResolvedValue({});
  mockConfigSet.mockClear();
  usePlayer.setState({ instantSongSwitch: true });
});

describe('desktopConfigSync Instant Song Switch', () => {
  it('mirrors the setting into desktop settings and keeps it updated', async () => {
    const stop = startConfigSync();
    expect(mockConfigSet).toHaveBeenCalledWith({
      player: expect.objectContaining({ instantSongSwitch: true }),
    });

    mockConfigSet.mockClear();
    usePlayer.getState().setInstantSongSwitch(false);
    expect(mockConfigSet).toHaveBeenCalledWith({
      player: expect.objectContaining({ instantSongSwitch: false }),
    });

    stop?.();
  });
});

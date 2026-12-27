// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

let resolveGet: (saved: Record<string, unknown>) => void;
let configGet: ReturnType<typeof vi.fn<() => Promise<Record<string, unknown>>>>;
let configSet: ReturnType<typeof vi.fn<(patch: Record<string, unknown>) => Promise<Record<string, unknown>>>>;

vi.mock('./desktop', () => ({
  desktop: {
    config: {
      get: () => configGet(),
      set: (patch: Record<string, unknown>) => configSet(patch),
    },
  },
}));

import { startConfigSync } from './desktopConfigSync';
import { useHomeLayout } from './data/homeLayout';
import { usePlayer } from './state/player';

const savedSections = [{ key: 'recents', title: 'Recents', visible: false }];

beforeEach(() => {
  localStorage.clear();
  useHomeLayout.getState().reset();
  usePlayer.getState().hydrateSettings({ hideRecents: false, hideTopPicks: false, hideHomeMoods: false });
  configSet = vi.fn(async () => ({}));
  configGet = vi.fn(() => new Promise<Record<string, unknown>>((resolve) => { resolveGet = resolve; }));
});

describe('desktopConfigSync', () => {
  it('reads saved config before pushing, hydrates hide flags and the homeLayout sections shape', async () => {
    const off = startConfigSync();
    expect(off).toBeDefined();
    // Nothing is pushed before the saved file is read.
    expect(configSet).not.toHaveBeenCalled();

    await actFlush(() =>
      resolveGet({
        player: { hideRecents: true, hideTopPicks: true, hideHomeMoods: true, preferMusicOnly: true },
        homeLayout: { sections: savedSections },
      }),
    );

    expect(usePlayer.getState().hideRecents).toBe(true);
    expect(usePlayer.getState().hideTopPicks).toBe(true);
    expect(usePlayer.getState().hideHomeMoods).toBe(true);
    expect(usePlayer.getState().preferMusicOnly).toBe(true);
    expect(useHomeLayout.getState().layout.sections).toEqual(savedSections);

    const patches = configSet.mock.calls.map(([patch]) => patch);
    expect(patches.some((p) => {
      const player = p.player as Record<string, unknown> | undefined;
      return player?.hideTopPicks === true && player?.hideRecents === true;
    })).toBe(true);
    expect(patches.some((p) => JSON.stringify(p.homeLayout) === JSON.stringify({ sections: savedSections }))).toBe(true);

    // A later toggle is pushed back to the config file.
    configSet.mockClear();
    usePlayer.getState().setHideHomeMoods(false);
    expect(configSet).toHaveBeenCalledWith(expect.objectContaining({ player: expect.objectContaining({ hideHomeMoods: false }) }));
    off?.();
  });

  it('pushes defaults when the config file cannot be read', async () => {
    configGet.mockRejectedValueOnce(new Error('missing'));
    const off = startConfigSync();
    await actFlush(() => {});
    expect(configSet.mock.calls.some(([p]) => (p.player as Record<string, unknown> | undefined)?.hideTopPicks === false)).toBe(true);
    off?.();
  });
});

async function actFlush(run: () => void) {
  run();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

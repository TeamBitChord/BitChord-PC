// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHomeShelves } from './home/layout';

const cfg = vi.hoisted(() => ({ saved: {} as Record<string, unknown>, set: vi.fn(async (_: unknown) => {}) }));
vi.mock('./desktop', () => ({ desktop: { config: { get: async () => cfg.saved, set: cfg.set } } }));

const { startConfigSync } = await import('./desktopConfigSync');
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  localStorage.clear();
  cfg.set.mockClear();
  useHomeShelves.setState({ order: [], disabled: [], seen: [], present: [] });
});

describe('desktop config: Home shelves', () => {
  it('restores the saved Home layout on start', async () => {
    cfg.saved = { home: { order: ['t:b', 't:a'], disabled: ['t:c'], seen: [{ id: 't:a', title: 'A', strapline: null, browseId: null }] } };
    const stop = startConfigSync();
    await flush();
    expect(useHomeShelves.getState()).toMatchObject({ order: ['t:b', 't:a'], disabled: ['t:c'] });
    expect(useHomeShelves.getState().seen.map((e) => e.id)).toEqual(['t:a']);
    stop?.();
  });

  it('ignores a malformed entry', async () => {
    cfg.saved = { home: 'nonsense' };
    useHomeShelves.setState({ order: ['t:a'] });
    const stop = startConfigSync();
    await flush();
    expect(useHomeShelves.getState().order).toEqual(['t:a']);
    stop?.();
  });

  it('saves the layout when it changes', async () => {
    cfg.saved = {};
    const stop = startConfigSync();
    await flush();
    useHomeShelves.getState().setEnabled('t:a', false);
    expect(cfg.set).toHaveBeenCalledWith({ home: { order: [], disabled: ['t:a'], seen: [] } });
    stop?.();
  });
});

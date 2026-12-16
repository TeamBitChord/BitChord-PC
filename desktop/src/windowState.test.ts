import { describe, expect, it } from 'vitest';
import { readWindowState } from './windowState';

const display = { x: 0, y: 0, width: 1440, height: 900 };
const bounds = { x: 100, y: 80, width: 900, height: 600 };

describe('desktop window restoration', () => {
  it('keeps both modes so leaving full screen can return to maximized', () => {
    const saved = { maximized: true, fullscreen: true, bounds };
    expect(readWindowState(saved, [display])).toEqual(saved);
  });

  it('ignores malformed settings and disconnected monitors', () => {
    expect(readWindowState(null, [display])).toEqual({ maximized: false, fullscreen: false });
    expect(readWindowState({ bounds: { ...bounds, x: -1800 }, fullscreen: true }, [display]))
      .toEqual({ maximized: false, fullscreen: true });
    expect(readWindowState({ bounds: { ...bounds, width: -1 } }, [display]).bounds).toBeUndefined();
  });

  it('keeps a smaller work area accessible', () => {
    const saved = { bounds: { ...bounds, x: 1250, y: 700 } };
    expect(readWindowState(saved, [display]).bounds).toEqual({ ...bounds, x: 540, y: 300 });
  });
});

// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { claimVideoSurface, useVideo } from './video';

afterEach(() => {
  useVideo.setState({ surfaces: 0, fullSurfaces: 0, videoId: null, heights: [], activeHeight: null, displayHeight: 0 });
});

describe('video surface modes', () => {
  it('tracks mini vs full surfaces separately so miniplayer stays capped until full screen claims', () => {
    const miniHost = document.createElement('div');
    const fullHost = document.createElement('div');

    const releaseMini = claimVideoSurface(miniHost, 'cover', 'mini');
    expect(useVideo.getState().surfaces).toBe(1);
    expect(useVideo.getState().fullSurfaces).toBe(0);

    const releaseFull = claimVideoSurface(fullHost, 'contain', 'full');
    expect(useVideo.getState().surfaces).toBe(2);
    expect(useVideo.getState().fullSurfaces).toBe(1);
    expect(fullHost.querySelector('video')).not.toBeNull();

    releaseFull();
    expect(useVideo.getState().surfaces).toBe(1);
    expect(useVideo.getState().fullSurfaces).toBe(0);
    expect(miniHost.querySelector('video')).not.toBeNull();

    releaseMini();
    expect(useVideo.getState().surfaces).toBe(0);
    expect(useVideo.getState().fullSurfaces).toBe(0);
    expect(miniHost.querySelector('video')).toBeNull();
  });

  it("knows the new front surface's height by the time its claim is counted", () => {
    const sized = (height: number) => {
      const host = document.createElement('div');
      host.getBoundingClientRect = () => ({ height }) as DOMRect;
      return host;
    };
    const releaseMini = claimVideoSurface(sized(34), 'cover', 'mini');
    expect(useVideo.getState().displayHeight).toBe(34);

    let seen = -1;
    const unsubscribe = useVideo.subscribe((state, previous) => {
      if (state.fullSurfaces > previous.fullSurfaces) seen = state.displayHeight;
    });
    const releaseFull = claimVideoSurface(sized(820), 'contain', 'full');
    unsubscribe();
    expect(seen).toBe(820 * (window.devicePixelRatio || 1));

    releaseFull();
    expect(useVideo.getState().displayHeight).toBe(34);
    releaseMini();
  });
});

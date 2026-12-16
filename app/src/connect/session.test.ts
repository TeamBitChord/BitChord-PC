// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Track } from '@/data/music/types';
import { windowOf } from './session';

const t = (videoId: string): Track => ({ videoId, title: videoId, artists: [], album: null, durationSec: null, explicit: false, thumbnail: null, index: null, plays: null });

// A phone can't play a file on this computer, so it is never handed one.
describe('windowOf', () => {
  it('leaves Local Music files out, and counts the playing track among what is left', () => {
    const w = windowOf([t('local:x'), t('aaaaaaaaaaa'), t('local:y'), t('bbbbbbbbbbb'), t('local:z')], 3);
    expect(w.tracks.map((x) => x.id)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(w.index).toBe(1);
  });

  it('has no place for a playing Local Music file', () => {
    expect(windowOf([t('aaaaaaaaaaa'), t('local:x')], 1).index).toBe(-1);
  });
});

// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { TransformedLyrics } from '../convert';
import type { RendererClock } from './clock';
import LyricsRenderer from './renderer';

const clock: RendererClock = {
  timestamp: () => 0,
  seekTo: () => {},
  onStep: () => () => {},
};

function mixedDirectionLyrics(): TransformedLyrics {
  return {
    Type: 'Syllable',
    StartTime: 0,
    EndTime: 10,
    NaturalAlignment: 'Right',
    Language: 'urd',
    Content: [
      {
        Type: 'Vocal',
        OppositeAligned: false,
        Lead: {
          StartTime: 0,
          EndTime: 5,
          Syllables: [{ Text: 'तेरे', StartTime: 0, EndTime: 5, IsPartOfWord: false }],
        },
      },
      {
        Type: 'Vocal',
        OppositeAligned: false,
        Lead: {
          StartTime: 5,
          EndTime: 10,
          Syllables: [{ Text: 'تیرے', StartTime: 5, EndTime: 10, IsPartOfWord: false }],
        },
      },
    ],
  };
}

describe('LyricsRenderer direction', () => {
  it('keeps each vocal on its own script direction inside a right-aligned song', () => {
    const host = document.createElement('div');
    const renderer = new LyricsRenderer(host, mixedDirectionLyrics(), false, clock);
    try {
      const groups = [...host.querySelectorAll('.VocalsGroup')] as HTMLElement[];
      expect(groups.map((group) => group.style.direction)).toEqual(['ltr', 'rtl']);
    } finally {
      renderer.Destroy();
    }
  });
});

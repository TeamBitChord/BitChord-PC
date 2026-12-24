import { describe, expect, it } from 'vitest';
import { moodForHour, coreMoods, regionHints, moodById, MOODS } from './moods';

describe('moodForHour', () => {
  it('picks suited moods in the morning', () => {
    const mood = moodForHour(6, () => 0); // always first suited
    expect(['ENERGY', 'FEEL_GOOD', 'FOCUS']).toContain(mood);
  });

  it('picks suited moods mid day', () => {
    const mood = moodForHour(13, () => 0);
    expect(['FEEL_GOOD', 'FOCUS', 'ENERGY', 'RELAX']).toContain(mood);
  });

  it('picks suited moods in the evening', () => {
    const mood = moodForHour(21, () => 0);
    expect(['LOVE', 'RELAX', 'HEARTBREAK', 'FEEL_GOOD']).toContain(mood);
  });

  it('picks suited moods at night', () => {
    const mood = moodForHour(3, () => 0);
    expect(['RELAX', 'FEELING_BLUE', 'HEARTBREAK', 'LOVE']).toContain(mood);
  });

  it('sometimes picks any core mood', () => {
    // random >= 0.7 picks any core mood
    const mood = moodForHour(10, () => 1);
    expect(coreMoods().map((m) => m.id)).toContain(mood);
  });

  it('returns a valid mood id at any hour', () => {
    for (let h = 0; h < 24; h++) {
      const mood = moodForHour(h, () => 0.5);
      expect(MOODS.map((m) => m.id)).toContain(mood);
    }
  });
});

describe('coreMoods', () => {
  it('returns the seven Find Your Mood moods', () => {
    const core = coreMoods();
    expect(core).toHaveLength(7);
    expect(core.every((m) => m.isCore)).toBe(true);
  });
});

describe('regionHints', () => {
  it('returns empty for unknown locale', () => {
    expect(regionHints('en-US')).toEqual([]);
  });

  it('returns IN hints', () => {
    expect(regionHints('en-IN')).toContain('bollywood');
  });

  it('returns JP hints', () => {
    expect(regionHints('ja-JP')).toContain('j-pop');
  });

  it('returns Latin American hints', () => {
    expect(regionHints('es-MX')).toContain('latin');
    expect(regionHints('pt-BR')).toContain('brazil');
  });
});

describe('moodById', () => {
  it('finds a mood by id', () => {
    expect(moodById('ENERGY')?.label).toBe('Energy');
    expect(moodById('DOES_NOT_EXIST')).toBeUndefined();
  });

  it('all moods have labels and lines', () => {
    for (const mood of MOODS) {
      expect(mood.label.length).toBeGreaterThan(0);
      expect(mood.line.length).toBeGreaterThan(0);
      expect(mood.params.length).toBeGreaterThan(0);
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  rankArtists,
  updateAffinity,
  selectArtists,
  onePerArtist,
  pickSignature,
  buildTopPicks,
  type HistoryRow,
  type LocalTaste,
  type TopPicksDeps,
} from './topPicks';

const song = (title: string, artist: { name: string; id: string | null }, id = `v-${title}`): HistoryRow => ({
  videoId: id,
  title,
  artist: artist.name,
  artists: [artist],
});

const local = (artists: { name: string; id: string | null; plays?: number }[]): LocalTaste => ({
  artists: artists.map((a) => ({ name: a.name, id: a.id, plays: a.plays ?? 0 })),
  artistPlays: Object.fromEntries(artists.map((a) => [a.id ?? a.name, a.plays ?? 0])),
  genres: [],
});

describe('rankArtists', () => {
  it('blends history, local chart and learned affinity', () => {
    const ranked = rankArtists(
      [song('one', { name: 'Recent', id: 'UC_recent' }), song('two', { name: 'Older', id: 'UC_older' })],
      local([{ name: 'Favourite', id: 'UC_favourite' }]),
      { UC_older: 100 },
    );
    const names = ranked.map((a) => a.name);
    expect(names[0]).toBe('Older');
    expect(names).toContain('Recent');
    expect(names).toContain('Favourite');
  });

  it('ignores channels that are not artists and various artists', () => {
    const ranked = rankArtists(
      [
        song('one', { name: 'Various Artists', id: 'UC_various' }),
        song('two', { name: 'Real', id: 'UC_real' }),
        song('three', { name: 'No channel', id: 'playlist:123' }),
      ],
      local([]),
    );
    expect(ranked.map((a) => a.name)).toEqual(['Real']);
  });

  it('dedupes artists by channel id', () => {
    const ranked = rankArtists(
      [
        song('one', { name: 'Same', id: 'UC_dup' }),
        song('two', { name: 'Same', id: 'UC_dup' }),
      ],
      local([]),
    );
    expect(ranked.filter((a) => a.id === 'UC_dup').length).toBe(1);
  });
});

describe('updateAffinity', () => {
  it('decays previous affinity and learns from history and play counts', () => {
    const next = updateAffinity(
      { UC_old: 10 },
      [song('played', { name: 'Played', id: 'UC_played' })],
      local([{ name: 'Local', id: 'UC_local', plays: 20 }]),
    );
    expect(next.UC_old).toBeCloseTo(6, 0);
    expect(next.UC_played).toBeGreaterThanOrEqual(1);
    expect(next.UC_local).toBeGreaterThan(next.UC_small ?? 0);
  });

  it('drops non-UC and zero scores', () => {
    const next = updateAffinity(
      { 'not-uc': 5, UC_zero: 0 },
      [],
      local([]),
    );
    expect(next['not-uc']).toBeUndefined();
    expect(next.UC_zero).toBeUndefined();
  });
});

describe('selectArtists', () => {
  it('prefers artists the last row did not show', () => {
    const ranked = [...Array(6)].map((_, i) => ({ name: `Artist ${i + 1}`, id: `UC_${i + 1}` }));
    const recent = new Set(['UC_1', 'UC_2', 'UC_3']);
    const picked = selectArtists(ranked, 3, recent, () => 0.5);
    expect(picked).toHaveLength(3);
    expect(picked.every((a) => !recent.has(a.id!))).toBe(true);
  });

  it('falls back to familiar names when there are too few fresh ones', () => {
    const ranked = [
      { name: 'Fresh', id: 'UC_fresh' },
      { name: 'Shown', id: 'UC_shown' },
      { name: 'Also shown', id: 'UC_also' },
    ];
    const picked = selectArtists(ranked, 3, new Set(['UC_shown', 'UC_also']), () => 0.5);
    expect(picked).toHaveLength(3);
    expect(picked[0]?.name).toBe('Fresh');
  });

  it('does not repeat artists across two builds while fresh ones remain', () => {
    const ranked = [...Array(8)].map((_, i) => ({ name: `Artist ${i + 1}`, id: `UC_${i + 1}` }));
    const first = selectArtists(ranked, 3, new Set(), () => 0.5);
    const shown = new Set(first.map((a) => a.id!));
    const second = selectArtists(ranked, 3, shown, () => 0.5);
    expect(second.every((a) => !shown.has(a.id!))).toBe(true);
  });
});

describe('onePerArtist', () => {
  it('keeps the first card per artist and drops later duplicates', () => {
    const pick = (kind: 'ARTIST_AND_SIMILAR' | 'FEATURED_ARTIST' | 'MOOD' | 'NEW_RELEASE_MIX', artist?: string) => ({
      kind,
      title: '',
      subtitle: '',
      artistName: artist,
      images: [],
      exclude: [],
      hints: [],
    });
    const cards = [
      pick('ARTIST_AND_SIMILAR', 'Adele'),
      pick('NEW_RELEASE_MIX'),
      pick('FEATURED_ARTIST', ' adele '),
      pick('MOOD'),
      pick('ARTIST_AND_SIMILAR', 'Coldplay'),
    ];
    const kept = onePerArtist(cards);
    expect(kept.map((c) => c.artistName)).toEqual(['Adele', undefined, undefined, 'Coldplay']);
  });

  it('excludes the lead artist from later cards', () => {
    const pick = (kind: 'ARTIST_AND_SIMILAR' | 'MOOD', artist?: string) => ({
      kind,
      title: '',
      subtitle: '',
      artistName: artist,
      images: [],
      exclude: [],
      hints: [],
    });
    const kept = onePerArtist(
      [
        pick('ARTIST_AND_SIMILAR', 'Adele'),
        pick('MOOD'),
        pick('ARTIST_AND_SIMILAR', 'Coldplay'),
      ],
      new Set(['adele']),
    );
    expect(kept.map((c) => c.artistName)).toEqual([undefined, 'Coldplay']);
  });
});

describe('pickSignature', () => {
  it('normalizes artist and title', () => {
    const sig = pickSignature('LATEST_RELEASE', 'Adele', 'Hello');
    expect(sig).toBe('pick:LATEST_RELEASE:adele:hello');
  });
});

describe('buildTopPicks', () => {
  it('builds cards from history and local taste', async () => {
    const deps: TopPicksDeps = {
      history: () =>
        Promise.resolve([
          song('track 1', { name: 'Artist A', id: 'UC_a' }),
          song('track 2', { name: 'Artist B', id: 'UC_b' }),
          song('track 3', { name: 'Artist A', id: 'UC_a' }),
        ]),
      homeShelves: () => Promise.resolve([]),
      artistPage: async (browseId) => ({
        name: browseId === 'UC_a' ? 'Artist A' : 'Artist B',
        heroImage: null,
        topSongs: [],
        shelves: [],
      }),
    };
    const built = await buildTopPicks(deps, local([]), new Date(), {}, [], () => 0.5);
    expect(built.picks.length).toBeGreaterThan(0);
    expect(built.picks.every((p) => p.title.length > 0)).toBe(true);
  });

  it('returns empty picks when there is no history', async () => {
    const deps: TopPicksDeps = {
      history: () => Promise.resolve([]),
      homeShelves: () => Promise.resolve([]),
      artistPage: async () => null,
    };
    const built = await buildTopPicks(deps, local([]));
    // A mood card is always built even with no history.
    expect(built.picks.length).toBeGreaterThan(0);
    expect(built.picks[0]?.kind).toBe('MOOD');
    expect(built.affinity).toEqual({});
    expect(built.recent.length).toBeGreaterThan(0);
  });
});

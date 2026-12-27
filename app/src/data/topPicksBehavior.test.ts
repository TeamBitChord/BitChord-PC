// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mood } from '@/lib/moods';
import { moodById } from '@/lib/moods';
import {
  cardText,
  buildTopPicks,
  loadTopPicks,
  loadStoredTopPicks,
  pickSignature,
  topPickQueue,
  topPicksSlot,
  type HistoryRow,
  type LocalTaste,
  type TopPick,
  type TopPicksDeps,
} from './topPicks';
import { photoFor, matchKey, titleKey, sharesTitles, isArtistPhoto, catalogueKeys, titlesOf } from './appleArtistPhotos';
import type { Track } from './music/types';

const FACE = 'https://is1-ssl.mzstatic.com/image/thumb/Features/v1/artist.jpg';
const RELATED = 'https://is1-ssl.mzstatic.com/image/thumb/AMCArtistImages/v1/related.jpg';
const COVER = 'https://i.ytimg.com/vi/abc/hqdefault.jpg';

const track = (videoId: string, title: string, artist: string, id: string | null = null): Track => ({
  videoId,
  title,
  artists: [{ name: artist, id }],
  album: null,
  durationSec: 180,
  explicit: false,
  thumbnail: COVER,
  index: null,
  plays: null,
});

const row = (videoId: string, title: string, artist: string, id: string): HistoryRow => ({
  videoId,
  title,
  artist,
  artists: [{ name: artist, id }],
  artistId: id,
});

const local: LocalTaste = {
  artists: [],
  songs: [],
  genres: ['indie pop'],
  artistPlays: {},
};

function mixes() {
  return [
    { title: 'My Supermix', browseId: 'VLRDTMAKsupermix', subtitle: 'Made for you' },
    { title: 'Discover Mix', browseId: 'VLRDTMAKdiscover' },
    { title: 'New Release Mix', browseId: 'VLRDTMAKnew', subtitle: 'Fresh releases' },
  ];
}

function artistPages(): TopPicksDeps['artistPage'] {
  return async (browseId) => {
    const name = { UC_a: 'Alpha', UC_b: 'Beta', UC_c: 'Gamma', UC_rel: 'Delta' }[browseId] ?? 'Unknown';
    return {
      name,
      heroImage: null,
      topSongs: [track(`song-${browseId}`, `${name} Song`, name, browseId)],
      shelves: [
        {
          title: 'Albums',
          items: [{ title: `${name} Latest`, subtitle: 'Single • 2026', browseId: `MPRE${browseId}`, thumbnail: COVER }],
        },
        {
          title: 'Fans might also like',
          items: [
            { title: 'Delta', browseId: 'UC_rel' },
            { title: 'Alpha', browseId: 'UC_a' },
          ],
        },
      ],
      radio: { playlistId: `RDEM${browseId}`, videoId: `song-${browseId}`, params: 'wAEB' },
      shuffle: { playlistId: `RDAO${browseId}`, videoId: `song-${browseId}`, params: 'wAEB8gECGAE=' },
      monthlyListenerCount: '206M monthly audience',
      subscriberCountText: '5.43M',
    };
  };
}

function deps(overrides: Partial<TopPicksDeps> = {}): TopPicksDeps {
  return {
    history: async () => [row('v1', 'One', 'Alpha', 'UC_a'), row('v2', 'Two', 'Beta', 'UC_b'), row('v3', 'Three', 'Gamma', 'UC_c')],
    homeShelves: async () => [{ title: 'Mixed for you', items: mixes() }],
    artistPage: artistPages(),
    applePhoto: async (name) => (name === 'Delta' ? RELATED : FACE),
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('Top Picks cards and Android rules', () => {
  it('builds a lead release, artist cards with Apple photos, real mixes and a hinted mood', async () => {
    const built = await buildTopPicks(deps(), local, new Date('2026-10-21T21:00:00'), {}, [], () => 0.01, 'Ada Lovelace');
    const byKind = (kind: TopPick['kind']) => built.picks.filter((p) => p.kind === kind);

    expect(byKind('LATEST_RELEASE')).toHaveLength(1);
    expect(byKind('LATEST_RELEASE')[0]?.images).toEqual([COVER]);
    expect(byKind('PERSONAL_STATION')[0]?.watch?.playlistId).toBe('RDTMAKsupermix');
    expect(byKind('NEW_RELEASE_MIX')[0]?.title).toBe('New Release Mix');
    expect(byKind('DISCOVERY_STATION')[0]?.watch?.playlistId).toBe('RDTMAKdiscover');
    expect(byKind('MOOD')[0]?.hints).toContain('indie pop');

    const similar = byKind('ARTIST_AND_SIMILAR');
    expect(similar.length).toBeGreaterThan(0);
    expect(similar[0]?.images[0]).toBe(FACE);
    expect(similar[0]?.watch?.playlistId).toMatch(/^RDEM/);
    for (const card of similar) {
      expect(cardText(card, 'Ada Lovelace').eyebrow).toBe(`Featuring ${card.artistName}`);
      expect(cardText(card, 'Ada Lovelace').title).toBe(`${card.artistName} & Similar Artists`);
    }

    const featured = byKind('FEATURED_ARTIST')[0];
    expect(featured?.subtitle).toBe('206M monthly audience');
    expect(featured?.watch?.playlistId).toMatch(/^RDAO/);
    expect(featured?.images).toEqual([FACE]);

    expect(cardText(byKind('PERSONAL_STATION')[0]!, 'Ada Lovelace').title).toBe('Ada’s Station');
    expect(cardText(byKind('PERSONAL_STATION')[0]!, null).title).toBe('Your Station');
    expect(cardText(byKind('MOOD')[0]!, null).eyebrow).toBe('Mood for You');
    expect(built.recent).toContain(pickSignature('LATEST_RELEASE', byKind('LATEST_RELEASE')[0]!.artistName ?? '', byKind('LATEST_RELEASE')[0]!.title));
  });

  it('requires an Apple photo and a radio/shuffle before showing artist cards', async () => {
    const built = await buildTopPicks(
      deps({ applePhoto: async () => null }),
      local,
      new Date('2026-10-21T10:00:00'),
      {},
      [],
      () => 0.01,
    );
    expect(built.picks.some((p) => p.kind === 'ARTIST_AND_SIMILAR')).toBe(false);
    expect(built.picks.some((p) => p.kind === 'FEATURED_ARTIST')).toBe(false);
    expect(built.picks.some((p) => p.kind === 'MOOD')).toBe(true);
  });

  it('rotates the lead release and artists away from the previous row', async () => {
    const first = await buildTopPicks(deps(), local, new Date('2026-10-21T10:00:00'), {}, [], () => 0.01);
    const shown = new Set(first.recent.filter((r) => r.startsWith('pick:LATEST_RELEASE:')));
    const lead = first.picks.find((p) => p.kind === 'LATEST_RELEASE')!;
    expect(shown.has(pickSignature('LATEST_RELEASE', lead.artistName ?? '', lead.title))).toBe(true);

    const second = await buildTopPicks(deps(), local, new Date('2026-10-21T11:00:00'), first.affinity, first.recent, () => 0.5);
    const secondLead = second.picks.find((p) => p.kind === 'LATEST_RELEASE')!;
    expect(pickSignature('LATEST_RELEASE', secondLead.artistName ?? '', secondLead.title)).not.toBe(
      pickSignature('LATEST_RELEASE', lead.artistName ?? '', lead.title),
    );
  });

  it('falls back to the Mixed for you page when the home feed carries no mixes', async () => {
    const mixesFn = vi.fn(async () => mixes());
    const built = await buildTopPicks(
      deps({ homeShelves: async () => [], mixes: mixesFn }),
      local,
      new Date('2026-10-21T10:00:00'),
      {},
      [],
      () => 0.01,
    );
    expect(mixesFn).toHaveBeenCalledOnce();
    expect(built.picks.find((p) => p.kind === 'PERSONAL_STATION')?.watch?.playlistId).toBe('RDTMAKsupermix');
  });
});

describe('Top Picks queues', () => {
  const stationMix = Array.from({ length: 20 }, (_, i) => track(`m${i}`, `Mix ${i}`, 'Mix Artist'));
  const radioTracks = Array.from({ length: 10 }, (_, i) => track(`r${i}`, `Radio ${i}`, 'Radio Artist'));

  it('blends a personal station mix with history radios and drops nothing heard', async () => {
    const watchQueue = vi.fn(async (target: { playlistId: string }) =>
      target.playlistId === 'RDTMAKsupermix' ? stationMix : radioTracks,
    );
    const queue = await topPickQueue(
      { kind: 'PERSONAL_STATION', title: '', subtitle: '', images: [], watch: { playlistId: 'RDTMAKsupermix' }, exclude: [], hints: [] },
      deps({ watchQueue }),
    );
    expect(queue.length).toBe(30);
    expect(new Set(queue.map((t) => t.videoId)).size).toBe(queue.length);
    expect(watchQueue.mock.calls.some(([target]) => target.playlistId.startsWith('RDAMVM'))).toBe(true);
  });

  it('filters heard tracks and the seed artist from a discovery station', async () => {
    const mix = [...stationMix, track('heard', 'Heard', 'Other'), track('seed', 'Seed', 'Alpha')];
    const watchQueue = vi.fn(async (target: { playlistId: string }) =>
      target.playlistId === 'RDTMAKdiscover' ? mix : radioTracks,
    );
    const queue = await topPickQueue(
      {
        kind: 'DISCOVERY_STATION', title: 'Discovery Station', subtitle: '', images: [],
        watch: { playlistId: 'RDTMAKdiscover' }, artistName: 'Alpha', exclude: ['heard'], hints: [],
      },
      deps({ watchQueue }),
    );
    expect(queue.some((t) => t.videoId === 'heard')).toBe(false);
    expect(queue.some((t) => t.artists[0]?.name === 'Alpha')).toBe(false);
  });

  it('keeps an unfiltered mix when the filtered station is too short', async () => {
    const smallMix = [track('a', 'A', 'Alpha')];
    const queue = await topPickQueue(
      { kind: 'PERSONAL_STATION', title: '', subtitle: '', images: [], watch: { playlistId: 'RDTMAKsupermix' }, exclude: [], hints: [] },
      deps({ watchQueue: async () => smallMix, history: async () => [] }),
    );
    expect(queue).toEqual(smallMix);
  });

  it('builds a mood queue from the best-scoring shelf via playlistAsAudio', async () => {
    const mood = moodById('LOVE')!;
    const shelves = [
      { title: 'Pop romance', items: [{ title: 'Romance 1', browseId: 'VLPL1' }, { title: 'Romance 2', browseId: 'VLPL2' }] },
      { title: 'Romantic Bollywood & Indian', items: [{ title: 'Bollywood 1', browseId: 'VLPL3' }] },
    ];
    const moodGenreShelves = vi.fn(async (_mood: Mood) => shelves);
    const playlistAsAudio = vi.fn(async (id: string) => [track(`${id}-song`, `Song ${id}`, 'Artist')]);
    const browseSongs = vi.fn(async () => []);
    const queue = await topPickQueue(
      { kind: 'MOOD', title: mood.label, subtitle: '', images: [], mood, exclude: [], hints: ['bollywood', 'indian'] },
      deps({ moodGenreShelves, playlistAsAudio, browseSongs }),
    );
    expect(moodGenreShelves).toHaveBeenCalledWith(mood);
    expect(playlistAsAudio).toHaveBeenCalledWith('PL3');
    expect(queue).toEqual([track('PL3-song', 'Song PL3', 'Artist')]);
  });
});

describe('Top Picks persistence', () => {
  it('paints stored picks immediately, skips the same hour and rebuilds in the next', async () => {
    const storedPick: TopPick = {
      kind: 'MOOD', title: 'Love', subtitle: '', images: [], mood: moodById('LOVE'), exclude: [], hints: [],
    };
    localStorage.setItem('bitchord:top-picks-v4', JSON.stringify({
      listener: 'Ada',
      day: '2026-10-21T15',
      picks: [storedPick],
      photos: { 'v2|ada': FACE },
      affinity: { UC_a: 5 },
      recent: ['artist:UC_a'],
    }));
    const shown: string[][] = [];
    const d = deps();
    // loadTopPicks calls buildTopPicks internally; same-hour should make zero requests.
    const history = vi.fn(d.history);
    d.history = history;
    const first = await loadTopPicks({
      deps: d, local, listener: 'Ada', now: new Date('2026-10-21T15:20:00'),
      onShow: (picks) => shown.push(picks.map((p) => p.title)),
    });
    expect(first?.[0]?.title).toBe('Love');
    expect(shown).toEqual([['Love']]);
    expect(history).not.toHaveBeenCalled();

    // In the next hour the stored row is shown, then replaced and saved.
    history.mockClear();
    const next = await loadTopPicks({
      deps: d, local, listener: 'Ada', now: new Date('2026-10-21T16:05:00'),
      onShow: (picks) => shown.push(picks.map((p) => p.title)),
    });
    expect(next?.[0]?.title).not.toBe('Love');
    expect(shown[1]).toEqual(['Love']);
    expect(shown.at(-1)).not.toEqual(['Love']);
    const saved = loadStoredTopPicks('Ada');
    expect(saved?.day).toBe(topPicksSlot(new Date('2026-10-21T16:05:00')));
    expect(saved?.affinity.UC_a).toBeGreaterThan(0);

    // A different listener cannot see Ada's stored row.
    const other = await loadTopPicks({ deps: d, local, listener: 'Grace', now: new Date('2026-10-21T16:05:00') });
    expect(other?.some((p) => p.title === 'Love')).toBe(false);
  });
});

describe('Apple artist photo verification', () => {
  it('normalizes names and title keys', () => {
    expect(matchKey('KR$NA')).toBe('krsna');
    expect(matchKey('Vishal-Shekhar')).toBe(matchKey('Vishal & Shekhar'));
    expect(titleKey('Hello (feat. Someone) - Single')).toBe('hello');
    expect(titleKey('War')).toBeNull();
    expect(isArtistPhoto(FACE)).toBe(true);
    expect(isArtistPhoto('https://is1-ssl.mzstatic.com/image/thumb/Music/v1/cover.jpg')).toBe(false);
  });

  it('only accepts an Apple artist whose catalogue shares a YouTube title', async () => {
    const fetchText = vi.fn(async (url: string) => {
      if (url.startsWith('https://itunes.apple.com/search')) {
        return JSON.stringify({ results: [
          { artistName: 'Krsna', artistId: 111, artistLinkUrl: 'https://music.apple.com/us/artist/krsna/111?i=1' },
          { artistName: 'KR$NA', artistId: 222, artistLinkUrl: 'https://music.apple.com/us/artist/krsna/222?i=2' },
        ] });
      }
      if (url.includes('id=111')) return JSON.stringify({ results: [{ trackName: 'Wrong Song' }] });
      if (url.includes('id=222')) return JSON.stringify({ results: [{ trackName: 'Tere Galiyon - Single', collectionName: 'Album' }] });
      return `<head><meta property="og:image" content="${FACE}"></head>`;
    });
    const catalogue = () => titlesOf([track('v', 'Tere Galiyon', 'KR$NA')], []);
    const photo = await photoFor('KR$NA', catalogue, fetchText);
    expect(photo).toBe(FACE);
    expect(fetchText).toHaveBeenCalledWith(expect.stringContaining('id=222&entity=song'));
    // Cached answer, including misses, avoids a second lookup.
    expect(await photoFor('KR$NA', catalogue, fetchText)).toBe(FACE);
    expect(fetchText).toHaveBeenCalledTimes(4);
  });

  it('remembers a proved miss but not a network failure', async () => {
    const miss = vi.fn(async (url: string) =>
      url.startsWith('https://itunes.apple.com/search')
        ? JSON.stringify({ results: [{ artistName: 'Zeta Unique', artistId: 9, artistLinkUrl: 'https://music.apple.com/us/artist/zeta/9' }] })
        : JSON.stringify({ results: [] }),
    );
    expect(await photoFor('Zeta Unique', () => ['A Long Enough Title'], miss)).toBeNull();
    expect(await photoFor('Zeta Unique', () => { throw new Error('should not be asked'); }, miss)).toBeNull();
    expect(miss).toHaveBeenCalledTimes(2);

    expect(await sharesTitles(9, catalogueKeys(['A Long Enough Title']), async () => null)).toBe(false);
  });
});

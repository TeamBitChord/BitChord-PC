import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Parser } from 'youtubei.js';

const executeMock = vi.fn();

vi.mock('@/playback/youtube/innertube', () => ({
  getInnertube: vi.fn(),
  // YouTube.js's own music client over the mocked transport, so getUpNext and search parse as they do live.
  getMusicClient: vi.fn(async () => {
    const { Clients } = await import('youtubei.js');
    const actions = { execute: executeMock };
    return { actions, music: new Clients.Music({ actions } as never) };
  }),
  getSignedInnertube: vi.fn(),
}));

import { fetchAudioVersion, fetchHome } from './api';

const fixture = (name: string) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../fixtures/innertube/${name}`, import.meta.url)), 'utf8'));

const homeFixture = fixture('browse-home.json');

describe('fetchHome', () => {
  beforeEach(() => {
    executeMock.mockReset();
  });

  it('loads home shelves and continuations even when MusicGridCarouselShelfView is present', async () => {
    const firstPage = structuredClone(homeFixture);
    const carousel =
      firstPage.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[0];
    firstPage.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents.unshift({
      musicGridCarouselShelfViewModel: {
        header: { sectionHeaderViewModel: { headline: { content: 'Speed dial' } } },
        contents: [{ unknownGridItemViewModel: { title: 'Ignored' } }],
      },
    });

    const secondPage = {
      continuationContents: {
        sectionListContinuation: {
          contents: [
            {
              musicGridCarouselShelfViewModel: {
                header: { sectionHeaderViewModel: { headline: { content: 'More' } } },
                contents: [{ unknownGridItemViewModel: { title: 'Ignored' } }],
              },
            },
            carousel,
          ],
        },
      },
    };

    executeMock
      .mockResolvedValueOnce(Parser.parseResponse(firstPage))
      .mockResolvedValueOnce(Parser.parseResponse(secondPage));

    const page1 = await fetchHome();
    expect(executeMock).toHaveBeenCalledWith('/browse', { browseId: 'FEmusic_home', client: 'YTMUSIC', parse: true });
    expect(page1.data.length).toBeGreaterThan(1);
    expect(page1.next).not.toBeNull();

    const page2 = await page1.next!();
    expect(executeMock).toHaveBeenNthCalledWith(2, '/browse', {
      continuation: expect.any(String),
      client: 'YTMUSIC',
      parse: true,
    });
    expect(page2.data.length).toBe(1);
    expect(page2.next).toBeNull();
  });
});

describe('fetchAudioVersion', () => {
  type Row = Record<string, any>;

  /** A captured watch-queue row moved onto another track: every mention of its id, its title, length and byline. */
  function retarget(row: Row, to: { videoId: string; title: string; length: string; byline: string[] }): Row {
    const moved = JSON.parse(JSON.stringify(row).split(row.videoId).join(to.videoId)) as Row;
    moved.title = { runs: [{ text: to.title }] };
    moved.lengthText.runs[0].text = to.length;
    to.byline.forEach((text, i) => {
      if (moved.longBylineText.runs[i * 2]) moved.longBylineText.runs[i * 2].text = text;
    });
    return moved;
  }

  /**
   * Issue #50: a song picked from search, paired with its music video (as "Photograph" is),
   * whose watch queue is the captured radio with that pair at its head. The captured search
   * holds two Radiohead "Let Down" songs: ZVgHPSyEIqk (OK Computer OKNOTOK) first, then
   * EgkI1zI61bQ (Paranoid Android), a different release with different artwork.
   */
  function pickedSongPairedWithVideo(picked: string) {
    const next = structuredClone(fixture('next-radio.json'));
    const panel =
      next.contents.singleColumnMusicWatchNextResultsRenderer.tabbedRenderer.watchNextTabbedResultsRenderer.tabs[0]
        .tabRenderer.content.musicQueueRenderer.content.playlistPanelRenderer;
    const rows = panel.contents as Row[];
    // The head row is a song (ATV); "American Way" is the capture's one music video (OMV).
    const songRow = rows[0]!.playlistPanelVideoRenderer;
    const videoRow = rows.find((r) => r.playlistPanelVideoRenderer?.videoId === 'qmPzzK5XKbI')!.playlistPanelVideoRenderer;
    const song = retarget(songRow, { videoId: picked, title: 'Let Down', length: '5:00', byline: ['Radiohead', 'Paranoid Android', '1997'] });
    const video = retarget(videoRow, { videoId: 'LetDownOMV1', title: 'Let Down', length: '5:23', byline: ['Radiohead'] });
    rows[0] = {
      playlistPanelVideoWrapperRenderer: {
        primaryRenderer: { playlistPanelVideoRenderer: song },
        counterpart: [{ counterpartRenderer: { playlistPanelVideoRenderer: video } }],
      },
    };
    return next;
  }

  beforeEach(() => {
    executeMock.mockReset();
  });

  it('keeps a catalogue song the listener picked instead of searching for another release of it', async () => {
    const picked = 'EgkI1zI61bQ';
    const next = pickedSongPairedWithVideo(picked);
    const songs = fixture('search-songs.json');
    executeMock.mockImplementation(async (path: string) => {
      if (path.endsWith('next')) return Parser.parseResponse(next);
      if (path.endsWith('search')) return { data: songs };
      throw new Error(`unexpected request ${path}`);
    });

    // A song has no other audio version: it already is one.
    expect(await fetchAudioVersion(picked)).toBeNull();
  });

  it("still finds a music video's catalogue song", async () => {
    const next = pickedSongPairedWithVideo('EgkI1zI61bQ');
    executeMock.mockImplementation(async (path: string) => {
      if (path.endsWith('next')) return Parser.parseResponse(next);
      throw new Error(`unexpected request ${path}`);
    });

    // YouTube's own pairing answers for the video: its song, with no search.
    const cut = await fetchAudioVersion('LetDownOMV1');
    expect(cut?.videoId).toBe('EgkI1zI61bQ');
    expect(cut?.video).toBe(false);
  });
});

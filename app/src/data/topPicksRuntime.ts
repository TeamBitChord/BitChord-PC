/**
 * Wires the pure [topPicks] builder and queue logic to the app's YouTube Music
 * API, Apple photo lookup and player queue. HomePage passes the shelves it has
 * already loaded so Top Picks can spot mixes without a second home request.
 */

import { playList } from '@/components/music/play';
import { toast } from '@/state/toast';
import { photoFor } from './appleArtistPhotos';
import {
  fetchArtistLanding,
  fetchBrowseSongs,
  fetchMixedForYou,
  fetchMoodGenreShelves,
  fetchPlaylistAsAudio,
  fetchRecentHistory,
  fetchWatchQueue,
} from './music/api';
import type { Shelf } from './music/types';
import {
  topPickQueue,
  trackToHistoryRow,
  type FeedShelf,
  type TopPick,
  type TopPicksDeps,
} from './topPicks';

/** The shelves Home already has, in Top Picks' shape. */
export function feedShelvesOf(shelves: Shelf[]): FeedShelf[] {
  return shelves.map((shelf) => ({
    title: shelf.title,
    items: shelf.items.map((item) => ({
      title: item.title,
      subtitle: item.subtitle,
      browseId: item.id,
      thumbnail: item.thumbnail,
    })),
  }));
}

export function topPicksDeps(shelves: Shelf[] = []): TopPicksDeps {
  const feed = feedShelvesOf(shelves);
  return {
    history: async () => (await fetchRecentHistory()).map(trackToHistoryRow),
    homeShelves: async () => feed,
    mixes: fetchMixedForYou,
    artistPage: async (browseId) => fetchArtistLanding(browseId).catch(() => null),
    applePhoto: photoFor,
    watchQueue: fetchWatchQueue,
    moodGenreShelves: (mood) => fetchMoodGenreShelves(mood.params),
    playlistAsAudio: fetchPlaylistAsAudio,
    browseSongs: fetchBrowseSongs,
  };
}

/** Starts the real station/mood/mix queue behind a Top Picks card. */
export async function playTopPick(pick: TopPick, label: string, shelves: Shelf[] = []): Promise<void> {
  const tracks = await topPickQueue(pick, topPicksDeps(shelves));
  if (!tracks.length) {
    toast('Couldn’t load tracks for this pick');
    return;
  }
  playList(tracks, 0, {
    source: {
      title: label,
      type: 'home',
      id: pick.watch?.playlistId ?? pick.mood?.id ?? null,
    },
  });
}

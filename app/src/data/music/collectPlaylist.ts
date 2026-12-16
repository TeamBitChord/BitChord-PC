import type { Track } from './types';

interface PlaylistPart {
  tracks: Track[];
  next: (() => unknown) | null;
}

// The visible list is paginated. Shuffle must sample the entire playlist,
// even if the user has not scrolled far enough to load the next page.
export async function collectPlaylist(
  initial: readonly PlaylistPart[],
  fetchMore: () => Promise<readonly PlaylistPart[] | undefined>,
  signal: AbortSignal,
): Promise<Track[]> {
  let pages = initial;
  while (pages.at(-1)?.next) {
    signal.throwIfAborted();
    const updated = await fetchMore();
    signal.throwIfAborted();
    if (!updated || updated.length <= pages.length) throw new Error('Playlist pagination stalled');
    pages = updated;
  }
  const unique = new Map<string, Track>();
  for (const { tracks } of pages) {
    for (const track of tracks) {
      if (!track.unavailable && !unique.has(track.videoId)) unique.set(track.videoId, track);
    }
  }
  return [...unique.values()];
}

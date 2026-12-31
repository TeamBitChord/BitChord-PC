import { useSyncExternalStore } from 'react';
import type { Track } from '@/data/music/types';
import { allEpisodes, continueListening, onEpisodesChange } from '@/playback/podcast/progress';
import { TrackShelf } from './ShelfView';

const SOURCE = { title: 'Continue Listening', type: 'home' as const };

/**
 * The episodes partway through, newest first; a tap resumes that one. Drawn only when
 * something is waiting. Reads the store itself, so a save redraws this shelf, not the page.
 */
export function ContinueShelf() {
  const tracks = continueListening(useSyncExternalStore(onEpisodesChange, allEpisodes)).map(
    ([videoId, p]): Track => ({
      videoId,
      title: p.title ?? '',
      artists: p.show ? [{ name: p.show, id: null }] : [],
      album: null,
      durationSec: p.durationMs / 1000,
      explicit: false,
      thumbnail: p.artworkUrl ?? null,
      index: null,
      plays: null,
      isPodcast: true,
    }),
  );
  if (!tracks.length) return null;
  return <TrackShelf title={SOURCE.title} tracks={tracks} source={SOURCE} playOne />;
}

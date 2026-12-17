import { useSyncExternalStore } from 'react';
import type { Track } from '@/data/music/types';
import { continueListening, episodesVersion, onEpisodesChange } from '@/playback/podcast/progress';
import { allEpisodes } from './EpisodeMark';

let seen = -1;
let tracks: Track[] = [];

/** The shelf's tracks, rebuilt once per store change so every reader gets the same array. */
function continueTracks(): Track[] {
  if (seen !== episodesVersion()) {
    tracks = continueListening(allEpisodes()).map(([videoId, p]) => ({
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
    }));
    seen = episodesVersion();
  }
  return tracks;
}

/** Continue listening's episodes (started, newest first), following every save, mark and clear. */
export function useContinueListening(): Track[] {
  return useSyncExternalStore(onEpisodesChange, continueTracks);
}

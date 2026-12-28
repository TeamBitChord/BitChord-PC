import type { Track } from './types';

const UNIT: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9 };

/** "19M plays" as a number; 0 where YouTube gives no count. */
function playCount(plays: string | null): number {
  const match = /^([\d.,]+)\s*([KMB])?\s+(?:plays|views)$/i.exec(plays ?? '');
  if (!match) return 0;
  return Number(match[1]!.replaceAll(',', '')) * (UNIT[match[2]?.toUpperCase() ?? ''] ?? 1) || 0;
}

/**
 * The songs an album is known for, by video id: its most played third, five at
 * most. None on a release under four tracks, or when fewer than half the tracks
 * have a count, since that is too little to rank by.
 */
export function popularTrackIds(tracks: Track[]): Set<string> {
  const counted = tracks.map((t) => ({ id: t.videoId, plays: playCount(t.plays) })).filter((t) => t.plays > 0);
  if (tracks.length < 4 || counted.length * 2 < tracks.length) return new Set();
  const top = counted.sort((a, b) => b.plays - a.plays).slice(0, Math.min(5, Math.floor(tracks.length / 3)));
  return new Set(top.map((t) => t.id));
}

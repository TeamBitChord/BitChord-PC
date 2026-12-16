import { t } from '@/i18n';
/**
 * The lyric providers, in default priority: LyricsSource.kt's declaration
 * order, minus its hidden entries (SimpMusic and Megalobiz). The user can
 * reorder and switch them off, as on the desktop (useLyricsSettings).
 */
export const LYRICS_SOURCES = [
  { id: 'lrc-red', label: 'lrc.red', detail: t('Apple timings by recording, syllable by syllable'), wordSynced: true },
  { id: 'bini', label: t('BiniLyrics'), detail: t('The same Apple timings, matched on the recording itself'), wordSynced: true },
  { id: 'better-lyrics', label: t('BetterLyrics'), detail: t('Apple Music timings, word by word'), wordSynced: true },
  { id: 'better-lyrics-portato', label: t('BetterLyrics Portato'), detail: t('QQ Music karaoke timings through BetterLyrics'), wordSynced: true },
  { id: 'lyrics-plus', label: t('LyricsPlus'), detail: t('Syllable by syllable, on community mirrors'), wordSynced: true },
  { id: 'unison', label: t('Unison'), detail: t('Contributed by listeners, so it has what nobody licensed'), wordSynced: true },
  { id: 'youtube-captions', label: t('YouTube captions'), detail: t('Timed captions matched to the exact playing video'), wordSynced: false },
  { id: 'youtube-music', label: t('YouTube Music'), detail: t('Timed lyrics from the playing video’s Lyrics tab'), wordSynced: false },
  { id: 'kugou', label: t('KuGou'), detail: t('Whole lines, strong outside the English catalogue'), wordSynced: false },
  { id: 'lrclib', label: t('LRCLIB'), detail: t('Whole lines only, and always up'), wordSynced: false },
  { id: 'genius', label: t('Genius'), detail: t('Plain text fallback, massive web catalogue'), wordSynced: false },
] as const;

export type LyricsSourceId = (typeof LYRICS_SOURCES)[number]['id'];

export const sourceById = (id: string) => LYRICS_SOURCES.find((s) => s.id === id);

/**
 * A saved order brought up to date with this build (LyricsSource.ordered):
 * unknown ids dropped, and a source added since slotted in right after the
 * one it's declared behind, so it lands where a fresh install puts it.
 */
export function orderedSources(saved: readonly string[]): LyricsSourceId[] {
  const offered = LYRICS_SOURCES.map((s) => s.id);
  const result = [...new Set(saved)].filter((id): id is LyricsSourceId => (offered as readonly string[]).includes(id));
  offered.forEach((id, index) => {
    if (result.includes(id)) return;
    const before = offered.slice(0, index).reverse().find((b) => result.includes(b));
    result.splice(before ? result.indexOf(before) + 1 : 0, 0, id);
  });
  return result;
}

// ---- LyricsQuery.kt -------------------------------------------------------------------

const CREDITS = [
  /\s*[([]\s*(feat|ft|featuring|with)\b[^)\]]*[)\]]/gi,
  /\s+(feat|ft|featuring)\.?\s+.*$/gi,
  /\s*[([]\s*(official\s*)?(music\s*)?(video|audio|visuali[sz]er|lyrics?\s*video|lyrics?|m\/?v|hd|hq|4k|full\s*song)\s*[)\]]/gi,
  /\s*[([]\s*official\s*[)\]]/gi,
];

/** A YouTube title as a lyrics database indexed it: credits and packaging off, version words kept. */
export function forLyricsSearch(title: string): string {
  let name = title;
  for (const pattern of CREDITS) name = name.replace(pattern, ' ');
  const cleaned = name.replace(/\s+/g, ' ').trim().replace(/[,\-–—]+$/, '').trim();
  return cleaned || title.trim();
}

/** " - Topic" off an auto-generated channel name. */
export function artistForLyricsSearch(artist: string): string {
  return artist.replace(/ - Topic$/, '').trim() || artist.trim();
}

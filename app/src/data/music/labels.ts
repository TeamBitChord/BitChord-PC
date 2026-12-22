import { translated } from '@bitchord/shared/locales';
import { language, tr } from '@/i18n';
import { LIKED_MUSIC_PLAYLIST } from './library';

// Only apply this dictionary to YouTube navigation, never track or artist names.
export function browseLabel(title: string): string {
  const key = 'yt:' + title.trim().toLowerCase().replace(/\s+/g, ' ');
  const value = translated(language, key);
  if (value !== key) return value;
  const artist = /^playlists\s+by\s+(.+)$/i.exec(title.trim())?.[1];
  if (artist) {
    const template = 'yt:playlists by {0}';
    const localized = translated(language, template);
    if (localized !== template) return localized.replace('{0}', () => artist);
  }
  return title;
}

export function playlistLabels(id: string, title: string, subtitle: string) {
  if (language !== 'en' && id.replace(/^VL/, '') === LIKED_MUSIC_PLAYLIST) {
    return { title: tr('Liked Music'), subtitle: tr('Auto playlist') };
  }
  return { title, subtitle };
}

// Request personalized headings in the UI language. Keep search, playback,
// history and library requests unchanged: their parsers rely on English metadata.
export function localizedBrowseBody(url: URL, body: string): string {
  if (language === 'en' || !url.pathname.endsWith('/browse')) return body;
  try {
    const payload = JSON.parse(body);
    if (!/^FEmusic_(home|explore|moods_and_genres|moods_and_genres_category|new_releases.*)$/.test(payload.browseId)
      || !payload.context?.client) return body;
    payload.context.client.hl = language;
    return JSON.stringify(payload);
  } catch {
    return body;
  }
}

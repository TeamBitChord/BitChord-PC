const API_URL = 'https://api.listenbrainz.org/1/submit-listens';
const MIN_LISTEN_TIMESTAMP = 1033430400;

function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
}

async function postListenBrainz(token: string, body: object): Promise<boolean> {
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Token ${token}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.warn('[listenbrainz] submit failed', res.status, txt);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('[listenbrainz] submit error', e);
    return false;
  }
}

export async function listenbrainzSubmitPlayingNow(
  token: string,
  params: { artist: string; track: string; album?: string | null; durationSec?: number | null; positionSec?: number },
): Promise<boolean> {
  if (!token) return false;
  const durationMs = params.durationSec && params.durationSec > 0 ? Math.floor(params.durationSec * 1000) : null;
  const posMs = Math.floor((params.positionSec ?? 0) * 1000);
  const additional: Record<string, unknown> = {
    submission_client: 'BitChord-PC',
    position_ms: posMs,
  };
  if (durationMs) additional.duration_ms = durationMs;
  const trackMetadata: Record<string, unknown> = {
    artist_name: params.artist,
    track_name: params.track,
    additional_info: additional,
  };
  if (params.album && params.album.trim()) trackMetadata.release_name = params.album;
  const body = {
    listen_type: 'playing_now',
    payload: [{ track_metadata: trackMetadata }],
  };
  return postListenBrainz(token, body);
}

export async function listenbrainzSubmitListen(
  token: string,
  params: { artist: string; track: string; album?: string | null; durationSec?: number | null; listenedAtSec: number },
): Promise<boolean> {
  if (!token) return false;
  let listenedAt = Math.floor(params.listenedAtSec);
  if (listenedAt < MIN_LISTEN_TIMESTAMP) listenedAt = Math.floor(Date.now() / 1000);
  const durationMs = params.durationSec && params.durationSec > 0 ? Math.floor(params.durationSec * 1000) : null;
  const additional: Record<string, unknown> = {
    submission_client: 'BitChord-PC',
  };
  if (durationMs) additional.duration_ms = durationMs;
  const trackMetadata: Record<string, unknown> = {
    artist_name: params.artist,
    track_name: params.track,
    additional_info: additional,
  };
  if (params.album && params.album.trim()) trackMetadata.release_name = params.album;
  const body = {
    listen_type: 'single',
    payload: [{ listened_at: listenedAt, track_metadata: trackMetadata }],
  };
  return postListenBrainz(token, body);
}

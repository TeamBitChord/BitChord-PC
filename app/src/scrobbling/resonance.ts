import type { ScrobblingSettings } from './settings';

/**
 * A Resonance server's scrobble endpoints (the phone's ResonanceManager.kt).
 *
 * Resonance is self-hostable, so there is no fixed base URL: the listener
 * types their own server, username and per-account API key, and every call
 * takes them from settings rather than caching them. The wire shape is the
 * native REST API (`/api/v1/openapi.json`): a listen is
 * `POST /api/v1/users/{name}/listens` with `{artist, track, album?,
 * duration_ms?, listened_at?}`, now playing is the same under
 * `/nowplaying` with `expires_in?`, and both authenticate as
 * `Authorization: Bearer <key>`.
 */

/** No HTTP answer at all: connection refused, timeout, DNS failure. */
export const RESONANCE_TRANSPORT_FAILURE = -1;
/** Nothing usable to send to: no server, username or key. */
export const RESONANCE_NOT_CONFIGURED = 401;

const MAX_SERVER_LENGTH = 500;
const MIN_LISTEN_TIMESTAMP = 1_033_430_400;

export type ResonanceCredential = Pick<
  ScrobblingSettings,
  'resonanceServer' | 'resonanceUsername' | 'resonanceApiKey'
>;

/**
 * A user-typed server address as a bare `scheme://host[:port]` base URL.
 * Blank when there is nothing usable: no default is guessed, because
 * scrobbling to a server the listener never chose would leak their history.
 */
export function normalizeResonanceServer(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  let candidate = trimmed.replace(/\/+$/, '');
  if (!candidate.includes('://')) candidate = `https://${candidate}`;
  const schemeEnd = candidate.indexOf('://');
  const scheme = candidate.slice(0, schemeEnd).toLowerCase();
  if (scheme !== 'http' && scheme !== 'https') return '';
  const rest = candidate.slice(schemeEnd + 3);
  if (!rest || rest.includes(' ') || rest.includes('/')) return '';
  return `${scheme}://${rest}`.slice(0, MAX_SERVER_LENGTH);
}

export function isResonanceConfigured(credential: ResonanceCredential): boolean {
  return (
    normalizeResonanceServer(credential.resonanceServer).length > 0 &&
    credential.resonanceUsername.trim().length > 0 &&
    credential.resonanceApiKey.length > 0
  );
}

/** True for an http:// server that is not on the local network, where Android warns too. */
export function resonanceNeedsHttps(raw: string | null | undefined): boolean {
  const server = normalizeResonanceServer(raw);
  if (!server.startsWith('http://')) return false;
  let host = '';
  try {
    host = new URL(server).hostname.toLowerCase();
  } catch {
    return true;
  }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) return false;
  const octets = host.split('.').map(Number);
  if (octets.length === 4 && octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    if (octets[0] === 10) return false;
    if (octets[0] === 192 && octets[1] === 168) return false;
    if (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) return false;
  }
  return true;
}

const encodeUser = (username: string) => encodeURIComponent(username.trim());

export function resonanceListensUrl(server: string, username: string): string {
  return `${normalizeResonanceServer(server)}/api/v1/users/${encodeUser(username)}/listens`;
}

export function resonanceNowPlayingUrl(server: string, username: string): string {
  return `${normalizeResonanceServer(server)}/api/v1/users/${encodeUser(username)}/nowplaying`;
}

export function resonanceProfileUrl(server: string, username: string): string {
  return `${normalizeResonanceServer(server)}/api/v1/users/${encodeUser(username)}/profile`;
}

/** RFC 3339 for a listen: the start time, or now when it is not a real timestamp. */
export function resonanceListenedAt(seconds: number, nowMs = Date.now()): string {
  const clamped = seconds < MIN_LISTEN_TIMESTAMP ? Math.floor(nowMs / 1000) : seconds;
  return new Date(clamped * 1000).toISOString();
}

/** How long now playing should live: the rest of the track, or a minute when its length is unknown. */
export function resonanceExpiresIn(durationSec: number | null | undefined, positionSec = 0): number {
  const duration = durationSec && durationSec > 0 ? durationSec : 0;
  if (!duration) return 60;
  return Math.max(1, Math.min(86_400, Math.round(duration - Math.max(0, positionSec))));
}

export interface ResonanceNowPlaying {
  artist: string;
  track: string;
  album?: string | null;
  durationSec?: number | null;
  positionSec?: number;
}

export interface ResonanceListen {
  artist: string;
  track: string;
  album?: string | null;
  durationSec?: number | null;
  listenedAtSec: number;
}

function headers(apiKey: string): Record<string, string> {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
}

async function send(url: string, apiKey: string, body: unknown): Promise<number> {
  try {
    const response = await fetch(url, { method: 'POST', headers: headers(apiKey), body: JSON.stringify(body) });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.warn('[resonance] submit failed', response.status, detail);
    }
    return response.status;
  } catch (error) {
    console.warn('[resonance] submit error', error);
    return RESONANCE_TRANSPORT_FAILURE;
  }
}

/** Publishes the playing track. Returns the HTTP status (or the transport failure). */
export async function resonanceSubmitPlayingNow(
  settings: ResonanceCredential,
  params: ResonanceNowPlaying,
): Promise<number> {
  if (!isResonanceConfigured(settings) || !params.artist || !params.track) return RESONANCE_NOT_CONFIGURED;
  return send(resonanceNowPlayingUrl(settings.resonanceServer, settings.resonanceUsername), settings.resonanceApiKey, {
    artist: params.artist,
    track: params.track,
    ...(params.album?.trim() ? { album: params.album.trim() } : {}),
    expires_in: resonanceExpiresIn(params.durationSec, params.positionSec),
  });
}

/** Stores one finished listen. Returns the HTTP status (or the transport failure). */
export async function resonanceSubmitListen(
  settings: ResonanceCredential,
  params: ResonanceListen,
): Promise<number> {
  if (!isResonanceConfigured(settings) || !params.artist || !params.track) return RESONANCE_NOT_CONFIGURED;
  const durationMs = params.durationSec && params.durationSec > 0 ? Math.round(params.durationSec * 1000) : 0;
  return send(resonanceListensUrl(settings.resonanceServer, settings.resonanceUsername), settings.resonanceApiKey, {
    artist: params.artist,
    track: params.track,
    ...(params.album?.trim() ? { album: params.album.trim() } : {}),
    ...(durationMs > 0 ? { duration_ms: durationMs } : {}),
    listened_at: resonanceListenedAt(params.listenedAtSec),
  });
}

/** Checks a server/username/key triple against the profile endpoint before saving it. */
export async function resonanceCheckCredentials(settings: ResonanceCredential): Promise<boolean> {
  if (!isResonanceConfigured(settings)) return false;
  try {
    const response = await fetch(resonanceProfileUrl(settings.resonanceServer, settings.resonanceUsername), {
      headers: { Authorization: `Bearer ${settings.resonanceApiKey}` },
    });
    if (!response.ok) console.warn('[resonance] credential check failed', response.status);
    return response.ok;
  } catch (error) {
    console.warn('[resonance] credential check error', error);
    return false;
  }
}

/** What a listen's status means for delivery: retry a transport/5xx failure, not a rejected key. */
export function resonanceDelivery(status: number): 'delivered' | 'transient' | 'rejected' {
  if (status >= 200 && status < 300) return 'delivered';
  if (status === RESONANCE_TRANSPORT_FAILURE || status === 408 || status === 429 || status >= 500) return 'transient';
  return 'rejected';
}

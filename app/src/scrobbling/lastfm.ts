import { md5 } from './md5';
import type { ScrobblingSettings } from './settings';

const DEFAULT_ENDPOINT = 'https://ws.audioscrobbler.com/2.0/';
const LIBREFM_ENDPOINT = 'https://libre.fm/2.0/';

export interface LastFmSession {
  name: string;
  key: string;
}

function normalizeEndpoint(endpoint: string): string {
  const ep = (endpoint || '').trim();
  if (!ep) return DEFAULT_ENDPOINT;
  // basic normalization
  try {
    const u = new URL(ep);
    if (!u.pathname.endsWith('/')) u.pathname = u.pathname + '/';
    return u.toString();
  } catch {
    return DEFAULT_ENDPOINT;
  }
}

function apiSig(params: Record<string, string>, secret: string): string {
  const keys = Object.keys(params).sort();
  let toHash = '';
  for (const k of keys) toHash += k + params[k];
  toHash += secret;
  return md5(toHash);
}

async function postLastFm(
  endpoint: string,
  apiKey: string,
  secret: string,
  method: string,
  extra: Record<string, string> = {},
  sessionKey?: string,
): Promise<any> {
  const params: Record<string, string> = {
    method,
    api_key: apiKey,
    ...extra,
  };
  if (sessionKey) params.sk = sessionKey;
  const sig = apiSig(params, secret);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.set(k, v);
  body.set('api_sig', sig);
  body.set('format', 'json');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'BitChord-Desktop (https://github.com/TeamBitChord/BitChord-PC)',
    },
    body: body.toString(),
  });
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Last.fm non-JSON response: ${res.status}`);
  }
  if (json && json.error != null) {
    const err = new Error(json.message || `Last.fm error ${json.error}`);
    (err as any).code = json.error;
    throw err;
  }
  if (!res.ok) {
    throw new Error(`Last.fm HTTP ${res.status}`);
  }
  return json;
}

export async function lastfmGetToken(settings: ScrobblingSettings): Promise<string> {
  const endpoint = normalizeEndpoint(settings.lastfmEndpoint);
  const apiKey = settings.lastfmApiKey.trim();
  const secret = settings.lastfmSecret.trim();
  if (!apiKey || !secret) throw new Error('Last.fm API key and secret are required.');
  const data = await postLastFm(endpoint, apiKey, secret, 'auth.getToken');
  return data.token as string;
}

export function lastfmGetAuthUrl(settings: ScrobblingSettings, token: string): string {
  const endpoint = normalizeEndpoint(settings.lastfmEndpoint);
  const apiKey = settings.lastfmApiKey.trim();
  if (endpoint === LIBREFM_ENDPOINT) {
    return `https://libre.fm/api/auth?api_key=${encodeURIComponent(apiKey)}&token=${encodeURIComponent(token)}`;
  }
  return `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(apiKey)}&token=${encodeURIComponent(token)}`;
}

export async function lastfmGetSession(settings: ScrobblingSettings, token: string): Promise<LastFmSession> {
  const endpoint = normalizeEndpoint(settings.lastfmEndpoint);
  const apiKey = settings.lastfmApiKey.trim();
  const secret = settings.lastfmSecret.trim();
  if (!apiKey || !secret) throw new Error('Last.fm API key and secret are required.');
  const data = await postLastFm(endpoint, apiKey, secret, 'auth.getSession', { token });
  const session = data.session;
  if (!session || !session.key || !session.name) throw new Error('Invalid session response from Last.fm');
  return { name: session.name as string, key: session.key as string };
}

export async function lastfmAwaitSession(
  settings: ScrobblingSettings,
  token: string,
  opts: { pollMs?: number; timeoutMs?: number; onTick?: () => void } = {},
): Promise<LastFmSession> {
  const pollMs = opts.pollMs ?? 2500;
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      return await lastfmGetSession(settings, token);
    } catch (e: any) {
      const code = e?.code;
      // 14 = token not authorized yet (mobile behavior). Also treat network errors as "keep waiting"? Maybe be lenient.
      if (code === 14 || code === 8 || code === 11 || code === 16 || (typeof code === 'number' && code >= 500)) {
        // keep polling
      } else if (code === 15) {
        throw new Error('Last.fm token expired. Please try again.');
      } else {
        // For other errors, still retry a bit? Or throw. But to be safe, retry on transient-like errors.
        // But don't spin forever on auth errors except 14.
        if (code !== 14) {
          // if it's a hard error (e.g. bad api key), throw
          throw e;
        }
      }
      if (Date.now() + pollMs > deadline) throw new Error('Last.fm sign-in timed out. Please try again.');
      opts.onTick?.();
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

export async function lastfmUpdateNowPlaying(
  settings: ScrobblingSettings,
  params: { artist: string; track: string; album?: string | null; durationSec?: number | null },
): Promise<void> {
  const endpoint = normalizeEndpoint(settings.lastfmEndpoint);
  const apiKey = settings.lastfmApiKey.trim();
  const secret = settings.lastfmSecret.trim();
  const sessionKey = settings.lastfmSessionKey.trim();
  if (!apiKey || !secret || !sessionKey) return;
  const extra: Record<string, string> = {
    artist: params.artist,
    track: params.track,
  };
  if (params.album) extra.album = params.album;
  if (params.durationSec && params.durationSec > 0) extra.duration = String(Math.floor(params.durationSec));
  await postLastFm(endpoint, apiKey, secret, 'track.updateNowPlaying', extra, sessionKey);
}

export async function lastfmScrobble(
  settings: ScrobblingSettings,
  params: { artist: string; track: string; album?: string | null; durationSec?: number | null; timestampSec: number },
): Promise<void> {
  const endpoint = normalizeEndpoint(settings.lastfmEndpoint);
  const apiKey = settings.lastfmApiKey.trim();
  const secret = settings.lastfmSecret.trim();
  const sessionKey = settings.lastfmSessionKey.trim();
  if (!apiKey || !secret || !sessionKey) return;
  const extra: Record<string, string> = {
    'artist[0]': params.artist,
    'track[0]': params.track,
    'timestamp[0]': String(Math.floor(params.timestampSec)),
  };
  if (params.album) extra['album[0]'] = params.album;
  if (params.durationSec && params.durationSec > 0) extra['duration[0]'] = String(Math.floor(params.durationSec));
  await postLastFm(endpoint, apiKey, secret, 'track.scrobble', extra, sessionKey);
}

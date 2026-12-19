import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isResonanceConfigured,
  normalizeResonanceServer,
  resonanceCheckCredentials,
  resonanceDelivery,
  resonanceExpiresIn,
  resonanceListenedAt,
  resonanceListensUrl,
  resonanceNeedsHttps,
  resonanceNowPlayingUrl,
  resonanceProfileUrl,
  resonanceSubmitListen,
  resonanceSubmitPlayingNow,
  RESONANCE_NOT_CONFIGURED,
  RESONANCE_TRANSPORT_FAILURE,
} from './resonance';

const credential = { resonanceServer: 'https://resonance.example', resonanceUsername: 'listener', resonanceApiKey: 'key-123' };

const jsonResponse = (status: number, body = '') =>
  ({ ok: status >= 200 && status < 300, status, text: async () => body }) as Response;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('normalizeResonanceServer', () => {
  it('adds https, drops trailing slashes and keeps a local http server', () => {
    expect(normalizeResonanceServer(' resonance.env.pm/ ')).toBe('https://resonance.env.pm');
    expect(normalizeResonanceServer('http://192.168.0.5:8080/')).toBe('http://192.168.0.5:8080');
    expect(normalizeResonanceServer('https://music.example/base')).toBe('');
  });

  it('refuses what is not a usable address', () => {
    expect(normalizeResonanceServer('')).toBe('');
    expect(normalizeResonanceServer('   ')).toBe('');
    expect(normalizeResonanceServer('ftp://example.com')).toBe('');
    expect(normalizeResonanceServer('https://exa mple.com')).toBe('');
  });
});

describe('endpoints', () => {
  it('encodes the username and follows the normalized server', () => {
    expect(resonanceListensUrl('resonance.example/', 'a b')).toBe('https://resonance.example/api/v1/users/a%20b/listens');
    expect(resonanceNowPlayingUrl('resonance.example', 'a b')).toBe('https://resonance.example/api/v1/users/a%20b/nowplaying');
    expect(resonanceProfileUrl('resonance.example', 'a b')).toBe('https://resonance.example/api/v1/users/a%20b/profile');
  });

  it('knows a complete credential', () => {
    expect(isResonanceConfigured(credential)).toBe(true);
    expect(isResonanceConfigured({ ...credential, resonanceApiKey: '' })).toBe(false);
    expect(isResonanceConfigured({ ...credential, resonanceServer: '' })).toBe(false);
    expect(isResonanceConfigured({ ...credential, resonanceUsername: ' ' })).toBe(false);
  });
});

describe('time', () => {
  it('writes a real RFC 3339 listen time, or now for a bad one', () => {
    expect(resonanceListenedAt(1_700_000_000)).toBe('2023-11-14T22:13:20.000Z');
    expect(resonanceListenedAt(0, Date.UTC(2024, 0, 2, 3, 4, 5))).toBe('2024-01-02T03:04:05.000Z');
  });

  it('expires now playing at the end of the track, bounded', () => {
    expect(resonanceExpiresIn(200, 50)).toBe(150);
    expect(resonanceExpiresIn(null)).toBe(60);
    expect(resonanceExpiresIn(200, 199.7)).toBe(1);
    expect(resonanceExpiresIn(200_000, 0)).toBe(86_400);
  });
});

describe('https warning', () => {
  it('allows plain http only on a local network', () => {
    expect(resonanceNeedsHttps('https://resonance.example')).toBe(false);
    expect(resonanceNeedsHttps('http://localhost:8080')).toBe(false);
    expect(resonanceNeedsHttps('http://192.168.0.5:8080')).toBe(false);
    expect(resonanceNeedsHttps('http://10.1.2.3')).toBe(false);
    expect(resonanceNeedsHttps('http://resonance.example')).toBe(true);
  });
});

describe('now playing', () => {
  it('posts the track with an expiry', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(200));
    const status = await resonanceSubmitPlayingNow(credential, { artist: 'A', track: 'T', album: 'Album', durationSec: 200, positionSec: 20 });
    expect(status).toBe(200);
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(String(url)).toBe('https://resonance.example/api/v1/users/listener/nowplaying');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
    expect(JSON.parse(String(init?.body))).toEqual({ artist: 'A', track: 'T', album: 'Album', expires_in: 180 });
  });

  it('sends nothing (and reports 401) when unconfigured', async () => {
    expect(await resonanceSubmitPlayingNow({ ...credential, resonanceApiKey: '' }, { artist: 'A', track: 'T' })).toBe(RESONANCE_NOT_CONFIGURED);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('listens', () => {
  it('posts one listen with its duration and start time', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(201));
    const status = await resonanceSubmitListen(credential, { artist: 'A', track: 'T', album: 'Album', durationSec: 123.4, listenedAtSec: 1_700_000_000 });
    expect(status).toBe(201);
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(String(url)).toBe('https://resonance.example/api/v1/users/listener/listens');
    expect(JSON.parse(String(init?.body))).toEqual({
      artist: 'A',
      track: 'T',
      album: 'Album',
      duration_ms: 123_400,
      listened_at: '2023-11-14T22:13:20.000Z',
    });
  });

  it('keeps quotes and newlines in the text the API is sent', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(201));
    await resonanceSubmitListen(credential, { artist: 'A "quoted"', track: 'line\nbreak', listenedAtSec: 1_700_000_000 });
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]?.body))).toMatchObject({ artist: 'A "quoted"', track: 'line\nbreak' });
  });

  it('reports a rejected credential as its status instead of throwing', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(401, 'unauthorized'));
    expect(await resonanceSubmitListen(credential, { artist: 'A', track: 'T', listenedAtSec: 1_700_000_000 })).toBe(401);
    expect(resonanceDelivery(401)).toBe('rejected');
  });

  it('reports a transport failure and treats it as retryable', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));
    const status = await resonanceSubmitListen(credential, { artist: 'A', track: 'T', listenedAtSec: 1_700_000_000 });
    expect(status).toBe(RESONANCE_TRANSPORT_FAILURE);
    expect(resonanceDelivery(status)).toBe('transient');
    expect(resonanceDelivery(500)).toBe('transient');
    expect(resonanceDelivery(201)).toBe('delivered');
  });
});

describe('credential check', () => {
  it('accepts a 2xx profile and rejects everything else', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(200));
    expect(await resonanceCheckCredentials(credential)).toBe(true);
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(401));
    expect(await resonanceCheckCredentials(credential)).toBe(false);
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
    expect(await resonanceCheckCredentials(credential)).toBe(false);
    expect(String(vi.mocked(fetch).mock.calls[0]![0])).toBe('https://resonance.example/api/v1/users/listener/profile');
  });
});

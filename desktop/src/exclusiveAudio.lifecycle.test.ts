import { describe, expect, it, vi } from 'vitest';
import {
  EMPTY_EXCLUSIVE_STATE,
  startExclusivePlayback,
  stopExclusivePlayback,
  useNativeAddonForTests,
  type ExclusiveOutputDevice,
  type NativeWasapiModule,
} from './exclusiveAudio';

// A music server that takes the connection and never answers.
vi.mock('electron', () => ({
  app: { getVersion: () => '0.0.0' },
  net: {
    fetch: (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
  },
}));

/**
 * Start and stop against a stand-in native module whose calls take time, the
 * way a stream opening over HTTP does: they must never overlap, and a stop
 * for a session the page has moved on from must not stop the newer one.
 */

const dac: ExclusiveOutputDevice = {
  id: 'usb-dac',
  name: 'Speakers (USB DAC)',
  kind: 'speakers',
  enumerator: 'USB',
  isDefault: true,
  isExternal: true,
  defaultSampleRateHz: 96000,
  defaultChannels: 2,
  defaultBitDepth: 24,
};

function fakeNative() {
  let busy = 0;
  let overlapped = false;
  let playing: string | null = null;
  const log: string[] = [];
  const slow = async <T>(name: string, ms: number, then: () => T): Promise<T> => {
    if (busy++) overlapped = true;
    log.push(name);
    await new Promise((r) => setTimeout(r, ms));
    busy--;
    return then();
  };
  const mod: NativeWasapiModule = {
    listDevices: () => [dac],
    startAsync: (o) =>
      slow(`start ${String(o.startSec)}`, 30, () => {
        playing = String(o.startSec);
        return { ok: true, error: '', state: { ...EMPTY_EXCLUSIVE_STATE, active: true } };
      }),
    stopAsync: () =>
      slow('stop', 5, () => {
        playing = null;
      }),
    stop: () => {
      playing = null;
    },
    pause: () => {},
    resume: () => {},
    seek: () => {},
    getState: () => ({ ...EMPTY_EXCLUSIVE_STATE, active: playing !== null }),
  };
  return { mod, log, overlapped: () => overlapped, playing: () => playing };
}

describe('Bit-Perfect start and stop', () => {
  it('runs native calls one at a time, and a stale stop leaves the newer track playing', async () => {
    const native = fakeNative();
    useNativeAddonForTests(native.mod);

    const a = startExclusivePlayback({ bytes: new Uint8Array(8), startSec: 1 });
    const b = startExclusivePlayback({ bytes: new Uint8Array(8), startSec: 2 });
    const [resA, resB] = await Promise.all([a, b]);
    expect(resA.ok).toBe(false); // overtaken before it reached the hardware
    expect(resB.ok).toBe(true);

    // The page lets go of A's session late, after B has started.
    await stopExclusivePlayback(resB.session! - 1);
    expect(native.playing()).toBe('2');
    expect(native.overlapped()).toBe(false);

    await stopExclusivePlayback(resB.session);
    expect(native.playing()).toBe(null);
    await stopExclusivePlayback();
  });

  it.each(['start', 'stop'])('a %s gets past a stream whose server never answers', async (next) => {
    const native = fakeNative();
    let reading = () => {};
    const opened = new Promise<void>((r) => (reading = r));
    const startAsync = native.mod.startAsync;
    native.mod.startAsync = async (o) => {
      if (!o.path) return startAsync(o);
      reading();
      const ok = await fetch(o.path).then((r) => r.ok, () => false);
      return { ok, error: '', state: { ...EMPTY_EXCLUSIVE_STATE } };
    };
    useNativeAddonForTests(native.mod);

    const stuck = startExclusivePlayback({ url: 'https://example.com/a.flac' });
    await opened;
    if (next === 'start') expect((await startExclusivePlayback({ bytes: new Uint8Array(8), startSec: 2 })).ok).toBe(true);
    else await stopExclusivePlayback();
    expect((await stuck).ok).toBe(false);
    await stopExclusivePlayback();
  });
});

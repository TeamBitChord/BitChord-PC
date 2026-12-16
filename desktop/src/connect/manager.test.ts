import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The desktop's Connect manager against a scripted network: what turning
 * Connect off really stops.
 */

const dir = mkdtempSync(join(os.tmpdir(), 'bitchord-connect-'));
const file = join(dir, 'bitchord-connect.json');

vi.mock('electron', () => ({
  app: { getPath: () => dir, getVersion: () => 'test' },
  powerMonitor: { on: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}));

vi.mock('./discovery', () => ({
  browse: async () => [{ id: 'phone-1', name: 'Pixel', host: '10.0.0.2', port: 47231, via: 'mdns' }],
  gateways: async () => [],
  networkSignature: () => 'net',
}));

const link = { close: vi.fn(), onClosed: vi.fn(), send: vi.fn(), peer: { name: 'Pixel' } };
let resumed: () => void = () => {};
vi.mock('./link', async (actual) => ({
  ...(await actual<typeof import('./link')>()),
  greet: async () => ({
    socket: { close: vi.fn() },
    hello: { t: 'hello', v: 1, id: 'phone-1', name: 'Pixel', platform: 'android', form: 'phone', app: '', nonce: '', known: true },
    clientNonce: Buffer.alloc(16),
    serverNonce: Buffer.alloc(16),
  }),
  Link: { resume: () => new Promise((resolve) => (resumed = () => resolve(link))) },
}));

const { ConnectManager } = await import('./manager');

function seed() {
  const phones = [{ id: 'phone-1', name: 'Pixel', platform: 'android', form: 'phone', key: 'a2V5', pairedAt: 1, host: '10.0.0.2', port: 47231 }];
  writeFileSync(file, JSON.stringify({ deviceId: 'pc-1', phones: { sealed: false, data: JSON.stringify(phones) } }));
}

let manager: InstanceType<typeof ConnectManager> | null = null;
afterEach(() => {
  manager?.set({ enabled: false });
  manager = null;
  link.close.mockClear();
});

describe('ConnectManager', () => {
  it('lets go of a link that arrives after Connect was turned off', async () => {
    seed();
    manager = new ConnectManager(() => {});
    manager.start();
    await vi.waitFor(() => expect(resumed).toBeTypeOf('function'));
    await new Promise((r) => setTimeout(r, 0));
    manager.set({ enabled: false });
    resumed();
    await vi.waitFor(() => expect(link.close).toHaveBeenCalledWith('off'));
    expect(manager.snapshot().devices.some((d) => d.connected)).toBe(false);
  });
});

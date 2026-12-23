// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { localTrackId } from './ids';
import type { LocalFile, ScanOptions, ScanResult } from './scan';

const file: LocalFile = {
  path: '/Music/gone.mp3',
  name: 'gone.mp3',
  size: 1,
  lastModified: 1,
  art: null,
  title: 'Gone',
  artist: null,
  album: null,
  albumArtist: null,
  track: null,
  year: null,
  durationSec: 40,
};

const notFound = () => Promise.reject(new DOMException('A requested file or directory could not be found', 'NotFoundError'));
const root = {
  kind: 'directory',
  name: 'Music',
  queryPermission: async () => 'granted',
  getFileHandle: notFound,
  getDirectoryHandle: notFound,
  async *values() {},
};

const saveScan = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./store', () => ({
  readRoot: async () => root,
  readIndex: async () => ({ files: [file], art: new Map() }),
  saveRoot: async () => {},
  saveScan,
}));

let scan: ((options: ScanOptions) => Promise<ScanResult>) | null = null;
vi.mock('./scan', async (original) => {
  const real = await original<typeof import('./scan')>();
  return { ...real, scanFolder: (dir: never, options: ScanOptions) => (scan ? scan(options) : real.scanFolder(dir, options)) };
});

describe('localCopy', () => {
  it('names a file deleted since the scan as gone, not with the browser’s error', async () => {
    const { localCopy, startLocalLibrary, useLocalLibrary } = await import('./library');
    await startLocalLibrary();
    // The launch rescan (an empty folder here) has run; put the stale index back, as before a rescan notices.
    useLocalLibrary.setState({ files: [file] });
    await expect(localCopy(localTrackId(file.path))).rejects.toThrow('This song isn’t in your Local Music folder any more.');
  });
});

describe('rescan', () => {
  it('asks for every cover the index does not hold, and keeps nothing once the folder is removed', async () => {
    const { forgetFolder, rescan, startLocalLibrary, useLocalLibrary } = await import('./library');
    await startLocalLibrary();
    saveScan.mockClear();
    const covered = { ...file, art: 'cover' };
    const known: string[][] = [];
    scan = async ({ knownArt }) => {
      known.push([...knownArt]);
      return { files: [covered], art: new Map([['cover', new Blob(['x'])]]), read: 1 };
    };
    await rescan();
    await rescan();
    // As a new folder starts: an empty index, with the last one's cover still on screen.
    useLocalLibrary.setState({ files: [] });
    await rescan();
    expect(known).toEqual([[], ['cover'], []]);

    saveScan.mockClear();
    let finish = () => {};
    scan = () => new Promise((resolve) => (finish = () => resolve({ files: [covered], art: new Map(), read: 1 })));
    const scanning = rescan();
    await forgetFolder();
    finish();
    await scanning;
    expect(saveScan).not.toHaveBeenCalled();
    expect(useLocalLibrary.getState().files).toEqual([]);
  });
});

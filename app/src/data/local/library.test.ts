// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { localTrackId } from './ids';
import type { LocalFile } from './scan';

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

vi.mock('./store', () => ({
  readRoot: async () => root,
  readIndex: async () => ({ files: [file], art: new Map() }),
  saveRoot: async () => {},
  saveScan: async () => {},
}));

describe('localCopy', () => {
  it('names a file deleted since the scan as gone, not with the browser’s error', async () => {
    const { localCopy, startLocalLibrary, useLocalLibrary } = await import('./library');
    await startLocalLibrary();
    // The launch rescan (an empty folder here) has run; put the stale index back, as before a rescan notices.
    useLocalLibrary.setState({ files: [file] });
    await expect(localCopy(localTrackId(file.path))).rejects.toThrow('This song isn’t in your Local Music folder any more.');
  });
});

// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/data/music/queries', () => ({
  useLibraryPlaylists: () => ({ data: [] }),
  useSignedIn: () => true,
  prefetchPageData: () => {},
}));
vi.mock('@/data/spotify/queries', () => ({ useSpotifyPlaylists: () => ({ data: [] }) }));
vi.mock('@/extension/useExtensionUpdate', () => ({ useExtensionUpdate: () => ({ state: 'current' }) }));
vi.mock('@/extension/useSpotifyAuth', () => ({ useSpotifySignedIn: () => false }));
vi.mock('./AccountButton', () => ({ AccountButton: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

/** Loads the app's modules afresh, as a restart does. */
async function start() {
  vi.resetModules();
  delete document.documentElement.dataset.sidebar;
  const { Sidebar } = await import('./Sidebar');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<MemoryRouter><Sidebar /></MemoryRouter>));
}

function stop() {
  act(() => root.unmount());
  host.remove();
}

const press = (label: string) => act(() => host.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click());
const albums = () => host.querySelector<HTMLElement>('a[href="/library/albums"]')!;

beforeEach(() => localStorage.clear());
afterEach(stop);

it('collapses to icons that keep their names, and stays that way after a restart', async () => {
  await start();
  expect(document.documentElement.dataset.sidebar).toBeUndefined();
  expect(albums().title).toBe('');

  press('Collapse Sidebar');
  expect(document.documentElement.dataset.sidebar).toBe('collapsed');
  expect(albums().title).toBe('Albums');
  expect(albums().textContent).toBe('Albums');

  stop();
  await start();
  expect(document.documentElement.dataset.sidebar).toBe('collapsed');

  press('Expand Sidebar');
  expect(document.documentElement.dataset.sidebar).toBeUndefined();

  stop();
  await start();
  expect(document.documentElement.dataset.sidebar).toBeUndefined();
});

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockConfig = vi.hoisted(() => ({
  desktop: true,
  androidAppUrl: 'https://example.com',
  partyServerUrl: '',
  chromiumExtensionId: '',
  extensionChromeUrl: '',
  extensionFirefoxUrl: '',
  extensionManifestUrl: '',
}));

vi.mock('@/config', () => ({ config: mockConfig }));
vi.mock('@/party/listenTogether', () => ({ resumeSession: () => {} }));
vi.mock('@/party/partySync', () => ({ startPartySync: () => () => {} }));
vi.mock('@/connect/session', () => ({ startConnect: () => () => {} }));
vi.mock('@/playback/discordPresence', () => ({ useDiscordPresence: () => {} }));
vi.mock('@/playback/historyReporting', () => ({ startHistoryReporting: () => () => {} }));
vi.mock('@/playback/livePresence', () => ({ startLivePresence: () => () => {} }));
vi.mock('@/desktopConfigSync', () => ({ startConfigSync: () => () => {} }));
vi.mock('@/desktopPlaybackSync', () => ({ useDesktopPlaybackSync: () => {} }));
vi.mock('@/extension/useExtension', () => ({ useExtension: () => ({ state: 'ready' }) }));
vi.mock('@/extension/useExtensionUpdate', () => ({ useExtensionUpdate: () => ({ state: 'current' }) }));
vi.mock('@/extension/useSpotifyAuth', () => ({ useSpotifySignedIn: () => false }));
vi.mock('@/data/music/queries', () => ({
  useCategories: () => ({ data: [], isError: false }),
  useLibraryPlaylists: () => ({ data: [] }),
  useSearch: () => ({ data: null, isError: false }),
  useSetListSaved: () => ({ mutate: () => {}, isPending: false }),
  useSignedIn: () => false,
  useSuggestions: () => ({ data: null }),
  useYouTubeReady: () => ({ missing: false }),
  prefetchPageData: () => {},
}));
vi.mock('@/data/spotify/queries', () => ({ useSpotifyPlaylists: () => ({ data: [] }) }));
vi.mock('@/addons/store', () => ({
  addonName: () => '',
  ensureAddonsLoaded: () => Promise.resolve(),
  useAddons: (selector: (s: { sources: never[] }) => unknown) => selector({ sources: [] }),
}));
vi.mock('./AccountButton', () => ({ AccountButton: () => null }));
vi.mock('./PlayerBar', () => ({ PlayerBar: () => null }));
vi.mock('./SidePanel', () => ({ SidePanel: () => null }));
vi.mock('./WindowControls', () => ({ WindowControls: () => null }));
vi.mock('./AudioPipelineDialog', () => ({ AudioPipelineDialog: () => null }));
vi.mock('./AutomixOverviewDialog', () => ({ AutomixOverviewDialog: () => null }));
vi.mock('./SongInfoDialog', () => ({ SongInfoDialog: () => null }));
vi.mock('./UpdateDialog', () => ({ SoftwareUpdateHost: () => null }));
vi.mock('./fullScreenLoader', () => ({
  FullScreenPlayer: () => <div data-testid="fs-stub" />,
}));
vi.mock('./useKeyboardShortcuts', () => ({ useKeyboardShortcuts: () => {} }));
vi.mock('./navigationMemory', () => ({
  getLastNonSettingsHref: () => '/home',
  getLastSearchHref: () => '/search',
  isSettingsPath: () => false,
  scrollPageToTop: () => {},
  useRouteMemoryAndScroll: () => {},
}));
vi.mock('@/components/Toaster', () => ({ Toaster: () => null }));

import { DetailHeader } from '@/components/music/DetailHeader';
import SearchPage from '@/pages/SearchPage';
import { useUi } from '@/state/ui';
import { AppShell } from './AppShell';
import { Sidebar } from './Sidebar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function wrap(node: ReactNode, initialEntry = '/search') {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[initialEntry]}>{node}</MemoryRouter>
    </QueryClientProvider>
  );
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mockConfig.desktop = true;
  useUi.setState({ fullScreen: false, fullScreenPhase: 'closed', modalDepth: 0 });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useUi.setState({ fullScreen: false, fullScreenPhase: 'closed', modalDepth: 0 });
});

describe('frameless window top drag region clearance', () => {
  it('mounts the top window drag strip on desktop and hides it while the full-screen player is open', () => {
    act(() => root.render(wrap(<AppShell />, '/home')));
    expect(host.querySelector('[data-window-drag-region]')).not.toBeNull();

    act(() => useUi.getState().setFullScreen(true));
    expect(host.querySelector('[data-window-drag-region]')).toBeNull();

    act(() => useUi.setState({ fullScreen: false, fullScreenPhase: 'closed' }));
    expect(host.querySelector('[data-window-drag-region]')).not.toBeNull();
  });

  it('clears the 32px top drag strip on SearchPage in desktop mode and preserves web spacing', () => {
    act(() => root.render(wrap(<SearchPage />, '/search')));
    const form = host.querySelector<HTMLFormElement>('form[role="search"]');
    expect(form).not.toBeNull();
    const stickyBar = form!.parentElement!.parentElement!;

    expect(stickyBar.className).toContain('pt-9');
    expect(stickyBar.className).toContain('pb-3');

    mockConfig.desktop = false;
    act(() => root.render(wrap(<SearchPage />, '/search')));
    expect(stickyBar.className).toContain('py-3');
    expect(stickyBar.className).not.toContain('pt-9');
  });

  it('clears the 32px top drag strip on DetailHeader back button in desktop mode', () => {
    act(() =>
      root.render(
        wrap(
          <DetailHeader
            info={{
              title: 'Album',
              subtitle: '',
              meta: '',
              description: null,
              thumbnail: null,
              artists: [],
              explicit: false,
              library: null,
            }}
            canPlay={false}
            onPlay={() => {}}
            onShuffle={() => {}}
          />,
          '/album/1',
        ),
      ),
    );
    const back = host.querySelector<HTMLButtonElement>('button[aria-label="Back"]');
    expect(back).not.toBeNull();
    expect(back!.parentElement!.className).toContain('pt-9');

    mockConfig.desktop = false;
    act(() =>
      root.render(
        wrap(
          <DetailHeader
            info={{
              title: 'Album',
              subtitle: '',
              meta: '',
              description: null,
              thumbnail: null,
              artists: [],
              explicit: false,
              library: null,
            }}
            canPlay={false}
            onPlay={() => {}}
            onShuffle={() => {}}
          />,
          '/album/1',
        ),
      ),
    );
    expect(back!.parentElement!.className).toContain('pt-5');
    expect(back!.parentElement!.className).not.toContain('pt-9');
  });

  it('clears the 32px top drag strip for the Sidebar home logo on desktop', () => {
    act(() => root.render(wrap(<Sidebar />, '/home')));
    const logoLink = host.querySelector<HTMLAnchorElement>('a[aria-label="BitChord, Home"]');
    expect(logoLink).not.toBeNull();
    expect(logoLink!.parentElement!.className).toContain('mt-6');

    mockConfig.desktop = false;
    act(() => root.render(wrap(<Sidebar />, '/home')));
    expect(logoLink!.parentElement!.className).toContain('mt-1');
    expect(logoLink!.parentElement!.className).not.toContain('mt-6');
  });
});

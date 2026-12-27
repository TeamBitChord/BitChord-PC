// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockOpenExternal, mockDesktop } = vi.hoisted(() => {
  const openExternal = vi.fn();
  const desktop = {
    platform: 'win32',
    openExternal: (...args: unknown[]) => openExternal(...args),
  };
  return { mockOpenExternal: openExternal, mockDesktop: desktop };
});

vi.mock('@/desktop', () => ({
  desktop: mockDesktop,
}));

vi.mock('@/shell/softwareUpdate', () => ({
  useSoftwareUpdate: () => ({ currentVersion: '1.11.0' }),
}));

vi.mock('@/addons/store', () => ({
  ensureAddonsLoaded: vi.fn().mockResolvedValue(undefined),
  useAddons: (selector: (s: { sources: unknown[]; loaded: boolean }) => unknown) =>
    selector({ sources: [], loaded: true }),
}));

vi.mock('@/party/useParty', () => ({
  useParty: () => ({ code: null }),
}));

import SettingsPage from './SettingsPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mockOpenExternal.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('SettingsPage colophon', () => {
  it('renders BitChord Desktop with its version in the footer, and hides it during search', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <SettingsPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    const footer = host.querySelector('footer');
    expect(footer).not.toBeNull();
    expect(footer!.textContent).toContain('BitChord Desktop v1.11.0');
    expect(footer!.textContent).toContain('GitHub');
    expect(footer!.textContent).toContain('Developer');
    expect(footer!.textContent).toContain('Discord');
    expect(footer!.textContent).toContain('Website');
    expect(footer!.textContent).toContain('~YouTube Music & Listen Together Backend');

    const githubLink = Array.from(footer!.querySelectorAll('a')).find((a) => a.textContent === 'GitHub')!;
    act(() => githubLink.click());
    expect(mockOpenExternal).toHaveBeenCalledWith('https://github.com/TeamBitChord/BitChord-PC');

    const devLink = Array.from(footer!.querySelectorAll('a')).find((a) => a.textContent === 'Developer')!;
    act(() => devLink.click());
    expect(mockOpenExternal).toHaveBeenCalledWith('https://github.com/TeamBitChord/BitChord-PC/graphs/contributors');

    const input = host.querySelector('input[aria-label="Search settings"]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'downloads');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector('footer')).toBeNull();
  });

  it('links to Content Preferences from Settings root without a Customize Home control there', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <SettingsPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    const links = Array.from(host.querySelectorAll('a'));
    expect(links.some((a) => a.getAttribute('href') === '/settings/content' && a.textContent?.includes('Content Preferences'))).toBe(true);
    expect(host.textContent).not.toContain('Customize Home');

    // Android's Content Preferences rows stay searchable from Settings.
    for (const query of ['customize home', 'recents', 'top picks', 'hide home moods', 'music video']) {
      const input = host.querySelector('input[aria-label="Search settings"]') as HTMLInputElement;
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, query);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(Array.from(host.querySelectorAll('a')).some((a) => a.getAttribute('href') === '/settings/content')).toBe(true);
    }
  });
});

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/desktop', () => ({
  BIT_PERFECT_HIDDEN: true,
  isBitPerfectBypassActive: () => false,
  isBitPerfectEligibleDevice: () => false,
  isBluetoothOutputDevice: () => false,
  useDesktopSettings: () => ({ data: {} }),
  useExclusiveCapabilities: () => ({ data: null }),
  useExclusiveDevices: () => ({ data: [], refetch: vi.fn() }),
  useExclusiveSupported: () => ({ data: false }),
  useSetDesktopSettings: () => ({ mutate: vi.fn() }),
}));

vi.mock('@/party/listenTogether', () => ({
  useParty: (selector: (state: { code: string | null }) => unknown) => selector({ code: null }),
}));

vi.mock('@/shell/AutomixWarning', () => ({
  useTurnOnAutomix: () => ({ turnOn: vi.fn(), dialog: null }),
}));

vi.mock('@/shell/QualityBadge', () => ({
  BitPerfectMark: () => null,
}));

import PlaybackSettingsPage from './PlaybackSettingsPage';
import { usePlayer } from '@/state/player';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  usePlayer.setState({ instantSongSwitch: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
});

function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PlaybackSettingsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

function toggle(label: string): HTMLInputElement {
  const row = Array.from(host.querySelectorAll('label')).find((l) => l.textContent?.includes(label));
  if (!row) throw new Error(`No toggle for ${label}`);
  return row.querySelector('input[type=checkbox]') as HTMLInputElement;
}

describe('PlaybackSettingsPage Instant Song Switch', () => {
  it('shows the Instant Song Switch toggle and persists its ON/OFF value', () => {
    render();
    const input = toggle('Instant Song Switch');
    expect(input.checked).toBe(true);

    act(() => input.click());
    expect(usePlayer.getState().instantSongSwitch).toBe(false);
    expect(input.checked).toBe(false);
    expect(JSON.parse(localStorage.getItem('bitchord:player') ?? '{}').instantSongSwitch).toBe(false);

    act(() => input.click());
    expect(usePlayer.getState().instantSongSwitch).toBe(true);
    expect(input.checked).toBe(true);
    expect(JSON.parse(localStorage.getItem('bitchord:player') ?? '{}').instantSongSwitch).toBe(true);
  });
});

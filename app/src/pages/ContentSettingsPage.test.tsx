// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/desktop', () => ({ desktop: {} }));
vi.mock('@/data/music/queries', () => ({ useHome: () => ({ data: undefined }) }));

import ContentSettingsPage from './ContentSettingsPage';
import { useHomeLayout } from '@/data/homeLayout';
import { usePlayer } from '@/state/player';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  useHomeLayout.getState().reset();
  usePlayer.setState({
    preferMusicOnly: false,
    hideRecents: false,
    hideTopPicks: false,
    hideHomeMoods: false,
  });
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
          <ContentSettingsPage />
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

function flip(input: HTMLInputElement) {
  act(() => input.click());
}

describe('ContentSettingsPage', () => {
  it('has the Content Preferences title and all five Android rows in order', () => {
    render();
    expect(host.querySelector('h1')?.textContent).toBe('Content Preferences');
    const rows = Array.from(host.querySelectorAll('label, button'))
      .map((el) => el.textContent ?? '')
      .filter((t) => /Customize Home|Prefer Music Only|Hide Recents|Hide Top Picks|Hide Home Moods/.test(t));
    expect(rows.map((t) => t.match(/Customize Home|Prefer Music Only|Hide Recents|Hide Top Picks|Hide Home Moods/)?.[0])).toEqual([
      'Customize Home',
      'Prefer Music Only',
      'Hide Recents',
      'Hide Top Picks',
      'Hide Home Moods',
    ]);
  });

  it('persists every hide switch in player settings and localStorage', () => {
    render();
    flip(toggle('Hide Recents'));
    flip(toggle('Hide Top Picks'));
    flip(toggle('Hide Home Moods'));
    flip(toggle('Prefer Music Only'));
    expect(usePlayer.getState().hideRecents).toBe(true);
    expect(usePlayer.getState().hideTopPicks).toBe(true);
    expect(usePlayer.getState().hideHomeMoods).toBe(true);
    expect(usePlayer.getState().preferMusicOnly).toBe(true);
    const saved = JSON.parse(localStorage.getItem('bitchord:player') ?? '{}');
    expect(saved.hideRecents).toBe(true);
    expect(saved.hideTopPicks).toBe(true);
    expect(saved.hideHomeMoods).toBe(true);
  });

  it('opens Customize Home from Content Preferences, persists immediately and keeps Restore Default in the dialog', () => {
    render();
    const button = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Customize Home'))!;
    act(() => button.click());
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Top Picks for You');
    expect(dialog.textContent).toContain('Find Your Mood');

    const restore = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Restore Default')!;
    expect((restore as HTMLButtonElement).disabled).toBe(true);

    // Toggle a row: persisted right away without pressing Done.
    const firstSwitch = dialog.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(firstSwitch.checked).toBe(true);
    act(() => flip(firstSwitch));
    expect(useHomeLayout.getState().layout.sections.length).toBeGreaterThan(0);
    expect(useHomeLayout.getState().layout.sections[0]?.visible).toBe(false);
    expect((restore as HTMLButtonElement).disabled).toBe(false);

    // Restore Default clears the layout but keeps the dialog open.
    act(() => restore.click());
    expect(useHomeLayout.getState().layout.isDefault).toBe(true);
    expect(document.querySelector('[role=dialog]')).not.toBeNull();

    const done = Array.from(document.querySelector('[role=dialog]')!.querySelectorAll('button'))
      .find((b) => b.textContent === 'Done')!;
    act(() => done.click());
    expect(document.querySelector('[role=dialog]')).toBeNull();
  });
});

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/extension/useExtension', () => ({
  useExtension: () => ({ state: 'missing' }),
}));

import { useUi } from '@/state/ui';
import AppearanceSettingsPage from './AppearanceSettingsPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  useUi.setState({ artworkTilt: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AppearanceSettingsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

describe('AppearanceSettingsPage 3D artwork tilt', () => {
  it('shows the setting with its description, on by default, and persists toggles', () => {
    renderPage();
    const label = Array.from(host.querySelectorAll('label')).find((el) =>
      el.textContent?.includes('3D Artwork Tilt'),
    )!;
    expect(label).toBeDefined();
    expect(label.textContent).toContain('Make album artwork tilt interactively towards your cursor when hovering over it.');

    const input = label.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(input.checked).toBe(true);

    act(() => input.click());
    expect(input.checked).toBe(false);
    expect(useUi.getState().artworkTilt).toBe(false);
    expect(localStorage.getItem('bitchord:artwork-tilt')).toBe('false');

    act(() => input.click());
    expect(input.checked).toBe(true);
    expect(useUi.getState().artworkTilt).toBe(true);
    expect(localStorage.getItem('bitchord:artwork-tilt')).toBe('true');
  });
});

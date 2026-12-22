// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

it('shows the language menu below Theme and saves an explicit selection', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.setItem('bitchord:language', 'es');
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  const { default: Appearance } = await import('./AppearanceSettingsPage');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={client}><MemoryRouter><Appearance /></MemoryRouter></QueryClientProvider>,
    ));
    const row = Array.from(host.querySelectorAll('label')).find((el) => el.textContent?.includes('Idioma'))!;
    expect(row.previousElementSibling?.textContent).toContain('Tema');
    await act(async () => row.querySelector('button')!.click());
    const items = Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
    const { languages } = await import('@bitchord/shared/locales');
    const labels = items.map((item) => item.textContent?.trim());
    expect(labels).toEqual(['Sistema', ...languages.map(({ label }) => label)]);
    expect(labels.indexOf('English')).toBeGreaterThan(0);
    expect(labels.indexOf('Español')).toBeGreaterThan(labels.indexOf('English'));
    await act(async () => items[labels.indexOf('English')]!.click());
    expect(localStorage.getItem('bitchord:language')).toBe('en');
    expect(reload).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

/** A page the shim can be asked to run a script in, at whatever origin it has committed. */
const pages = vi.hoisted(() => {
  // The shim reads Chromium's version for its user agent as it loads.
  (process.versions as Record<string, string>).chrome ??= '140.0.0.0';
  const byId = new Map<number, { mainFrame: { origin: string; url: string }; ran: string[]; loading: boolean }>();
  return {
    byId,
    add(id: number, url: string, { loading = false } = {}) {
      const page = {
        mainFrame: { origin: new URL(url).origin, url },
        ran: [] as string[],
        loading,
        isDestroyed: () => false,
        isLoadingMainFrame: () => page.loading,
        executeJavaScript: async (source: string) => {
          page.ran.push(source);
          return 'token';
        },
      };
      byId.set(id, page);
      return page;
    },
  };
});

vi.mock('electron', () => ({
  app: { getPath: () => '' },
  session: { defaultSession: {} },
  webContents: { fromId: (id: number) => pages.byId.get(id) },
}));

await import('./browserShim');
const { scripting } = (globalThis as unknown as { browser: { scripting: { executeScript: (o: unknown) => Promise<unknown> } } })
  .browser;

const readToken = () => 'token';

describe('scripting.executeScript', () => {
  it('runs in a page that has committed https://discord.com', async () => {
    const page = pages.add(1, 'https://discord.com/app');
    await expect(scripting.executeScript({ target: { tabId: 1 }, func: readToken })).resolves.toEqual([{ frameId: 0, result: 'token' }]);
    expect(page.ran).toHaveLength(1);
  });

  it.each([
    'https://accounts.google.com/',
    'https://discord.com.evil.example/app',
    'https://www.discord.com/app',
    'http://discord.com/app',
    'https://discord.com:8443/app',
  ])('refuses a page at %s', async (url) => {
    const page = pages.add(2, url);
    await expect(scripting.executeScript({ target: { tabId: 2 }, func: readToken })).rejects.toThrow();
    expect(page.ran).toHaveLength(0);
  });

  // Electron holds a script back while the main frame loads, then runs it in
  // whatever page is there by then: the origin checked above may be gone.
  it('refuses a discord.com page whose main frame is still loading', async () => {
    const page = pages.add(3, 'https://discord.com/app', { loading: true });
    await expect(scripting.executeScript({ target: { tabId: 3 }, func: readToken })).rejects.toThrow();
    expect(page.ran).toHaveLength(0);
  });

  it('wraps the script so it runs only in a page at https://discord.com when it finally runs', async () => {
    const page = pages.add(4, 'https://discord.com/app');
    const echo = (...args: unknown[]) => args;
    await scripting.executeScript({ target: { tabId: 4 }, func: echo, args: ['a', 1] });
    const [source] = page.ran;
    const run = (origin: string) => runInNewContext(source!, { location: { origin } });
    expect(run('https://discord.com')).toEqual(['a', 1]);
    for (const origin of ['https://accounts.google.com', 'https://discord.com.evil.example', 'https://www.discord.com', 'null']) {
      expect(run(origin), origin).toBeUndefined();
    }
  });
});

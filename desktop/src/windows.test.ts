import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ELECTRON_UA = vi.hoisted(
  () =>
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) BitChord/1.10.0 Chrome/156.0.8078.109 Electron/45.5.0 Safari/537.36',
);

/** Electron, as far as windows.ts uses it: events are plain EventEmitters the tests fire by hand. */
const electron = await vi.hoisted(async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  const { pathToFileURL: toFileUrl } = await import('node:url');
  let nextId = 1;

  class FakeWebContents extends Emitter {
    id = nextId++;
    userAgent: string | null = null;
    url = '';
    destroyed = false;
    focused = false;
    sent: { channel: string; args: unknown[] }[] = [];
    loaded: string[] = [];
    reloads = 0;
    stops = 0;
    backs = 0;
    history = { back: false };
    mainFrame = { url: '', origin: '' };
    navigationHistory = {
      canGoBack: () => this.history.back,
      goBack: () => void this.backs++,
    };
    setUserAgent(userAgent: string) {
      this.userAgent = userAgent;
    }
    setWindowOpenHandler() {}
    loadURL(url: string) {
      this.loaded.push(url);
      return Promise.resolve();
    }
    loadFile(file: string) {
      this.loaded.push(toFileUrl(file).href);
      return Promise.resolve();
    }
    getURL() {
      return this.url;
    }
    reload() {
      this.reloads++;
    }
    stop() {
      this.stops++;
    }
    focus() {
      this.focused = true;
    }
    isFocused() {
      return this.focused;
    }
    isDestroyed() {
      return this.destroyed;
    }
    close() {
      this.destroyed = true;
    }
    send(channel: string, ...args: unknown[]) {
      this.sent.push({ channel, args });
    }
  }

  class FakeView {
    webContents = new FakeWebContents();
    bounds = { x: 0, y: 0, width: 0, height: 0 };
    visible = true;
    constructor(public options: { webPreferences?: Record<string, unknown> } = {}) {
      views.push(this);
    }
    setBounds(bounds: { x: number; y: number; width: number; height: number }) {
      this.bounds = bounds;
    }
    setVisible(visible: boolean) {
      this.visible = visible;
    }
    getVisible() {
      return this.visible;
    }
  }

  class FakeBaseWindow extends Emitter {
    title: string;
    destroyed = false;
    children: FakeView[] = [];
    contentView = { addChildView: (view: FakeView) => this.children.push(view) };
    constructor(public options: { title?: string } = {}) {
      super();
      this.title = options.title ?? 'Electron';
      baseWindows.push(this);
    }
    setTitle(title: string) {
      this.title = title;
    }
    getTitle() {
      return this.title;
    }
    getContentBounds() {
      return { x: 0, y: 0, width: 520, height: 760 };
    }
    isDestroyed() {
      return this.destroyed;
    }
    focus() {}
    close() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.emit('closed');
    }
  }

  const views: FakeView[] = [];
  const baseWindows: FakeBaseWindow[] = [];
  const app = new Emitter() as InstanceType<typeof Emitter> & { userAgentFallback: string };
  app.userAgentFallback = '';
  const ipcHandlers = new Map<string, (...args: unknown[]) => unknown>();
  const ipcListeners = new Map<string, (...args: unknown[]) => unknown>();
  const cookieStore: { name: string; domain: string; path: string; value: string }[] = [];
  const permission: {
    request?: (wc: unknown, permission: string, callback: (granted: boolean) => void, details: unknown) => void;
    check?: (wc: unknown, permission: string, origin: string, details: unknown) => boolean;
  } = {};
  const storageCleared: unknown[] = [];

  return {
    FakeWebContents,
    FakeView,
    FakeBaseWindow,
    views,
    baseWindows,
    app,
    ipcHandlers,
    ipcListeners,
    cookieStore,
    permission,
    storageCleared,
    module: {
      BaseWindow: FakeBaseWindow,
      WebContentsView: FakeView,
      app,
      ipcMain: {
        handle: (channel: string, handler: (...args: unknown[]) => unknown) => ipcHandlers.set(channel, handler),
        on: (channel: string, handler: (...args: unknown[]) => unknown) => ipcListeners.set(channel, handler),
      },
      session: {
        defaultSession: {
          cookies: {
            get: async ({ url, name, domain }: { url?: string; name?: string; domain?: string }) =>
              cookieStore.filter((c) => {
                if (name && c.name !== name) return false;
                const bare = c.domain.replace(/^\./, '');
                if (domain) return bare === domain || bare.endsWith(`.${domain}`);
                if (url) {
                  const host = new URL(url).hostname;
                  return host === bare || host.endsWith(`.${bare}`);
                }
                return true;
              }),
            remove: async (url: string, name: string) => {
              const host = new URL(url).hostname;
              const index = cookieStore.findIndex((c) => c.name === name && c.domain.replace(/^\./, '') === host);
              if (index >= 0) cookieStore.splice(index, 1);
            },
          },
          clearStorageData: async (options: unknown) => void storageCleared.push(options),
          setPermissionRequestHandler: (handler: typeof permission.request) => (permission.request = handler),
          setPermissionCheckHandler: (handler: typeof permission.check) => (permission.check = handler),
        },
      },
      shell: { openExternal: vi.fn() },
    },
  };
});

vi.mock('electron', () => {
  electron.app.userAgentFallback = ELECTRON_UA;
  return electron.module;
});

const windows = await import('./windows');
const { openBrowserWindow, installSignInGuards, onSignInResult, closeBrowserWindow, signOutOf } = windows;
type FakeWebContents = InstanceType<typeof electron.FakeWebContents>;
type FakeView = InstanceType<typeof electron.FakeView>;
type FakeBaseWindow = InstanceType<typeof electron.FakeBaseWindow>;

installSignInGuards();
const results: unknown[] = [];
onSignInResult((result) => results.push(result));

const BAR_URL = pathToFileURL(join(__dirname, 'signInChrome.html')).href;

/** Opens a sign-in window and hands back its parts. */
function open(url: string) {
  const before = electron.views.length;
  const page = openBrowserWindow(url) as unknown as FakeWebContents;
  const [first, second] = electron.views.slice(before) as [FakeView, FakeView];
  const content = first.webContents === page ? first : second;
  const bar = content === first ? second : first;
  const win = electron.baseWindows.at(-1) as FakeBaseWindow;
  return { page, content, bar, win };
}

/** What the bar was last told. */
const lastState = (bar: FakeView) =>
  bar.webContents.sent.filter((m) => m.channel === 'bitchord-signin:state').at(-1)?.args[0] as Record<string, unknown> | undefined;

const navigate = (page: FakeWebContents, url: string) => {
  page.url = url;
  page.mainFrame = { url, origin: new URL(url).origin };
  page.emit('did-navigate', {}, url, 200, 'OK');
};

/** A navigation event as Electron 45 sends it: a details object that can be prevented. */
function navigation(url: string, isMainFrame = true) {
  let prevented = false;
  return {
    event: { url, isMainFrame, isSameDocument: false, preventDefault: () => (prevented = true) },
    prevented: () => prevented,
  };
}

beforeEach(() => {
  results.length = 0;
  electron.cookieStore.length = 0;
});

describe('openBrowserWindow', () => {
  it("gives Google's sign-in Electron's own user agent", () => {
    const { page } = open('https://accounts.google.com/ServiceLogin?continue=https://music.youtube.com/');
    expect(page.userAgent).toBe(ELECTRON_UA);
  });

  it("leaves other sign-ins on the app's Chrome user agent", () => {
    expect(open('https://accounts.spotify.com/login').page.userAgent).toBeNull();
    expect(open('https://discord.com/login').page.userAgent).toBeNull();
  });

  it('gives the page no preload, a sandbox and the app session', () => {
    const { content, bar } = open('https://accounts.spotify.com/login');
    const prefs = content.options.webPreferences ?? {};
    expect(prefs.preload).toBeUndefined();
    expect(prefs.sandbox).toBe(true);
    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.session).toBe(electron.module.session.defaultSession);
    // The bar is ours: its own preload, sandboxed, loaded from the packaged file.
    const barPrefs = bar.options.webPreferences ?? {};
    expect(String(barPrefs.preload)).toMatch(/signInChromePreload\.cjs$/);
    expect(barPrefs.sandbox).toBe(true);
    expect(barPrefs.contextIsolation).toBe(true);
    expect(bar.webContents.loaded).toEqual([BAR_URL]);
  });

  it('keeps the bar above the page, 48 px tall, and focuses the page', () => {
    const { content, bar, win, page } = open('https://accounts.spotify.com/login');
    expect(win.children.at(-1)).toBe(bar);
    expect(bar.bounds).toEqual({ x: 0, y: 0, width: 520, height: 48 });
    expect(content.bounds).toEqual({ x: 0, y: 48, width: 520, height: 712 });
    expect(page.focused).toBe(true);
  });

  it('lists the page as the tab, so the shim reaches it', () => {
    const { page } = open('https://discord.com/app');
    navigate(page, 'https://discord.com/app');
    expect(windows.browserWindows()).toContainEqual({ id: page.id, url: 'https://discord.com/app' });
  });
});

describe('the bar shows committed URLs only', () => {
  it('takes the host from did-navigate, and only loading from did-start-navigation', () => {
    const { page, bar, win } = open('https://accounts.google.com/ServiceLogin');
    navigate(page, 'https://accounts.google.com/ServiceLogin?x=1');
    expect(lastState(bar)).toMatchObject({ host: 'accounts.google.com', secure: true, expected: true, service: 'google' });
    expect(win.title).toBe('Sign in: accounts.google.com | BitChord');

    page.emit('did-start-navigation', { url: 'https://evil.example/', isMainFrame: true, isSameDocument: false });
    expect(lastState(bar)).toMatchObject({ host: 'accounts.google.com', loading: true });
    expect(win.title).toBe('Sign in: accounts.google.com | BitChord');

    page.emit('did-stop-loading');
    expect(lastState(bar)).toMatchObject({ host: 'accounts.google.com', loading: false });
  });

  it('flags an off-list https host, and follows in-page navigations of the main frame only', () => {
    const { page, bar } = open('https://accounts.google.com/ServiceLogin');
    page.emit('did-navigate-in-page', {}, 'https://evil.example/#x', false, 1, 1);
    expect(lastState(bar)?.host).not.toBe('evil.example');
    page.emit('did-navigate-in-page', {}, 'https://sso.example.edu/#x', true, 1, 1);
    expect(lastState(bar)).toMatchObject({ host: 'sso.example.edu', expected: false, secure: true });
  });
});

describe('navigation guard', () => {
  it.each(['http://accounts.google.com/', 'app://bitchord/', 'file:///C:/x', 'bitchord-extension://app/x', 'javascript:alert(1)'])(
    'prevents will-navigate and will-redirect to %s',
    (url) => {
      const { page } = open('https://accounts.google.com/ServiceLogin');
      for (const name of ['will-navigate', 'will-redirect']) {
        const nav = navigation(url);
        page.emit(name, nav.event, url);
        expect(nav.prevented(), name).toBe(true);
      }
    },
  );

  it('lets https through', () => {
    const { page } = open('https://accounts.google.com/ServiceLogin');
    for (const name of ['will-navigate', 'will-redirect']) {
      const nav = navigation('https://sso.example.edu/');
      page.emit(name, nav.event, 'https://sso.example.edu/');
      expect(nav.prevented(), name).toBe(false);
    }
  });

  it("keeps the bar on its own page", () => {
    const { bar } = open('https://accounts.google.com/ServiceLogin');
    const nav = navigation('https://evil.example/');
    bar.webContents.emit('will-navigate', nav.event, 'https://evil.example/');
    expect(nav.prevented()).toBe(true);
  });
});

describe('certificate errors', () => {
  it('stops and hides the page, shows the error, and never trusts the certificate', () => {
    const { page, content, bar, win } = open('https://accounts.google.com/ServiceLogin');
    navigate(page, 'https://accounts.google.com/ServiceLogin');
    const callback = vi.fn();
    let prevented = false;
    electron.app.emit(
      'certificate-error',
      { preventDefault: () => (prevented = true) },
      page,
      'https://accounts.google.com/x',
      'net::ERR_CERT_AUTHORITY_INVALID',
      {},
      callback,
      true,
    );
    expect(prevented).toBe(false);
    expect(callback).not.toHaveBeenCalledWith(true);
    // The bar names the host whose certificate failed, and doesn't call it encrypted.
    expect(lastState(bar)).toMatchObject({ status: 'cert-error', host: 'accounts.google.com', secure: false, expected: false });
    expect(content.visible).toBe(false);
    expect(page.stops).toBeGreaterThan(0);
    expect(bar.bounds.height).toBe(760);

    // Nothing the page does afterwards brings it back.
    page.emit('did-fail-load', {}, -202, 'ERR_CERT_AUTHORITY_INVALID', 'https://accounts.google.com/x', true);
    navigate(page, 'https://accounts.google.com/ServiceLogin');
    expect(lastState(bar)).toMatchObject({ status: 'cert-error' });
    expect(content.visible).toBe(false);

    win.close();
    expect(results).toContainEqual({ service: 'google', result: 'failed', reason: 'certificate' });
  });

  it("leaves other windows' and sub-frames' certificate errors alone", () => {
    const { page, bar, content } = open('https://accounts.spotify.com/login');
    navigate(page, 'https://accounts.spotify.com/login');
    electron.app.emit('certificate-error', { preventDefault() {} }, page, 'https://x.example/', 'net::ERR_CERT_DATE_INVALID', {}, vi.fn(), false);
    expect(lastState(bar)).toMatchObject({ status: 'ready' });
    expect(content.visible).toBe(true);
  });
});

describe('load errors', () => {
  it('shows the error panel for a failed main-frame load, offers Retry, and ignores -3', () => {
    const { page, bar, content } = open('https://accounts.spotify.com/login');
    page.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://accounts.spotify.com/login', true);
    page.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://ads.example/', false);
    expect(lastState(bar)?.status).not.toBe('load-error');

    page.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://accounts.spotify.com/login', true);
    expect(lastState(bar)).toMatchObject({ status: 'load-error' });
    expect(content.visible).toBe(false);

    const action = electron.ipcListeners.get('bitchord-signin:action')!;
    action({ sender: bar.webContents, senderFrame: { url: BAR_URL } }, 'reload');
    expect(page.loaded.at(-1)).toBe('https://accounts.spotify.com/login');

    navigate(page, 'https://accounts.spotify.com/login');
    expect(lastState(bar)).toMatchObject({ status: 'ready' });
    expect(content.visible).toBe(true);
  });

  it('treats a crashed page as a load error', () => {
    const { page, bar } = open('https://accounts.spotify.com/login');
    page.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
    expect(lastState(bar)).toMatchObject({ status: 'load-error' });
  });
});

describe('the window title', () => {
  it("can't be changed by the page", () => {
    const { page, win } = open('https://accounts.google.com/ServiceLogin');
    navigate(page, 'https://accounts.google.com/ServiceLogin');
    let prevented = false;
    page.emit('page-title-updated', { preventDefault: () => (prevented = true) }, 'accounts.google.com - Secure', true);
    expect(win.title).toBe('Sign in: accounts.google.com | BitChord');
    expect(prevented).toBe(true);
  });
});

describe('results', () => {
  it('says closed when the window closes before the session cookie', () => {
    const { win } = open('https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F');
    win.close();
    expect(results).toEqual([{ service: 'spotify', result: 'closed' }]);
  });

  it('says completed, and closes, once the page lands with the cookie', async () => {
    electron.cookieStore.push({ name: 'SAPISID', domain: '.youtube.com', path: '/', value: 'x' });
    const { page, win } = open('https://accounts.google.com/ServiceLogin?continue=https://music.youtube.com/');
    navigate(page, 'https://music.youtube.com/');
    await vi.waitFor(() => expect(win.destroyed).toBe(true));
    expect(results).toEqual([{ service: 'google', result: 'completed' }]);
    expect(page.destroyed).toBe(true);
  });

  it('says completed when the bridge closes the tab it read', () => {
    const { page } = open('https://discord.com/app');
    closeBrowserWindow(page.id, 'completed');
    expect(results).toEqual([{ service: 'discord', result: 'completed' }]);
  });
});

describe('bar IPC', () => {
  it('answers only a known bar loaded from the packaged file', async () => {
    const { page, bar, win } = open('https://accounts.google.com/ServiceLogin');
    navigate(page, 'https://accounts.google.com/ServiceLogin');
    page.history.back = true;
    navigate(page, 'https://accounts.google.com/v3/signin');
    const getState = electron.ipcHandlers.get('bitchord-signin:get-state')!;
    const action = electron.ipcListeners.get('bitchord-signin:action')!;

    const stranger = new electron.FakeWebContents();
    expect(await getState({ sender: stranger, senderFrame: { url: BAR_URL } })).toBeNull();
    expect(await getState({ sender: bar.webContents, senderFrame: { url: 'https://evil.example/' } })).toBeNull();
    expect(await getState({ sender: page, senderFrame: { url: BAR_URL } })).toBeNull();
    expect(await getState({ sender: bar.webContents, senderFrame: { url: BAR_URL } })).toMatchObject({ host: 'accounts.google.com' });

    action({ sender: stranger, senderFrame: { url: BAR_URL } }, 'back');
    action({ sender: page, senderFrame: { url: BAR_URL } }, 'close');
    action({ sender: bar.webContents, senderFrame: { url: 'https://evil.example/' } }, 'close');
    expect(page.backs).toBe(0);
    expect(win.destroyed).toBe(false);

    action({ sender: bar.webContents, senderFrame: { url: BAR_URL } }, 'nonsense');
    action({ sender: bar.webContents, senderFrame: { url: BAR_URL } }, 'back');
    expect(page.backs).toBe(1);
    action({ sender: bar.webContents, senderFrame: { url: BAR_URL } }, 'close');
    expect(win.destroyed).toBe(true);
  });
});

describe('keyboard', () => {
  const key = (contents: FakeWebContents, input: Record<string, unknown>) => {
    let prevented = false;
    contents.emit('before-input-event', { preventDefault: () => (prevented = true) }, { type: 'keyDown', control: false, meta: false, shift: false, alt: false, ...input });
    return prevented;
  };

  it('moves focus between bar and page with F6, and closes on Ctrl+W', () => {
    const { page, bar, win } = open('https://accounts.google.com/ServiceLogin');
    page.focused = true;
    expect(key(page, { key: 'F6' })).toBe(true);
    expect(bar.webContents.focused).toBe(true);
    expect(bar.webContents.sent.some((m) => m.channel === 'bitchord-signin:focus')).toBe(true);
    page.focused = false;
    expect(key(bar.webContents, { key: 'F6', shift: true })).toBe(true);
    expect(page.focused).toBe(true);
    expect(key(page, { key: 'a' })).toBe(false);
    expect(win.destroyed).toBe(false);
    expect(key(page, { key: 'w', control: true })).toBe(true);
    expect(win.destroyed).toBe(true);
  });
});

describe('session permissions', () => {
  it('denies requests and checks from sign-in windows, and leaves the main page as before', () => {
    const { page, bar } = open('https://accounts.google.com/ServiceLogin');
    const mainPage = new electron.FakeWebContents();
    for (const permission of ['fullscreen', 'media', 'notifications', 'clipboard-sanitized-write', 'geolocation']) {
      const signIn = vi.fn();
      electron.permission.request!(page, permission, signIn, {});
      expect(signIn, permission).toHaveBeenCalledWith(false);
      const ours = vi.fn();
      electron.permission.request!(bar.webContents, permission, ours, {});
      expect(ours, permission).toHaveBeenCalledWith(false);
      // Electron's default, which the app page has always had: granted.
      const app = vi.fn();
      electron.permission.request!(mainPage, permission, app, {});
      expect(app, permission).toHaveBeenCalledWith(true);

      expect(electron.permission.check!(page, permission, 'https://accounts.google.com', {}), permission).toBe(false);
      expect(electron.permission.check!(mainPage, permission, 'app://bitchord', {}), permission).toBe(true);
    }
  });
});

describe('signOutOf', () => {
  it("removes only that service's cookies", async () => {
    electron.cookieStore.push(
      { name: 'sp_dc', domain: '.spotify.com', path: '/', value: '1' },
      { name: 'sp_t', domain: 'open.spotify.com', path: '/', value: '1' },
      { name: 'SAPISID', domain: '.google.com', path: '/', value: '1' },
      { name: 'x', domain: 'spotify.com.evil.example', path: '/', value: '1' },
    );
    expect(await signOutOf('spotify')).toBe(true);
    expect(electron.cookieStore.map((c) => c.name)).toEqual(['SAPISID', 'x']);
  });

  it("clears discord.com's stored session too, since Discord keeps it outside cookies", async () => {
    electron.cookieStore.push({ name: '__dcfduid', domain: 'discord.com', path: '/', value: '1' });
    await signOutOf('discord');
    expect(electron.cookieStore).toEqual([]);
    expect(electron.storageCleared).toContainEqual({ origin: 'https://discord.com', storages: ['localstorage'] });
  });
});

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

  /**
   * As in Electron, a destroyed webContents throws on almost everything
   * ("Object has been destroyed"), its id included; isDestroyed() still answers.
   */
  class FakeWebContents extends Emitter {
    readonly ident = nextId++;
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
    frame = { url: '', origin: '', processId: 7, routingId: this.ident };
    private alive() {
      if (this.destroyed) throw new TypeError('Object has been destroyed');
    }
    get id() {
      this.alive();
      return this.ident;
    }
    get mainFrame() {
      this.alive();
      return this.frame;
    }
    navigationHistory = {
      canGoBack: () => (this.alive(), this.history.back),
      goBack: () => (this.alive(), void this.backs++),
    };
    setUserAgent(userAgent: string) {
      this.userAgent = userAgent;
    }
    setWindowOpenHandler() {}
    loadURL(url: string) {
      this.alive();
      this.loaded.push(url);
      return Promise.resolve();
    }
    loadFile(file: string) {
      this.alive();
      this.loaded.push(toFileUrl(file).href);
      return Promise.resolve();
    }
    getURL() {
      this.alive();
      return this.url;
    }
    reload() {
      this.alive();
      this.reloads++;
    }
    stop() {
      this.alive();
      this.stops++;
    }
    focus() {
      this.alive();
      this.focused = true;
    }
    isFocused() {
      return this.focused;
    }
    isDestroyed() {
      return this.destroyed;
    }
    close() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.emit('destroyed');
    }
    send(channel: string, ...args: unknown[]) {
      this.alive();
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

// The packaged app's origin, and the dev server's (main.ts passes the one its window loads).
installSignInGuards({ appOrigins: ['app://bitchord', 'http://localhost:5173'] });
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

/** A main-frame navigation commits: the frame has the URL by the time did-navigate fires. */
const navigate = (page: FakeWebContents, url: string) => {
  page.url = url;
  page.frame = { ...page.frame, url, origin: new URL(url).origin };
  page.emit('did-navigate', {}, url, 200, 'OK');
};

/** An in-page navigation; only the main frame's moves the frame's URL. */
const inPage = (page: FakeWebContents, url: string, isMainFrame: boolean) => {
  if (isMainFrame) page.frame = { ...page.frame, url };
  page.emit('did-navigate-in-page', {}, url, isMainFrame, 1, 1);
};

/** did-fail-load as Electron 45 sends it, from the page's main frame unless told otherwise. */
const failLoad = (
  page: FakeWebContents,
  code: number,
  url: string,
  { isMainFrame = true, processId = page.frame.processId, routingId = page.frame.routingId } = {},
) => page.emit('did-fail-load', {}, code, `net error ${code}`, url, isMainFrame, processId, routingId);

const barAction = (bar: FakeView, action: string) =>
  electron.ipcListeners.get('bitchord-signin:action')!({ sender: bar.webContents, senderFrame: { url: BAR_URL } }, action);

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
    inPage(page, 'https://evil.example/#x', false);
    expect(lastState(bar)?.host).not.toBe('evil.example');
    inPage(page, 'https://sso.example.edu/#x', true);
    expect(lastState(bar)).toMatchObject({ host: 'sso.example.edu', expected: false, secure: true });
  });

  // A fenced frame's root counts as a main frame in Electron's events, with its own URL.
  it("reads the host from the page's main frame, never the event's URL, and ignores other frames' failures", () => {
    const { page, bar, content } = open('https://accounts.google.com/ServiceLogin');
    navigate(page, 'https://accounts.google.com/ServiceLogin');
    page.emit('did-navigate', {}, 'https://ads.example/fenced', 200, 'OK');
    expect(lastState(bar)).toMatchObject({ host: 'accounts.google.com', expected: true });
    page.emit('did-navigate-in-page', {}, 'https://ads.example/#x', true, 1, 1);
    expect(lastState(bar)).toMatchObject({ host: 'accounts.google.com', expected: true });

    failLoad(page, -105, 'https://ads.example/', { processId: 99, routingId: 99 });
    failLoad(page, -105, 'https://ads.example/', { routingId: page.frame.routingId + 1000 });
    expect(lastState(bar)).toMatchObject({ status: 'ready' });
    expect(content.visible).toBe(true);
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
  it('stops and hides the page, shows the error, and never trusts the certificate', async () => {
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
    failLoad(page, -202, 'https://accounts.google.com/x');
    navigate(page, 'https://accounts.google.com/ServiceLogin');
    expect(lastState(bar)).toMatchObject({ status: 'cert-error' });
    expect(content.visible).toBe(false);

    // Not even a session cookie left from before turns this into a sign-in.
    electron.cookieStore.push({ name: 'SAPISID', domain: '.youtube.com', path: '/', value: 'x' });
    win.close();
    await vi.waitFor(() => expect(results).toEqual([{ service: 'google', result: 'failed', reason: 'certificate' }]));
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
    failLoad(page, -3, 'https://accounts.spotify.com/login');
    failLoad(page, -105, 'https://ads.example/', { isMainFrame: false });
    expect(lastState(bar)?.status).not.toBe('load-error');

    failLoad(page, -105, 'https://accounts.spotify.com/login');
    expect(lastState(bar)).toMatchObject({ status: 'load-error' });
    expect(content.visible).toBe(false);

    barAction(bar, 'reload');
    expect(page.loaded.at(-1)).toBe('https://accounts.spotify.com/login');

    navigate(page, 'https://accounts.spotify.com/login');
    expect(lastState(bar)).toMatchObject({ status: 'ready' });
    expect(content.visible).toBe(true);
  });

  it('names the address that failed, and keeps the panel through Retry until something commits', () => {
    const { page, bar, content } = open('https://accounts.spotify.com/login');
    navigate(page, 'https://accounts.spotify.com/login');
    failLoad(page, -105, 'https://challenge.spotify.com/c/x');
    expect(lastState(bar)).toMatchObject({ status: 'load-error', host: 'challenge.spotify.com', secure: false, expected: false });

    barAction(bar, 'reload');
    expect(page.loaded.at(-1)).toBe('https://challenge.spotify.com/c/x');
    expect(lastState(bar)).toMatchObject({ status: 'load-error', loading: true, host: 'challenge.spotify.com' });
    expect(content.visible).toBe(false);

    // The retry fails too: still the panel, no longer loading.
    failLoad(page, -105, 'https://challenge.spotify.com/c/x');
    page.emit('did-stop-loading');
    expect(lastState(bar)).toMatchObject({ status: 'load-error', loading: false });
    expect(content.visible).toBe(false);

    barAction(bar, 'reload');
    navigate(page, 'https://challenge.spotify.com/c/x');
    expect(lastState(bar)).toMatchObject({ status: 'ready', host: 'challenge.spotify.com', secure: true });
    expect(content.visible).toBe(true);
  });

  it('treats a crashed page as a load error', () => {
    const { page, bar } = open('https://accounts.spotify.com/login');
    page.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
    expect(lastState(bar)).toMatchObject({ status: 'load-error' });
  });
});

describe('the bar going away', () => {
  const crash = (bar: FakeView) => bar.webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });

  it('hides the page while the bar reloads, and shows it again once the bar is back', () => {
    const { page, bar, content } = open('https://accounts.google.com/ServiceLogin');
    navigate(page, 'https://accounts.google.com/ServiceLogin');
    bar.webContents.emit('did-finish-load');
    expect(content.visible).toBe(true);

    crash(bar);
    expect(content.visible).toBe(false);
    expect(bar.webContents.loaded).toEqual([BAR_URL, BAR_URL]);
    bar.webContents.emit('did-finish-load');
    expect(content.visible).toBe(true);

    failLoad(bar.webContents, -6, BAR_URL);
    expect(content.visible).toBe(false);
    expect(bar.webContents.loaded).toEqual([BAR_URL, BAR_URL, BAR_URL]);
    bar.webContents.emit('did-finish-load');
    expect(content.visible).toBe(true);

    // Its own aborted loads and sub-frames don't count.
    failLoad(bar.webContents, -3, BAR_URL);
    failLoad(bar.webContents, -6, 'about:blank', { isMainFrame: false });
    expect(content.visible).toBe(true);
  });

  it('keeps the page hidden behind an error panel that is still up when the bar comes back', () => {
    const { page, bar, content } = open('https://accounts.google.com/ServiceLogin');
    failLoad(page, -105, 'https://accounts.google.com/ServiceLogin');
    crash(bar);
    bar.webContents.emit('did-finish-load');
    expect(content.visible).toBe(false);
  });

  it('closes the window when the bar fails to come back', async () => {
    const { bar, win } = open('https://accounts.google.com/ServiceLogin');
    for (let i = 0; i < 3; i++) crash(bar);
    expect(win.destroyed).toBe(false);
    crash(bar);
    expect(win.destroyed).toBe(true);
    await vi.waitFor(() => expect(results).toEqual([{ service: 'google', result: 'closed' }]));
  });
});

describe('a page that closes itself', () => {
  it('takes its window with it, and nothing reaches the gone page', async () => {
    const { page, win } = open('https://accounts.spotify.com/login');
    const id = page.id;
    page.close(); // window.close() from the page
    expect(win.destroyed).toBe(true);
    await vi.waitFor(() => expect(results).toEqual([{ service: 'spotify', result: 'closed' }]));
    expect(windows.browserWindows().map((w) => w.id)).not.toContain(id);
    expect(() => closeBrowserWindow(id)).not.toThrow();
  });

  it("doesn't touch the page between its going and the window closing", () => {
    const { page, bar } = open('https://accounts.spotify.com/login');
    navigate(page, 'https://accounts.spotify.com/login');
    const id = page.id;
    page.destroyed = true; // gone, before 'destroyed' has been heard
    expect(() => windows.browserWindows()).not.toThrow();
    expect(windows.browserWindows().map((w) => w.id)).not.toContain(id);
    for (const action of ['back', 'reload', 'focus-page']) expect(() => barAction(bar, action), action).not.toThrow();
    expect(() => bar.webContents.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'F6' })).not.toThrow();
  });
});

describe('client certificates', () => {
  const ask = (contents: unknown) => {
    const callback = vi.fn();
    let prevented = false;
    electron.app.emit('select-client-certificate', { preventDefault: () => (prevented = true) }, contents, 'https://x.example/', [{ subjectName: 'me' }], callback);
    return { callback, prevented: () => prevented };
  };

  it('never offers one to a sign-in page or its bar', () => {
    const { page, bar } = open('https://accounts.google.com/ServiceLogin');
    for (const contents of [page, bar.webContents]) {
      const { callback, prevented } = ask(contents);
      expect(prevented()).toBe(true);
      expect(callback).toHaveBeenCalledOnce();
      expect(callback.mock.calls[0]).toEqual([]);
    }
  });

  it('leaves every other request alone', () => {
    for (const contents of [new electron.FakeWebContents(), null]) {
      const { callback, prevented } = ask(contents);
      expect(prevented()).toBe(false);
      expect(callback).not.toHaveBeenCalled();
    }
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
  it('says closed when the window closes without the session cookie', async () => {
    electron.cookieStore.push({ name: 'sp_t', domain: 'open.spotify.com', path: '/', value: 'x' });
    const { win } = open('https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F');
    win.close();
    await vi.waitFor(() => expect(results).toEqual([{ service: 'spotify', result: 'closed' }]));
  });

  it('says completed when the session cookie is there as the window closes', async () => {
    electron.cookieStore.push({ name: 'sp_dc', domain: '.spotify.com', path: '/', value: 'x' });
    const { win } = open('https://accounts.spotify.com/login');
    win.close();
    await vi.waitFor(() => expect(results).toEqual([{ service: 'spotify', result: 'completed' }]));

    results.length = 0;
    electron.cookieStore.push({ name: 'SAPISID', domain: '.youtube.com', path: '/', value: 'x' });
    open('https://accounts.google.com/ServiceLogin').win.close();
    await vi.waitFor(() => expect(results).toEqual([{ service: 'google', result: 'completed' }]));
  });

  it("says closed for a Discord window the bridge didn't read: its session isn't a cookie", async () => {
    electron.cookieStore.push({ name: '__dcfduid', domain: 'discord.com', path: '/', value: 'x' });
    open('https://discord.com/login').win.close();
    await vi.waitFor(() => expect(results).toEqual([{ service: 'discord', result: 'closed' }]));
  });

  it('says a load failed only when the cookie is not there either', async () => {
    const { page, win } = open('https://accounts.spotify.com/login');
    failLoad(page, -105, 'https://accounts.spotify.com/login');
    win.close();
    await vi.waitFor(() => expect(results).toEqual([{ service: 'spotify', result: 'failed', reason: 'load' }]));
  });

  it('says completed, and closes, once the page lands with the cookie', async () => {
    electron.cookieStore.push({ name: 'SAPISID', domain: '.youtube.com', path: '/', value: 'x' });
    const { page, win } = open('https://accounts.google.com/ServiceLogin?continue=https://music.youtube.com/');
    navigate(page, 'https://music.youtube.com/');
    await vi.waitFor(() => expect(win.destroyed).toBe(true));
    await vi.waitFor(() => expect(results).toEqual([{ service: 'google', result: 'completed' }]));
    expect(page.destroyed).toBe(true);
  });

  it('says completed when the bridge closes the tab it read', async () => {
    const { page } = open('https://discord.com/app');
    closeBrowserWindow(page.id, 'completed');
    await vi.waitFor(() => expect(results).toEqual([{ service: 'discord', result: 'completed' }]));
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

  // A check with no page behind it (a service worker's, say) is decided by who asks.
  it("allows a check without a page only for the app's own origins", () => {
    for (const permission of ['notifications', 'background-sync', 'persistent-storage', 'clipboard-sanitized-write']) {
      for (const origin of ['app://bitchord', 'app://bitchord/', 'http://localhost:5173/']) {
        expect(electron.permission.check!(null, permission, origin, {}), `${permission} ${origin}`).toBe(true);
      }
      for (const origin of [
        'https://accounts.google.com/',
        'https://discord.com',
        'https://open.spotify.com/',
        'http://localhost:5174/',
        'https://localhost:5173/',
        'app://bitchord.evil',
        'app://evil',
        'null',
        '',
      ]) {
        expect(electron.permission.check!(null, permission, origin, {}), `${permission} ${origin}`).toBe(false);
      }
      const asked = vi.fn();
      electron.permission.request!(null, permission, asked, { requestingUrl: 'https://accounts.google.com/x' });
      expect(asked).toHaveBeenCalledWith(false);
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

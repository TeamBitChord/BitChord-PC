import { app, BaseWindow, ipcMain, session, shell, WebContentsView, type WebContents } from 'electron';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  describeUrl,
  initialState,
  isSignInService,
  navigationVerdict,
  serviceFor,
  SERVICES,
  windowTitle,
  type SignInBarState,
  type SignInService,
} from './signInState';

/**
 * The app's built-in browser: sign-in windows for Google (YouTube Music),
 * Spotify and Discord. They share the app's session, so the cookies a
 * sign-in leaves behind are the ones the bridge reads (browserShim.ts), and
 * they never reach the page.
 *
 * Each is a BaseWindow holding two views: an address bar the app draws
 * (signInChrome.html, 48 px) and, under it, the remote page. The bar shows
 * only what the page has committed, so a page can't make it say anything.
 */

/** Hosts a sign-in opens inside the app; every other link goes to the system browser. */
const IN_APP_HOSTS = [
  /(^|\.)google\.com$/,
  /(^|\.)youtube\.com$/,
  /(^|\.)gstatic\.com$/,
  /^accounts\.spotify\.com$/,
  /^open\.spotify\.com$/,
  /^(www\.)?spotify\.com$/,
  /^(www\.)?discord\.com$/,
];

export function opensInApp(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && IN_APP_HOSTS.some((host) => host.test(hostname));
  } catch {
    return false;
  }
}

export function openExternally(url: string): void {
  try {
    const { protocol } = new URL(url);
    if (protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:') void shell.openExternal(url);
  } catch {
    // Not a URL: nothing to open.
  }
}

/**
 * When a sign-in has finished: the window lands back on the service with its
 * session cookie set, and closes itself.
 */
const FINISHED: { start: RegExp; landed: RegExp; cookie: { url: string; name: string } }[] = [
  {
    start: /^https:\/\/accounts\.google\.com\//,
    landed: /^https:\/\/(music|www)\.youtube\.com\//,
    cookie: { url: 'https://music.youtube.com/', name: 'SAPISID' },
  },
  {
    start: /^https:\/\/accounts\.spotify\.com\//,
    landed: /^https:\/\/open\.spotify\.com\//,
    cookie: { url: 'https://open.spotify.com/', name: 'sp_dc' },
  },
];

/** What the page hears when a sign-in window goes away (preload.ts, `signIn.onResult`). */
export interface SignInResult {
  service: SignInService;
  result: 'completed' | 'closed' | 'failed';
  reason?: 'certificate' | 'load';
}

interface SignInWindow {
  win: BaseWindow;
  bar: WebContentsView;
  content: WebContentsView;
  state: SignInBarState;
  /** Set once the sign-in is known to have finished; otherwise closing says closed or failed. */
  completed: boolean;
  /** The address a load error failed at, for Retry. */
  retryUrl: string | null;
}

const BAR_HEIGHT = 48;
const BAR_FILE = join(__dirname, 'signInChrome.html');

/** By the page's webContents id: the "tab id" the shim hands the extension's code. */
const windows = new Map<number, SignInWindow>();
/** The same windows, by their bar's webContents id. */
const bars = new Map<number, SignInWindow>();

let resultListener: ((result: SignInResult) => void) | null = null;
export function onSignInResult(listener: (result: SignInResult) => void): void {
  resultListener = listener;
}

/**
 * Electron's own user agent, read as this module loads: main.ts imports it
 * before giving everything else Chrome's (app.userAgentFallback).
 */
const electronUserAgent = app.userAgentFallback;

/**
 * Google's sign-in says "This browser or app may not be secure" to a window
 * that claims to be Chrome while its client hints and page say Chromium in an
 * app. Electron's own user agent agrees with them, and Google accepts it.
 */
const isGoogle = (url: string) => {
  try {
    return /(^|\.)google\.com$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** Bar on top; the page under it, or, when it can't be shown, hidden behind a full-height panel. */
function layout(rec: SignInWindow): void {
  if (rec.win.isDestroyed()) return;
  const { width, height } = rec.win.getContentBounds();
  const panel = rec.state.status !== 'ready';
  rec.bar.setBounds({ x: 0, y: 0, width, height: panel ? height : BAR_HEIGHT });
  rec.content.setBounds({ x: 0, y: BAR_HEIGHT, width, height: Math.max(0, height - BAR_HEIGHT) });
  rec.content.setVisible(!panel);
}

function update(rec: SignInWindow, patch: Partial<SignInBarState>): void {
  const before = rec.state;
  rec.state = { ...before, ...patch };
  if (rec.win.isDestroyed()) return;
  // The title comes from our state alone; the page's <title> never reaches a BaseWindow.
  rec.win.setTitle(windowTitle(rec.state));
  if (!rec.bar.webContents.isDestroyed()) rec.bar.webContents.send('bitchord-signin:state', rec.state);
  if (before.status === rec.state.status) return;
  layout(rec);
  // The panel takes the hidden page's focus, and gives it back once the page shows again.
  if (rec.state.status === 'ready') rec.content.webContents.focus();
  else rec.bar.webContents.focus();
}

function focusPage(rec: SignInWindow): void {
  if (rec.state.status !== 'ready') return focusBar(rec);
  rec.content.webContents.focus();
}

function focusBar(rec: SignInWindow): void {
  rec.bar.webContents.focus();
  rec.bar.webContents.send('bitchord-signin:focus');
}

/** F6 and Shift+F6 move between the bar and the page; Ctrl+W (Cmd+W) closes the window. */
function onKey(rec: SignInWindow, from: 'bar' | 'page') {
  return (event: Electron.Event, input: Electron.Input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F6' && !input.control && !input.meta && !input.alt) {
      event.preventDefault();
      if (from === 'page') focusBar(rec);
      else focusPage(rec);
      return;
    }
    if ((input.control || input.meta) && !input.alt && !input.shift && input.key.toLowerCase() === 'w') {
      event.preventDefault();
      rec.win.close();
    }
  };
}

/** A navigation or redirect the page asks for goes ahead only to https. */
function guardNavigation(details: Electron.Event<{ url: string }>): void {
  if (navigationVerdict(details.url) !== 'allow') details.preventDefault();
}

/** Returns the page's WebContents: its id is the tab id the shim (browserShim.ts) works with. */
export function openBrowserWindow(url: string, parent?: BaseWindow | null): WebContents {
  const service = serviceFor(url);
  const win = new BaseWindow({
    width: 520,
    height: 760,
    minWidth: 360,
    minHeight: 360,
    title: windowTitle(initialState(service)),
    autoHideMenuBar: true,
    ...(parent && !parent.isDestroyed() ? { parent } : {}),
  });
  const bar = new WebContentsView({
    webPreferences: {
      preload: join(__dirname, 'signInChromePreload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // The remote page: no preload, so nothing of the app is reachable from it.
  const content = new WebContentsView({
    webPreferences: {
      session: session.defaultSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.contentView.addChildView(content);
  win.contentView.addChildView(bar);

  const rec: SignInWindow = { win, bar, content, state: initialState(service), completed: false, retryUrl: null };
  const page = content.webContents;
  windows.set(page.id, rec);
  bars.set(bar.webContents.id, rec);
  layout(rec);
  win.on('resize', () => layout(rec));

  if (electronUserAgent && isGoogle(url)) page.setUserAgent(electronUserAgent);

  // ---- The bar: our own file, and it stays on it.
  bar.webContents.on('will-navigate', (event) => event.preventDefault());
  bar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bar.webContents.on('before-input-event', onKey(rec, 'bar'));
  void bar.webContents.loadFile(BAR_FILE);

  // ---- The page.
  // Popups inside a sign-in (Google's account chooser, "Continue with…") stay in this window.
  page.setWindowOpenHandler(({ url: next }) => {
    if (opensInApp(next)) void page.loadURL(next);
    else openExternally(next);
    return { action: 'deny' };
  });
  page.on('will-navigate', guardNavigation);
  page.on('will-redirect', guardNavigation);
  page.on('page-title-updated', (event) => event.preventDefault());
  page.on('before-input-event', onKey(rec, 'page'));

  const commit = (committed: string) => {
    // A refused certificate is final: nothing the page does afterwards shows it again.
    if (rec.state.status === 'cert-error') return;
    update(rec, { ...describeUrl(committed, service), status: 'ready', canGoBack: page.navigationHistory.canGoBack() });
  };
  page.on('did-navigate', (_event, committed) => commit(committed));
  page.on('did-navigate-in-page', (_event, committed, isMainFrame) => {
    if (isMainFrame) commit(committed);
  });
  page.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) update(rec, { loading: true });
  });
  page.on('did-stop-loading', () => update(rec, { loading: false }));
  page.on('did-fail-load', (_event, errorCode, _description, validatedURL, isMainFrame) => {
    // -3 is ERR_ABORTED: a navigation that was replaced or stopped, ours included.
    if (!isMainFrame || errorCode === -3 || rec.state.status === 'cert-error') return;
    rec.retryUrl = validatedURL;
    update(rec, { status: 'load-error', loading: false });
  });
  page.on('render-process-gone', () => {
    if (rec.state.status === 'cert-error') return;
    rec.retryUrl = page.getURL() || url;
    update(rec, { status: 'load-error', loading: false });
  });

  const finish = FINISHED.find((f) => f.start.test(url));
  if (finish) {
    page.on('did-navigate', async (_event, landedOn) => {
      if (!finish.landed.test(landedOn)) return;
      const [cookie] = await session.defaultSession.cookies.get(finish.cookie).catch(() => []);
      if (!cookie || win.isDestroyed()) return;
      rec.completed = true;
      win.close();
    });
  }

  win.on('closed', () => {
    windows.delete(page.id);
    bars.delete(bar.webContents.id);
    // A view's page isn't tied to its window: close both so neither keeps running.
    for (const contents of [page, bar.webContents]) if (!contents.isDestroyed()) contents.close();
    if (!service) return;
    const { status } = rec.state;
    resultListener?.(
      rec.completed
        ? { service, result: 'completed' }
        : status === 'cert-error'
          ? { service, result: 'failed', reason: 'certificate' }
          : status === 'load-error'
            ? { service, result: 'failed', reason: 'load' }
            : { service, result: 'closed' },
    );
  });

  void page.loadURL(url);
  page.focus();
  return page;
}

export function browserWindows(): { id: number; url: string }[] {
  return [...windows.entries()]
    .filter(([, rec]) => !rec.win.isDestroyed())
    .map(([id, rec]) => ({ id, url: rec.content.webContents.getURL() }));
}

/** Closes a sign-in window by its tab id; `completed` when the bridge closes the tab it has read (Discord). */
export function closeBrowserWindow(id: number, outcome?: 'completed'): void {
  const rec = windows.get(id);
  if (!rec || rec.win.isDestroyed()) return;
  if (outcome === 'completed') rec.completed = true;
  rec.win.close();
}

// ---- Guards for the whole session, installed once the app is ready (main.ts) ----

/** One of the sign-in windows' own webContents: its page or its bar. */
function isSignInContents(contents: WebContents | null): boolean {
  if (!contents) return false;
  return windows.get(contents.id)?.content.webContents === contents || bars.get(contents.id)?.bar.webContents === contents;
}

/** The bar's own file, whatever spelling of the path the frame reports. */
function isBarFile(url: string | undefined): boolean {
  try {
    const parsed = new URL(url ?? '');
    if (parsed.protocol !== 'file:') return false;
    const path = normalize(fileURLToPath(parsed));
    return process.platform === 'win32' ? path.toLowerCase() === normalize(BAR_FILE).toLowerCase() : path === normalize(BAR_FILE);
  } catch {
    return false;
  }
}

/** The window whose bar sent this, or null for anything else: another page, or the bar's webContents on some other file. */
function barWindow(event: { sender: WebContents; senderFrame?: Electron.WebFrameMain | null }): SignInWindow | null {
  const rec = bars.get(event.sender.id);
  if (!rec || rec.bar.webContents !== event.sender || rec.win.isDestroyed()) return null;
  return isBarFile(event.senderFrame?.url) ? rec : null;
}

let installed = false;

export function installSignInGuards(): void {
  if (installed) return;
  installed = true;

  // Electron refuses a certificate Chromium rejected unless a listener
  // prevents that; this one never does. A refusal in a sign-in page's main
  // frame stops the page and says so (the bar's error panel).
  app.on('certificate-error', (_event, contents, url, _error, _certificate, _callback, isMainFrame) => {
    const rec = windows.get(contents.id);
    if (!rec || rec.content.webContents !== contents || !isMainFrame) return;
    contents.stop();
    // The bar names the host whose certificate failed, never as an encrypted connection.
    const { host } = describeUrl(url, rec.state.service);
    update(rec, { host, secure: false, expected: false, status: 'cert-error', loading: false });
  });

  // Electron grants every permission unless told otherwise, and the app's own
  // page relies on that (clipboard, full screen, audio output devices): it
  // keeps it. A sign-in window gets none, full screen included, so the page
  // can never cover the bar.
  const appSession = session.defaultSession;
  appSession.setPermissionRequestHandler((contents, _permission, callback) => callback(!isSignInContents(contents)));
  appSession.setPermissionCheckHandler((contents) => !isSignInContents(contents));

  ipcMain.handle('bitchord-signin:get-state', (event) => barWindow(event)?.state ?? null);
  ipcMain.on('bitchord-signin:action', (event, action: unknown) => {
    const rec = barWindow(event);
    if (!rec) return;
    const page = rec.content.webContents;
    switch (action) {
      case 'back':
        if (rec.state.status === 'ready' && page.navigationHistory.canGoBack()) page.navigationHistory.goBack();
        break;
      case 'reload':
        if (rec.state.status === 'load-error') {
          const retry = rec.retryUrl;
          update(rec, { status: 'ready', loading: true });
          if (retry && navigationVerdict(retry) === 'allow') void page.loadURL(retry);
          else page.reload();
        } else if (rec.state.status === 'ready') {
          page.reload();
        }
        break;
      case 'close':
        rec.win.close();
        break;
      case 'focus-page':
        focusPage(rec);
        break;
    }
  });
}

/**
 * "Sign out on this computer": removes the service's cookies from the app's
 * session. Discord keeps its session in discord.com's local storage rather
 * than in a cookie, so that goes too.
 */
export async function signOutOf(service: SignInService): Promise<boolean> {
  if (!isSignInService(service)) return false;
  const { cookies } = session.defaultSession;
  for (const domain of SERVICES[service].cookieDomains) {
    for (const cookie of await cookies.get({ domain })) {
      const host = (cookie.domain ?? domain).replace(/^\./, '');
      await cookies.remove(`https://${host}${cookie.path ?? '/'}`, cookie.name);
    }
  }
  if (service === 'discord') await session.defaultSession.clearStorageData({ origin: 'https://discord.com', storages: ['localstorage'] });
  return true;
}

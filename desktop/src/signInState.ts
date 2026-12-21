/**
 * What a sign-in window's address bar says, worked out from the page's
 * committed URL alone. No Electron here: the bar's renderer (signInChrome.ts)
 * uses the same words as the main process (windows.ts).
 */

export type SignInService = 'google' | 'spotify' | 'discord';

/**
 * Each service's own sign-in hosts, exactly (no wildcards), with the
 * federated sign-in hosts its own page sends people to, and the cookie
 * domains "Sign out on this computer" clears (a domain covers its subdomains).
 */
export const SERVICES: Record<SignInService, { name: string; hosts: readonly string[]; cookieDomains: readonly string[] }> = {
  google: {
    name: 'Google',
    hosts: [
      'accounts.google.com',
      'accounts.youtube.com',
      'music.youtube.com',
      'www.youtube.com',
      // Cookie consent, on the way in for some regions.
      'consent.youtube.com',
      'consent.google.com',
    ],
    cookieDomains: ['google.com', 'youtube.com'],
  },
  spotify: {
    name: 'Spotify',
    hosts: [
      'accounts.spotify.com',
      'open.spotify.com',
      // "Continue with Google / Apple / Facebook".
      'accounts.google.com',
      'appleid.apple.com',
      'www.facebook.com',
    ],
    cookieDomains: ['spotify.com'],
  },
  discord: {
    name: 'Discord',
    hosts: ['discord.com'],
    cookieDomains: ['discord.com'],
  },
};

export function isSignInService(value: unknown): value is SignInService {
  return value === 'google' || value === 'spotify' || value === 'discord';
}

/** Which service a sign-in window is for, from the address it opens at. */
export function serviceFor(url: string): SignInService | null {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return null;
  }
  if (/(^|\.)(google|youtube|gstatic)\.com$/.test(hostname)) return 'google';
  if (/(^|\.)spotify\.com$/.test(hostname)) return 'spotify';
  if (/(^|\.)discord\.com$/.test(hostname)) return 'discord';
  return null;
}

export interface UrlDescription {
  /** ASCII (punycode) host, with the port only when it isn't the scheme's default. Never userinfo, a path or a query. */
  host: string;
  /** https: the connection is encrypted. That says nothing about who is at the other end. */
  secure: boolean;
  /** One of the service's own sign-in hosts, over https, on the default port. */
  expected: boolean;
}

export function describeUrl(url: string, service: SignInService | null): UrlDescription {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { host: '', secure: false, expected: false };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { host: '', secure: false, expected: false };
  // WHATWG URL parsing has already lowercased the host, turned a non-ASCII
  // one into xn-- punycode, dropped a default port, and set userinfo aside.
  const secure = parsed.protocol === 'https:';
  const expected = secure && parsed.port === '' && service !== null && SERVICES[service].hosts.includes(parsed.hostname);
  return { host: parsed.host, secure, expected };
}

/** Where a sign-in page may go: https only. http, file, data, javascript, app:// and the app's own schemes are refused. */
export function navigationVerdict(url: string): 'allow' | 'block' {
  try {
    return new URL(url).protocol === 'https:' ? 'allow' : 'block';
  } catch {
    return 'block';
  }
}

export type SignInStatus = 'ready' | 'load-error' | 'cert-error';

export interface SignInBarState extends UrlDescription {
  service: SignInService | null;
  serviceName: string | null;
  status: SignInStatus;
  /** A navigation is under way; the host above is still the last committed one. */
  loading: boolean;
  canGoBack: boolean;
}

export function initialState(service: SignInService | null): SignInBarState {
  return {
    service,
    serviceName: service ? SERVICES[service].name : null,
    host: '',
    secure: false,
    expected: false,
    status: 'ready',
    loading: true,
    canGoBack: false,
  };
}

export function windowTitle(state: SignInBarState): string {
  return state.host ? `Sign in: ${state.host} | BitChord` : 'Sign in | BitChord';
}

export interface BarWords {
  glyph: 'lock' | 'warning' | 'none';
  /** The words before the host. */
  security: string;
  /** A second line when the host isn't the service's sign-in site. */
  warning: string | null;
  /** Everything above as one sentence: the host's accessible name and what the status region announces. */
  label: string;
}

export function barWords(state: SignInBarState): BarWords {
  if (!state.host) return { glyph: 'none', security: '', warning: null, label: state.loading ? 'Loading' : 'No page' };
  if (state.status === 'cert-error') {
    // The panel below says what happened; the bar never calls this connection encrypted.
    return { glyph: 'warning', security: 'Certificate not valid:', warning: null, label: `Certificate not valid: ${state.host}` };
  }
  if (state.status === 'load-error') {
    // The address that failed: nothing from it is on screen, so nothing about it is claimed.
    return { glyph: 'warning', security: 'Didn’t load:', warning: null, label: `Didn’t load: ${state.host}` };
  }
  const glyph = state.secure && state.expected ? 'lock' : 'warning';
  const security = state.secure ? 'Encrypted connection to' : 'Not encrypted:';
  const warning = state.expected
    ? null
    : state.serviceName
      ? `This is not ${state.serviceName}’s sign-in site`
      : 'This is not a known sign-in site';
  const label = `${security} ${state.host}${warning ? `. ${warning}` : ''}`;
  return { glyph, security, warning, label };
}

/** The full-height panel that replaces the page when it can't be shown. */
export function errorWords(state: SignInBarState): { message: string; retry: boolean } | null {
  if (state.status === 'cert-error') {
    return { message: 'BitChord stopped this page: its security certificate is not valid. Nothing was sent.', retry: false };
  }
  if (state.status === 'load-error') return { message: 'This page didn’t load.', retry: true };
  return null;
}

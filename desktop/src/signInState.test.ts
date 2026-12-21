import { describe, expect, it } from 'vitest';
import { barWords, describeUrl, navigationVerdict, serviceFor, windowTitle, type SignInBarState } from './signInState';

const state = (patch: Partial<SignInBarState>): SignInBarState => ({
  service: 'google',
  serviceName: 'Google',
  host: 'accounts.google.com',
  secure: true,
  expected: true,
  status: 'ready',
  loading: false,
  canGoBack: false,
  ...patch,
});

describe('describeUrl', () => {
  it("calls Google's own sign-in host expected and secure", () => {
    expect(describeUrl('https://accounts.google.com/ServiceLogin?service=youtube', 'google')).toEqual({
      host: 'accounts.google.com',
      secure: true,
      expected: true,
    });
    expect(describeUrl('https://music.youtube.com/', 'google').expected).toBe(true);
  });

  it('does not expect a host that only starts with the real one', () => {
    const described = describeUrl('https://accounts.google.com.evil.example/signin', 'google');
    expect(described.host).toBe('accounts.google.com.evil.example');
    expect(described.expected).toBe(false);
  });

  it('shows the real host when the URL carries userinfo', () => {
    const described = describeUrl('https://accounts.google.com@evil.example/', 'google');
    expect(described.host).toBe('evil.example');
    expect(described.expected).toBe(false);
    expect(describeUrl('https://user:pass@accounts.spotify.com/login', 'spotify').host).toBe('accounts.spotify.com');
  });

  it('shows a Cyrillic homograph as punycode, and does not expect it', () => {
    // "accounts.google.com" with Cyrillic small o (U+043E) for the first o of google, built from its code point.
    const homograph = `https://accounts.g${String.fromCodePoint(0x43e)}ogle.com/`;
    const described = describeUrl(homograph, 'google');
    expect(described.host).toMatch(/^accounts\.xn--/);
    expect(described.host).not.toMatch(/[^\x20-\x7e]/);
    expect(described.expected).toBe(false);
  });

  it('calls http not secure, and never expected', () => {
    expect(describeUrl('http://accounts.google.com/', 'google')).toEqual({
      host: 'accounts.google.com',
      secure: false,
      expected: false,
    });
  });

  it('shows a port that is not the default one, and never a path or query', () => {
    const described = describeUrl('https://discord.com:8443/login?redirect_to=%2Fapp#frag', 'discord');
    expect(described.host).toBe('discord.com:8443');
    expect(described.expected).toBe(false);
    expect(describeUrl('https://discord.com:443/login?x=1', 'discord').host).toBe('discord.com');
    expect(JSON.stringify(describeUrl('https://open.spotify.com/path/secret?token=abc', 'spotify'))).not.toMatch(/path|secret|token/);
  });

  it('expects only the hosts of the window’s own service', () => {
    expect(describeUrl('https://accounts.spotify.com/', 'google').expected).toBe(false);
    expect(describeUrl('https://discord.com/app', 'discord').expected).toBe(true);
    expect(describeUrl('https://www.discord.com/app', 'discord').expected).toBe(false);
    expect(describeUrl('https://discord.com/app', null).expected).toBe(false);
  });

  it("expects the federated sign-in hosts a service's own page sends people to", () => {
    // Spotify's "Continue with Google / Apple / Facebook".
    for (const url of ['https://accounts.google.com/o/oauth2/v2/auth', 'https://appleid.apple.com/auth/authorize', 'https://www.facebook.com/dialog/oauth']) {
      expect(describeUrl(url, 'spotify').expected, url).toBe(true);
    }
    // Google's cookie consent, which a sign-in can pass through.
    expect(describeUrl('https://consent.youtube.com/m', 'google').expected).toBe(true);
    expect(describeUrl('https://consent.google.com/m', 'google').expected).toBe(true);
    // Exact hosts still: no other subdomain, and not for another service.
    for (const url of ['https://m.facebook.com/', 'https://facebook.com/', 'https://apple.com/', 'https://idmsa.apple.com/']) {
      expect(describeUrl(url, 'spotify').expected, url).toBe(false);
    }
    expect(describeUrl('https://www.facebook.com/', 'google').expected).toBe(false);
    expect(describeUrl('https://consent.youtube.com/', 'spotify').expected).toBe(false);
  });

  it('gives no host for something that is not a web address', () => {
    expect(describeUrl('about:blank', 'google')).toEqual({ host: '', secure: false, expected: false });
    expect(describeUrl('not a url', 'google')).toEqual({ host: '', secure: false, expected: false });
  });
});

describe('navigationVerdict', () => {
  it('allows https', () => {
    expect(navigationVerdict('https://accounts.google.com/')).toBe('allow');
    expect(navigationVerdict('https://evil.example/')).toBe('allow');
  });

  it.each([
    'http://accounts.google.com/',
    'file:///C:/Windows/win.ini',
    'data:text/html,<p>hi</p>',
    'javascript:alert(1)',
    'app://bitchord/',
    'bitchord-extension://app/discord.html',
    'bitchord-cover://x',
    'bitchord-local://x',
    'bitchord-thumb://x',
    'bitchord-media://x',
    'chrome://settings',
    'about:blank',
    'ftp://example.com/',
    'blob:https://accounts.google.com/1234',
    'not a url',
  ])('blocks %s', (url) => {
    expect(navigationVerdict(url)).toBe('block');
  });
});

describe('serviceFor', () => {
  it('names the service a sign-in window opens for', () => {
    expect(serviceFor('https://accounts.google.com/ServiceLogin')).toBe('google');
    expect(serviceFor('https://music.youtube.com/')).toBe('google');
    expect(serviceFor('https://accounts.spotify.com/login')).toBe('spotify');
    expect(serviceFor('https://discord.com/app')).toBe('discord');
    expect(serviceFor('https://evil.example/')).toBeNull();
  });
});

describe('the words the bar shows', () => {
  it('says encrypted, never secure', () => {
    const words = barWords(state({}));
    expect(words.glyph).toBe('lock');
    expect(words.security).toBe('Encrypted connection to');
    expect(words.warning).toBeNull();
    expect(words.label).toBe('Encrypted connection to accounts.google.com');
    expect(JSON.stringify(words)).not.toMatch(/secure connection/i);
  });

  it("warns, in words, on a host that isn't the service's sign-in site", () => {
    const words = barWords(state({ host: 'accounts.google.com.evil.example', expected: false }));
    expect(words.glyph).toBe('warning');
    expect(words.warning).toBe('This is not Google’s sign-in site');
    expect(words.label).toContain('accounts.google.com.evil.example');
    expect(words.label).toContain('This is not Google’s sign-in site');
  });

  it('says when a page is not encrypted', () => {
    const words = barWords(state({ secure: false, expected: false }));
    expect(words.glyph).toBe('warning');
    expect(words.security).toBe('Not encrypted:');
  });

  it('never calls a page with a refused certificate encrypted', () => {
    const words = barWords(state({ status: 'cert-error', secure: false, expected: false }));
    expect(words.glyph).toBe('warning');
    expect(words.security).toBe('Certificate not valid:');
    expect(words.label).toBe('Certificate not valid: accounts.google.com');
    // Even if the state still says https, a certificate error wins.
    expect(barWords(state({ status: 'cert-error' })).label).not.toMatch(/encrypted/i);
  });

  it('never calls an address that failed to load encrypted', () => {
    const words = barWords(state({ status: 'load-error', host: 'challenge.spotify.com', secure: false, expected: false }));
    expect(words.glyph).toBe('warning');
    expect(words.security).toBe('Didn’t load:');
    expect(words.label).toBe('Didn’t load: challenge.spotify.com');
    expect(barWords(state({ status: 'load-error' })).label).not.toMatch(/encrypted/i);
  });

  it('titles the window from the host only', () => {
    expect(windowTitle(state({}))).toBe('Sign in: accounts.google.com | BitChord');
    expect(windowTitle(state({ host: '' }))).toBe('Sign in | BitChord');
  });
});

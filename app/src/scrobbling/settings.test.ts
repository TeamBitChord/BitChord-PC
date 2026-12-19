// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const secrets = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));

vi.mock('@/desktop', () => ({ desktop: { secrets } }));

beforeEach(() => {
  localStorage.clear();
  secrets.get.mockReset();
  secrets.set.mockReset();
  vi.resetModules();
});

describe('Resonance credential storage', () => {
  it('sends the API key to the keychain, never to localStorage', async () => {
    const { useScrobblingSettings } = await import('./settings');
    useScrobblingSettings.getState().setResonanceServer('https://resonance.example');
    useScrobblingSettings.getState().setResonanceApiKey('super-secret');

    expect(secrets.set).toHaveBeenCalledWith('scrobbling.resonance.apiKey', 'super-secret');
    const stored = Object.keys(localStorage).map((k) => localStorage.getItem(k)).join(' ');
    expect(stored).not.toContain('super-secret');
    expect(JSON.parse(localStorage.getItem('bitchord:scrobbling')!)).toMatchObject({
      resonanceServer: 'https://resonance.example',
      resonanceApiKey: '',
    });
  });

  it('reads the key back from the keychain at start', async () => {
    secrets.get.mockResolvedValue('from-keychain');
    const { hydrateResonanceSecret, useScrobblingSettings } = await import('./settings');
    await hydrateResonanceSecret();
    expect(useScrobblingSettings.getState().resonanceApiKey).toBe('from-keychain');
    expect(secrets.get).toHaveBeenCalledWith('scrobbling.resonance.apiKey');
  });

  it('forgets the key everywhere on disconnect', async () => {
    const { useScrobblingSettings } = await import('./settings');
    useScrobblingSettings.getState().setResonanceApiKey('super-secret');
    useScrobblingSettings.getState().resetResonance();
    expect(useScrobblingSettings.getState().resonanceApiKey).toBe('');
    expect(secrets.set).toHaveBeenLastCalledWith('scrobbling.resonance.apiKey', '');
  });
});

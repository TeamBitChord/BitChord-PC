import type { DiscordState } from '@bitchord/shared/bridge';
import { describe, expect, it, vi } from 'vitest';
import { signOutOnThisComputer } from './signOut';

const discord = (connected: boolean): DiscordState => ({
  available: true,
  connected,
  enabled: false,
  user: null,
  gateway: 'off',
  problem: null,
});

function deps({ cleared = true as boolean | Error, after = discord(false) as DiscordState | null | Error } = {}) {
  const calls: string[] = [];
  return {
    calls,
    signOut: vi.fn(async (service: string) => {
      calls.push(`signOut:${service}`);
      if (cleared instanceof Error) throw cleared;
      return cleared;
    }),
    disconnectDiscord: vi.fn(async () => {
      calls.push('discord.disconnect');
      if (after instanceof Error) throw after;
      return after;
    }),
  };
}

describe('signOutOnThisComputer', () => {
  it('signs Google and Spotify out without touching Discord', async () => {
    for (const [service, name] of [
      ['google', 'Google'],
      ['spotify', 'Spotify'],
    ] as const) {
      const d = deps();
      expect(await signOutOnThisComputer(service, d)).toBe(`Signed out of ${name} on this computer`);
      expect(d.calls).toEqual([`signOut:${service}`]);
    }
  });

  // Disconnect's own path: the bridge forgets the token and closes the gateway.
  it('for Discord, disconnects through the bridge first, then clears the session', async () => {
    const d = deps();
    expect(await signOutOnThisComputer('discord', d)).toBe('Signed out of Discord on this computer, and BitChord no longer has your Discord account');
    expect(d.calls).toEqual(['discord.disconnect', 'signOut:discord']);
  });

  it('says so when BitChord still holds the Discord account', async () => {
    for (const after of [discord(true), new Error('bridge down')]) {
      const d = deps({ after });
      expect(await signOutOnThisComputer('discord', d)).toBe(
        'Signed out of Discord on this computer, but BitChord couldn’t disconnect it. Try Disconnect.',
      );
      expect(d.calls).toEqual(['discord.disconnect', 'signOut:discord']);
    }
  });

  it('only signs out when this build has no Discord bridge to ask', async () => {
    const d = deps({ after: null });
    expect(await signOutOnThisComputer('discord', d)).toBe('Signed out of Discord on this computer');
  });

  it('claims only what happened when the session could not be cleared', async () => {
    for (const cleared of [false, new Error('ipc')]) {
      expect(await signOutOnThisComputer('discord', deps({ cleared }))).toBe(
        'Disconnected Discord from BitChord, but couldn’t sign out of it on this computer',
      );
      expect(await signOutOnThisComputer('discord', deps({ cleared, after: discord(true) }))).toBe('Couldn’t sign out');
      expect(await signOutOnThisComputer('discord', deps({ cleared, after: null }))).toBe('Couldn’t sign out');
      expect(await signOutOnThisComputer('spotify', deps({ cleared }))).toBe('Couldn’t sign out');
    }
  });
});

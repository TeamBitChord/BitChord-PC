import type { DiscordState } from '@bitchord/shared/bridge';
import { desktop, type SignInService } from '@/desktop';
import { disconnectDiscord } from '@/extension/useDiscord';

/**
 * Desktop "Sign out on this computer" (Settings): clears the service's
 * session from the app's sign-in windows (desktop/src/windows.ts, signOutOf).
 * For Discord the bridge also holds the account token it read and keeps a
 * gateway open with it, so Disconnect's own path runs first.
 *
 * Returns what to tell the user: only what happened.
 */

const NAMES: Record<SignInService, string> = { google: 'Google', spotify: 'Spotify', discord: 'Discord' };

interface SignOutDeps {
  signOut(service: SignInService): Promise<boolean>;
  disconnectDiscord(): Promise<DiscordState | null>;
}

const defaults: SignOutDeps = {
  signOut: (service) => (desktop?.signIn ? desktop.signIn.signOut(service) : Promise.resolve(false)),
  disconnectDiscord,
};

export async function signOutOnThisComputer(service: SignInService, deps: SignOutDeps = defaults): Promise<string> {
  // 'none': this build has no Discord bridge, so it holds no account.
  let account: 'forgotten' | 'held' | 'none' = 'none';
  if (service === 'discord') {
    try {
      const after = await deps.disconnectDiscord();
      account = after === null ? 'none' : after.connected ? 'held' : 'forgotten';
    } catch {
      account = 'held';
    }
  }
  const cleared = await deps.signOut(service).catch(() => false);

  const name = NAMES[service];
  if (cleared) {
    if (account === 'forgotten') return `Signed out of ${name} on this computer, and BitChord no longer has your ${name} account`;
    if (account === 'held') return `Signed out of ${name} on this computer, but BitChord couldn’t disconnect it. Try Disconnect.`;
    return `Signed out of ${name} on this computer`;
  }
  if (account === 'forgotten') return `Disconnected ${name} from BitChord, but couldn’t sign out of it on this computer`;
  return 'Couldn’t sign out';
}

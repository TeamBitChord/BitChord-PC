import type { DiscordState, SpotifyAuthState, YtAuthState } from '@bitchord/shared/bridge';
import { desktop, type SignInResult, type SignInService } from '@/desktop';
import { discordQueryKey } from '@/extension/useDiscord';
import { spotifyAuthQueryKey } from '@/extension/useSpotifyAuth';
import { ytAuthQueryKey } from '@/extension/useYtAuth';
import { queryClient } from '@/lib/queryClient';
import { toast } from '@/state/toast';

/**
 * Says how a desktop sign-in window ended (desktop/src/windows.ts): who is
 * signed in once the account's name has been read, or that the window closed.
 */

const SERVICE_NAMES: Record<SignInService, string> = { google: 'YouTube Music', spotify: 'Spotify', discord: 'Discord' };

/** How long to wait for the bridge to report the new account before saying so without a name. */
const NAME_WAIT_MS = 15_000;

const AUTH: Record<SignInService, { key: readonly unknown[]; name: () => string | null }> = {
  google: {
    key: ytAuthQueryKey,
    name: () => {
      const auth = queryClient.getQueryData<YtAuthState>(ytAuthQueryKey);
      return auth?.signedIn ? (auth.active?.name ?? null) : null;
    },
  },
  spotify: {
    key: spotifyAuthQueryKey,
    name: () => {
      const auth = queryClient.getQueryData<SpotifyAuthState>(spotifyAuthQueryKey);
      return auth?.signedIn ? (auth.user?.name ?? null) : null;
    },
  },
  discord: {
    key: discordQueryKey,
    name: () => {
      const state = queryClient.getQueryData<DiscordState>(discordQueryKey);
      return state?.connected ? (state.user?.name ?? null) : null;
    },
  },
};

/** Toasts "Signed in as <name>" once the auth state has the name; a plain "Signed in to …" if it never comes. */
function announceSignedIn(service: SignInService): () => void {
  const { key, name } = AUTH[service];
  let stop = () => {};
  const done = (text: string) => {
    stop();
    toast(text);
  };
  const check = () => {
    const found = name();
    if (found) done(`Signed in as ${found}`);
  };
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (JSON.stringify(event.query.queryKey) === JSON.stringify(key)) check();
  });
  const timer = setTimeout(() => done(`Signed in to ${SERVICE_NAMES[service]}`), NAME_WAIT_MS);
  stop = () => {
    unsubscribe();
    clearTimeout(timer);
  };
  // The bridge pushes the new state as the cookies change; asking again covers a push that was missed.
  void queryClient.invalidateQueries({ queryKey: key });
  check();
  return stop;
}

export function handleSignInResult(result: SignInResult): void {
  if (result.result === 'completed') {
    announceSignedIn(result.service);
    return;
  }
  if (result.result === 'failed') {
    toast(
      result.reason === 'certificate'
        ? 'BitChord stopped the sign-in page: its certificate wasn’t valid. Nothing was sent.'
        : 'The sign-in page didn’t load',
    );
    return;
  }
  // The desktop app found no session as the window closed; what else happened in it, it can't say.
  toast('Sign-in window closed');
}

/** Mounted once (AppShell): listens for the desktop app's sign-in results. */
export function startSignInResults(): () => void {
  return desktop?.signIn?.onResult(handleSignInResult) ?? (() => {});
}

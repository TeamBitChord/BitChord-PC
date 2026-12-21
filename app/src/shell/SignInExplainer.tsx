import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog, DialogButton } from '@/components/Dialog';
import { config } from '@/config';
import type { SignInService } from '@/desktop';

/**
 * What happens before a sign-in window opens in the desktop app: whose page
 * it is, which address to check in the window's bar, and what BitChord does
 * with the sign-in. Continue does what the button always did; Cancel and
 * Escape do nothing. The web build opens sign-ins as it always has.
 */

export function explainerCopy(service: SignInService): { title: string; paragraphs: string[] } {
  switch (service) {
    case 'google':
      return {
        title: 'Sign in to YouTube Music',
        paragraphs: [
          'Google’s sign-in page opens in a BitChord window. Check that the bar at the top says accounts.google.com.',
          'BitChord uses this sign-in only for YouTube Music: your library, likes and playlists.',
          'BitChord never reads or stores your password. You can sign out on this computer at any time.',
        ],
      };
    case 'spotify':
      return {
        title: 'Sign in to Spotify',
        paragraphs: [
          'Spotify’s sign-in page opens in a BitChord window. Check that the bar at the top says accounts.spotify.com.',
          'BitChord uses this sign-in only for Spotify: your playlists, and Canvas behind the lyrics.',
          'BitChord never reads or stores your password. You can sign out on this computer at any time.',
        ],
      };
    case 'discord':
      return {
        title: 'Sign in to Discord',
        paragraphs: [
          'Discord’s sign-in page opens in a BitChord window. Check that the bar at the top says discord.com.',
          'Once you’re signed in, BitChord copies your Discord account token from the page, to show what you play on your profile. Discord’s terms don’t allow automating an account this way, and Discord can act on accounts that do.',
          'BitChord never reads or stores your password. It keeps the token on this computer and sends it only to Discord. You can sign out on this computer at any time.',
        ],
      };
  }
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SignInExplainer({
  service,
  onContinue,
  onCancel,
}: {
  service: SignInService;
  onContinue: () => void;
  onCancel: () => void;
}) {
  const copy = explainerCopy(service);
  const body = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  // Where focus was when the explainer opened: it goes back there when it closes.
  const returnTo = useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement);

  useEffect(() => {
    body.current?.closest('[role=dialog]')?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const trigger = returnTo.current;
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  // Dialog has no focus trap of its own; this one keeps Tab inside the card.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const card = body.current?.closest('[role=dialog]');
      if (!card) return;
      const items = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey ? active === first || !card.contains(active) : active === last || !card.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  const cont = () => {
    if (done.current) return;
    done.current = true;
    onContinue();
  };

  return (
    <Dialog
      title={copy.title}
      description={
        <div ref={body} className="flex flex-col gap-2">
          {copy.paragraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      }
      onClose={onCancel}
      actions={
        <>
          <DialogButton onClick={onCancel}>Cancel</DialogButton>
          <DialogButton data-autofocus="" tone="primary" onClick={cont}>
            Continue
          </DialogButton>
        </>
      }
    />
  );
}

/**
 * `ask(service, run)`: in the desktop app, shows the explainer and runs
 * [run] on Continue; elsewhere just runs it. Render [dialog] where the
 * button is (it portals to <body>).
 */
export function useSignInExplainer(): { ask: (service: SignInService, run: () => void) => void; dialog: ReactNode } {
  const [pending, setPending] = useState<{ service: SignInService; run: () => void } | null>(null);
  const ask = useCallback((service: SignInService, run: () => void) => {
    if (config.desktop) setPending({ service, run });
    else run();
  }, []);
  const cancel = useCallback(() => setPending(null), []);
  const dialog = pending ? (
    <SignInExplainer
      service={pending.service}
      onCancel={cancel}
      onContinue={() => {
        setPending(null);
        pending.run();
      }}
    />
  ) : null;
  return { ask, dialog };
}

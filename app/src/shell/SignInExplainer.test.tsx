// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToast } from '@/state/toast';
import { desktopCopy } from './signInCopy';
import { explainerCopy, SignInExplainer } from './SignInExplainer';
import { handleSignInResult } from './signInResults';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let trigger: HTMLButtonElement;

beforeEach(() => {
  trigger = document.createElement('button');
  trigger.textContent = 'Continue with Google';
  document.body.append(trigger);
  trigger.focus();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  trigger.remove();
  useToast.getState().dismiss();
});

const dialog = () => document.querySelector('[role=dialog]') as HTMLElement | null;
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!;
const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });

function show(service: 'google' | 'spotify' | 'discord', onContinue = vi.fn(), onCancel = vi.fn()) {
  act(() => root.render(<SignInExplainer service={service} onContinue={onContinue} onCancel={onCancel} />));
  return { onContinue, onCancel };
}

describe('SignInExplainer', () => {
  it("names each service's own sign-in host", () => {
    show('google');
    expect(dialog()?.textContent).toContain('Sign in to YouTube Music');
    expect(dialog()?.textContent).toContain('accounts.google.com');
    expect(dialog()?.textContent).toContain('BitChord never reads or stores your password');
    act(() => root.render(<></>));

    show('spotify');
    expect(dialog()?.textContent).toContain('Sign in to Spotify');
    expect(dialog()?.textContent).toContain('accounts.spotify.com');
  });

  it("tells Discord users plainly about the token and Discord's terms", () => {
    show('discord');
    const text = dialog()?.textContent ?? '';
    expect(text).toContain('discord.com');
    expect(text).toMatch(/copies your Discord account token/);
    expect(text).toMatch(/Discord’s terms don’t allow/);
  });

  it('continues exactly once, however often Continue is pressed', () => {
    const { onContinue, onCancel } = show('google');
    act(() => {
      button('Continue').click();
      button('Continue').click();
    });
    expect(onContinue).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('does not continue on Cancel or Escape', () => {
    const first = show('google');
    act(() => button('Cancel').click());
    expect(first.onCancel).toHaveBeenCalledOnce();
    expect(first.onContinue).not.toHaveBeenCalled();
    act(() => root.render(<></>));

    const second = show('spotify');
    press('Escape');
    expect(second.onCancel).toHaveBeenCalledOnce();
    expect(second.onContinue).not.toHaveBeenCalled();
  });

  it('starts focus inside, keeps Tab inside, and gives focus back to the trigger', () => {
    show('google');
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(button('Continue'));

    press('Tab');
    expect(document.activeElement).toBe(button('Cancel'));
    press('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(button('Continue'));

    act(() => root.render(<></>));
    expect(document.activeElement).toBe(trigger);
  });

  it('says nothing about an extension or this browser', () => {
    for (const service of ['google', 'spotify', 'discord'] as const) {
      expect(JSON.stringify(explainerCopy(service))).not.toMatch(/extension|this browser/i);
    }
    expect(JSON.stringify(desktopCopy)).not.toMatch(/extension|this browser/i);
  });
});

describe('sign-in results', () => {
  // The desktop app reports "closed" when it found no session as the window
  // closed, which says nothing about what else happened in it.
  it('says a closed window closed, and claims nothing changed only where that was checked', () => {
    handleSignInResult({ service: 'google', result: 'closed' });
    expect(useToast.getState().current?.message).toBe('Sign-in window closed');
    handleSignInResult({ service: 'spotify', result: 'failed', reason: 'load' });
    expect(useToast.getState().current?.message).toBe('The sign-in page didn’t load');
    for (const result of ['closed', 'failed'] as const) {
      handleSignInResult({ service: 'discord', result, reason: result === 'failed' ? 'load' : undefined });
      expect(useToast.getState().current?.message).not.toMatch(/nothing changed/i);
    }
  });

  it('says a refused certificate stopped the page', () => {
    handleSignInResult({ service: 'spotify', result: 'failed', reason: 'certificate' });
    expect(useToast.getState().current?.message).toMatch(/certificate/);
  });
});

import { barWords, errorWords, type SignInBarState } from './signInState';

/**
 * The sign-in window's address bar (signInChrome.html). Everything it shows
 * comes from the main process's state for the window (windows.ts), and goes
 * in as text: never markup.
 */

interface SignInChromeApi {
  getState(): Promise<SignInBarState | null>;
  onState(callback: (state: SignInBarState) => void): () => void;
  onFocus(callback: () => void): () => void;
  action(action: 'back' | 'reload' | 'close' | 'focus-page'): void;
}

const api = (window as unknown as { bitchordSignIn: SignInChromeApi }).bitchordSignIn;
const byId = <T extends HTMLElement | SVGElement = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

const back = byId<HTMLButtonElement>('back');
const reload = byId<HTMLButtonElement>('reload');
const close = byId<HTMLButtonElement>('close');
const address = byId('address');
const lock = byId<SVGElement>('glyph-lock');
const warningGlyph = byId<SVGElement>('glyph-warning');
const security = byId('security');
const host = byId('host');
const loadingLabel = byId('loading-label');
const warning = byId('warning');
const progress = byId('progress');
const panel = byId('panel');
const panelMessage = byId('panel-message');
const retry = byId<HTMLButtonElement>('retry');
const panelClose = byId<HTMLButtonElement>('panel-close');
const status = byId('status');

const toolbarButtons = [back, reload, close];
let current: HTMLButtonElement = back;
let announced = '';
let shownError = '';

/** The toolbar is one Tab stop; the arrow keys, Home and End move within it. */
function setRoving(next: HTMLButtonElement): void {
  current = next;
  for (const button of toolbarButtons) button.tabIndex = button === current ? 0 : -1;
}

function enabledButtons(): HTMLButtonElement[] {
  return toolbarButtons.filter((b) => !b.disabled);
}

function render(state: SignInBarState | null): void {
  if (!state) return;
  const words = barWords(state);
  const error = errorWords(state);

  lock.toggleAttribute('hidden', words.glyph !== 'lock');
  warningGlyph.toggleAttribute('hidden', words.glyph !== 'warning');
  address.classList.toggle('off-list', words.glyph === 'warning');
  security.textContent = words.security;
  host.textContent = state.host;
  warning.textContent = words.warning ?? '';
  warning.hidden = words.warning === null;
  // Nothing committed yet: just the word.
  if (!state.host) security.textContent = words.label;

  // Retry keeps the panel up while it loads (windows.ts), so loading shows over the panel too.
  progress.hidden = !state.loading;
  loadingLabel.hidden = !state.loading || !state.host;

  back.disabled = !state.canGoBack || error !== null;
  reload.disabled = error !== null;
  if (current.disabled) setRoving(enabledButtons()[0] ?? close);
  else setRoving(current);

  // Announced only when the host or what is said about it changes, not on every load.
  const announcement = state.host ? words.label : '';
  if (announcement !== announced) {
    announced = announcement;
    status.textContent = announcement;
  }

  panel.hidden = error === null;
  if (error) {
    panelMessage.textContent = error.message;
    retry.hidden = !error.retry;
    if (error.message !== shownError) (error.retry ? retry : panelClose).focus();
  }
  shownError = error?.message ?? '';
}

back.addEventListener('click', () => api.action('back'));
reload.addEventListener('click', () => api.action('reload'));
close.addEventListener('click', () => api.action('close'));
retry.addEventListener('click', () => api.action('reload'));
panelClose.addEventListener('click', () => api.action('close'));

for (const button of toolbarButtons) button.addEventListener('focus', () => setRoving(button));

document.querySelector('[role=toolbar]')!.addEventListener('keydown', (event) => {
  const key = (event as KeyboardEvent).key;
  const buttons = enabledButtons();
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0 || !buttons.length) return;
  const next =
    key === 'ArrowRight'
      ? buttons[(index + 1) % buttons.length]
      : key === 'ArrowLeft'
        ? buttons[(index - 1 + buttons.length) % buttons.length]
        : key === 'Home'
          ? buttons[0]
          : key === 'End'
            ? buttons[buttons.length - 1]
            : null;
  if (!next) return;
  event.preventDefault();
  next.focus();
});

// Escape in the bar hands focus back to the page.
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && panel.hidden) api.action('focus-page');
});

api.onFocus(() => (panel.hidden ? current : retry.hidden ? panelClose : retry).focus());
api.onState(render);
void api.getState().then(render);

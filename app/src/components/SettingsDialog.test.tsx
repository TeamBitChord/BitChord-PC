// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUi } from '@/state/ui';
import { SettingsDialog } from './SettingsDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();

beforeEach(() => {
  onClose.mockReset();
  // Reduced motion closes at once, without the spring.
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <SettingsDialog title="Home Shelves" label="Home shelf settings" onClose={onClose}>
        <p>Body</p>
      </SettingsDialog>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const dialog = () => document.querySelector('[role=dialog]')!;

describe('SettingsDialog', () => {
  it('shows its title and contents as a labelled modal', () => {
    expect(dialog().getAttribute('aria-label')).toBe('Home shelf settings');
    expect(dialog().querySelector('h2')!.textContent).toBe('Home Shelves');
    expect(dialog().textContent).toContain('Body');
  });

  it('closes on Escape', () => {
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes from the close button', () => {
    act(() => (dialog().querySelector('button[aria-label=Close]') as HTMLButtonElement).click());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes from the backdrop but not from inside the card', () => {
    act(() => void dialog().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    expect(onClose).not.toHaveBeenCalled();
    act(() => void dialog().parentElement!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('pushes the background back while open', () => {
    expect(useUi.getState().modalDepth).toBeGreaterThan(0);
  });
});

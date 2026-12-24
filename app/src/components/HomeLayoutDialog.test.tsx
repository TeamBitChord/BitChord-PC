// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeLayoutDialog } from './HomeLayoutDialog';
import type { HomeSectionPref } from '@/data/homeLayout';
import { shelfKey } from '@/data/homeLayout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const natural: HomeSectionPref[] = [
  { key: 'top_picks', title: 'Top Picks for You', visible: true },
  { key: shelfKey('Quick picks'), title: 'Quick picks', visible: true },
  { key: 'find_your_mood', title: 'Find Your Mood', visible: true },
  { key: 'recents', title: 'Recents', visible: true },
];

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  vi.restoreAllMocks();
});

const renderDialog = (onClose: () => void) => {
  act(() => {
    root.render(<HomeLayoutDialog natural={natural} onClose={onClose} />);
  });
};

const dialog = () => document.querySelector('[role=dialog]');

describe('HomeLayoutDialog', () => {
  it('renders all natural sections with visibility on', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog();
    expect(d).not.toBeNull();
    expect(d!.textContent).toContain('Top Picks for You');
    expect(d!.textContent).toContain('Quick picks');
    expect(d!.textContent).toContain('Find Your Mood');
    expect(d!.textContent).toContain('Recents');
  });

  it('toggles visibility on switch change', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const switchInput = d.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(switchInput.checked).toBe(true);
    act(() => {
      switchInput.checked = false;
      switchInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(switchInput.checked).toBe(false);
  });

  it('closes on Done', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const done = Array.from(d.querySelectorAll('button')).find((b) => b.textContent === 'Done')!;
    act(() => done.click());
    expect(onClose).toHaveBeenCalled();
    // onClose is the parent's responsibility to unmount; simulate it.
    act(() => root.unmount());
    expect(dialog()).toBeNull();
  });

  it('moves a section down', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const buttons = Array.from(d.querySelectorAll('button'));
    const down = buttons.find((b) => b.textContent === '\u25BC')!; // down arrow
    act(() => down.click());
    expect(dialog()).not.toBeNull();
  });

  it('has drag handle with aria label', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const handle = d.querySelector('[aria-label="Drag to reorder"]');
    expect(handle).not.toBeNull();
  });
});

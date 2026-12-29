// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeLayoutDialog } from './HomeLayoutDialog';
import type { HomeSectionPref } from '@/data/homeLayout';
import { shelfKey, useHomeLayout } from '@/data/homeLayout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const natural: HomeSectionPref[] = [
  { key: 'recents', title: 'Recents', visible: true },
  { key: shelfKey('Quick picks'), title: 'Quick picks', visible: true },
  { key: shelfKey('Mixed for you'), title: 'Mixed for you', visible: true },
  { key: shelfKey('New releases'), title: 'New releases', visible: true },
];

beforeEach(() => {
  localStorage.clear();
  useHomeLayout.getState().reset();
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

function setChecked(input: HTMLInputElement, checked: boolean) {
  if (input.checked !== checked) input.click();
}

describe('HomeLayoutDialog', () => {
  it('renders all natural sections with visibility on', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog();
    expect(d).not.toBeNull();
    expect(d!.textContent).toContain('Recents');
    expect(d!.textContent).toContain('Quick picks');
    expect(d!.textContent).toContain('Mixed for you');
    expect(d!.textContent).toContain('New releases');
  });

  it('toggles visibility on switch change', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const switchInput = d.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(switchInput.checked).toBe(true);
    act(() => setChecked(switchInput, false));
    expect(switchInput.checked).toBe(false);
  });

  it('toggles visibility when the switch itself is tapped', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const switchInput = d.querySelector('input[type=checkbox]') as HTMLInputElement;
    const switchVisual = switchInput.parentElement as HTMLElement;
    expect(switchInput.checked).toBe(true);
    act(() => switchVisual.click());
    expect(switchInput.checked).toBe(false);
    expect(useHomeLayout.getState().layout.sections[0]?.visible).toBe(false);
    act(() => switchVisual.click());
    expect(switchInput.checked).toBe(true);
    expect(useHomeLayout.getState().layout.sections[0]?.visible).toBe(true);
  });

  it('toggles visibility on row title and persists immediately', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const title = Array.from(d.querySelectorAll('button')).find((b) => b.textContent === 'Recents')!;
    act(() => title.click());
    expect(useHomeLayout.getState().layout.sections[0]?.visible).toBe(false);
    expect(localStorage.getItem('bitchord:home-layout')).toContain('"visible":false');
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

  it('persists a toggle and a reorder immediately, without waiting for Done', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const firstSwitch = d.querySelector('input[type=checkbox]') as HTMLInputElement;
    act(() => setChecked(firstSwitch, false));
    expect(useHomeLayout.getState().layout.sections[0]?.key).toBe('recents');
    expect(useHomeLayout.getState().layout.sections[0]?.visible).toBe(false);
    expect(localStorage.getItem('bitchord:home-layout')).toContain('"visible":false');

    const down = Array.from(d.querySelectorAll('button')).find((b) => b.textContent === '\u25BC')!;
    act(() => down.click());
    expect(useHomeLayout.getState().layout.sections.slice(0, 2).map((s) => s.key)).toEqual([
      shelfKey('Quick picks'),
      'recents',
    ]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('reorders live while dragging a handle', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const handle = d.querySelector('[aria-label="Drag to reorder"]')!;
    const pointer = (type: string, clientY: number) =>
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientY });
    act(() => handle.dispatchEvent(pointer('pointerdown', 100)));
    expect(d.textContent).toContain('Recents');
    // A 70px drag past the row threshold swaps the row down live, before pointerup.
    act(() => handle.dispatchEvent(pointer('pointermove', 170)));
    expect(useHomeLayout.getState().layout.sections.slice(0, 2).map((s) => s.key)).toEqual([
      shelfKey('Quick picks'),
      'recents',
    ]);
    act(() => handle.dispatchEvent(pointer('pointerup', 170)));
    expect(dialog()).not.toBeNull();
  });

  it('Restore Default resets the layout but keeps the dialog open', () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    const d = dialog()!;
    const restore = Array.from(d.querySelectorAll('button')).find((b) => b.textContent === 'Restore Default') as HTMLButtonElement;
    expect(restore.disabled).toBe(true);
    const firstSwitch = d.querySelector('input[type=checkbox]') as HTMLInputElement;
    act(() => setChecked(firstSwitch, false));
    expect(restore.disabled).toBe(false);
    act(() => restore.click());
    expect(useHomeLayout.getState().layout.isDefault).toBe(true);
    expect(dialog()).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});

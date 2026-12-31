// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReorderGrip, ReorderList, reorderRow } from './ReorderList';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HEIGHT = 50;
let host: HTMLDivElement;
let root: Root;
const onMove = vi.fn();

function List({ disabled }: { disabled?: boolean }) {
  const [ids, setIds] = useState(['a', 'b', 'c', 'd']);
  return (
    <ReorderList
      ids={ids}
      names={ids}
      label="Letters"
      disabled={disabled}
      onMove={(from, to) => {
        onMove(from, to);
        const next = [...ids];
        next.splice(to, 0, ...next.splice(from, 1));
        setIds(next);
      }}
    >
      {ids.map((id) => (
        <li key={id} className={reorderRow}>
          <span>{id}</span>
          <ReorderGrip name={id} />
        </li>
      ))}
    </ReorderList>
  );
}

beforeEach(() => {
  onMove.mockClear();
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  // happy-dom lays nothing out: rows of one height, in document order.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(HEIGHT);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return this.parentElement ? [...this.parentElement.children].indexOf(this) * HEIGHT : 0;
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<List />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const items = () => [...host.querySelectorAll('li')];
const order = () => items().map((li) => li.querySelector('span')!.textContent).join('');
const row = (id: string) => items().find((li) => li.querySelector('span')!.textContent === id)!;
const grip = (id: string) => row(id).querySelector<HTMLElement>('[data-grip]')!;
const pointer = (target: EventTarget, type: string, clientY: number, pointerType = 'mouse') =>
  act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, pointerType, clientY })));
const press = (target: EventTarget, key: string) =>
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));

describe('ReorderList', () => {
  it('moves a row once, to where it is dropped', () => {
    pointer(grip('a'), 'pointerdown', 25);
    pointer(window, 'pointermove', 60);
    pointer(window, 'pointermove', 130);
    expect(onMove).not.toHaveBeenCalled();
    pointer(window, 'pointerup', 130);
    expect(onMove.mock.calls).toEqual([[0, 2]]);
    expect(order()).toBe('bcad');
    expect(host.querySelector('[aria-live]')!.textContent).toBe('a, position 3 of 4');
  });

  it('moves a row up, no further than the top', () => {
    pointer(grip('d'), 'pointerdown', 175);
    pointer(window, 'pointerup', -500);
    expect(order()).toBe('dabc');
    expect(items().every((li) => !li.style.transform && !('dragging' in li.dataset))).toBe(true);
  });

  it('leaves the order alone for a press, and for a drag that comes back', () => {
    pointer(grip('b'), 'pointerdown', 75);
    pointer(window, 'pointermove', 175);
    pointer(window, 'pointerup', 78);
    expect(onMove).not.toHaveBeenCalled();
    expect(row('b').style.transform).toBe('');
  });

  it('puts the row back on Escape, before a dialog around it hears of it', () => {
    const dialog = vi.fn();
    window.addEventListener('keydown', dialog, true);
    pointer(grip('a'), 'pointerdown', 25);
    pointer(window, 'pointermove', 130);
    press(grip('a'), 'Escape');
    pointer(window, 'pointerup', 130);
    expect(dialog).not.toHaveBeenCalled();
    expect(order()).toBe('abcd');
    press(grip('a'), 'Escape');
    expect(dialog).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', dialog, true);
  });

  it('lets a mouse take the whole row, and a finger only the grip', () => {
    pointer(row('a'), 'pointerdown', 25, 'touch');
    pointer(window, 'pointerup', 130, 'touch');
    expect(order()).toBe('abcd');
    pointer(row('a'), 'pointerdown', 25);
    pointer(window, 'pointerup', 130);
    expect(order()).toBe('bcad');
  });

  it('moves with the arrow keys on the grip, which keeps the focus', () => {
    grip('a').focus();
    press(grip('a'), 'ArrowUp');
    expect(onMove).not.toHaveBeenCalled();
    press(grip('a'), 'ArrowDown');
    press(grip('a'), 'ArrowDown');
    expect(order()).toBe('bcad');
    expect(document.activeElement).toBe(grip('a'));
  });

  it("gives a row its own transitions back once it has landed", () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: false } as MediaQueryList);
    pointer(grip('a'), 'pointerdown', 25);
    pointer(window, 'pointerup', 130);
    expect(row('a').style.transition).toContain('transform');
    const ended = (target: Element) =>
      act(() => void target.dispatchEvent(Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'transform' })));
    ended(grip('a'));
    expect(row('a').style.transition).toContain('transform');
    ended(row('a'));
    expect(row('a').style.transition).toBe('');
  });

  it('holds still while disabled', () => {
    act(() => root.render(<List disabled />));
    pointer(grip('a'), 'pointerdown', 25);
    pointer(window, 'pointerup', 130);
    press(grip('a'), 'ArrowDown');
    expect(order()).toBe('abcd');
  });
});

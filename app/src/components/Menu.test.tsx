// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Menu, MenuItem } from './Menu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let anchor: HTMLDivElement;

beforeEach(() => {
  host = document.createElement('div');
  anchor = document.createElement('div');
  document.body.append(host, anchor);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  anchor.remove();
});

const open = (point?: { x: number; y: number }) =>
  act(() =>
    root.render(
      <Menu anchor={anchor} point={point} onClose={() => {}} label="Song">
        <MenuItem onSelect={() => {}}>Play next</MenuItem>
      </Menu>,
    ),
  );

describe('Menu', () => {
  it('opens at a right-click without hiding the row it is for', () => {
    open({ x: 40, y: 60 });
    const panel = document.querySelector<HTMLElement>('[role=menu]')!;
    expect(panel.style.left).toBe('40px');
    expect(panel.style.maxHeight).not.toBe('');
    expect(anchor.style.opacity).toBe('');
  });

  it('keeps a right-click inside it from the row it is drawn from', () => {
    let rowMenus = 0;
    act(() =>
      root.render(
        <div onContextMenu={() => rowMenus++}>
          <Menu anchor={anchor} onClose={() => {}} label="Song">
            <MenuItem onSelect={() => {}}>Play next</MenuItem>
          </Menu>
        </div>,
      ),
    );
    act(() => void document.querySelector('[role=menuitem]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    expect(rowMenus).toBe(0);
  });

  it('hides the button it morphs out of', () => {
    open();
    expect(anchor.style.opacity).toBe('0');
  });
});

// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHomeShelves } from '@/home/layout';
import { HomeShelvesSettings } from './HomeShelvesSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const entry = (title: string, extra = {}) => ({ id: `t:${title.toLowerCase()}`, title, strapline: null, browseId: null, ...extra });

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  useHomeShelves.setState({
    order: [],
    disabled: [],
    seen: [entry('Quick picks'), entry('Portishead', { strapline: 'SIMILAR TO', varies: true }), entry('Listen again')],
    present: ['t:quick picks', 't:portishead'],
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<HomeShelvesSettings onClose={() => {}} />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const rows = () => [...document.querySelectorAll('[role=dialog] li')].map((li) => li.querySelector('[data-name]')!.textContent);
const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const textButton = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;
const toggle = (name: string) => [...document.querySelectorAll('label')].find((l) => l.textContent === `Show ${name}`)!.querySelector('input')!;

describe('HomeShelvesSettings', () => {
  it('lists the shelves Home has shown, a varying one by its strapline', () => {
    expect(rows()).toEqual(['Quick picks', 'Similar to…', 'Listen again']);
  });

  it('marks a shelf that is not on Home right now', () => {
    const last = [...document.querySelectorAll('[role=dialog] li')][2]!;
    expect(last.textContent).toContain('Not on Home right now');
  });

  it('moves a shelf up and down', () => {
    act(() => button('Move Listen again up').click());
    expect(rows()).toEqual(['Quick picks', 'Listen again', 'Similar to…']);
    expect(button('Move Quick picks up').disabled).toBe(true);
    expect(button('Move Similar to… down').disabled).toBe(true);
  });

  it('moves a shelf several places from its grip', () => {
    const pointer = (target: EventTarget, type: string, clientY: number) =>
      act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientY })));
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'LI' ? [...this.parentElement!.children].indexOf(this) * 50 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50);
    pointer(button('Reorder Listen again'), 'pointerdown', 125);
    pointer(window, 'pointerup', 10);
    expect(rows()).toEqual(['Listen again', 'Quick picks', 'Similar to…']);
    expect(useHomeShelves.getState().order).toEqual(['t:listen again', 't:quick picks', 't:portishead']);
  });

  it('switches a shelf off', () => {
    act(() => toggle('Quick picks').click());
    expect(useHomeShelves.getState().disabled).toEqual(['t:quick picks']);
  });

  it("restores YouTube's order with every shelf on", () => {
    act(() => button('Move Listen again up').click());
    act(() => toggle('Quick picks').click());
    act(() => textButton('Restore Defaults').click());
    expect(useHomeShelves.getState()).toMatchObject({ order: [], disabled: [] });
    expect(rows()).toEqual(['Quick picks', 'Similar to…', 'Listen again']);
  });
});

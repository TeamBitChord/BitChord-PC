// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { markEpisodePlayed, recordEpisode } from '@/playback/podcast/progress';
import { useContinueListening } from './ContinueListening';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Titles() {
  return <p>{useContinueListening().map((t) => `${t.title}/${t.artists[0]?.name}`).join(' ')}</p>;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

it('follows saves and marks, newest first', () => {
  act(() => root.render(<Titles />));
  expect(host.textContent).toBe('');
  act(() => recordEpisode('a', 900_000, 3_600_000, 1, localStorage, { title: 'A', show: 'S' }));
  act(() => recordEpisode('b', 60_000, 3_600_000, 2, localStorage, { title: 'B', show: 'S' }));
  expect(host.textContent).toBe('B/S A/S');
  act(() => markEpisodePlayed('b', 3));
  expect(host.textContent).toBe('A/S');
});

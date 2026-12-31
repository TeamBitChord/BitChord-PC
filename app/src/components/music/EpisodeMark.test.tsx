// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearEpisode, markEpisodePlayed, recordEpisode } from '@/playback/podcast/progress';
import { EpisodeMarkLabel, EpisodeProgressBar, episodeMarkText, useEpisodeMark } from './EpisodeMark';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Row({ id, podcast = true }: { id: string; podcast?: boolean }) {
  const mark = useEpisodeMark(id, podcast);
  return (
    <div>
      <EpisodeProgressBar mark={mark} />
      <EpisodeMarkLabel mark={mark} />
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const bar = () => host.querySelector<HTMLElement>('[aria-hidden="true"] > span');

describe('episode marks on a row', () => {
  it('shows nothing for a new episode', () => {
    act(() => root.render(<Row id="ep1" />));
    expect(host.textContent).toBe('');
    expect(bar()).toBeNull();
  });

  it('follows saves, mark played and clear without a re-render from outside', () => {
    act(() => root.render(<Row id="ep1" />));
    act(() => recordEpisode('ep1', 900_000, 3_600_000, 1));
    expect(bar()?.style.width).toBe('25%');
    expect(host.textContent).toBe(', 45:00 left');

    act(() => markEpisodePlayed('ep1', 2));
    expect(bar()).toBeNull();
    expect(host.querySelector('svg')).not.toBeNull();
    expect(host.textContent).toBe(', Played');

    act(() => clearEpisode('ep1'));
    expect(host.textContent).toBe('');
  });

  it('never marks music', () => {
    recordEpisode('song1', 900_000, 3_600_000, 1);
    act(() => root.render(<Row id="song1" podcast={false} />));
    expect(host.textContent).toBe('');
  });

  it('words the mark for screen readers', () => {
    expect(episodeMarkText({ kind: 'started', fraction: 0.5, leftMs: 3_723_000 })).toBe('1:02:03 left');
    expect(episodeMarkText({ kind: 'played' })).toBe('Played');
    expect(episodeMarkText({ kind: 'none' })).toBeNull();
  });
});

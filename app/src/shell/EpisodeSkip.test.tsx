// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { skip } = vi.hoisted(() => ({ skip: vi.fn() }));

vi.mock('@/state/player', async () => {
  const { create } = await import('zustand');
  const usePlayer = create(() => ({
    nowPlaying: { videoId: 'ep-1' } as { videoId: string } | null,
    queue: [{ track: { videoId: 'ep-1', isPodcast: true as boolean | undefined } }],
    index: 0,
    skip,
  }));
  return { usePlayer };
});

import { usePlayer } from '@/state/player';
import { EpisodeSkips } from './EpisodeSkip';

// The mock store holds only what EpisodeSkips reads.
const setState = usePlayer.setState as unknown as (partial: object) => void;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  skip.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (forward: boolean) =>
  act(() => root.render(<EpisodeSkips forward={forward} className="" size={20} />));

describe('EpisodeSkips', () => {
  it('skips back 15 s on an episode', () => {
    render(false);
    const button = host.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Back 15 seconds');
    act(() => button.click());
    expect(skip).toHaveBeenCalledWith(-15);
  });

  it('skips forward 30 s on an episode', () => {
    render(true);
    const button = host.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Forward 30 seconds');
    act(() => button.click());
    expect(skip).toHaveBeenCalledWith(30);
  });

  it('renders nothing for music', () => {
    act(() => setState({ queue: [{ track: { videoId: 'ep-1', isPodcast: undefined } }] }));
    render(false);
    expect(host.querySelector('button')).toBeNull();
    act(() => setState({ queue: [{ track: { videoId: 'ep-1', isPodcast: true } }] }));
  });

  it('renders nothing while another track is loading in front', () => {
    act(() => setState({ nowPlaying: { videoId: 'song-2' } }));
    render(true);
    expect(host.querySelector('button')).toBeNull();
    act(() => setState({ nowPlaying: { videoId: 'ep-1' } }));
  });
});

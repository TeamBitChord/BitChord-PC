// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { cycleSpeed } = vi.hoisted(() => ({ cycleSpeed: vi.fn() }));

vi.mock('@/state/player', async () => {
  const { create } = await import('zustand');
  const usePlayer = create(() => ({ episodeSpeed: 1.5 as number | null, cycleSpeed }));
  return { usePlayer };
});

import { usePlayer } from '@/state/player';
import { SpeedButton } from './SpeedButton';

// The mock store holds only what SpeedButton reads.
const setState = usePlayer.setState as unknown as (partial: object) => void;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  cycleSpeed.mockClear();
  setState({ episodeSpeed: 1.5 });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('SpeedButton', () => {
  it('names the speed and steps it on a click', () => {
    act(() => root.render(<SpeedButton />));
    const button = host.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Playback speed, 1.5×');
    expect(button.textContent).toBe('1.5×');
    act(() => button.click());
    expect(cycleSpeed).toHaveBeenCalledOnce();
  });

  it('shows whole speeds without a decimal', () => {
    setState({ episodeSpeed: 1 });
    act(() => root.render(<SpeedButton />));
    expect(host.textContent).toBe('1×');
  });

  it('is not there when there is no episode speed', () => {
    setState({ episodeSpeed: null });
    act(() => root.render(<SpeedButton />));
    expect(host.querySelector('button')).toBeNull();
  });
});

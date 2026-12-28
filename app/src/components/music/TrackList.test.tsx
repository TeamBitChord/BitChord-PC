// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import type { Track } from '@/data/music/types';
import { TrackList } from './TrackList';

it('leaves the page where it was scrolled to when a long list is drawn into it', async () => {
  const page = document.createElement('div');
  page.id = 'scrollable-page';
  document.body.append(page);
  page.scrollTop = 2000;
  const scrollTo = vi.spyOn(page, 'scrollTo');
  const tracks = Array.from({ length: 80 }, (_, i): Track => ({
    videoId: `v${i}`,
    title: `Song ${i}`,
    artists: [],
    album: null,
    durationSec: 60,
    explicit: false,
    thumbnail: null,
    index: null,
    plays: null,
  }));
  const root = createRoot(page);
  await act(async () =>
    root.render(
      <MemoryRouter>
        <TrackList tracks={tracks} variant="playlist" />
      </MemoryRouter>,
    ),
  );
  expect(scrollTo).toHaveBeenCalled();
  expect(page.scrollTop).toBe(2000);
  act(() => root.unmount());
  page.remove();
});

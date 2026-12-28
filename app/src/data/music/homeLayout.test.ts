import { describe, expect, it } from 'vitest';
import { arrangeHomeShelves, homeSectionKey, moveHomeSection } from './homeLayout';
import type { Shelf } from './types';

const shelf = (title: string, ids: string[], layout: Shelf['layout'] = 'square'): Shelf => ({
  title,
  strapline: null,
  layout,
  seeAll: null,
  items: ids.map((id) => {
    const kind: Shelf['items'][number]['kind'] = id.startsWith('video-') ? 'video' : 'song';
    return {
      kind,
      id,
      title: id,
      subtitle: '',
      artists: [],
      album: null,
      thumbnail: null,
      wide: id.startsWith('video-'),
      durationSec: null,
      explicit: false,
    };
  }),
});

describe('Home shelf preferences', () => {
  it('hides selected shelves and video items, reorders saved shelves, and leaves new shelves in feed order', () => {
    const recents = shelf('Recently Played', ['recent']);
    const videos = shelf('Videos', ['video-one', 'song-one'], 'video');
    const newShelf = shelf('New for You', ['new']);
    const result = arrangeHomeShelves([recents, videos, newShelf], {
      hiddenSections: [homeSectionKey(recents)],
      sectionOrder: [homeSectionKey(newShelf), homeSectionKey(videos)],
      hideVideos: true,
    });

    expect(result.map((entry) => entry.title)).toEqual(['New for You', 'Videos']);
    expect(result[1]?.items.map((item) => item.id)).toEqual(['song-one']);
    expect(result[1]?.layout).toBe('square');
  });

  it('drops shelves that contain only videos when video hiding is enabled', () => {
    expect(
      arrangeHomeShelves([shelf('Music Videos', ['video-one'], 'video')], {
        hiddenSections: [],
        sectionOrder: [],
        hideVideos: true,
      }),
    ).toEqual([]);
  });

  it('moves a section only when the target position exists', () => {
    expect(moveHomeSection(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveHomeSection(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
  });
});

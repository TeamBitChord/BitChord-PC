/**
 * Home's natural section order: the feed's shelves plus the dedicated Recents
 * row (keyed by HomeLayout.RECENTS), and the shared title Home and Customize
 * Home agree on.
 */

import { HomeLayout, keyForShelf, type HomeSectionPref } from './homeLayout';

export const RECENT_TITLE = 'Recents';
export const RECENT_LIMIT = 20;

export interface FeedShelfLike {
  title: string;
}

/** The feed's rows in feed order, with Recents filtered out when hidden. */
export function homeNaturalSections(
  shelves: FeedShelfLike[],
  { includeRecents = true }: { includeRecents?: boolean } = {},
): HomeSectionPref[] {
  const visible = shelves.filter(
    (shelf) => includeRecents || shelf.title.trim().toLowerCase() !== RECENT_TITLE.toLowerCase(),
  );
  return visible.map((shelf) => ({
    key: keyForShelf(shelf.title, RECENT_TITLE),
    title: shelf.title,
    visible: true,
  }));
}

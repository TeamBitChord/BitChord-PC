/**
 * Home's natural section order, as the phone's `HomeScreen.homeRows`: Top
 * Picks first, then the feed's shelves with Find Your Mood after the lead
 * shelf, with the dedicated Recents row keyed by [HomeLayout.RECENTS].
 * Customize Home and Home itself build the same list, so the editor always
 * shows the rows Home can draw.
 */

import { HomeLayout, keyForShelf, type HomeSectionPref } from './homeLayout';

export const RECENT_TITLE = 'Recents';
export const RECENT_LIMIT = 20;

export interface FeedShelfLike {
  title: string;
}

export function homeNaturalSections(
  shelves: FeedShelfLike[],
  {
    includeTopPicks = true,
    includeMoods = true,
    includeRecents = true,
  }: { includeTopPicks?: boolean; includeMoods?: boolean; includeRecents?: boolean } = {},
): HomeSectionPref[] {
  const sections: HomeSectionPref[] = [];
  if (includeTopPicks) sections.push({ key: HomeLayout.TOP_PICKS, title: 'Top Picks for You', visible: true });
  const visible = shelves.filter(
    (shelf) => includeRecents || shelf.title.trim().toLowerCase() !== RECENT_TITLE.toLowerCase(),
  );
  visible.forEach((shelf, index) => {
    sections.push({ key: keyForShelf(shelf.title, RECENT_TITLE), title: shelf.title, visible: true });
    // Find Your Mood follows the lead shelf, as on Apple Music's Home.
    if (index === 0 && includeMoods) sections.push({ key: HomeLayout.FIND_YOUR_MOOD, title: 'Find Your Mood', visible: true });
  });
  if (visible.length === 0 && includeMoods) {
    sections.push({ key: HomeLayout.FIND_YOUR_MOOD, title: 'Find Your Mood', visible: true });
  }
  return sections;
}

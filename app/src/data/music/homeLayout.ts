import type { Shelf, ShelfLayout } from './types';

export function homeSectionKey(shelf: Shelf): string {
  const identity = shelf.seeAll?.browseId ?? shelf.items[0]?.id ?? shelf.layout;
  return `${shelf.title.trim().toLowerCase()}:${identity}`;
}

export function sortHomeShelves(shelves: Shelf[], order: string[]): Shelf[] {
  const rank = new Map(order.map((key, index) => [key, index]));
  return shelves
    .map((shelf, index) => ({ shelf, index, rank: rank.get(homeSectionKey(shelf)) }))
    .sort((a, b) => {
      if (a.rank === undefined) return b.rank === undefined ? a.index - b.index : 1;
      if (b.rank === undefined) return -1;
      return a.rank - b.rank || a.index - b.index;
    })
    .map(({ shelf }) => shelf);
}

export function arrangeHomeShelves(
  shelves: Shelf[],
  preferences: { hiddenSections: string[]; sectionOrder: string[]; hideVideos: boolean },
): Shelf[] {
  const hidden = new Set(preferences.hiddenSections);
  const visible = shelves.flatMap((shelf) => {
    if (hidden.has(homeSectionKey(shelf))) return [];
    if (!preferences.hideVideos) return [shelf];

    const items = shelf.items.filter((item) => item.kind !== 'video');
    if (!items.length) return [];
    return [{ ...shelf, items, layout: layoutAfterVideoRemoval(shelf.layout, items) }];
  });
  return sortHomeShelves(visible, preferences.sectionOrder);
}

export function moveHomeSection(keys: string[], index: number, direction: -1 | 1): string[] {
  const target = index + direction;
  if (index < 0 || index >= keys.length || target < 0 || target >= keys.length) return keys;
  const next = [...keys];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

function layoutAfterVideoRemoval(layout: ShelfLayout, items: Shelf['items']): ShelfLayout {
  if (layout === 'tracks') return layout;
  if (items.every((item) => item.kind === 'artist')) return 'circle';
  return items.filter((item) => item.wide).length > items.length / 2 ? 'video' : 'square';
}

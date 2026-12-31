import { create } from 'zustand';
import type { Shelf } from '@/data/music/types';

/**
 * A Home shelf as this device remembers it. YouTube gives shelves no id, and
 * either the title or the strapline can be the part that changes ("Today's
 * biggest hits" under a new tagline each week; an artist's name under "Similar
 * to"), so an entry keeps a permanent id and the latest of each.
 */
export interface ShelfEntry {
  id: string;
  title: string;
  strapline: string | null;
  browseId: string | null;
  /** Matched by strapline under more than one title: the dialog names it by the strapline. */
  varies?: boolean;
}

type ShelfLike = Pick<Shelf, 'title' | 'strapline' | 'seeAll'>;

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
/** YouTube's own feeds (New releases, Moods & genres) keep their See All across renames; playlists don't. */
const fixedFeed = (s: ShelfLike) => (s.seeAll?.browseId.startsWith('FEmusic_') ? s.seeAll.browseId : null);

/**
 * Which remembered entry each shelf belongs to: the same title, else the same
 * fixed YouTube feed, else "Similar to", whose title is an artist that changes;
 * other straplines (the account's name) are shared by different shelves.
 * Unmatched shelves become new entries; matched ones update their entry's
 * latest title and strapline.
 */
export function matchShelves(shelves: readonly ShelfLike[], seen: readonly ShelfEntry[]): { ids: string[]; seen: ShelfEntry[] } {
  const entries = seen.map((e) => ({ ...e }));
  const ids = shelves.map((s) => {
    const title = norm(s.title);
    const feed = fixedFeed(s);
    const strap = s.strapline ? norm(s.strapline) : null;
    const byTitle = entries.find((e) => norm(e.title) === title);
    const byFeed = !byTitle && feed ? entries.find((e) => e.browseId === feed) : undefined;
    const byStrap = !byTitle && !byFeed && strap === 'similar to' ? entries.find((e) => e.strapline && norm(e.strapline) === strap) : undefined;
    const entry = byTitle ?? byFeed ?? byStrap;
    if (entry) {
      if (byStrap && norm(entry.title) !== title) entry.varies = true;
      Object.assign(entry, { title: s.title, strapline: s.strapline, browseId: feed ?? entry.browseId });
      return entry.id;
    }
    let id = `t:${title}`;
    for (let n = 2; entries.some((e) => e.id === id); n++) id = `t:${title}#${n}`;
    entries.push({ id, title: s.title, strapline: s.strapline, browseId: feed });
    return id;
  });
  return { ids, seen: entries };
}

/** The name the dialog shows: "Similar to…" for a shelf whose title changes, its latest title otherwise. */
export function entryLabel(e: ShelfEntry): string {
  if (!e.varies || !e.strapline) return e.title;
  const s = e.strapline.trim().toLowerCase();
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}…`;
}

/**
 * Placed shelves first in the saved order, the rest in YouTube's; switched-off
 * ones dropped. Until `complete`, it stops at the first placed shelf that hasn't
 * loaded yet, so a shelf arriving on a later page never has to push others down.
 */
export function orderShelves<T>(
  items: readonly T[],
  ids: readonly string[],
  { order, disabled }: Pick<Layout, 'order' | 'disabled'>,
  complete = true,
): { shelves: T[]; waiting: boolean } {
  const rank = new Map(order.map((id, i) => [id, i]));
  const ordered = items
    .map((item, i) => ({ item, id: ids[i]!, r: rank.get(ids[i]!) ?? order.length + i, i }))
    .filter(({ id }) => !disabled.includes(id))
    .sort((a, b) => a.r - b.r || a.i - b.i);
  const loaded = new Set(ids);
  const gap = complete ? -1 : order.findIndex((id) => !loaded.has(id) && !disabled.includes(id));
  const shown = gap < 0 ? ordered : ordered.filter(({ r }) => r < gap);
  return { shelves: shown.map(({ item }) => item), waiting: shown.length < ordered.length || gap >= 0 };
}

interface Layout {
  /** Empty until the user first moves a shelf: Home keeps YouTube's order until then. */
  order: string[];
  disabled: string[];
  seen: ShelfEntry[];
}

interface HomeShelves extends Layout {
  /** Entries in the feed Home last loaded, in its order (not saved), for "Not on Home right now". */
  present: string[];
  noteShelves: (shelves: readonly ShelfLike[]) => void;
  /** Moves a shelf by that many places. */
  move: (id: string, by: number) => void;
  setEnabled: (id: string, on: boolean) => void;
  hydrate: (saved: Partial<Layout>) => void;
  reset: () => void;
}

const KEY = 'bitchord:home-shelves';
const SEEN_KEPT = 50;
const DEFAULTS: Layout = { order: [], disabled: [], seen: [] };

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const isEntry = (e: unknown): e is ShelfEntry => {
  const x = e as ShelfEntry | null;
  return (
    typeof x?.id === 'string' &&
    typeof x.title === 'string' &&
    (x.strapline === null || typeof x.strapline === 'string') &&
    (x.browseId === null || typeof x.browseId === 'string')
  );
};

function sanitize(saved: Partial<Layout>): Layout {
  return {
    order: strings(saved.order),
    disabled: strings(saved.disabled),
    seen: Array.isArray(saved.seen) ? saved.seen.filter(isEntry) : [],
  };
}

function load(): Layout {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Layout>);
  } catch {
    return DEFAULTS;
  }
}

/** Forgets the oldest entries past the cap, never one the user placed or switched off, or one in today's feed. */
function cap(seen: ShelfEntry[], keep: Set<string>): ShelfEntry[] {
  let extra = seen.length - SEEN_KEPT;
  return seen.filter((e) => extra <= 0 || keep.has(e.id) || !extra--);
}

/**
 * Every remembered shelf in the order Home shows it: the saved order, then
 * today's feed in YouTube's order, then shelves not in today's feed.
 */
export function shelfList({ order, present, seen }: Pick<HomeShelves, 'order' | 'present' | 'seen'>): string[] {
  const known = new Set(seen.map((e) => e.id));
  return [...new Set([...order, ...present, ...seen.map((e) => e.id)])].filter((id) => known.has(id));
}

/** Which Home shelves come first and which are switched off, on this device. */
export const useHomeShelves = create<HomeShelves>()((set, get) => {
  const save = (change: Partial<Layout>) => {
    set(change);
    const { order, disabled, seen } = get();
    localStorage.setItem(KEY, JSON.stringify({ order, disabled, seen }));
  };
  return {
    ...load(),
    present: [],
    noteShelves: (shelves) => {
      const { ids, seen } = matchShelves(shelves, get().seen);
      const { order, disabled } = get();
      // Home passes every shelf it has loaded, so this is its whole current feed, in YouTube's order.
      set({ present: [...new Set(ids)] });
      save({ seen: cap(seen, new Set([...order, ...disabled, ...ids])) });
    },
    move: (id, by) => {
      const order = shelfList(get());
      const at = order.indexOf(id);
      const to = at + by;
      if (at < 0 || to < 0 || to >= order.length) return;
      order.splice(to, 0, ...order.splice(at, 1));
      save({ order });
    },
    setEnabled: (id, on) => save({ disabled: on ? get().disabled.filter((d) => d !== id) : [...new Set([...get().disabled, id])] }),
    hydrate: (saved) => {
      const { order, disabled, seen } = get();
      save(sanitize({ order, disabled, seen, ...saved }));
    },
    reset: () => save({ order: DEFAULTS.order, disabled: DEFAULTS.disabled }),
  };
});

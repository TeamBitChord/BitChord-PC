/**
 * One row of Home as the listener arranged it: a stable [key] to match the row
 * the feed hands over, the [title] the editor calls it, and whether it is
 * [visible] on Home.
 *
 * The key is what survives feeds changing under it: built-in rows have reserved
 * keys and a YouTube shelf is named by its title, so a row keeps its place and
 * its switch across refetches, restarts and new shelves appearing above it.
 */
export interface HomeSectionPref {
  key: string;
  title: string;
  visible: boolean;
}

/** The listener's own order and visibility for Home's rows. */
export interface HomeLayout {
  sections: HomeSectionPref[];
  /** True when nothing has been arranged: the feed's own order, every row shown. */
  isDefault: boolean;
  /** Whether [key] is shown, defaulting to shown for rows never arranged. */
  isVisible(key: string): boolean;
}

/** Reserved keys for the built-in rows PC draws beside YouTube's feed shelves. */
const SHELF_PREFIX = 'shelf:';

/** Reserved keys for the built-in rows PC draws beside YouTube's feed shelves. */
export const HomeLayout = {
  /** Home's "Top Picks for You" row. */
  TOP_PICKS: 'top_picks',
  /** Find Your Mood, the lead row of moods. */
  FIND_YOUR_MOOD: 'find_your_mood',
  /** The dedicated Recently Played shelf, which has its own switch too. */
  RECENTS: 'recents',
} as const;

/** The key a YouTube shelf is known by: its title, case-folded. */
export function shelfKey(title: string): string {
  return `shelf:${title.trim().toLowerCase()}`;
}

/** Whether [key] names a shelf rather than a built-in row. */
export function isShelfKey(key: string): boolean {
  return key.startsWith(SHELF_PREFIX);
}

/**
 * The key for a shelf: [RECENTS] for the dedicated history row, so its own
 * switch and this editor agree, and [shelfKey] for the rest.
 */
export function keyForShelf(title: string, recentTitle = 'Recents'): string {
  if (title.trim().toLowerCase() === recentTitle.trim().toLowerCase()) return HomeLayout.RECENTS;
  return shelfKey(title);
}

export function makeLayout(sections: HomeSectionPref[] = []): HomeLayout {
  return {
    sections,
    get isDefault() {
      return sections.length === 0;
    },
    isVisible(key: string) {
      return sections.find((s) => s.key === key)?.visible ?? true;
    },
  };
}

/**
 * The order [natural] should be drawn in under this layout.
 *
 * Rows the layout names come first, in the layout's order, with the saved
 * visibility applied. Rows it has never seen — a shelf YouTube only just
 * started serving, or a built-in added in a later version — follow in the order
 * the feed handed them over, so neither can vanish just because nobody has
 * dragged them yet. Hidden rows are dropped.
 *
 * [natural] must therefore be the feed's own order, with every row visible, as
 * Home would have drawn it without any layout at all.
 */
export function arrange(layout: HomeLayout, natural: HomeSectionPref[]): HomeSectionPref[] {
  // Dedupe the feed's rows by key, first spelling wins.
  const rows = [...new Map(natural.map((r) => [r.key, r])).values()];
  if (layout.isDefault) return rows.filter((r) => r.visible);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const arranged: HomeSectionPref[] = [];
  const arrangedKeys = new Set<string>();
  // Keys are taken before hiding, or a row the listener switched off would
  // look unseen and reappear below the ones they kept.
  for (const saved of [...new Map(layout.sections.map((s) => [s.key, s])).values()]) {
    const naturalPref = byKey.get(saved.key);
    arranged.push(naturalPref ? { ...naturalPref, visible: saved.visible } : { ...saved });
    arrangedKeys.add(saved.key);
  }
  const unseen = rows.filter((r) => !arrangedKeys.has(r.key) && r.visible);
  return [...arranged.filter((r) => r.visible), ...unseen];
}

/**
 * This layout merged with the [natural] rows the feed currently offers, for
 * editing: rows the listener has arranged keep their place and switch, and rows
 * that have appeared since are appended so they can be seen and moved.
 */
export function editableSections(layout: HomeLayout, natural: HomeSectionPref[]): HomeSectionPref[] {
  if (layout.isDefault) return [...new Map(natural.map((r) => [r.key, r])).values()];
  const byKey = new Map(natural.map((r) => [r.key, r]));
  const saved: HomeSectionPref[] = [];
  const savedKeys = new Set<string>();
  for (const pref of [...new Map(layout.sections.map((s) => [s.key, s])).values()]) {
    const naturalPref = byKey.get(pref.key);
    saved.push(naturalPref ? { ...naturalPref, visible: pref.visible } : { ...pref });
    savedKeys.add(pref.key);
  }
  return [...saved, ...natural.filter((r) => !savedKeys.has(r.key))];
}

// ---- Persisted store ---------------------------------------------------------

import { create } from 'zustand';

const KEY = 'bitchord:home-layout';

type Saved = { sections?: HomeSectionPref[] };

/** Built-in rows that no longer exist on Home; drop them from older saved layouts. */
const REMOVED_KEYS = new Set<string>([HomeLayout.TOP_PICKS, HomeLayout.FIND_YOUR_MOOD]);

function clean(sections: HomeSectionPref[]): HomeSectionPref[] {
  return sections.filter((s) => !REMOVED_KEYS.has(s.key));
}

function load(): HomeSectionPref[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved;
    return Array.isArray(raw.sections) ? clean(raw.sections) : [];
  } catch {
    return [];
  }
}

interface HomeLayoutStore {
  layout: HomeLayout;
  setLayout: (sections: HomeSectionPref[]) => void;
  /** Swap [key] one slot up (-1) or down (1). */
  move: (key: string, by: -1 | 1) => void;
  /** Flip [key]'s visibility. */
  toggle: (key: string) => void;
  /** Back to the feed's own order, every row shown. */
  reset: () => void;
  /** Fold a saved desktop-config value into the current layout. */
  hydrate: (saved: unknown) => void;
}

export const useHomeLayout = create<HomeLayoutStore>((set, get) => {
  const save = (sections: HomeSectionPref[]) => {
    set({ layout: makeLayout(sections) });
    try {
      localStorage.setItem(KEY, JSON.stringify({ sections }));
    } catch {
      // Private mode or full storage: keep it in memory for the session.
    }
  };
  return {
    layout: makeLayout(load()),
    setLayout: (sections) => save(sections),
    move: (key: string, by: -1 | 1) => {
      const sections = [...get().layout.sections];
      const at = sections.findIndex((s) => s.key === key);
      const to = at + by;
      if (at < 0 || to < 0 || to >= sections.length) return;
      [sections[at], sections[to]] = [sections[to]!, sections[at]!];
      save(sections);
    },
    toggle: (key: string) => {
      const sections = get().layout.sections.map((s) =>
        s.key === key ? { ...s, visible: !s.visible } : s,
      );
      save(sections);
    },
    reset: () => save([]),
    hydrate: (saved: unknown) => {
      const sections = saved && typeof saved === 'object' ? (saved as Saved).sections : undefined;
      if (Array.isArray(sections)) set({ layout: makeLayout(clean(sections)) });
    },
  };
});

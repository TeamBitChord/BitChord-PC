// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  HomeLayout,
  makeLayout,
  arrange,
  editableSections,
  keyForShelf,
  shelfKey,
  isShelfKey,
  useHomeLayout,
} from './homeLayout';

const section = (key: string, title: string, visible = true) => ({ key, title, visible });

const natural = [
  section(HomeLayout.TOP_PICKS, 'Top Picks for You'),
  section(shelfKey('Quick picks'), 'Quick picks'),
  section(HomeLayout.FIND_YOUR_MOOD, 'Find Your Mood'),
  section(HomeLayout.RECENTS, 'Recents'),
  section(shelfKey('Mixed for you'), 'Mixed for you'),
];

describe('HomeLayout', () => {
  it('default keeps the feeds order and everything visible', () => {
    const arranged = arrange(makeLayout([]), natural);
    expect(arranged).toEqual(natural);
    expect(makeLayout([]).isDefault).toBe(true);
  });

  it('saved order is followed', () => {
    const layout = makeLayout([
      section(HomeLayout.RECENTS, 'Recents'),
      section(HomeLayout.TOP_PICKS, 'Top Picks for You'),
    ]);
    const arranged = arrange(layout, natural);
    expect(arranged[0]?.key).toBe(HomeLayout.RECENTS);
    expect(arranged.map((r) => r.key)).toEqual([
      HomeLayout.RECENTS,
      HomeLayout.TOP_PICKS,
      shelfKey('Quick picks'),
      HomeLayout.FIND_YOUR_MOOD,
      shelfKey('Mixed for you'),
    ]);
  });

  it('hidden rows are dropped', () => {
    const layout = makeLayout([
      section(HomeLayout.TOP_PICKS, 'Top Picks for You', false),
      section(HomeLayout.FIND_YOUR_MOOD, 'Find Your Mood', false),
    ]);
    const arranged = arrange(layout, natural);
    expect(arranged.find((r) => r.key === HomeLayout.TOP_PICKS)).toBeUndefined();
    expect(arranged.find((r) => r.key === HomeLayout.FIND_YOUR_MOOD)).toBeUndefined();
    expect(arranged.length).toBe(3);
  });

  it('a shelf that appeared after the layout was saved still shows', () => {
    const layout = makeLayout([section(HomeLayout.TOP_PICKS, 'Top Picks for You', false)]);
    const withNewShelf = [...natural, section(shelfKey('New shelf'), 'New shelf')];
    const arranged = arrange(layout, withNewShelf);
    expect(arranged[arranged.length - 1]?.key).toBe(shelfKey('New shelf'));
  });

  it('editor sees saved rows first then everything new', () => {
    const layout = makeLayout([
      section(HomeLayout.RECENTS, 'Recents'),
      section(HomeLayout.TOP_PICKS, 'Top Picks for You', false),
      section(shelfKey('Gone'), 'Gone'),
    ]);
    const editable = editableSections(layout, natural);
    expect(editable.map((r) => r.key)).toEqual([
      HomeLayout.RECENTS,
      HomeLayout.TOP_PICKS,
      shelfKey('Gone'),
      shelfKey('Quick picks'),
      HomeLayout.FIND_YOUR_MOOD,
      shelfKey('Mixed for you'),
    ]);
    expect(editable.find((r) => r.key === HomeLayout.TOP_PICKS)?.visible).toBe(false);
  });

  it('shelfKey ignores case and surrounding space', () => {
    expect(shelfKey('quick picks')).toBe(shelfKey('  Quick Picks  '));
    expect(keyForShelf('Recents')).toBe(HomeLayout.RECENTS);
    expect(isShelfKey(shelfKey('Quick picks'))).toBe(true);
  });

  it('duplicate rows never reach the feed or the editor', () => {
    const doubled = [...natural, ...natural];
    expect(arrange(makeLayout([]), doubled).map((r) => r.key)).toEqual(natural.map((r) => r.key));
    expect(
      editableSections(makeLayout([...natural, ...natural]), doubled).map((r) => r.key),
    ).toEqual(natural.map((r) => r.key));
  });

  it('visibility follows the saved layout and defaults to shown', () => {
    const layout = makeLayout([section(HomeLayout.TOP_PICKS, 'Top Picks for You', false)]);
    expect(layout.isVisible(HomeLayout.TOP_PICKS)).toBe(false);
    expect(layout.isVisible(shelfKey('New shelf'))).toBe(true);
    expect(makeLayout([]).isVisible(HomeLayout.TOP_PICKS)).toBe(true);
  });

  it('a saved layout survives the round trip to JSON', () => {
    const layout = makeLayout([
      section(HomeLayout.RECENTS, 'Recents'),
      section(HomeLayout.TOP_PICKS, 'Top Picks for You', false),
    ]);
    const json = JSON.stringify(layout);
    const parsed = JSON.parse(json);
    const roundTrip = makeLayout(parsed.sections as { key: string; title: string; visible: boolean }[]);
    expect(roundTrip.sections).toEqual(layout.sections);
  });
});

describe('useHomeLayout store', () => {
  const state = () => useHomeLayout.getState().layout;

  it('persists and restores layout', () => {
    localStorage.clear();
    const store = useHomeLayout.getState();
    store.setLayout([section('shelf:abc', 'ABC')]);
    expect(localStorage.getItem('bitchord:home-layout')).toContain('ABC');
    expect(state().sections[0]?.key).toBe('shelf:abc');
    localStorage.clear();
  });

  it('move swaps adjacent sections', () => {
    localStorage.clear();
    const store = useHomeLayout.getState();
    store.setLayout([
      section('a', 'A'),
      section('b', 'B'),
      section('c', 'C'),
    ]);
    store.move('b', -1);
    expect(state().sections.map((s) => s.key)).toEqual(['b', 'a', 'c']);
    store.move('a', 1);
    expect(state().sections.map((s) => s.key)).toEqual(['b', 'c', 'a']);
    localStorage.clear();
  });

  it('toggle flips visibility', () => {
    localStorage.clear();
    const store = useHomeLayout.getState();
    store.setLayout([section('a', 'A', true)]);
    store.toggle('a');
    expect(state().sections[0]?.visible).toBe(false);
    store.toggle('a');
    expect(state().sections[0]?.visible).toBe(true);
    localStorage.clear();
  });

  it('reset clears the layout', () => {
    localStorage.clear();
    const store = useHomeLayout.getState();
    store.setLayout([section('a', 'A')]);
    expect(state().isDefault).toBe(false);
    store.reset();
    expect(state().isDefault).toBe(true);
    localStorage.clear();
  });

  it('hydrate folds saved config into the store', () => {
    localStorage.clear();
    const store = useHomeLayout.getState();
    store.setLayout([]);
    store.hydrate({ sections: [section('shelf:x', 'X', false)] });
    expect(state().sections[0]?.key).toBe('shelf:x');
    expect(state().sections[0]?.visible).toBe(false);
    localStorage.clear();
  });
});

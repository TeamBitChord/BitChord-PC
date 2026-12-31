// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { entryLabel, matchShelves, orderShelves, shelfList, useHomeShelves, type ShelfEntry } from './layout';

const shelf = (title: string, strapline: string | null = null, browseId: string | null = null) => ({
  title,
  strapline,
  seeAll: browseId ? { browseId, params: null } : null,
});

describe('matchShelves', () => {
  it('makes a new entry for a shelf it has not seen', () => {
    const { ids, seen } = matchShelves([shelf('Quick picks')], []);
    expect(ids).toEqual(['t:quick picks']);
    expect(seen).toEqual([{ id: 't:quick picks', title: 'Quick picks', strapline: null, browseId: null }]);
  });

  it('keeps a shelf whose tagline changed, by its title', () => {
    const first = matchShelves([shelf("Today's biggest hits", 'DISCOVER THE HITS!')], []);
    const next = matchShelves([shelf("Today's  Biggest Hits", 'NEW THIS WEEK')], first.seen);
    expect(next.ids).toEqual(first.ids);
    expect(next.seen[0]!.strapline).toBe('NEW THIS WEEK');
  });

  it('keeps a shelf whose title changed, by its fixed YouTube feed', () => {
    const first = matchShelves([shelf('New releases', null, 'FEmusic_new_releases_albums')], []);
    const next = matchShelves([shelf('Fresh albums', null, 'FEmusic_new_releases_albums')], first.seen);
    expect(next.ids).toEqual(first.ids);
    expect(next.seen[0]!.title).toBe('Fresh albums');
  });

  it('does not treat a playlist See All as a fixed feed', () => {
    const first = matchShelves([shelf('Mix A', null, 'VLPL123')], []);
    const next = matchShelves([shelf('Mix B', null, 'VLPL123')], first.seen);
    expect(next.ids).not.toEqual(first.ids);
  });

  it('keeps a personal shelf whose title changed, by its strapline', () => {
    const first = matchShelves([shelf('Radiohead', 'Similar to')], []);
    const next = matchShelves([shelf('Portishead', 'SIMILAR TO'), shelf('Massive Attack', 'Similar to')], first.seen);
    expect(next.ids).toEqual([first.ids[0], first.ids[0]]);
    expect(next.seen).toHaveLength(1);
    expect(next.seen[0]!.varies).toBe(true);
  });

  it('prefers a title match over a strapline match', () => {
    const seen: ShelfEntry[] = [
      { id: 'a', title: 'Listen again', strapline: 'Ciaran', browseId: null },
      { id: 'b', title: 'Quick picks', strapline: 'Ciaran', browseId: null },
    ];
    expect(matchShelves([shelf('Quick picks', 'Ciaran')], seen).ids).toEqual(['b']);
  });

  it('keeps different shelves apart when they share a strapline', () => {
    expect(matchShelves([shelf('Listen again', 'Ciaran'), shelf('Mixed for you', 'Ciaran')], []).ids).toEqual(['t:listen again', 't:mixed for you']);
  });

  it('gives a new shelf a fresh id when its title id is taken', () => {
    const seen: ShelfEntry[] = [{ id: 't:mixes', title: 'Mixed for you', strapline: null, browseId: null }];
    const { ids } = matchShelves([shelf('Mixes')], seen);
    expect(ids[0]).not.toBe('t:mixes');
  });
});

describe('entryLabel', () => {
  it('shows a varying shelf by its strapline', () => {
    expect(entryLabel({ id: 'x', title: 'Portishead', strapline: 'SIMILAR TO', browseId: null, varies: true })).toBe('Similar to…');
  });
  it('shows other shelves by their latest title', () => {
    expect(entryLabel({ id: 'x', title: 'Quick picks', strapline: 'START RADIO', browseId: null })).toBe('Quick picks');
  });
});

describe('orderShelves', () => {
  const items = ['A', 'B', 'C', 'D'];
  const ids = ['a', 'b', 'c', 'd'];

  it('keeps YouTube order when nothing is saved', () => {
    expect(orderShelves(items, ids, { order: [], disabled: [] }).shelves).toEqual(items);
  });

  it('puts placed shelves first, then the rest in YouTube order', () => {
    expect(orderShelves(items, ids, { order: ['c', 'a'], disabled: [] }).shelves).toEqual(['C', 'A', 'B', 'D']);
  });

  it('drops switched-off shelves', () => {
    expect(orderShelves(items, ids, { order: [], disabled: ['b'] }).shelves).toEqual(['A', 'C', 'D']);
  });

  it('keeps shelves of one entry together, in YouTube order', () => {
    expect(orderShelves(['S1', 'X', 'S2'], ['s', 'x', 's'], { order: ['x', 's'], disabled: [] }).shelves).toEqual(['X', 'S1', 'S2']);
  });

  it('skips a placed shelf that is not in the feed', () => {
    expect(orderShelves(['A', 'B'], ['a', 'b'], { order: ['z', 'b', 'a'], disabled: [] }).shelves).toEqual(['B', 'A']);
  });
});

describe('orderShelves while more of the feed is coming', () => {
  it('stops at the first placed shelf not loaded yet', () => {
    expect(orderShelves(['A', 'C', 'D'], ['a', 'c', 'd'], { order: ['a', 'b', 'c'], disabled: [] }, false)).toEqual({ shelves: ['A'], waiting: true });
  });
  it('does not wait for a switched-off shelf', () => {
    expect(orderShelves(['A', 'C'], ['a', 'c'], { order: ['a', 'b', 'c'], disabled: ['b'] }, false)).toEqual({ shelves: ['A', 'C'], waiting: false });
  });
  it('shows everything when nothing is placed', () => {
    expect(orderShelves(['A', 'B'], ['a', 'b'], { order: [], disabled: [] }, false)).toEqual({ shelves: ['A', 'B'], waiting: false });
  });
});

describe('useHomeShelves', () => {
  beforeEach(() => {
    localStorage.clear();
    useHomeShelves.getState().reset();
    useHomeShelves.setState({ seen: [], present: [] });
  });

  const note = (...titles: string[]) => useHomeShelves.getState().noteShelves(titles.map((t) => shelf(t)));

  it('remembers the shelves in the feed', () => {
    note('Quick picks', 'Listen again');
    expect(useHomeShelves.getState().seen.map((e) => e.title)).toEqual(['Quick picks', 'Listen again']);
    expect(useHomeShelves.getState().present).toEqual(['t:quick picks', 't:listen again']);
  });

  it('fills the order from what it has seen on the first move', () => {
    note('A', 'B', 'C');
    useHomeShelves.getState().move('t:c', -1);
    expect(useHomeShelves.getState().order).toEqual(['t:a', 't:c', 't:b']);
  });

  it("starts from Home's current order, not the order shelves were first seen", () => {
    note('B', 'C');
    note('A', 'B', 'C');
    expect(useHomeShelves.getState().present).toEqual(['t:a', 't:b', 't:c']);
    expect(shelfList(useHomeShelves.getState())).toEqual(['t:a', 't:b', 't:c']);
    useHomeShelves.getState().move('t:c', -1);
    expect(useHomeShelves.getState().order).toEqual(['t:a', 't:c', 't:b']);
  });

  it('switches a shelf off and on', () => {
    note('A');
    useHomeShelves.getState().setEnabled('t:a', false);
    expect(useHomeShelves.getState().disabled).toEqual(['t:a']);
    useHomeShelves.getState().setEnabled('t:a', true);
    expect(useHomeShelves.getState().disabled).toEqual([]);
  });

  it('reset clears the order and switches everything on', () => {
    note('A', 'B');
    useHomeShelves.getState().move('t:b', -1);
    useHomeShelves.getState().setEnabled('t:a', false);
    useHomeShelves.getState().reset();
    expect(useHomeShelves.getState()).toMatchObject({ order: [], disabled: [] });
  });

  it('saves to localStorage and hydrate ignores junk', () => {
    note('A');
    useHomeShelves.getState().setEnabled('t:a', false);
    expect(JSON.parse(localStorage.getItem('bitchord:home-shelves')!)).toMatchObject({ disabled: ['t:a'] });
    useHomeShelves.getState().hydrate({ order: [1, 't:a'], disabled: 'x', seen: [{ id: 3 }] } as never);
    expect(useHomeShelves.getState()).toMatchObject({ order: ['t:a'], disabled: [], seen: [] });
  });

  it('caps what it remembers without forgetting placed or switched-off shelves', () => {
    note('Keep');
    useHomeShelves.getState().setEnabled('t:keep', false);
    for (let i = 0; i < 60; i++) note(`Shelf ${i}`);
    const { seen } = useHomeShelves.getState();
    expect(seen.length).toBeLessThanOrEqual(50);
    expect(seen.some((e) => e.id === 't:keep')).toBe(true);
    expect(seen.some((e) => e.id === 't:shelf 59')).toBe(true);
  });
});

// @vitest-environment happy-dom
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import categories from '../../../../fixtures/innertube/browse-moods-and-genres.json';

beforeAll(() => {
  localStorage.setItem('bitchord:language', 'es');
  vi.resetModules();
});
afterAll(() => localStorage.clear());

it('translates navigation, preserving user playlists and unknown headings', async () => {
  const { mapCategories, mapPlaylist, mapItem } = await import('./mappers');
  const { browseLabel } = await import('./labels');
  const groups = mapCategories(categories);
  expect(groups[0]?.title).toBe('Estados de ánimo y momentos');
  expect(groups[0]?.categories.slice(0, 3).map((item) => item.title)).toEqual(['Relax', 'De camino', 'Energía']);
  expect(['Listen again', 'Song mixes', 'This Year in Music', 'New albums & singles', 'New music videos', 'Unknown'].map(browseLabel))
    .toEqual(['Volver a escuchar', 'Mixes de canciones', 'Este año en la música', 'Nuevos álbumes y sencillos', 'Nuevos videoclips', 'Unknown']);
  const liked = { title: 'Música que me gusta', subtitle: 'Lista creada automáticamente' };
  expect(mapPlaylist('LM', { items: [] })).toMatchObject(liked);
  const card = { type: 'MusicTwoRowItem', item_type: 'playlist', title: 'Liked Music', subtitle: 'Auto playlist' };
  expect(mapItem({ ...card, id: 'VLLM' })).toMatchObject(liked);
  expect(mapItem({ ...card, id: 'PL123' })?.title).toBe('Liked Music');
});

it.each([
  ['Covers and remixes', 'Versiones y remezclas'],
  ['Covers & Remixes', 'Versiones y remezclas'],
  ['Trending songs for you', 'Canciones en tendencia para ti'],
  ['From the community', 'De la comunidad'],
  ['Your daily discover', 'Tus descubrimientos del día'],
  ['Other versions', 'Otras versiones'],
  ['Releases for you', 'Lanzamientos para ti'],
  ['Singles & EPs', 'Sencillos y EP'],
  ['Featured on', 'Aparece en'],
  ['Playlists by Radiohead', 'Listas de Radiohead'],
  ['Playlists by AC/DC & $&', 'Listas de AC/DC & $&'],
])('translates the YouTube Music heading "%s"', async (title, expected) => {
  const { browseLabel } = await import('./labels');
  expect(browseLabel(title)).toBe(expected);
});

it('requests Spanish browse headings without changing the account region or search', async () => {
  const { localizedBrowseBody } = await import('./labels');
  const url = new URL('https://music.youtube.com/youtubei/v1/browse');
  const body = JSON.stringify({ browseId: 'FEmusic_home', context: { client: { gl: 'MX', hl: 'en' } } });
  expect(JSON.parse(localizedBrowseBody(url, body)).context.client).toEqual({ gl: 'MX', hl: 'es' });
  expect(localizedBrowseBody(new URL('search', url), body)).toBe(body);
});

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage, getLanguage, LANGUAGES, t } from '.';
import { hu } from './hu';

afterEach(() => {
  applyLanguage('en');
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('t', () => {
  it('returns English source text unchanged in English', () => {
    applyLanguage('en');
    expect(t('Play')).toBe('Play');
    expect(t('{0} songs', { 0: 3 })).toBe('3 songs');
  });

  it('translates dictionary entries in Hungarian', () => {
    applyLanguage('hu');
    expect(t('Play')).toBe(hu.Play);
    expect(t('Play')).not.toBe('Play');
  });

  it('falls back to the English source when Hungarian has no entry', () => {
    applyLanguage('hu');
    expect(t('Not in the dictionary at all')).toBe('Not in the dictionary at all');
  });

  it('substitutes named placeholders and leaves unknown ones alone', () => {
    applyLanguage('hu');
    expect(hu['{0} songs']).toBeDefined();
    expect(t('{0} songs', { 0: 3 })).toBe('3 dal');
    expect(t('Play {missing}', { 0: 'x' })).toBe('Play {missing}');
    expect(t('Play', { 0: 'ignored' })).toBe(hu.Play);
  });
});

describe('applyLanguage', () => {
  it('stores the choice, updates <html lang> and reports it', () => {
    applyLanguage('hu');
    expect(getLanguage()).toBe('hu');
    expect(localStorage.getItem('bitchord:language')).toBe('hu');
    expect(document.documentElement.lang).toBe('hu');

    applyLanguage('en');
    expect(getLanguage()).toBe('en');
    expect(localStorage.getItem('bitchord:language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('offers English and Hungarian in the selector', () => {
    expect(LANGUAGES).toEqual([
      { value: 'en', label: 'English' },
      { value: 'hu', label: 'Magyar' },
    ]);
  });
});

describe('initial language', () => {
  it('defaults to Hungarian for a Hungarian browser', async () => {
    localStorage.clear();
    vi.stubGlobal('navigator', { language: 'hu-HU' });
    vi.resetModules();
    const fresh = await import('.');
    expect(fresh.getLanguage()).toBe('hu');
    expect(fresh.t('Play')).toBe(hu.Play);
  });

  it('defaults to English for other browsers', async () => {
    localStorage.clear();
    vi.stubGlobal('navigator', { language: 'en-US' });
    vi.resetModules();
    const fresh = await import('.');
    expect(fresh.getLanguage()).toBe('en');
  });

  it('prefers a saved choice over the browser language', async () => {
    localStorage.setItem('bitchord:language', 'en');
    vi.stubGlobal('navigator', { language: 'hu-HU' });
    vi.resetModules();
    const fresh = await import('.');
    expect(fresh.getLanguage()).toBe('en');
  });
});

describe('Hungarian dictionary', () => {
  it('has non-empty translations for every key', () => {
    for (const [key, value] of Object.entries(hu)) {
      expect(value.trim(), key).not.toBe('');
    }
  });

  it('keeps the placeholders a translation uses', () => {
    for (const [key, value] of Object.entries(hu)) {
      const keyPlaceholders = new Set(key.match(/\{\w+\}/g) ?? []);
      for (const placeholder of value.match(/\{\w+\}/g) ?? []) {
        expect(keyPlaceholders.has(placeholder), `${key} -> ${value}`).toBe(true);
      }
    }
  });
});

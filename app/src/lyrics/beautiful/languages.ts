// Language and script rules Beautiful Lyrics uses to choose romanization.
// Kept free of the heavy romanization libraries so the settings store and the
// lyric converter can share them without loading pinyin or Kuromoji.
import type { Lyrics, SyllableMetadata, TextMetadata } from './types';

/** The three languages Beautiful Lyrics can romanize. */
export type RomanizedLanguage = 'Chinese' | 'Japanese' | 'Korean';

export const ROMANIZED_LANGUAGES: readonly RomanizedLanguage[] = ['Chinese', 'Japanese', 'Korean'];

export type RomanizedLanguages = Record<RomanizedLanguage, boolean>;

export function normalizeRomanizedLanguages(value: unknown): RomanizedLanguages {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    Chinese: input.Chinese === true,
    Japanese: input.Japanese === true,
    Korean: input.Korean === true,
  };
}

/** Languages franc names that are written right-to-left (upstream's list). */
const RIGHT_TO_LEFT_LANGUAGES = new Set(['pes', 'urd', 'arb', 'uig', 'heb', 'ydd', 'men']);

export function isRightToLeftLanguage(language: string): boolean {
  return RIGHT_TO_LEFT_LANGUAGES.has(language);
}

// Hebrew, Arabic-family (Arabic, Persian, Urdu), Thaana and Nko: the
// right-to-left scripts lyrics realistically use.
const RTL_SCRIPT = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u0780-\u07BF\u07C0-\u07FF\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ANY_LETTER = /\p{Letter}/u;

/**
 * A line's own direction from its script, like dir="auto": the first strong
 * character decides, so a Devanagari line in a song franc calls Urdu still
 * lays out left-to-right instead of reversing every syllable span.
 */
export function textDirection(text: string): 'rtl' | 'ltr' {
  for (const char of text) {
    if (RTL_SCRIPT.test(char)) return 'rtl';
    if (ANY_LETTER.test(char)) return 'ltr';
  }
  return 'ltr';
}

// Upstream's script tests. They are deliberately cheap: the primary language
// from franc covers short lines whose script is only kanji, and these catch
// mixed-language songs and lines with only a few characters.
const JAPANESE_TEXT = /[ぁ-んァ-ン]/;
const KOREAN_TEXT = /[\uac00-\ud7af]|[\u1100-\u11ff]|[\u3130-\u318f]|[\ua960-\ua97f]|[\ud7b0-\ud7ff]/;
const CHINESE_TEXT = /[\u4E00-\u9FFF]/;

/**
 * Which romanization a single piece of text should get, in upstream's order:
 * Japanese, then Korean, then Chinese.
 */
export function romanizationTarget(text: string, language: string): RomanizedLanguage | undefined {
  if (language === 'jpn' || JAPANESE_TEXT.test(text)) return 'Japanese';
  if (language === 'kor' || KOREAN_TEXT.test(text)) return 'Korean';
  if (language === 'cmn' || CHINESE_TEXT.test(text)) return 'Chinese';
  return undefined;
}

/** Re-joins timed syllables into a line, with a space between words (as upstream feeds franc). */
export function syllablesText(syllables: readonly SyllableMetadata[]): string {
  let text = syllables[0]?.Text ?? '';
  for (const syllable of syllables.slice(1)) {
    text += `${syllable.IsPartOfWord ? '' : ' '}${syllable.Text}`;
  }
  return text;
}

/** Every piece of text romanization covers, as upstream walks it. */
export function textUnits(lyrics: Lyrics): TextMetadata[] {
  if (lyrics.Type === 'Static') return lyrics.Lines;
  if (lyrics.Type === 'Line') {
    return lyrics.Content.flatMap((entry) => (entry.Type === 'Vocal' ? [entry] : []));
  }
  const units: TextMetadata[] = [];
  for (const group of lyrics.Content) {
    if (group.Type !== 'Vocal') continue;
    units.push(...group.Lead.Syllables);
    const background = group.Background?.[0];
    if (background) units.push(...background.Syllables);
  }
  return units;
}

/** The language a song's lyrics are in, picked by the same units romanization walks. */
export function detectRomanizedLanguage(
  language: string,
  units: readonly TextMetadata[],
): RomanizedLanguage | undefined {
  let found: RomanizedLanguage | undefined;
  for (const unit of units) {
    const target = romanizationTarget(unit.Text, language);
    if (target === 'Japanese') return target;
    if (target === 'Korean' && found !== 'Korean') found = target;
    else if (target === 'Chinese' && !found) found = target;
  }
  return found;
}

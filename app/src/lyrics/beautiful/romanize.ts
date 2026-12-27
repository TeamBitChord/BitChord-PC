// Beautiful Lyrics romanization, as upstream's LyricUtilities does it:
// Japanese through Kuroshiro + Kuromoji (spaced romaji, unspaced for timed
// fragments), Korean through Aromanize's Revised Romanization
// transliteration, and Chinese through tone-marked, hyphen-joined pinyin.
// Every syllable/line gets a RomanizedText and the root records which
// language the renderer can toggle.
import { pinyin } from 'pinyin-pro';
import Aromanize, { aromanizePieces } from './aromanize';
import type { TransformedLyrics } from './convert';
import {
  romanizationTarget,
  textUnits,
  type RomanizedLanguage,
} from './languages';
import type { SyllableMetadata, TextMetadata } from './types';

export interface RomanizeOptions {
  /** Where the Kuromoji dictionary lives. Defaults to public/kuromoji/ in the browser. */
  dictionaryPath?: string;
}

interface JapaneseConverter {
  convert(text: string, options: { to: 'romaji'; mode: 'spaced' | 'normal' }): Promise<string>;
}

interface KuromojiToken {
  word_id?: unknown;
  word_type?: unknown;
  word_position?: unknown;
  verbose?: { word_id: unknown; word_type: unknown; word_position: unknown };
  [key: string]: unknown;
}

export interface KuromojiTokenizer {
  tokenize(text: string): KuromojiToken[];
}

interface KuromojiAnalyzer {
  tokenizer: KuromojiTokenizer | null;
  init(): Promise<void>;
  parse(text?: string): Promise<KuromojiToken[]>;
}

const converters = new Map<string, Promise<JapaneseConverter>>();
const cache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 5_000;

const DICTIONARY_FILES = [
  'base.dat.gz',
  'check.dat.gz',
  'tid.dat.gz',
  'tid_pos.dat.gz',
  'tid_map.dat.gz',
  'cc.dat.gz',
  'unk.dat.gz',
  'unk_pos.dat.gz',
  'unk_map.dat.gz',
  'unk_char.dat.gz',
  'unk_compat.dat.gz',
  'unk_invoke.dat.gz',
] as const;

/**
 * Root-relative so it works on nested SPA routes (/album/..., /playlist/...),
 * in Vite, and under the packaged app:// origin. Resolving against
 * `document.baseURI` without the leading slash would put the dictionary under
 * the current route's directory, where the SPA fallback answers with HTML.
 */
export function dictionaryPath(baseUri: string): string {
  return new URL('/kuromoji/', baseUri).pathname;
}

function dictionaryUrl(override?: string): string {
  if (override) return override;
  if (typeof document !== 'undefined') {
    return dictionaryPath(document.baseURI);
  }
  throw new Error('Kuromoji dictionary path is unavailable outside a browser');
}

function moduleDefault<T>(module: unknown): T {
  return ((module as { default?: unknown }).default ?? module) as T;
}

/**
 * Vite's static server and Chromium's file fetch can transparently decode a
 * `.gz` body via Content-Encoding, while a plain server leaves it compressed.
 * Accept either: only gunzip when the gzip magic bytes are actually present.
 */
async function decodeDictionary(bytes: Uint8Array): Promise<ArrayBuffer> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function fetchDictionaryFile(dicPath: string, name: string): Promise<ArrayBuffer> {
  const url = `${dicPath.replace(/\/+$/, '')}/${name}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Kuromoji dictionary ${name} failed (${response.status})`);
  // A single-page-app fallback can answer a missing file with 200 HTML.
  if (response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
    throw new Error(`Kuromoji dictionary ${name} resolved to HTML at ${url}`);
  }
  return decodeDictionary(new Uint8Array(await response.arrayBuffer()));
}

async function createBrowserTokenizer(dicPath: string): Promise<KuromojiTokenizer> {
  const [tokenizerModule, dictionariesModule] = await Promise.all([
    import('@sglkc/kuromoji/src/Tokenizer.js'),
    import('@sglkc/kuromoji/src/dict/DynamicDictionaries.js'),
  ]);
  const Tokenizer = moduleDefault<new (dictionaries: unknown) => KuromojiTokenizer>(tokenizerModule);
  const DynamicDictionaries = moduleDefault<
    new () => {
      loadTrie(base: Int32Array, check: Int32Array): unknown;
      loadTokenInfoDictionaries(tokenInfo: Uint8Array, pos: Uint8Array, tokenMap: Uint8Array): unknown;
      loadConnectionCosts(costs: Int16Array): unknown;
      loadUnknownDictionaries(
        unknown: Uint8Array,
        pos: Uint8Array,
        map: Uint8Array,
        char: Uint8Array,
        compat: Uint32Array,
        invoke: Uint8Array,
      ): unknown;
    }
  >(dictionariesModule);

  const [base, check, tid, tidPos, tidMap, cc, unk, unkPos, unkMap, unkChar, unkCompat, unkInvoke] =
    await Promise.all(DICTIONARY_FILES.map((name) => fetchDictionaryFile(dicPath, name)));

  const dictionaries = new DynamicDictionaries();
  dictionaries.loadTrie(new Int32Array(base!), new Int32Array(check!));
  dictionaries.loadTokenInfoDictionaries(new Uint8Array(tid!), new Uint8Array(tidPos!), new Uint8Array(tidMap!));
  dictionaries.loadConnectionCosts(new Int16Array(cc!));
  dictionaries.loadUnknownDictionaries(
    new Uint8Array(unk!),
    new Uint8Array(unkPos!),
    new Uint8Array(unkMap!),
    new Uint8Array(unkChar!),
    new Uint32Array(unkCompat!),
    new Uint8Array(unkInvoke!),
  );
  return new Tokenizer(dictionaries);
}

async function createNodeTokenizer(dicPath: string): Promise<KuromojiTokenizer> {
  // Node has no document and tests load the dictionary from disk with Kuromoji's
  // own NodeDictionaryLoader; the browser never takes this branch.
  const kuromoji = moduleDefault<{
    builder(options: { dicPath: string }): {
      build(callback: (error: unknown, tokenizer: KuromojiTokenizer) => void): void;
    };
  }>(await import('@sglkc/kuromoji'));
  return new Promise<KuromojiTokenizer>((resolve, reject) => {
    kuromoji.builder({ dicPath }).build((error, tokenizer) => {
      if (error) reject(error);
      else resolve(tokenizer);
    });
  });
}

async function createJapaneseConverter(dictionaryPath: string): Promise<JapaneseConverter> {
  const kuroshiroModule = await import('@sglkc/kuroshiro');
  const Kuroshiro = moduleDefault<
    new () => JapaneseConverter & { init(analyzer: KuromojiAnalyzer): Promise<void> }
  >(kuroshiroModule);
  const tokenizer = await (typeof document !== 'undefined'
    ? createBrowserTokenizer(dictionaryPath)
    : createNodeTokenizer(dictionaryPath));

  const analyzer: KuromojiAnalyzer = {
    tokenizer: null,
    async init() {
      this.tokenizer = tokenizer;
    },
    async parse(text = '') {
      if (!this.tokenizer || !text.trim()) return [];
      const tokens = this.tokenizer.tokenize(text);
      // Kuroshiro reads word metadata from `verbose` (upstream's KuromojiAnalyzer).
      for (const token of tokens) {
        token.verbose = {
          word_id: token.word_id,
          word_type: token.word_type,
          word_position: token.word_position,
        };
        delete token.word_id;
        delete token.word_type;
        delete token.word_position;
      }
      return tokens;
    },
  };

  const converter = new Kuroshiro();
  await converter.init(analyzer);
  return converter;
}

function getJapaneseConverter(dictionaryPath: string): Promise<JapaneseConverter> {
  let converter = converters.get(dictionaryPath);
  if (!converter) {
    converter = createJapaneseConverter(dictionaryPath).catch((error) => {
      // A failed load (offline, missing files) can be retried on the next toggle.
      converters.delete(dictionaryPath);
      throw error;
    });
    converters.set(dictionaryPath, converter);
  }
  return converter;
}

async function romanizeText(
  text: string,
  target: RomanizedLanguage,
  japanese: JapaneseConverter | null,
): Promise<string> {
  const key = `${target}\0${text}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  let result: string;
  if (target === 'Japanese') {
    result = await japanese!.convert(text, { to: 'romaji', mode: 'spaced' });
  } else if (target === 'Korean') {
    result = Aromanize(text, 'RevisedRomanizationTransliteration');
  } else {
    // Matches upstream's pinyin with segment:false, group:true: each Chinese
    // character in tone-marked pinyin, non-Chinese runs kept, joined by "-".
    const parts = pinyin(text, {
      toneType: 'symbol',
      type: 'array',
      nonZh: 'consecutive',
      toneSandhi: false,
    });
    result = parts.join('-');
  }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
  cache.set(key, result);
  return result;
}

function pickRomanizedLanguage(targets: readonly RomanizedLanguage[]): RomanizedLanguage | undefined {
  if (targets.includes('Japanese')) return 'Japanese';
  if (targets.includes('Korean')) return 'Korean';
  if (targets.includes('Chinese')) return 'Chinese';
  return undefined;
}

function cloneLyrics(lyrics: TransformedLyrics): TransformedLyrics {
  if (lyrics.Type === 'Static') {
    return { ...lyrics, Lines: lyrics.Lines.map((line) => ({ ...line })) };
  }
  if (lyrics.Type === 'Line') {
    return { ...lyrics, Content: lyrics.Content.map((entry) => ({ ...entry })) };
  }
  return {
    ...lyrics,
    Content: lyrics.Content.map((entry) => {
      if (entry.Type === 'Interlude') return { ...entry };
      return {
        ...entry,
        Lead: {
          ...entry.Lead,
          Syllables: entry.Lead.Syllables.map((syllable) => ({ ...syllable })),
        },
        ...(entry.Background && {
          Background: entry.Background.map((background) => ({
            ...background,
            Syllables: background.Syllables.map((syllable) => ({ ...syllable })),
          })),
        }),
      };
    }),
  };
}

/**
 * Populates RomanizedText on every line/syllable Beautiful Lyrics can romanize
 * and records the language on the root, without mutating the input.
 */
export async function romanizeLyrics(
  lyrics: TransformedLyrics,
  options: RomanizeOptions = {},
): Promise<TransformedLyrics> {
  if (lyrics.Type === 'Syllable') return romanizeSyllableLyrics(lyrics, options);

  const units = textUnits(lyrics);
  const targets: { unit: TextMetadata; index: number; target: RomanizedLanguage }[] = [];
  units.forEach((unit, index) => {
    const target = romanizationTarget(unit.Text, lyrics.Language);
    if (target) targets.push({ unit, index, target });
  });

  if (!targets.length) return lyrics;

  const needsJapanese = targets.some((entry) => entry.target === 'Japanese');
  const japanese = needsJapanese ? await getJapaneseConverter(dictionaryUrl(options.dictionaryPath)) : null;

  const texts = await Promise.all(
    targets.map((entry) => romanizeText(entry.unit.Text, entry.target, japanese)),
  );

  const output = cloneLyrics(lyrics);
  const outputUnits = textUnits(output);
  targets.forEach((entry, resultIndex) => {
    const unit = outputUnits[entry.index];
    if (unit) assignReading(unit, texts[resultIndex]);
  });
  const romanizedLanguage = pickRomanizedLanguage(targets.map((entry) => entry.target));
  if (romanizedLanguage) output.RomanizedLanguage = romanizedLanguage;
  return output;
}

function assignReading(unit: TextMetadata, value: string | undefined) {
  const romanized = value?.trim();
  if (romanized && romanized !== unit.Text.trim()) unit.RomanizedText = romanized;
}

interface PinyinEntry {
  origin: string;
  result: string;
}

/**
 * Character offsets of each syllable inside its vocal's joined text. The vocal
 * text is the syllables concatenated with no separator (unlike syllablesText,
 * which spaces words apart): intra-word timing splits must not introduce
 * spaces, or the context the split preserves is broken again. Lengths are
 * UTF-16 units, matching both the provider slices in convert.ts and
 * Aromanize's indexing.
 */
function syllableOffsets(syllables: readonly SyllableMetadata[]): { start: number; length: number }[] {
  const out: { start: number; length: number }[] = [];
  let offset = 0;
  syllables.forEach((syllable) => {
    out.push({ start: offset, length: syllable.Text.length });
    offset += syllable.Text.length;
  });
  return out;
}

/** A vocal's timed syllables joined back into the sung text, with no separator. */
function vocalText(syllables: readonly SyllableMetadata[]): string {
  return syllables.map((syllable) => syllable.Text).join('');
}

/**
 * Splits a vocal's context-aware pinyin across its timed syllables. The whole
 * vocal is converted at once so polyphonic characters resolve in context
 * (行 reads háng in 银行, not xíng in isolation); each Hanzi keeps its own
 * reading and a split non-Chinese run keeps none rather than a wrong slice.
 */
function distributeChinese(groupText: string, syllables: readonly SyllableMetadata[]): (string | undefined)[] {
  const entries = (
    pinyin(groupText, {
      toneType: 'symbol',
      type: 'all',
      nonZh: 'consecutive',
      toneSandhi: false,
    }) as unknown as PinyinEntry[]
  ).filter((entry) => entry.origin.trim() !== '');
  const out: (string | undefined)[] = [];
  let index = 0;
  let used = 0;
  for (const syllable of syllables) {
    let need = syllable.Text.length;
    const taken: PinyinEntry[] = [];
    while (need > 0 && index < entries.length) {
      const entry = entries[index];
      if (!entry) break;
      const available = entry.origin.length - used;
      const take = Math.min(available, need);
      if (used === 0 && available <= need) taken.push(entry);
      used += take;
      need -= take;
      if (used >= entry.origin.length) {
        index += 1;
        used = 0;
      }
    }
    out.push(taken.filter((entry) => entry.result.trim() !== '').map((entry) => entry.result).join('-') || undefined);
  }
  return out;
}

/**
 * Splits a vocal's transliteration across its timed syllables. Converting the
 * vocal at once preserves the batchim liaison with the next syllable (먹어
 * reads meog-eo, not meogeo); slicing the per-character pieces keeps every
 * hyphen on the syllable it belongs to.
 */
function distributeKorean(groupText: string, syllables: readonly SyllableMetadata[]): (string | undefined)[] {
  const pieces = aromanizePieces(groupText, 'RevisedRomanizationTransliteration');
  if (pieces.length !== groupText.length) {
    return syllables.map((syllable) => Aromanize(syllable.Text, 'RevisedRomanizationTransliteration') || undefined);
  }
  return syllableOffsets(syllables).map(
    ({ start, length }) => pieces.slice(start, start + length).join('') || undefined,
  );
}

/**
 * Syllable-timed lyrics are romanized per vocal in context. Converting each
 * timing syllable in isolation loses the word around it: kana-less kanji
 * fragments misdetect as Chinese (世 reads shì instead of Japanese), ん loses
 * its assimilation (kon instead of konn), and spaced fragments gain word
 * breaks (ni chi instead of nichi). Locking the language to the vocal and,
 * for Chinese and Korean, splitting a vocal-wide conversion keeps every
 * syllable's reading whole.
 */
async function romanizeSyllableLyrics(
  lyrics: TransformedLyrics & { Type: 'Syllable' },
  options: RomanizeOptions,
): Promise<TransformedLyrics> {
  const vocals: { syllables: SyllableMetadata[]; text: string; target: RomanizedLanguage }[] = [];
  for (const group of lyrics.Content) {
    if (group.Type !== 'Vocal') continue;
    const collect = (syllables: SyllableMetadata[]) => {
      const text = vocalText(syllables);
      if (!text.trim()) return;
      const target = romanizationTarget(text, lyrics.Language);
      if (target) vocals.push({ syllables, text, target });
    };
    collect(group.Lead.Syllables);
    for (const background of group.Background ?? []) collect(background.Syllables);
  }

  if (!vocals.length) return lyrics;

  const japanese = vocals.some((vocal) => vocal.target === 'Japanese')
    ? await getJapaneseConverter(dictionaryUrl(options.dictionaryPath))
    : null;

  const readings = new Map<SyllableMetadata, string>();
  await Promise.all(
    vocals.map(async (vocal) => {
      if (vocal.target === 'Chinese') {
        distributeChinese(vocal.text, vocal.syllables).forEach((reading, i) => {
          const unit = vocal.syllables[i];
          if (reading && unit) readings.set(unit, reading);
        });
      } else if (vocal.target === 'Korean') {
        distributeKorean(vocal.text, vocal.syllables).forEach((reading, i) => {
          const unit = vocal.syllables[i];
          if (reading && unit) readings.set(unit, reading);
        });
      } else {
        if (!japanese) return;
        const converted =
          vocal.syllables.length === 1
            ? [await japanese.convert(vocal.text, { to: 'romaji', mode: 'spaced' })]
            : await Promise.all(
              vocal.syllables.map((syllable) =>
                syllable.Text.trim() ? japanese.convert(syllable.Text, { to: 'romaji', mode: 'normal' }) : '',
              ),
            );
        converted.forEach((reading, i) => {
          const unit = vocal.syllables[i];
          if (reading && unit) readings.set(unit, reading);
        });
      }
    }),
  );

  const output = cloneLyrics(lyrics);
  if (output.Type !== 'Syllable') return output;
  const vocalsOrdered: SyllableMetadata[] = [];
  for (const group of lyrics.Content) {
    if (group.Type !== 'Vocal') continue;
    vocalsOrdered.push(...group.Lead.Syllables);
    for (const background of group.Background ?? []) vocalsOrdered.push(...background.Syllables);
  }
  const outputOrdered: SyllableMetadata[] = [];
  for (const group of output.Content) {
    if (group.Type !== 'Vocal') continue;
    outputOrdered.push(...group.Lead.Syllables);
    for (const background of group.Background ?? []) outputOrdered.push(...background.Syllables);
  }
  outputOrdered.forEach((syllable, i) => {
    const original = vocalsOrdered[i];
    const reading = original ? readings.get(original) : undefined;
    if (reading) assignReading(syllable, reading);
  });
  const romanizedLanguage = pickRomanizedLanguage(vocals.map((vocal) => vocal.target));
  if (romanizedLanguage) output.RomanizedLanguage = romanizedLanguage;
  return output;
}

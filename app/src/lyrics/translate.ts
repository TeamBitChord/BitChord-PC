import { useQuery } from '@tanstack/react-query';

export const TRANSLATION_LANGUAGES = [
  { value: 'auto', label: 'Auto (System)' },
  { value: 'id', label: 'Indonesian' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'zh', label: 'Chinese' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'ar', label: 'Arabic' },
] as const;

const ENDPOINTS = [
  { url: 'https://translate.googleapis.com/translate_a/single', client: 'gtx' },
  { url: 'https://clients5.google.com/translate_a/single', client: 'dict-chrome-ex' },
] as const;

const BATCH_SEPARATOR = '\n\n;\n\n';
const MAX_BATCH_CHARS = 1400;

const SCRIPT_TABLE: readonly [RegExp, string][] = [
  [/[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\uFF66-\uFF9F]/, 'ja'],
  [/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/, 'ko'],
  [/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/, 'zh'],
  [/[\u0400-\u04FF\u0500-\u052F]/, 'ru'],
  [/[\u0900-\u097F]/, 'hi'],
  [/[\u0600-\u06FF\u0750-\u077F]/, 'ar'],
  [/[\u0E00-\u0E7F]/, 'th'],
  [/[\u0370-\u03FF]/, 'el'],
  [/[\u0590-\u05FF]/, 'he'],
  [/[\u0980-\u09FF]/, 'bn'],
  [/[\u0B80-\u0BFF]/, 'ta'],
  [/[\u0C00-\u0C7F]/, 'te'],
  [/[\u0D00-\u0D7F]/, 'ml'],
  [/[\u0C80-\u0CFF]/, 'kn'],
  [/[\u0A80-\u0AFF]/, 'gu'],
  [/[\u0A00-\u0A7F]/, 'pa'],
  [/[\u0D80-\u0DFF]/, 'si'],
  [/[\u1000-\u109F]/, 'my'],
  [/[\u10A0-\u10FF]/, 'ka'],
  [/[\u1780-\u17FF]/, 'km'],
  [/[\u0E80-\u0EFF]/, 'lo'],
];

/** True when [text] contains alphabetic characters outside standard Latin script blocks. */
export function hasNonLatin(text: string): boolean {
  for (const ch of text) {
    if (!/\p{L}/u.test(ch)) continue;
    const code = ch.codePointAt(0) ?? 0;
    const isLatin =
      code <= 0x024f ||
      (code >= 0x1e00 && code <= 0x1eff) ||
      (code >= 0x2c60 && code <= 0x2c7f) ||
      (code >= 0xa720 && code <= 0xa7ff) ||
      (code >= 0xff21 && code <= 0xff5a);
    if (!isLatin) return true;
  }
  return false;
}

/** Detects the dominant non-Latin script language across [lines] (e.g. `ja`, `ko`, `zh`, or `'auto'`). */
export function detectScriptLanguage(lines: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const line of lines) {
    for (const [regex, lang] of SCRIPT_TABLE) {
      if (regex.test(line)) {
        counts.set(lang, (counts.get(lang) ?? 0) + 1);
        break;
      }
    }
  }
  let best = 'auto';
  let bestCount = 0;
  for (const [lang, count] of counts) {
    if (count > bestCount) {
      best = lang;
      bestCount = count;
    }
  }
  return best;
}

export function resolveTargetLanguage(pref: string): string {
  const clean = pref.trim().toLowerCase();
  if (clean && clean !== 'auto') return clean;
  if (typeof navigator !== 'undefined' && navigator.language) {
    const base = navigator.language.split(/[-_]/)[0]?.toLowerCase();
    if (base) return base;
  }
  return 'en';
}

async function callGoogle(params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  let lastError: unknown;
  for (const endpoint of ENDPOINTS) {
    const qs = new URLSearchParams({ client: endpoint.client, ...params });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const resp = await fetch(`${endpoint.url}?${qs.toString()}`, { signal: controller.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastError ?? new Error('Google Translate request failed');
}

function deduplicateLines(lines: readonly string[], predicate: (trimmed: string) => boolean): {
  unique: string[];
  map: (string | null)[];
} {
  const unique: string[] = [];
  const indexByText = new Map<string, number>();
  const lineToUnique: number[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '♪' || !predicate(trimmed)) {
      lineToUnique.push(-1);
      continue;
    }
    let idx = indexByText.get(trimmed);
    if (idx === undefined) {
      idx = unique.length;
      unique.push(trimmed);
      indexByText.set(trimmed, idx);
    }
    lineToUnique.push(idx);
  }

  return {
    unique,
    map: lineToUnique.map((idx) => (idx >= 0 ? unique[idx]! : null)),
  };
}

function chunkTexts(items: readonly string[], sepLen: number): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let chars = 0;

  for (const item of items) {
    const add = item.length + (current.length > 0 ? sepLen : 0);
    if (current.length > 0 && chars + add > MAX_BATCH_CHARS) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += item.length + (current.length > 1 ? sepLen : 0);
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function extractRomanText(data: unknown): string {
  const rows = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
  let out = '';
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const piece = typeof row[3] === 'string' ? row[3] : typeof row[2] === 'string' ? row[2] : '';
    out += piece;
  }
  return out;
}

function extractTranslatedText(data: unknown): string {
  const rows = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
  let out = '';
  for (const row of rows) {
    if (Array.isArray(row) && typeof row[0] === 'string') out += row[0];
  }
  return out;
}

function cleanResult(candidate: string | undefined, original: string): string | null {
  const trimmed = candidate?.trim();
  if (!trimmed || trimmed.toLowerCase() === original.trim().toLowerCase()) return null;
  return trimmed;
}

/** Fetches romanization (Romanji / Pinyin / Romaja, etc.) for non-Latin lines. */
export async function fetchRomanization(
  lines: readonly string[],
  signal?: AbortSignal,
): Promise<(string | null)[]> {
  const { unique, map } = deduplicateLines(lines, hasNonLatin);
  if (unique.length === 0) return lines.map(() => null);

  const lang = detectScriptLanguage(unique);
  const tl = lang === 'auto' ? 'en' : `${lang}-Latn`;
  let sep = '0000';
  while (unique.some((l) => l.includes(sep))) sep += '0';

  const resolvedUnique: (string | null)[] = new Array(unique.length).fill(null);
  let offset = 0;

  for (const batch of chunkTexts(unique, sep.length + 2)) {
    const joined = batch.join(` ${sep} `);
    let parts: string[] | null = null;
    try {
      const data = await callRomanizeGoogle(lang, tl, joined, signal);
      const full = extractRomanText(data);
      const split = full.split(sep);
      if (split.length === batch.length) {
        parts = split;
      }
    } catch {
      parts = null;
    }

    if (parts) {
      for (let i = 0; i < batch.length; i++) {
        resolvedUnique[offset + i] = cleanResult(parts[i], batch[i]!);
      }
    } else {
      for (let i = 0; i < batch.length; i++) {
        if (signal?.aborted) break;
        try {
          const single = await callRomanizeGoogle(lang, tl, batch[i]!, signal);
          resolvedUnique[offset + i] = cleanResult(extractRomanText(single), batch[i]!);
        } catch {
          resolvedUnique[offset + i] = null;
        }
      }
    }

    offset += batch.length;
  }

  const indexLookup = new Map(unique.map((text, idx) => [text, resolvedUnique[idx] ?? null]));
  return map.map((text) => (text ? (indexLookup.get(text) ?? null) : null));
}

async function callRomanizeGoogle(
  sl: string,
  tl: string,
  q: string,
  signal?: AbortSignal,
): Promise<unknown> {
  let lastError: unknown;
  for (const endpoint of ENDPOINTS) {
    const query = `client=${encodeURIComponent(endpoint.client)}&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&dt=rm&q=${encodeURIComponent(q)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const resp = await fetch(`${endpoint.url}?${query}`, { signal: controller.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastError ?? new Error('Romanization failed');
}

/** Fetches batch translation for lyric lines into [targetLang]. */
export async function fetchTranslation(
  lines: readonly string[],
  targetLang: string,
  signal?: AbortSignal,
): Promise<(string | null)[]> {
  const target = resolveTargetLanguage(targetLang);
  const { unique, map } = deduplicateLines(lines, () => true);
  if (unique.length === 0) return lines.map(() => null);

  const resolvedUnique: (string | null)[] = new Array(unique.length).fill(null);
  let offset = 0;

  for (const batch of chunkTexts(unique, BATCH_SEPARATOR.length)) {
    let parts: string[] | null = null;
    try {
      const data = await callGoogle(
        { sl: 'auto', tl: target, dt: 't', q: batch.join(BATCH_SEPARATOR) },
        signal,
      );
      const text = extractTranslatedText(data);
      const bySep = text.split(BATCH_SEPARATOR);
      if (bySep.length === batch.length) {
        parts = bySep;
      } else {
        const bySemi = text.split(';').filter((s) => s.trim().length > 0);
        const byLine = text.split(/\r?\n/).filter((s) => s.trim().length > 0);
        if (bySemi.length === batch.length) parts = bySemi;
        else if (byLine.length === batch.length) parts = byLine;
      }
    } catch {
      parts = null;
    }

    if (parts) {
      for (let i = 0; i < batch.length; i++) {
        resolvedUnique[offset + i] = cleanResult(parts[i], batch[i]!);
      }
    } else {
      for (let i = 0; i < batch.length; i++) {
        if (signal?.aborted) break;
        try {
          const single = await callGoogle({ sl: 'auto', tl: target, dt: 't', q: batch[i]! }, signal);
          resolvedUnique[offset + i] = cleanResult(extractTranslatedText(single), batch[i]!);
        } catch {
          resolvedUnique[offset + i] = null;
        }
      }
    }

    offset += batch.length;
  }

  const indexLookup = new Map(unique.map((text, idx) => [text, resolvedUnique[idx] ?? null]));
  return map.map((text) => (text ? (indexLookup.get(text) ?? null) : null));
}

export function useLyricsExtras({
  videoId,
  lines,
  romanize,
  translate,
  targetLang,
}: {
  videoId: string | null;
  lines: readonly string[];
  romanize: boolean;
  translate: boolean;
  targetLang: string;
}): {
  roman: (string | null)[];
  trans: (string | null)[];
  loading: boolean;
} {
  const target = resolveTargetLanguage(targetLang);
  const keyHash = `${lines.length}:${lines[0] ?? ''}:${lines[lines.length - 1] ?? ''}`;

  const romanQuery = useQuery({
    queryKey: ['lyrics-roman', videoId, keyHash],
    enabled: romanize && Boolean(videoId) && lines.length > 0,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
    queryFn: ({ signal }) => fetchRomanization(lines, signal),
  });

  const transQuery = useQuery({
    queryKey: ['lyrics-trans', videoId, target, keyHash],
    enabled: translate && Boolean(videoId) && lines.length > 0,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
    queryFn: ({ signal }) => fetchTranslation(lines, target, signal),
  });

  return {
    roman: romanize ? (romanQuery.data ?? []) : [],
    trans: translate ? (transQuery.data ?? []) : [],
    loading: (romanize && romanQuery.isFetching) || (translate && transQuery.isFetching),
  };
}

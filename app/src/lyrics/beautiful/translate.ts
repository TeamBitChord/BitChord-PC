// Google's unofficial translate endpoint, the same one am-lyrics' Translate
// button uses and LyricsTranslation.kt calls on the phone. Beautiful Lyrics
// itself has no translation feature; BitChord supplies source translations
// where they exist and fills the rest through this when Translate is turned on.
import type { LyricLine } from '@/lyrics/model';

const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
/** Google's URL limit is about 2,000 characters; stay conservative. */
const BATCH_CHARS = 1_500;
const TIMEOUT_MS = 6_000;
const MAX_ATTEMPTS = 3;

interface PendingLine {
  index: number;
  text: string;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function batchesOf(pending: readonly PendingLine[]): PendingLine[][] {
  const batches: PendingLine[][] = [];
  let batch: PendingLine[] = [];
  let length = 0;
  for (const item of pending) {
    if (batch.length && length + item.text.length > BATCH_CHARS) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(item);
    length += item.text.length;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

async function requestBatch(
  batch: readonly PendingLine[],
  target: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const url = new URL(TRANSLATE_URL);
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'auto');
  url.searchParams.set('tl', target);
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', batch.map((item) => item.text).join('\n'));
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  const response = await fetch(url.toString(), { signal: combined });
  if (!response.ok) throw new Error(`Translation request failed (${response.status})`);

  const data: unknown = await response.json();
  const segments = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
  const transcript = segments
    .map((segment) => (Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : ''))
    .join('');
  const rows = transcript.split('\n');
  return batch.map((_, index) => rows[index]?.trim() ?? '');
}

async function fetchBatch(
  batch: readonly PendingLine[],
  target: string,
  signal?: AbortSignal,
): Promise<string[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await requestBatch(batch, target, signal);
    } catch (error) {
      if (signal?.aborted || attempt >= MAX_ATTEMPTS) throw error;
      // Back off briefly, as am-lyrics' GoogleService does.
      await wait(500 * attempt);
    }
  }
}

/**
 * Translates every line that doesn't already carry a source translation.
 * Returns a map from line index to translated text; lines whose answer is
 * empty or identical to the original are left out. A failed batch leaves its
 * lines untranslated rather than failing the whole song.
 */
export async function translateMissingLines(
  lines: readonly LyricLine[],
  options: { target?: string; signal?: AbortSignal } = {},
): Promise<Record<number, string>> {
  const target = options.target ?? 'en';
  const pending: PendingLine[] = [];
  lines.forEach((line, index) => {
    if (line.translation?.trim() || !line.text.trim()) return;
    pending.push({ index, text: line.text });
  });

  const result: Record<number, string> = {};
  for (const batch of batchesOf(pending)) {
    let translations: string[];
    try {
      translations = await fetchBatch(batch, target, options.signal);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      continue;
    }
    batch.forEach((item, index) => {
      const translated = translations[index];
      if (translated && translated !== item.text.trim()) result[item.index] = translated;
    });
  }
  return result;
}

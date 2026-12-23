import { franc } from 'franc';
import { endMs, isGap, type LyricLine } from '@/lyrics/model';
import {
  detectRomanizedLanguage,
  isRightToLeftLanguage,
  textUnits,
  type RomanizedLanguage,
} from './languages';
import type { Interlude, LineVocal, Lyrics, SyllableMetadata, SyllableVocal, SyllableVocalSet } from './types';

/**
 * BitChord's lyric lines in Beautiful Lyrics' own structure, so its vendored
 * renderer can draw them: static text, line-timed vocals, or syllable-timed
 * vocals with background vocals, plus interludes for instrumental stretches.
 *
 * Times are seconds, as Beautiful Lyrics' player service has them.
 */

export type TransformedLyrics = Lyrics & {
  NaturalAlignment: 'Right' | 'Left';
  /** Franc's language code for the lyrics (upstream stores franc's answer). */
  Language: string;
  /** Which language the renderer can swap for romanized text, when it has one. */
  RomanizedLanguage?: RomanizedLanguage;
};

/** Extra rows our host draws under a vocal: its translated text. */
export interface LineExtras {
  Translation?: string;
}

function extrasFor(line: LyricLine, translations = true): LineExtras {
  const translation = translations ? line.translation?.trim() : undefined;
  // A row identical to the line itself adds nothing (am-lyrics hides these too).
  const original = line.text.trim();
  return {
    ...(translation && translation !== original && { Translation: translation }),
  };
}

/** Shorter instrumental breaks aren't worth their own interlude, as upstream. */
const MIN_INTERLUDE_MS = 2_000;

const seconds = (ms: number) => Math.max(0, ms) / 1000;

function lineEnd(line: LyricLine, nextStartMs: number | null): number {
  const own = endMs(line);
  if (own > line.timeMs) return own;
  return nextStartMs !== null && nextStartMs > line.timeMs ? nextStartMs : line.timeMs + 4_000;
}

/** One word as Beautiful Lyrics syllables: its own split where it has one, one piece otherwise. */
function wordSyllables(line: LyricLine): SyllableMetadata[] {
  const out: SyllableMetadata[] = [];
  for (const word of line.words) {
    if (word.syllables.length) {
      word.syllables.forEach((part, index) => {
        out.push({
          Text: word.text.slice(part.startChar, part.endChar),
          StartTime: seconds(part.startMs),
          EndTime: seconds(part.endMs),
          // The last piece closes the word's group.
          IsPartOfWord: index < word.syllables.length - 1,
        });
      });
    } else {
      out.push({ Text: word.text, StartTime: seconds(word.startMs), EndTime: seconds(word.endMs), IsPartOfWord: false });
    }
  }
  return out;
}

/** A whole line as one syllable, for a line-timed line inside a word-timed song. */
function lineSyllable(line: LyricLine, endMsValue: number): SyllableMetadata[] {
  return [{ Text: line.text, StartTime: seconds(line.timeMs), EndTime: seconds(endMsValue), IsPartOfWord: false }];
}

function backgroundVocals(line: LyricLine, endMsValue: number): SyllableVocal[] | undefined {
  const background = line.background;
  if (!background) return undefined;
  const start = background.timeMs;
  const end = background.words.at(-1)?.endMs ?? background.sungUntilMs ?? endMsValue;
  return [
    {
      StartTime: seconds(start),
      EndTime: seconds(Math.max(start, end)),
      Syllables: background.words.length ? wordSyllables(background) : lineSyllable(background, end),
    },
  ];
}

/** The majority side of the duet lines, which decides the column's natural alignment. */
function naturalAlignment(lines: LyricLine[]): 'Right' | 'Left' {
  let left = 0;
  let right = 0;
  for (const line of lines) {
    if (isGap(line) || !line.text.trim()) continue;
    if (line.alignment === 'end') right++;
    else left++;
  }
  return right > left ? 'Right' : 'Left';
}

/** The text upstream feeds franc: the sung lines, with word spacing restored for syllables. */
function languageSample(lyrics: Lyrics): string {
  if (lyrics.Type === 'Static') return lyrics.Lines.map((line) => line.Text).join('\n');
  if (lyrics.Type === 'Line') {
    return lyrics.Content.flatMap((entry) => (entry.Type === 'Vocal' ? [entry.Text] : [])).join('\n');
  }
  return lyrics.Content
    .flatMap((entry) => {
      if (entry.Type !== 'Vocal') return [];
      let text = entry.Lead.Syllables[0]?.Text ?? '';
      for (const syllable of entry.Lead.Syllables.slice(1)) {
        text += `${syllable.IsPartOfWord ? '' : ' '}${syllable.Text}`;
      }
      return [text];
    })
    .join('\n');
}

/** Adds the language metadata upstream computes while transforming provider lyrics. */
function finalize(lyrics: Lyrics, naturalAlignment: 'Right' | 'Left'): TransformedLyrics {
  const language = franc(languageSample(lyrics));
  const romanizedLanguage = detectRomanizedLanguage(language, textUnits(lyrics));
  return {
    ...lyrics,
    Language: language,
    NaturalAlignment: isRightToLeftLanguage(language) ? 'Right' : naturalAlignment,
    ...(romanizedLanguage && { RomanizedLanguage: romanizedLanguage }),
  } as TransformedLyrics;
}

export function toBeautifulLyrics(
  lines: LyricLine[],
  options: { translations?: boolean } = {},
): TransformedLyrics {
  const translations = options.translations ?? true;
  const sung = lines.filter((line) => !isGap(line) || line.timeMs > 0);
  const timed = sung.some((line) => line.timeMs > 0 || line.words.length);
  const wordSynced = sung.some((line) => line.words.length);
  const alignment = naturalAlignment(lines);

  if (!timed) {
    return finalize(
      {
        Type: 'Static',
        Lines: lines.flatMap((line) =>
          line.text.trim() ? [{ Text: line.text, ...extrasFor(line, translations) }] : [],
        ),
      },
      alignment,
    );
  }

  if (!wordSynced) {
    const content: (LineVocal | Interlude)[] = [];
    lines.forEach((line, index) => {
      const next = lines[index + 1]?.timeMs ?? null;
      if (isGap(line)) {
        const until = next ?? line.timeMs + MIN_INTERLUDE_MS;
        if (until - line.timeMs >= MIN_INTERLUDE_MS) {
          content.push({ Type: 'Interlude', StartTime: seconds(line.timeMs), EndTime: seconds(until) });
        }
        return;
      }
      if (!line.text.trim()) return;
      content.push({
        Type: 'Vocal',
        Text: line.text,
        StartTime: seconds(line.timeMs),
        EndTime: seconds(lineEnd(line, next)),
        OppositeAligned: line.alignment === 'end',
        ...extrasFor(line, translations),
      });
    });
    return finalize(
      {
        Type: 'Line',
        StartTime: seconds(lines[0]?.timeMs ?? 0),
        EndTime: seconds(Math.max(...lines.map((line, index) => lineEnd(line, lines[index + 1]?.timeMs ?? null)), 0)),
        Content: content,
      },
      alignment,
    );
  }

  const content: (SyllableVocalSet | Interlude)[] = [];
  lines.forEach((line, index) => {
    const next = lines[index + 1]?.timeMs ?? null;
    if (isGap(line)) {
      const until = next ?? line.timeMs + MIN_INTERLUDE_MS;
      if (until - line.timeMs >= MIN_INTERLUDE_MS) {
        content.push({ Type: 'Interlude', StartTime: seconds(line.timeMs), EndTime: seconds(until) });
      }
      return;
    }
    if (!line.text.trim()) return;
    const end = lineEnd(line, next);
    const lead: SyllableVocal = {
      StartTime: seconds(line.timeMs),
      EndTime: seconds(end),
      Syllables: line.words.length ? wordSyllables(line) : lineSyllable(line, end),
    };
    const background = backgroundVocals(line, end);
    content.push({
      Type: 'Vocal',
      OppositeAligned: line.alignment === 'end',
      Lead: lead,
      ...(background ? { Background: background } : {}),
      ...extrasFor(line, translations),
    });
  });
  const end = Math.max(...lines.map((line, index) => lineEnd(line, lines[index + 1]?.timeMs ?? null)), 0);
  return finalize(
    {
      Type: 'Syllable',
      StartTime: seconds(lines[0]?.timeMs ?? 0),
      EndTime: seconds(end),
      Content: content,
    },
    alignment,
  );
}

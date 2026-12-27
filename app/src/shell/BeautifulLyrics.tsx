import { Languages, Speech } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LyricClock } from '@/lyrics/clock';
import { LYRIC_FONT } from '@/lyrics/font';
import type { LyricLine } from '@/lyrics/model';
import { adjustedLyricsPositionMs, useLyricsSettings } from '@/lyrics/settings';
import { toBeautifulLyrics, type TransformedLyrics } from '@/lyrics/beautiful/convert';
import type { RendererClock } from '@/lyrics/beautiful/renderer/clock';
import LyricsRenderer from '@/lyrics/beautiful/renderer/renderer';
import { translateMissingLines } from '@/lyrics/beautiful/translate';
import { getAudio, getAudioOutputDelaySec, getPlayhead, usePlayer } from '@/state/player';

/**
 * Beautiful Lyrics: the Apple Music-style lyric view, as an option beside the
 * standard am-lyrics one ("Enable Beautiful Lyrics" in Settings › Appearance
 * or the lyric sources dialog). It replaces the whole lyrics block.
 *
 * The renderer is Beautiful Lyrics' own, vendored under lyrics/beautiful/
 * with attribution and permission (see the headers there); this file is the
 * BitChord half: it converts the app's lyric lines into that project's lyric
 * structure and drives its frame loop from BitChord's playhead, the same
 * steered clock the standard view uses (lyrics/clock.ts).
 */

const HOST_CSS = `
.sl-beautiful-host { container-type: size; }
.sl-beautiful-host .Lyrics,
.sl-beautiful-host .Lyrics * { font-family: var(--sl-lyric-font) !important; }
.sl-beautiful-host .Lyrics {
  padding-inline: clamp(14px, 3.2cqw, 40px);
  box-sizing: border-box;
  /* The first line starts a quarter of the way down, and the scroller keeps
     the sung line there (renderer/scroller.ts ReadingPosition), so lyrics
     rise through the top of the column. The bottom room lets the last line
     reach it too. */
  margin-top: 25cqh;
  margin-bottom: 75cqh;
}
.sl-beautiful-host .VocalsGroup {
  contain: layout style;
  /* The same lyric size .Vocals computes, inherited by the translation row. */
  --lyrics-size: clamp(var(--minimum-lyrics-size), calc(1cqw * var(--vocal-lyrics-scale)), var(--maximum-lyrics-size));
}

/* Letters are painted with background-clip: text, which only covers the
   span's own box, and the vocals' paint containment clips whatever passes it:
   at 1.1818 leading, descenders, accents and tall Indic marks lose their
   tails. A little more leading, vertical bleed (padding matched by a negative
   margin, so layout and the scroller's measurements are unchanged) and no
   paint clipping keep the letters whole. */
.sl-beautiful-host .VocalsGroup { line-height: 1.28; }
.sl-beautiful-host .Vocals { contain: layout; }
.sl-beautiful-host .Static,
.sl-beautiful-host .Synced { padding-block: 0.18em; margin-block: -0.18em; }

/* Smooth scrolling: the scroller keeps native scrollTop on whole pixels and
   eases the sub-pixel remainder on the content transform, so the layer here is
   the one composited layer the whole song needs. Stationary lines don't get
   their own layers. */
.sl-beautiful-host .Lyrics {
  will-change: transform;
  backface-visibility: hidden;
}
.sl-beautiful-host .LyricsScrollContainer {
  scroll-behavior: auto;
  overflow-anchor: none;
  overscroll-behavior: contain;
  touch-action: pan-y;
}

/* Hardware-accelerated motion: the spring translate and scale run on the
   compositor. Only the one or two vocal lines that are actually being sung get
   a layer, so a long song never grows a layer per syllable. */
.sl-beautiful-host .Vocals.Active .Syllable,
.sl-beautiful-host .Vocals.Active .SyllableRomanization,
.sl-beautiful-host .Vocals.Active .Static,
.sl-beautiful-host .Vocals.Active .Line {
  will-change: transform;
  backface-visibility: hidden;
}
.sl-beautiful-host .Vocals.Active .Letter {
  backface-visibility: hidden;
}

/* The active line's glow, drawn with drop-shadow instead of text-shadow: a
   changing text-shadow forced a layout on every frame, while a filter stays
   on the compositor with the layer above. Typed properties keep the writes to
   one element instead of re-inheriting through its subtree. */
@property --gradient-progress { syntax: "<percentage>"; inherits: false; initial-value: 0%; }
@property --text-shadow-blur-radius { syntax: "<length>"; inherits: false; initial-value: 4px; }
@property --text-shadow-opacity { syntax: "<percentage>"; inherits: false; initial-value: 0%; }
.sl-beautiful-host .Vocals.Active .Synced {
  text-shadow: none;
  filter: drop-shadow(
    0 0 var(--text-shadow-blur-radius, 4px)
    rgba(var(--gradient-color), var(--gradient-color), var(--gradient-color), var(--text-shadow-opacity))
  );
  will-change: transform, filter;
}
.sl-beautiful-host .LyricsScrollContainer {
  scrollbar-width: none;
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 7%, #000 93%, transparent 100%);
  mask-image: linear-gradient(180deg, transparent 0, #000 7%, #000 93%, transparent 100%);
}
.sl-beautiful-host .LyricsScrollContainer::-webkit-scrollbar { display: none; }
.sl-beautiful-host[data-light] .Synced { --gradient-color: 20; }
.sl-beautiful-host[data-light] .Unsynced { background-color: #222225; }
.sl-beautiful-host[data-light] .InterludeDot { background-color: rgb(34 34 37 / 0.7); box-shadow: none; }

/* The vocal column takes the whole width it is given (upstream leaves 5%),
   and a long syllable wraps instead of running off the edge - CJK lines often
   arrive as one long syllable with no spaces to break at. */
.sl-beautiful-host .Lyrics .Vocals { width: 100cqw; }
.sl-beautiful-host .Syllable { white-space: pre-wrap !important; }

/* The reading and translated rows under a vocal (renderer.ts AppendExtras),
   sized against the lyric like am-lyrics' 0.6em subtext rather than the host
   font. The original lyric stays put; readings sit above the translation. */
.sl-beautiful-host .VocalRomanization,
.sl-beautiful-host .VocalTranslation {
  display: block;
  max-width: 100%;
  font-size: calc(var(--lyrics-size) * .6);
  font-weight: 500;
  line-height: 1.35;
  letter-spacing: 0;
  margin-top: .18em;
  white-space: pre-wrap;
}
.sl-beautiful-host .VocalRomanization { opacity: .78; }
.sl-beautiful-host:not([data-light]) .VocalTranslation { color: rgb(255 255 255 / .55); }
.sl-beautiful-host[data-light] .VocalTranslation { color: rgb(34 34 37 / .6); }
/* With "reveal translations", a translated row waits for its line: hidden
   while the line is still ahead, faded in once it is being sung (or has
   been). The row stays in layout, so nothing shifts as it appears. */
.sl-beautiful-host .VocalTranslation {
  transition: opacity .3s cubic-bezier(.61, 1, .88, 1);
}
.sl-beautiful-host[data-reveal-translations] .VocalsGroup:not(:has(.Vocals.Active, .Vocals.Sung)) .VocalTranslation {
  opacity: 0;
}

/* A syllable with a reading: the character stays put and its reading is
   stacked underneath as smaller subtext. SyllableVocals.ts drives the same
   --gradient-progress and a damped bounce on both, so the reading karaokes in
   step with the character it belongs to. */
.sl-beautiful-host .SyllableUnit {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
}
.sl-beautiful-host .SyllableRomanization {
  --gradient-color: 255;
  font-size: calc(var(--lyrics-size) * .5);
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: 0;
  white-space: pre-wrap;
  pointer-events: none;
  user-select: none;
  background-image: linear-gradient(90deg,
    rgba(var(--gradient-color), var(--gradient-color), var(--gradient-color), .9) var(--gradient-progress, 0%),
    rgba(var(--gradient-color), var(--gradient-color), var(--gradient-color), .45) calc(var(--gradient-progress, 0%) + 15%));
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}
.sl-beautiful-host[data-light] .SyllableRomanization { --gradient-color: 20; }
`;

export function BeautifulLyrics({
  lines,
  paused = false,
  light = false,
}: {
  lines: LyricLine[];
  full: boolean;
  paused?: boolean;
  light?: boolean;
}) {
  const offsetMs = useLyricsSettings((s) => s.offsetMs);
  const offsetRef = useRef(offsetMs);
  offsetRef.current = offsetMs;
  const showTranslations = useLyricsSettings((s) => s.showTranslations);
  const setShowTranslations = useLyricsSettings((s) => s.setShowTranslations);
  const revealTranslations = useLyricsSettings((s) => s.revealTranslations);
  const romanizedLanguages = useLyricsSettings((s) => s.romanizedLanguages);
  const setRomanizedLanguage = useLyricsSettings((s) => s.setRomanizedLanguage);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const host = useRef<HTMLDivElement>(null);

  // The source's translations where it has them, Google's for the remaining
  // lines while the Translate button is on. Keyed by the source lines and row
  // index so a track change never shows the previous song's translations.
  const [extraTranslations, setExtraTranslations] = useState<{
    lines: LyricLine[];
    rows: Record<number, string>;
  } | null>(null);
  useEffect(() => {
    if (!showTranslations) return;
    const controller = new AbortController();
    let active = true;
    void translateMissingLines(lines, { signal: controller.signal })
      .then((rows) => {
        if (active && Object.keys(rows).length) setExtraTranslations({ lines, rows });
      })
      .catch((error: unknown) => {
        if (active && !controller.signal.aborted) {
          console.warn('Beautiful Lyrics: translation failed', error);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [lines, showTranslations]);

  const translatedLines = useMemo(() => {
    if (!showTranslations || extraTranslations?.lines !== lines) return lines;
    const rows = extraTranslations.rows;
    return lines.map((line, index) => {
      const translation = rows[index];
      return translation && !line.translation?.trim() ? { ...line, translation } : line;
    });
  }, [lines, showTranslations, extraTranslations]);

  const baseLyrics = useMemo(
    () => toBeautifulLyrics(translatedLines, { translations: showTranslations }),
    [translatedLines, showTranslations],
  );
  const romanizedLanguage = baseLyrics.RomanizedLanguage;
  const romanizedEnabled = romanizedLanguage ? romanizedLanguages[romanizedLanguage] : false;

  // Upstream swaps every text unit for its romanization; we keep the original
  // text and draw the reading as subtext under each syllable instead. The
  // romanization code (and Kuromoji's dictionary, for Japanese) loads only
  // once a language is switched on.
  const [romanized, setRomanized] = useState<{
    source: TransformedLyrics;
    lyrics: TransformedLyrics;
  } | null>(null);
  useEffect(() => {
    if (!romanizedEnabled || !romanizedLanguage) {
      setRomanized(null);
      return;
    }
    let active = true;
    void import('@/lyrics/beautiful/romanize')
      .then(({ romanizeLyrics }) => romanizeLyrics(baseLyrics))
      .then((result) => {
        if (active) setRomanized({ source: baseLyrics, lyrics: result });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.warn('Beautiful Lyrics: romanization failed', error);
        setRomanized(null);
      });
    return () => {
      active = false;
    };
  }, [baseLyrics, romanizedEnabled, romanizedLanguage]);

  const usingRomanized = romanizedEnabled && romanized?.source === baseLyrics;
  const lyrics = usingRomanized ? romanized.lyrics : baseLyrics;

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    element.innerHTML = '';

    const readSec = () => Math.max(0, (getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0) - getAudioOutputDelaySec());
    const clock = new LyricClock(adjustedLyricsPositionMs(readSec() * 1000, offsetRef.current));
    let positionSec = clock.displayedMs / 1000;
    let lastRaw = readSec();
    let discontinuity = 0;

    const rendererClock: RendererClock = {
      timestamp: () => positionSec,
      seekTo: (seconds) => usePlayer.getState().seek(seconds),
      onStep: (callback) => {
        let frame = 0;
        let previous = performance.now();
        const step = (now: number) => {
          const delta = Math.min(0.25, Math.max(0, (now - previous) / 1000));
          previous = now;
          const raw = readSec();
          let skipped: true | undefined;
          if (raw < lastRaw - 0.15 || raw > lastRaw + 1.2) {
            discontinuity++;
            skipped = true;
          }
          lastRaw = raw;
          const targetMs = adjustedLyricsPositionMs(Math.trunc(raw * 1000), offsetRef.current);
          const pausedNow = pausedRef.current || (getPlayhead()?.paused ?? getAudio()?.paused ?? true);
          if (pausedNow) {
            clock.hold(targetMs, now);
            positionSec = targetMs / 1000;
          } else {
            positionSec = clock.frame(now, targetMs, now, discontinuity) / 1000;
          }
          callback(delta, skipped);
          frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
      },
    };

    const renderer = new LyricsRenderer(element, lyrics, usingRomanized, rendererClock);
    return () => {
      renderer.Destroy();
      element.innerHTML = '';
    };
  }, [lyrics, usingRomanized]);

  const toggleRomanization = () => {
    if (!romanizedLanguage) return;
    setRomanizedLanguage(romanizedLanguage, !romanizedEnabled);
  };

  return (
    <>
      <style>{HOST_CSS}</style>
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={host}
          data-light={light || undefined}
          data-reveal-translations={revealTranslations || undefined}
          className="sl-beautiful-host relative min-h-0 flex-1 overflow-hidden"
          style={{ '--sl-lyric-font': LYRIC_FONT } as React.CSSProperties}
        />
        {/* The same floating glass capsule as the standard view; Pronounce only
            appears when the lyrics are in a language Beautiful Lyrics romanizes. */}
        <div className="liquid-glass pointer-events-none absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-pill p-1 opacity-0 scale-[0.98] transition-[opacity,scale] duration-200 ease-out group-hover/panel:pointer-events-auto group-hover/panel:opacity-100 group-hover/panel:scale-100 focus-within:pointer-events-auto focus-within:opacity-100 focus-within:scale-100">
          {romanizedLanguage && (
            <button
              type="button"
              className={`grid size-9 place-items-center rounded-pill transition-[background-color,color,scale] active:scale-95 ${
                romanizedEnabled ? 'bg-quinary text-primary' : 'text-secondary hover:bg-quinary hover:text-primary'
              }`}
              title="Pronounce"
              aria-label="Pronounce"
              aria-pressed={romanizedEnabled}
              onClick={toggleRomanization}
            >
              <Speech size={17} />
            </button>
          )}
          <button
            type="button"
            className={`grid size-9 place-items-center rounded-pill transition-[background-color,color,scale] active:scale-95 ${
              showTranslations ? 'bg-quinary text-primary' : 'text-secondary hover:bg-quinary hover:text-primary'
            }`}
            title="Translate"
            aria-label="Translate"
            aria-pressed={showTranslations}
            onClick={() => setShowTranslations(!showTranslations)}
          >
            <Languages size={17} />
          </button>
        </div>
      </div>
    </>
  );
}

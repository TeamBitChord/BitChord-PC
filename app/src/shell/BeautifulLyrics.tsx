import { useEffect, useMemo, useRef } from 'react';
import { LyricClock } from '@/lyrics/clock';
import { LYRIC_FONT } from '@/lyrics/font';
import type { LyricLine } from '@/lyrics/model';
import { adjustedLyricsPositionMs, useLyricsSettings } from '@/lyrics/settings';
import { toBeautifulLyrics } from '@/lyrics/beautiful/convert';
import type { RendererClock } from '@/lyrics/beautiful/renderer/clock';
import LyricsRenderer from '@/lyrics/beautiful/renderer/renderer';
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
.sl-beautiful-host .VocalsGroup { contain: layout style; }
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

/* The translated row under a vocal (renderer.ts AppendExtras). */
.sl-beautiful-host .VocalTranslation {
  display: block;
  max-width: 100%;
  font-size: .56em;
  font-weight: 500;
  line-height: 1.35;
  letter-spacing: 0;
  margin-top: .18em;
  white-space: pre-wrap;
}
.sl-beautiful-host:not([data-light]) .VocalTranslation { color: rgb(255 255 255 / .55); }
.sl-beautiful-host[data-light] .VocalTranslation { color: rgb(34 34 37 / .6); }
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
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const host = useRef<HTMLDivElement>(null);

  const lyrics = useMemo(
    () => toBeautifulLyrics(lines, { translations: showTranslations }),
    [lines, showTranslations],
  );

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

    const renderer = new LyricsRenderer(element, lyrics, false, rendererClock);
    return () => {
      renderer.Destroy();
      element.innerHTML = '';
    };
  }, [lyrics]);

  return (
    <>
      <style>{HOST_CSS}</style>
      <div
        ref={host}
        data-light={light || undefined}
        className="sl-beautiful-host relative min-h-0 flex-1 overflow-hidden"
        style={{ '--sl-lyric-font': LYRIC_FONT } as React.CSSProperties}
      />
    </>
  );
}

import {
  ChevronDown,
  ChevronUp,
  Ghost,
  Languages,
  Loader2,
  Maximize2,
  MicVocal,
  Minus,
  Music,
  Pin,
  PinOff,
  Plus,
  Speech,
  Timer,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  BackwardIcon,
  ForwardIcon,
  PlayPauseIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  VolumeIcon,
} from '@/components/icons/Transport';
import { ExplicitBadge } from '@/components/music/ExplicitBadge';
import { FavoriteButton } from '@/components/music/FavoriteButton';
import { MotionArtwork } from '@/components/music/MotionArtwork';
import { VideoSurface } from '@/components/music/VideoSurface';
import { PillLoader } from '@/components/PillLoader';
import { useTrackMotion } from '@/data/apple/motionArt';
import { highestArtwork, sizedArtwork } from '@/lib/artwork';
import {
  cachedBackdropTrio,
  cachedMeshPalette,
  FALLBACK_TRIO,
  loadBackdropTrio,
  trioFromCells,
  type BackdropTrio,
  type Vec3,
} from '@/lib/meshPalette';
import { isWordSynced, type LyricLine, type LyricWord } from '@/lyrics/model';
import {
  adjustedLyricsPositionMs,
  adjustedLyricsSeekTargetSec,
  formatLyricsOffset,
  LYRICS_OFFSET_STEP_MS,
  MAX_LYRICS_OFFSET_MS,
  MIN_LYRICS_OFFSET_MS,
  useLyricsSettings,
} from '@/lyrics/settings';
import { useLyricsExtras } from '@/lyrics/translate';
import { useLyrics } from '@/lyrics/useLyrics';
import { desktop, type MiniResizeEdge } from '@/desktop';
import { setKaraokeLevel, setKaraokeOn, useKaraoke } from '@/playback/karaoke/store';
import { useKeybinds, formatKeycaps } from '@/state/keybinds';
import { useMiniPlayer } from '@/state/miniPlayer';
import { ensureAudioAnalyser, getAudio, getPlayhead, isRemote, sampleAudioSpectrum, usePlayer } from '@/state/player';
import { toast } from '@/state/toast';
import { useUi } from '@/state/ui';
import { getVideoElement, useHasVideo } from '@/state/video';
import { MeshBackdrop } from './MeshBackdrop';
import { QualityBadge } from './QualityBadge';
import { clock, useScrubber } from './useScrubber';
import { rangeLook } from './VolumeControl';
import { nextVolumeFromWheel } from './wheelVolume';

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [data-scrubber], [data-no-drag]';

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(INTERACTIVE_SELECTOR));
}

function useMiniWindowDrag() {
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; started: boolean } | null>(null);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (dragRef.current?.started) {
        desktop?.miniPlayer?.endDrag();
      }
      dragRef.current = null;
      isDraggingRef.current = false;
    };
  }, []);

  const dragHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || isInteractiveTarget(e.target)) return;
      dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, started: false };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic test environments.
      }
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      if (!state.started) {
        if (Math.hypot(e.clientX - state.startX, e.clientY - state.startY) < 4) return;
        state.started = true;
        isDraggingRef.current = true;
        desktop?.miniPlayer?.startDrag();
      }
      desktop?.miniPlayer?.moveDrag();
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      dragRef.current = null;
      isDraggingRef.current = false;
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore.
        }
      }
      if (state.started) desktop?.miniPlayer?.endDrag();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      const state = dragRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      dragRef.current = null;
      isDraggingRef.current = false;
      if (state.started) desktop?.miniPlayer?.endDrag();
    },
  };

  return { dragHandlers, isDraggingRef };
}

const RESIZE_HANDLE_CONFIG: ReadonlyArray<{ edge: MiniResizeEdge; className: string }> = [
  { edge: 'n', className: 'top-0 inset-x-3 z-40 h-2 cursor-ns-resize hover:bg-white/20 transition-colors' },
  { edge: 's', className: 'bottom-0 inset-x-3 z-40 h-[6px] cursor-ns-resize hover:bg-white/20 transition-colors' },
  { edge: 'w', className: 'left-0 inset-y-3 z-40 w-2 cursor-ew-resize hover:bg-white/20 transition-colors' },
  { edge: 'e', className: 'right-0 inset-y-3 z-40 w-2 cursor-ew-resize hover:bg-white/20 transition-colors' },
  { edge: 'nw', className: 'top-0 left-0 z-50 size-3.5 cursor-nwse-resize' },
  { edge: 'ne', className: 'top-0 right-0 z-50 size-3.5 cursor-nesw-resize' },
  { edge: 'sw', className: 'bottom-0 left-0 z-50 size-3.5 cursor-nesw-resize' },
  { edge: 'se', className: 'bottom-0 right-0 z-50 size-3.5 cursor-nwse-resize' },
];

function MiniResizeHandles({ hovered, showOutline = false }: { hovered: boolean; showOutline?: boolean }) {
  const resizeRef = useRef<{ pointerId: number; target: HTMLElement | null } | null>(null);

  useEffect(() => {
    const finishResize = (pointerId?: number) => {
      const active = resizeRef.current;
      if (!active) return;
      if (pointerId !== undefined && active.pointerId !== pointerId) return;
      resizeRef.current = null;
      if (active.target?.hasPointerCapture?.(active.pointerId)) {
        try {
          active.target.releasePointerCapture(active.pointerId);
        } catch {
          // Ignore.
        }
      }
      desktop?.miniPlayer?.endResize();
    };

    const onWindowMove = (e: PointerEvent) => {
      if (resizeRef.current?.pointerId !== e.pointerId) return;
      desktop?.miniPlayer?.moveResize();
    };
    const onWindowUp = (e: PointerEvent) => finishResize(e.pointerId);
    const onWindowBlur = () => finishResize();

    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
      window.removeEventListener('blur', onWindowBlur);
      finishResize();
    };
  }, []);

  return (
    <>
      {showOutline && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-30 rounded-[16px] ring-1 ring-inset ring-white/22 transition-opacity duration-150 ${
            hovered ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      {RESIZE_HANDLE_CONFIG.map(({ edge, className }) => (
        <div
          key={edge}
          data-no-drag
          data-resize-edge={edge}
          aria-hidden="true"
          className={`absolute touch-none select-none ${className}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            resizeRef.current = { pointerId: e.pointerId, target: e.currentTarget };
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore in synthetic test environments.
            }
            desktop?.miniPlayer?.startResize(edge);
          }}
          onPointerMove={(e) => {
            if (resizeRef.current?.pointerId !== e.pointerId) return;
            e.stopPropagation();
            desktop?.miniPlayer?.moveResize();
          }}
          onPointerUp={(e) => {
            if (resizeRef.current?.pointerId !== e.pointerId) return;
            e.stopPropagation();
            const active = resizeRef.current;
            resizeRef.current = null;
            if (active?.target?.hasPointerCapture?.(e.pointerId)) {
              try {
                active.target.releasePointerCapture(e.pointerId);
              } catch {
                // Ignore.
              }
            }
            desktop?.miniPlayer?.endResize();
          }}
          onPointerCancel={(e) => {
            if (resizeRef.current?.pointerId !== e.pointerId) return;
            e.stopPropagation();
            resizeRef.current = null;
            desktop?.miniPlayer?.endResize();
          }}
        >
          {edge === 'n' && showOutline && (
            <span
              className={`pointer-events-none absolute top-0.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-pill bg-white/45 transition-opacity duration-150 ${
                hovered ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
          {edge === 'se' && (
            <svg
              viewBox="0 0 10 10"
              className={`pointer-events-none absolute right-0.5 bottom-0.5 size-2.5 text-white/75 transition-opacity duration-150 ${
                hovered ? 'opacity-65' : 'opacity-0'
              }`}
              aria-hidden="true"
            >
              <path
                d="M 8.5 2 L 2 8.5 M 8.5 5.5 L 5.5 8.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>
      ))}
    </>
  );
}

function useWindowHover() {
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const onLeave = () => setHovered(false);
    document.addEventListener('mouseleave', onLeave);
    window.addEventListener('blur', onLeave);
    return () => {
      document.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('blur', onLeave);
    };
  }, []);

  return {
    hovered,
    setHovered,
    hoverHandlers: {
      onPointerEnter: () => setHovered(true),
      onPointerMove: () => setHovered((prev) => (prev ? prev : true)),
      onPointerLeave: () => setHovered(false),
    },
  };
}

function useNowPlayingTrack() {
  const track = usePlayer((s) => {
    const entry = s.queue[s.index];
    return entry && entry.track.videoId === s.nowPlaying?.videoId ? entry.track : null;
  });
  const source = usePlayer((s) => s.queue[s.index]?.source ?? null);
  return { track, source };
}

function useMiniShortcutHint(): string {
  const combo = useKeybinds((s) => s.bindings.miniPlayer);
  return useMemo(() => formatKeycaps(combo).join('+'), [combo]);
}

function findActiveLyricIndex(lines: readonly LyricLine[], posMs: number): number {
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.timeMs <= posMs) active = i;
    else break;
  }
  return active;
}

function useActiveMiniLyric(enabled: boolean) {
  const { data: lyrics, isLoading } = useLyrics();
  const offsetMs = useLyricsSettings((s) => s.offsetMs);
  const status = usePlayer((s) => s.status);
  const videoId = usePlayer((s) => s.nowPlaying?.videoId ?? null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const lines = useMemo(
    () => (lyrics?.lines ? lyrics.lines.filter((l) => l.text.trim().length > 0) : []),
    [lyrics],
  );
  const lineTexts = useMemo(() => lines.map((l) => l.text), [lines]);

  useEffect(() => {
    if (!enabled || !lyrics?.synced || lines.length === 0) {
      setActiveIndex(-1);
      return;
    }

    let raf = 0;
    const tick = () => {
      const head = getPlayhead();
      const audio = isRemote() ? null : getAudio();
      const sec = head?.sec ?? audio?.currentTime ?? 0;
      const adjusted = adjustedLyricsPositionMs(sec * 1000, offsetMs);
      const nextIdx = findActiveLyricIndex(lines, adjusted);
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
      if (status === 'playing') {
        raf = requestAnimationFrame(tick);
      }
    };

    tick();
    return () => cancelAnimationFrame(raf);
  }, [enabled, lyrics?.synced, lines, offsetMs, status, videoId]);

  const activeText = activeIndex >= 0 && lines[activeIndex] ? lines[activeIndex]!.text : null;
  return {
    loading: isLoading,
    synced: Boolean(lyrics?.synced && lines.length > 0),
    lines,
    lineTexts,
    activeIndex,
    activeText,
    offsetMs,
  };
}

export const MINI_LYRIC_SCALE_MIN = 0.88;
export const MINI_LYRIC_SCALE_MAX = 1.65;

/** Computes a bounded lyric font-scale factor from the lyrics viewport dimensions (baseline 400×208). */
export function computeMiniLyricScale(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  const wScale = width / 400;
  const hScale = height / 208;
  const blended = Math.sqrt(Math.max(0.25, wScale) * Math.max(0.25, hScale));
  const maxByWidth = Math.max(0.95, wScale * 1.25);
  const clamped = Math.min(MINI_LYRIC_SCALE_MAX, Math.max(MINI_LYRIC_SCALE_MIN, Math.min(blended, maxByWidth)));
  return Math.round(clamped * 1000) / 1000;
}

const UNSPACED_CHAR_RE = /[㐀-鿿぀-ヿ　-〿＀-￯฀-๿]/;

export interface MiniWordSegment {
  text: string;
  startMs: number;
  endMs: number;
  spaceAfter: boolean;
}

/** Computes a bounded word/syllable sweep fill ratio (0..1). */
export function computeWordProgress(startMs: number, endMs: number, posMs: number): number {
  if (posMs <= startMs) return 0;
  if (endMs <= startMs) return posMs >= startMs ? 1 : 0;
  if (posMs >= endMs) return 1;
  return (posMs - startMs) / (endMs - startMs);
}

/** Expands word- and syllable-synced lyric entries into timed segments for progressive highlighting. */
export function flattenWordSegments(words: readonly LyricWord[]): MiniWordSegment[] {
  const segments: MiniWordSegment[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const nextWord = words[i + 1];
    const hasTrailingSpace = Boolean(
      nextWord &&
        !UNSPACED_CHAR_RE.test(word.text.at(-1) ?? '') &&
        !UNSPACED_CHAR_RE.test(nextWord.text[0] ?? ''),
    );

    if (word.syllables.length > 0) {
      for (let s = 0; s < word.syllables.length; s++) {
        const syl = word.syllables[s]!;
        const text = word.text.slice(syl.startChar, syl.endChar);
        if (!text) continue;
        segments.push({
          text,
          startMs: syl.startMs,
          endMs: syl.endMs,
          spaceAfter: s === word.syllables.length - 1 && hasTrailingSpace,
        });
      }
    } else if (word.text.length > 0) {
      segments.push({
        text: word.text,
        startMs: word.startMs,
        endMs: word.endMs,
        spaceAfter: hasTrailingSpace,
      });
    }
  }
  return segments;
}

function WordSyncedLine({
  line,
  offsetMs,
  playing,
  lightText,
}: {
  line: LyricLine;
  offsetMs: number;
  playing: boolean;
  lightText: boolean;
}) {
  const segments = useMemo(() => flattenWordSegments(line.words), [line.words]);
  const spanRefs = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    let raf = 0;
    const paint = () => {
      const head = getPlayhead();
      const audio = isRemote() ? null : getAudio();
      const sec = head?.sec ?? audio?.currentTime ?? 0;
      const posMs = adjustedLyricsPositionMs(sec * 1000, offsetMs);
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i]!;
        const el = spanRefs.current[i];
        if (!el) continue;
        const pct = Math.round(computeWordProgress(seg.startMs, seg.endMs, posMs) * 1000) / 10;
        el.style.setProperty('--word-p', `${pct}%`);
      }
      if (playing) {
        raf = requestAnimationFrame(paint);
      }
    };
    paint();
    return () => cancelAnimationFrame(raf);
  }, [segments, offsetMs, playing]);

  const sungColor = lightText ? '#ffffff' : 'var(--systemPrimary, #111111)';
  const pendingColor = lightText ? 'rgba(255, 255, 255, 0.42)' : 'rgba(128, 128, 134, 0.52)';

  return (
    <span className="block leading-snug [text-shadow:none] drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
      {segments.map((seg, i) => (
        <span key={`${seg.startMs}-${i}`}>
          <span
            ref={(el) => {
              spanRefs.current[i] = el;
            }}
            data-lyric-word
            style={
              {
                '--word-p': '0%',
                backgroundImage: `linear-gradient(90deg, ${sungColor} var(--word-p, 0%), ${pendingColor} var(--word-p, 0%))`,
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
              } as CSSProperties
            }
          >
            {seg.text}
          </span>
          {seg.spaceAfter ? ' ' : null}
        </span>
      ))}
    </span>
  );
}

function MiniLyricsBody({
  lyricsState,
  extras,
  transparentShadow = false,
  highlightMode = false,
  darkBackdrop = false,
  showToggles = true,
  onDoubleClickExit,
}: {
  lyricsState: ReturnType<typeof useActiveMiniLyric>;
  extras: { roman: (string | null)[]; trans: (string | null)[]; loading: boolean };
  transparentShadow?: boolean;
  highlightMode?: boolean;
  darkBackdrop?: boolean;
  showToggles?: boolean;
  onDoubleClickExit?: () => void;
}) {
  const showRomanization = useLyricsSettings((s) => s.showRomanization);
  const showTranslation = useLyricsSettings((s) => s.showTranslation);
  const offsetMs = useLyricsSettings((s) => s.offsetMs);
  const { setShowRomanization, setShowTranslation, setOffsetMs } = useLyricsSettings.getState();
  const hasTrack = usePlayer((s) => s.nowPlaying !== null);
  const playing = usePlayer((s) => s.status === 'playing');
  const videoId = usePlayer((s) => s.nowPlaying?.videoId ?? null);
  const exclusiveActive = usePlayer((s) => Boolean(s.exclusiveState?.active));
  const karaokeOn = useKaraoke((s) => s.on);
  const karaokeStatus = useKaraoke((s) => s.status);
  const karaokeLevel = useKaraoke((s) => s.level);
  const seek = usePlayer((s) => s.seek);
  const activeLyricRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const programScrollUntilRef = useRef(0);
  const [autoScrollPaused, setAutoScrollPaused] = useState(false);
  const [offsetOpen, setOffsetOpen] = useState(false);

  const scrollToActive = (behavior: ScrollBehavior = 'smooth') => {
    const el = activeLyricRef.current;
    if (!el) return;
    programScrollUntilRef.current = performance.now() + 700;
    el.scrollIntoView({ block: 'center', behavior });
  };

  const pauseAutoScroll = () => {
    if (!lyricsState.synced || lyricsState.lines.length === 0) return;
    programScrollUntilRef.current = 0;
    setAutoScrollPaused(true);
  };

  useEffect(() => {
    setAutoScrollPaused(false);
  }, [videoId, lyricsState.synced]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const apply = (width: number, height: number) => {
      el.style.setProperty('--lyric-scale', String(computeMiniLyricScale(width, height)));
    };
    apply(el.clientWidth, el.clientHeight);
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) apply(rect.width, rect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (autoScrollPaused || !lyricsState.synced || lyricsState.activeIndex < 0) return;
    scrollToActive('smooth');
  }, [lyricsState.activeIndex, lyricsState.synced, showRomanization, showTranslation, autoScrollPaused]);

  const lightText = transparentShadow || darkBackdrop;

  return (
    <div
      ref={containerRef}
      style={{ '--lyric-scale': 1 } as CSSProperties}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <div
        data-no-drag
        data-mini-lyrics-scroll
        onDoubleClick={onDoubleClickExit}
        onWheel={() => pauseAutoScroll()}
        onTouchMove={() => pauseAutoScroll()}
        onScroll={() => {
          if (performance.now() > programScrollUntilRef.current) pauseAutoScroll();
        }}
        className="relative flex-1 overflow-y-auto px-4 py-2 text-center [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {lyricsState.lines.length === 0 ? (
          <div className="grid h-full place-items-center">
            <p
              className={`type-callout ${
                transparentShadow
                  ? 'rounded-[9px] bg-black/65 px-3 py-1 text-white/90 shadow-sm ring-1 ring-white/15'
                  : lightText
                    ? 'text-white/85 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]'
                    : 'text-secondary'
              }`}
            >
              {lyricsState.loading ? 'Loading lyrics…' : 'No lyrics available'}
            </p>
          </div>
        ) : (
          <div
            className={`flex flex-col py-6 ${transparentShadow ? 'items-center' : ''}`}
            style={{ gap: 'calc(8px * var(--lyric-scale, 1))' }}
          >
            {lyricsState.lines.map((line, i) => {
              const active = lyricsState.synced && i === lyricsState.activeIndex;
              const roman = showRomanization ? extras.roman[i] : null;
              const trans = showTranslation ? extras.trans[i] : null;
              const baseFontPx = transparentShadow ? (active ? (highlightMode ? 16 : 15.5) : 13) : active ? 15 : 13;
              return (
                <button
                  key={`${line.timeMs}-${i}`}
                  ref={active ? activeLyricRef : undefined}
                  type="button"
                  disabled={!lyricsState.synced}
                  data-lyric-highlight={active && transparentShadow ? 'true' : undefined}
                  style={{ fontSize: `calc(${baseFontPx}px * var(--lyric-scale, 1))` }}
                  onClick={() => {
                    if (!lyricsState.synced) return;
                    setAutoScrollPaused(false);
                    programScrollUntilRef.current = performance.now() + 700;
                    seek(adjustedLyricsSeekTargetSec(line.timeMs, lyricsState.offsetMs));
                  }}
                  className={`max-w-full text-center transition-all duration-200 ${
                    lyricsState.synced ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    transparentShadow
                      ? active
                        ? highlightMode
                          ? 'scale-[1.03] rounded-[12px] bg-black/80 px-[0.85em] py-[0.35em] font-bold text-white shadow-[0_6px_22px_rgba(0,0,0,0.65)] ring-1 ring-key/75 [text-shadow:0_1px_3px_rgba(0,0,0,0.98)]'
                          : 'scale-[1.03] rounded-[12px] bg-black/72 px-[0.75em] py-[0.28em] font-bold text-white shadow-[0_4px_16px_rgba(0,0,0,0.55)] ring-1 ring-key/65 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]'
                        : 'rounded-[9px] bg-black/42 px-[0.7em] py-[0.2em] font-medium text-white/90 hover:bg-black/60 hover:text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.98),0_0_8px_rgba(0,0,0,0.85)]'
                      : active
                        ? lightText
                          ? 'scale-[1.03] rounded-[8px] px-2 py-0.5 font-bold text-white'
                          : 'scale-[1.03] rounded-[8px] px-2 py-0.5 font-bold text-primary'
                        : lightText
                          ? 'rounded-[8px] px-2 py-0.5 font-medium text-white/60 hover:text-white/90'
                          : 'rounded-[8px] px-2 py-0.5 font-medium text-secondary hover:text-primary'
                  }`}
                >
                  {active && Array.isArray(line.words) && isWordSynced(line) ? (
                    <WordSyncedLine
                      line={line}
                      offsetMs={lyricsState.offsetMs}
                      playing={playing}
                      lightText={lightText}
                    />
                  ) : (
                    <span className="block leading-snug">{line.text}</span>
                  )}
                  {roman && (
                    <span
                      style={{ fontSize: 'calc(11px * var(--lyric-scale, 1))' }}
                      className={`mt-0.5 block font-medium leading-tight ${
                        transparentShadow
                          ? active
                            ? 'text-white/90'
                            : 'text-white/75'
                          : lightText
                            ? 'text-white/75'
                            : 'text-secondary'
                      }`}
                    >
                      {roman}
                    </span>
                  )}
                  {trans && (
                    <span
                      style={{ fontSize: 'calc(11px * var(--lyric-scale, 1))' }}
                      className={`mt-0.5 block italic leading-tight ${
                        transparentShadow
                          ? active
                            ? 'text-white/80'
                            : 'text-white/65'
                          : lightText
                            ? 'text-white/65'
                            : 'text-tertiary'
                      }`}
                    >
                      {trans}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Romanji, Translate & Quick Offset icon bubbles */}
      <div
        data-no-drag
        className={`pointer-events-auto absolute bottom-2 left-3 z-20 flex flex-col items-start gap-1.5 transition-opacity duration-200 ${
          showToggles ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {offsetOpen && lyricsState.synced && (
          <div className="flex h-7 items-center gap-1 rounded-[9px] bg-black/75 px-1.5 text-white shadow-sm ring-1 ring-white/15 backdrop-blur-md">
            <button
              type="button"
              disabled={offsetMs <= MIN_LYRICS_OFFSET_MS}
              onClick={() => setOffsetMs(offsetMs - LYRICS_OFFSET_STEP_MS)}
              aria-label="Lyrics offset -0.1s"
              title="Lyrics -0.1s"
              className="grid size-5 place-items-center rounded-[5px] text-white/80 hover:bg-white/15 hover:text-white disabled:opacity-35"
            >
              <Minus size={11} />
            </button>
            <button
              type="button"
              onClick={() => setOffsetMs(0)}
              aria-label="Reset lyrics offset"
              title="Click to reset offset (0.0 s)"
              className="min-w-10 px-1 text-center font-mono text-[11px] font-semibold tabular-nums text-white hover:text-key"
            >
              {formatLyricsOffset(offsetMs)}
            </button>
            <button
              type="button"
              disabled={offsetMs >= MAX_LYRICS_OFFSET_MS}
              onClick={() => setOffsetMs(offsetMs + LYRICS_OFFSET_STEP_MS)}
              aria-label="Lyrics offset +0.1s"
              title="Lyrics +0.1s"
              className="grid size-5 place-items-center rounded-[5px] text-white/80 hover:bg-white/15 hover:text-white disabled:opacity-35"
            >
              <Plus size={11} />
            </button>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowRomanization(!showRomanization)}
            aria-label="Toggle romanji"
            aria-pressed={showRomanization}
            title={showRomanization ? 'Romanji: On' : 'Romanji: Off'}
            className={`grid size-7 place-items-center rounded-full ring-1 ring-white/15 backdrop-blur-md transition-colors ${
              showRomanization ? 'bg-key text-white' : 'bg-black/55 text-white/80 hover:bg-black/75 hover:text-white'
            }`}
          >
            <Speech size={13} />
          </button>
          <button
            type="button"
            onClick={() => setShowTranslation(!showTranslation)}
            aria-label="Toggle translate"
            aria-pressed={showTranslation}
            title={showTranslation ? 'Translate: On' : 'Translate: Off'}
            className={`grid size-7 place-items-center rounded-full ring-1 ring-white/15 backdrop-blur-md transition-colors ${
              showTranslation ? 'bg-key text-white' : 'bg-black/55 text-white/80 hover:bg-black/75 hover:text-white'
            }`}
          >
            <Languages size={13} />
          </button>
          <button
            type="button"
            disabled={!lyricsState.synced}
            onClick={() => setOffsetOpen((v) => !v)}
            aria-label="Toggle lyrics offset"
            aria-pressed={offsetOpen}
            title={`Lyrics offset (${formatLyricsOffset(offsetMs)})`}
            className={`grid size-7 place-items-center rounded-full ring-1 ring-white/15 backdrop-blur-md transition-colors disabled:opacity-35 ${
              offsetOpen || offsetMs !== 0
                ? 'bg-key text-white'
                : 'bg-black/55 text-white/80 hover:bg-black/75 hover:text-white'
            }`}
          >
            <Timer size={13} />
          </button>
          {extras.loading && (
            <span className="grid size-6 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/15 backdrop-blur-md">
              <PillLoader size={12} />
            </span>
          )}
        </div>
      </div>

      {autoScrollPaused && lyricsState.synced && lyricsState.lines.length > 0 && (
        <div
          data-no-drag
          className="pointer-events-auto absolute bottom-2 left-1/2 z-20 -translate-x-1/2"
        >
          <button
            type="button"
            onClick={() => {
              setAutoScrollPaused(false);
              scrollToActive('smooth');
            }}
            aria-label="Resume auto-scroll"
            className="flex h-7 items-center gap-1 rounded-[9px] bg-black/78 px-3 text-[11.5px] font-medium whitespace-nowrap text-white shadow-[0_6px_18px_rgba(0,0,0,0.55)] ring-1 ring-white/20 backdrop-blur-md transition-colors hover:bg-black/92"
          >
            <span>Resume auto-scroll</span>
          </button>
        </div>
      )}

      {/* Karaoke vocal-cut bubble + slider */}
      <div
        data-no-drag
        className={`pointer-events-auto absolute right-3 bottom-2 z-20 flex flex-col items-center gap-1.5 transition-opacity duration-200 ${
          showToggles ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {karaokeOn && (
          <div className="flex h-[76px] w-7 items-center justify-center rounded-[9px] bg-black/65 ring-1 ring-white/15 backdrop-blur-md">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={karaokeLevel}
              disabled={exclusiveActive}
              aria-label="Vocal level"
              aria-valuetext={`${Math.round(karaokeLevel * 100)}%`}
              title={`Vocal level ${Math.round(karaokeLevel * 100)}%`}
              style={{ '--fill': `${karaokeLevel * 100}%` } as CSSProperties}
              onChange={(e) => setKaraokeLevel(Number(e.currentTarget.value))}
              className={`block h-4 w-14 flex-none -rotate-90 cursor-pointer appearance-none bg-transparent disabled:opacity-45 ${rangeLook}`}
            />
          </div>
        )}
        <button
          type="button"
          disabled={!hasTrack || exclusiveActive}
          onClick={() => setKaraokeOn(!karaokeOn)}
          aria-pressed={karaokeOn}
          aria-label={
            karaokeOn
              ? karaokeStatus === 'preparing'
                ? 'Getting the vocals ready'
                : 'Stop singing along'
              : 'Karaoke: turn the vocals down'
          }
          title={
            exclusiveActive
              ? 'Karaoke is unavailable in WASAPI Exclusive mode'
              : karaokeOn
                ? karaokeStatus === 'failed'
                  ? 'Karaoke couldn’t read this song'
                  : karaokeStatus === 'preparing'
                    ? 'Karaoke: preparing vocals…'
                    : 'Karaoke: On (click to turn off)'
                : 'Karaoke: turn the vocals down'
          }
          className={`grid size-7 place-items-center rounded-full ring-1 ring-white/15 backdrop-blur-md transition-colors disabled:opacity-35 ${
            karaokeOn
              ? karaokeStatus === 'failed'
                ? 'bg-red text-white'
                : 'bg-key text-white'
              : 'bg-black/55 text-white/80 hover:bg-black/75 hover:text-white'
          }`}
        >
          {karaokeOn && karaokeStatus === 'preparing' ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <MicVocal size={13} />
          )}
        </button>
      </div>
    </div>
  );
}

function useCircularProgressRef(circumference: number) {
  const circleRef = useRef<SVGCircleElement>(null);
  const status = usePlayer((s) => s.status);
  const videoId = usePlayer((s) => s.nowPlaying?.videoId ?? null);
  const durationSec = usePlayer((s) => s.nowPlaying?.durationSec ?? 0);

  useEffect(() => {
    const el = circleRef.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      const audio = isRemote() ? null : getAudio();
      const head = getPlayhead();
      const total =
        audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationSec;
      const pos = head?.sec ?? audio?.currentTime ?? 0;
      const frac = total > 0 ? Math.min(1, Math.max(0, pos / total)) : 0;
      el.style.strokeDashoffset = String(circumference * (1 - frac));
      if (status === 'playing') {
        raf = requestAnimationFrame(update);
      }
    };
    update();
    return () => cancelAnimationFrame(raf);
  }, [circumference, status, videoId, durationSec]);

  return circleRef;
}

const WAVE_BINS = 18;
const LAYER_HEIGHT_SCALES = [1, 0.82, 0.62] as const;

/**
 * Builds a closed SVG area path for one layer of the One UI 9-style rising silk equalizer
 * above `baseY` (returns `''` when paused/`activity <= 0.01`, leaving the flat baseline).
 */
export function buildOneUiWavePath({
  width,
  baseY,
  maxHeight,
  progress,
  phase,
  activity,
  layer,
  spectrum,
  energy,
}: {
  width: number;
  baseY: number;
  maxHeight: number;
  progress: number;
  phase: number;
  activity: number;
  layer: 0 | 1 | 2;
  spectrum?: Uint8Array | null;
  energy: number;
}): string {
  const clampedProgress = Math.min(1, Math.max(0, progress));
  const playX = width * clampedProgress;
  const act = Math.min(1, Math.max(0, activity));
  if (playX <= 2 || width <= 0 || act <= 0.01) return '';

  const scale = LAYER_HEIGHT_SCALES[layer];
  const layerMax = maxHeight * scale;
  const liveEq = Boolean(spectrum && energy >= 0);
  const step = 3;
  const phaseOffset = layer * 1.35;
  const freqA = layer === 0 ? 3.2 : layer === 1 ? 4.3 : 5.4;
  const freqB = layer === 0 ? 5.8 : layer === 1 ? 7.1 : 8.5;
  const bandStart = layer === 0 ? 0 : layer === 1 ? 4 : 8;
  const bandSpan = 10;

  const points: string[] = [`M 0 ${baseY.toFixed(1)}`];

  for (let x = step; ; x += step) {
    const px = Math.min(x, playX);
    const u = px / playX;
    const envelope = Math.pow(Math.sin(u * Math.PI), 0.85);

    const mod =
      0.56 +
      0.29 * Math.sin(u * Math.PI * freqA - phase * (0.85 + layer * 0.22) + phaseOffset) +
      0.15 * Math.cos(u * Math.PI * freqB + phase * 0.55 - phaseOffset);

    let eqFactor = 0.78;
    if (liveEq && spectrum) {
      const binIdx = Math.min(
        spectrum.length - 1,
        bandStart + Math.floor(u * Math.min(bandSpan, WAVE_BINS)),
      );
      const binEnergy = Math.min(1, (spectrum[binIdx]! / 255) * 0.72 + energy * 0.42);
      eqFactor = 0.36 + 0.76 * binEnergy;
    }

    const h = Math.min(layerMax, Math.max(0, layerMax * act * envelope * mod * eqFactor));
    const y = baseY - h;
    points.push(`L ${px.toFixed(1)} ${y.toFixed(2)}`);

    if (px >= playX) break;
  }

  points.push(`L ${playX.toFixed(1)} ${baseY.toFixed(1)} Z`);
  return points.join(' ');
}

export interface SeekWavePalette {
  mode: 'dark' | 'pastel';
  line: string;
  layer0: string;
  layer1: string;
  layer2: string;
  thumbStroke: string;
}

function vec3ToHsl([r, g, b]: Vec3): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d < 1e-4) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s, l];
}

function vec3Luma([r, g, b]: Vec3): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hslCss(hDeg: number, sPct: number, lPct: number): string {
  const h = ((hDeg % 360) + 360) % 360;
  const s = Math.min(100, Math.max(0, sPct));
  const l = Math.min(100, Math.max(0, lPct));
  return `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;
}

/**
 * Derives seek-bar & equalizer wave colours from the track's album-art mood trio:
 * rich darkened tones for colourful covers, or softly lifted pastel tones when the cover is very dark/noir.
 */
export function deriveSeekWavePalette(trio: BackdropTrio): SeekWavePalette {
  const [ph, ps, pl] = vec3ToHsl(trio.prim);
  const [ah] = vec3ToHsl(trio.acc);
  const primLuma = vec3Luma(trio.prim);
  const accLuma = vec3Luma(trio.acc);
  const tooDark = accLuma < 0.27 || primLuma < 0.15 || (ps < 0.14 && accLuma < 0.34);

  if (tooDark) {
    const hue = ps >= 0.04 ? ph : 222;
    const sat = ps >= 0.08 ? Math.min(44, Math.max(26, ps * 68)) : 20;
    return {
      mode: 'pastel',
      line: hslCss(hue, sat, 74),
      layer0: hslCss(hue, sat * 0.85, 55),
      layer1: hslCss(hue + 12, sat * 0.9, 71),
      layer2: hslCss(hue + 22, sat * 0.65, 86),
      thumbStroke: 'rgba(255, 255, 255, 0.94)',
    };
  }

  const sat = Math.min(72, Math.max(38, ps * 92));
  const baseL = Math.min(46, Math.max(33, pl * 95 + 14));
  return {
    mode: 'dark',
    line: hslCss(ph, sat, baseL),
    layer0: hslCss(ph, sat * 0.88, Math.max(22, baseL - 11)),
    layer1: hslCss(ah, sat * 0.82, Math.min(58, baseL + 10)),
    layer2: hslCss(ah + 10, sat * 0.56, Math.min(74, baseL + 26)),
    thumbStroke: 'rgba(255, 255, 255, 0.92)',
  };
}

function cssRgb([r, g, b]: Vec3, a: number): string {
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}

function cssSongAmbientGradient(trio: BackdropTrio): string {
  return [
    `radial-gradient(circle at 22% 28%, ${cssRgb(trio.prim, 0.88)} 0%, transparent 65%)`,
    `radial-gradient(circle at 78% 72%, ${cssRgb(trio.acc, 0.62)} 0%, transparent 62%)`,
  ].join(', ');
}

function useBackdropTrio(artworkUrl: string | null): BackdropTrio {
  const [trio, setTrio] = useState<BackdropTrio>(() =>
    cachedBackdropTrio(artworkUrl) ?? trioFromCells(cachedMeshPalette(artworkUrl)),
  );

  useEffect(() => {
    if (!artworkUrl) {
      setTrio(FALLBACK_TRIO);
      return;
    }
    const cached = cachedBackdropTrio(artworkUrl);
    if (cached) {
      setTrio(cached);
      return;
    }
    let live = true;
    void loadBackdropTrio(artworkUrl)
      .then((next) => {
        if (live) setTrio(next);
      })
      .catch(() => {
        if (live) setTrio(trioFromCells(cachedMeshPalette(artworkUrl)));
      });
    return () => {
      live = false;
    };
  }, [artworkUrl]);

  return trio;
}

function useSeekWavePalette(artworkUrl: string | null): SeekWavePalette {
  const trio = useBackdropTrio(artworkUrl);
  return useMemo(() => deriveSeekWavePalette(trio), [trio]);
}

function MiniSeekStrip({ className = '' }: { className?: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const waveLayer0Ref = useRef<SVGPathElement>(null);
  const waveLayer1Ref = useRef<SVGPathElement>(null);
  const waveLayer2Ref = useRef<SVGPathElement>(null);
  const playedLineRef = useRef<SVGLineElement>(null);
  const remainLineRef = useRef<SVGLineElement>(null);
  const thumbRef = useRef<SVGCircleElement>(null);
  const dragFracRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const animRef = useRef<{
    activity: number;
    phase: number;
    lastPerf: number;
    spectrum: Uint8Array<ArrayBuffer>;
  }>({
    activity: 0,
    phase: 0,
    lastPerf: performance.now(),
    spectrum: new Uint8Array(new ArrayBuffer(32)),
  });

  const status = usePlayer((s) => s.status);
  const deck = usePlayer((s) => s.deck);
  const exclusiveActive = usePlayer((s) => Boolean(s.exclusiveState?.active));
  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const seek = usePlayer((s) => s.seek);
  const wavePalette = useSeekWavePalette(nowPlaying?.artworkUrl ?? null);

  useEffect(() => {
    if (status === 'playing' && !exclusiveActive && !isRemote()) {
      void ensureAudioAnalyser();
    }
  }, [status, exclusiveActive, nowPlaying?.videoId]);

  useEffect(() => {
    const svg = svgRef.current;
    const wave0 = waveLayer0Ref.current;
    const wave1 = waveLayer1Ref.current;
    const wave2 = waveLayer2Ref.current;
    const playedLine = playedLineRef.current;
    const remainLine = remainLineRef.current;
    const thumb = thumbRef.current;
    if (!svg || !wave0 || !wave1 || !wave2 || !playedLine || !remainLine || !thumb) return;

    const playing = status === 'playing';
    let raf = 0;
    let lastWidth = -1;
    animRef.current.lastPerf = performance.now();

    const draw = (now: number) => {
      const anim = animRef.current;
      const dt = Math.min(0.08, Math.max(0, (now - anim.lastPerf) / 1000));
      anim.lastPerf = now;

      const w = Math.max(80, svg.clientWidth || 360);
      if (w !== lastWidth) {
        lastWidth = w;
        svg.setAttribute('viewBox', `0 0 ${w} 24`);
      }

      const audio = isRemote() ? null : getAudio();
      const head = getPlayhead();
      const duration =
        audio && Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : (nowPlaying?.durationSec ?? 0);
      const paused = head?.paused ?? audio?.paused ?? !playing;
      const dragFrac = dragFracRef.current;
      const rawTime = head?.sec ?? audio?.currentTime ?? 0;
      const progress =
        dragFrac !== null
          ? dragFrac
          : Math.min(1, Math.max(0, duration > 0 ? rawTime / duration : 0));

      const isActiveMotion = (playing && !paused) || dragFrac !== null;
      const targetAct = isActiveMotion ? 1 : 0;
      const glide = dt / 0.24;
      anim.activity =
        targetAct > anim.activity
          ? Math.min(1, anim.activity + glide)
          : Math.max(0, anim.activity - glide);

      const energy = isActiveMotion ? sampleAudioSpectrum(anim.spectrum) : -1;
      if (anim.activity > 0.01) {
        anim.phase += dt * (2.0 + (energy >= 0 ? energy : 0.35) * 2.2);
      }

      const playX = w * progress;
      const waveOpts = {
        width: w,
        baseY: 17,
        maxHeight: 14.5,
        progress,
        phase: anim.phase,
        activity: anim.activity,
        spectrum: anim.spectrum,
        energy,
      };
      wave0.setAttribute('d', buildOneUiWavePath({ ...waveOpts, layer: 0 }));
      wave1.setAttribute('d', buildOneUiWavePath({ ...waveOpts, layer: 1 }));
      wave2.setAttribute('d', buildOneUiWavePath({ ...waveOpts, layer: 2 }));

      playedLine.setAttribute('x2', playX.toFixed(1));
      const remainStart = Math.min(w, Math.max(0, playX > 0 ? playX + 6 : 0));
      remainLine.setAttribute('x1', remainStart.toFixed(1));
      remainLine.setAttribute('x2', w.toFixed(1));

      const thumbX = Math.max(4.5, Math.min(w - 4.5, playX));
      thumb.setAttribute('cx', thumbX.toFixed(1));
      thumb.style.opacity = duration > 0 || progress > 0 ? '1' : '0';

      if (isActiveMotion || anim.activity > 0.01) {
        raf = requestAnimationFrame(draw);
      } else {
        raf = 0;
      }
    };

    raf = requestAnimationFrame(draw);
    const onSeeked = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const audio = isRemote() ? null : getAudio();
    audio?.addEventListener('seeked', onSeeked);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      audio?.removeEventListener('seeked', onSeeked);
    };
  }, [status, deck, dragging, exclusiveActive, nowPlaying?.videoId, nowPlaying?.durationSec]);

  const fractionAt = (event: React.PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  };

  return (
    <div
      className={`group/scrub absolute inset-x-3 bottom-1 z-10 flex h-6 cursor-pointer touch-none items-center ${className}`}
      data-scrubber
      onPointerDown={(e) => {
        if (!getAudio() && !usePlayer.getState().nowPlaying?.durationSec) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore in synthetic test environments.
        }
        dragFracRef.current = fractionAt(e);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (dragFracRef.current !== null) dragFracRef.current = fractionAt(e);
      }}
      onPointerUp={(e) => {
        if (dragFracRef.current === null) return;
        const frac = fractionAt(e);
        dragFracRef.current = null;
        setDragging(false);
        const audio = isRemote() ? null : getAudio();
        const duration =
          audio && Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : (usePlayer.getState().nowPlaying?.durationSec ?? 0);
        if (duration > 0) seek(frac * duration);
      }}
      onPointerCancel={() => {
        dragFracRef.current = null;
        setDragging(false);
      }}
    >
      <svg
        ref={svgRef}
        data-wave-palette={wavePalette.mode}
        className="block h-6 w-full overflow-visible"
        viewBox="0 0 360 24"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line
          ref={remainLineRef}
          x1="0"
          y1="17"
          x2="360"
          y2="17"
          stroke="rgba(255, 255, 255, 0.38)"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <path
          ref={waveLayer0Ref}
          data-wave-path
          d=""
          fill={wavePalette.layer0}
          fillOpacity="0.72"
          className="transition-[fill] duration-500"
        />
        <path
          ref={waveLayer1Ref}
          d=""
          fill={wavePalette.layer1}
          fillOpacity="0.86"
          className="transition-[fill] duration-500"
        />
        <path
          ref={waveLayer2Ref}
          d=""
          fill={wavePalette.layer2}
          fillOpacity="0.96"
          className="transition-[fill] duration-500"
        />
        <line
          ref={playedLineRef}
          x1="0"
          y1="17"
          x2="0"
          y2="17"
          stroke={wavePalette.line}
          strokeWidth="4.2"
          strokeLinecap="round"
          className="transition-[stroke] duration-500"
        />
        <circle
          ref={thumbRef}
          cx="0"
          cy="17"
          r="5.5"
          fill={wavePalette.line}
          stroke={wavePalette.thumbStroke}
          strokeWidth="2.4"
          className={`transition-[fill,stroke,transform] duration-150 ${dragging ? 'scale-120' : 'group-hover/scrub:scale-110'}`}
          style={{ transformOrigin: 'center', transformBox: 'fill-box', opacity: 0 }}
        />
      </svg>
    </div>
  );
}

function StripView() {
  const snapshot = useMiniPlayer((s) => s.snapshot);
  const { exit, setPinned, setGhostMode, updateSettings } = useMiniPlayer.getState();
  const miniHint = useMiniShortcutHint();
  const fullScreenTheme = useUi((s) => s.fullScreenTheme);

  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const { track } = useNowPlayingTrack();
  const status = usePlayer((s) => s.status);
  const playing = status === 'playing';
  const loading = status === 'loading' || status === 'buffering';
  const hasNext = usePlayer(
    (s) => s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0),
  );
  const prevPulse = usePlayer((s) => s.prevPulse);
  const nextPulse = usePlayer((s) => s.nextPulse);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const exclusiveActive = usePlayer((s) => Boolean(s.exclusiveState?.active));
  const { togglePlay, next, previous, setVolume, toggleMute } = usePlayer.getState();

  const showRomanization = useLyricsSettings((s) => s.showRomanization);
  const showTranslation = useLyricsSettings((s) => s.showTranslation);
  const translationTarget = useLyricsSettings((s) => s.translationTarget);
  const lyricsOpen = snapshot.settings.lyrics;
  const hasTrack = nowPlaying !== null;
  const lyricsState = useActiveMiniLyric(lyricsOpen && hasTrack);
  const extras = useLyricsExtras({
    videoId: nowPlaying?.videoId ?? null,
    lines: lyricsState.lineTexts,
    romanize: lyricsOpen && hasTrack && showRomanization,
    translate: lyricsOpen && hasTrack && showTranslation,
    targetLang: translationTarget,
  });

  const motion = useTrackMotion(
    nowPlaying?.title,
    nowPlaying?.artist,
    track?.album?.name,
    nowPlaying?.videoId,
  );

  const { hovered, setHovered, hoverHandlers } = useWindowHover();
  const { dragHandlers } = useMiniWindowDrag();
  const [volOpen, setVolOpen] = useState(false);
  const volTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const volWrapRef = useRef<HTMLDivElement | null>(null);

  const level = muted ? 0 : exclusiveActive ? 1 : volume;
  const volPct = `${Math.round(level * 100)}%`;

  useEffect(() => {
    const el = volWrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (exclusiveActive) return;
      const cur = usePlayer.getState().volume;
      const nextVol = nextVolumeFromWheel(cur, e.deltaY);
      if (nextVol === cur) return;
      e.preventDefault();
      setVolOpen(true);
      setVolume(nextVol);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [exclusiveActive, setVolume]);

  useEffect(
    () => () => {
      if (volTimerRef.current) clearTimeout(volTimerRef.current);
    },
    [],
  );

  const clearVolTimer = () => {
    if (volTimerRef.current) {
      clearTimeout(volTimerRef.current);
      volTimerRef.current = null;
    }
  };

  const scheduleVolClose = () => {
    clearVolTimer();
    volTimerRef.current = setTimeout(() => setVolOpen(false), 360);
  };

  const artSrc = nowPlaying?.artworkUrl ? sizedArtwork(nowPlaying.artworkUrl, 168) : null;
  const songTrio = useBackdropTrio(nowPlaying?.artworkUrl ?? null);
  const ghostMode = Boolean(snapshot.ghostMode);
  const transparentLyricsStrip =
    lyricsOpen && snapshot.settings.transparentLyrics && snapshot.transparentCapable;
  const lyricsBgAlpha = Math.min(1, Math.max(0, (snapshot.settings.lyricsOpacity ?? 20) / 100));
  const hideChrome = lyricsOpen && (ghostMode || (snapshot.settings.lyricsAutohide && !hovered));
  const hideSeekBar = hideChrome && !(snapshot.settings.alwaysShowWave ?? false);

  useEffect(() => {
    if (ghostMode) setHovered(false);
  }, [ghostMode, setHovered]);

  return (
    <div
      data-full-screen
      className={`relative flex h-screen w-screen flex-col overflow-hidden text-primary select-none transition-colors duration-200 ${
        ghostMode ? 'pointer-events-none' : ''
      } ${
        transparentLyricsStrip
          ? 'bg-transparent ring-0'
          : `isolate bg-[#121212] ring-1 ring-inset ring-white/15 ${!lyricsOpen ? 'rounded-[16px]' : ''} ${ghostMode && !lyricsOpen ? 'opacity-85' : ''}`
      }`}
      {...dragHandlers}
      onPointerEnter={hoverHandlers.onPointerEnter}
      onPointerLeave={hoverHandlers.onPointerLeave}
      onPointerMove={(e) => {
        hoverHandlers.onPointerMove();
        dragHandlers.onPointerMove(e);
      }}
      onDoubleClick={(e) => {
        if (!isInteractiveTarget(e.target)) void exit();
      }}
    >
      {!transparentLyricsStrip && (
        <MeshBackdrop
          artworkUrl={nowPlaying?.artworkUrl ?? null}
          playing={playing}
          active
          variant={fullScreenTheme}
        />
      )}
      {transparentLyricsStrip && lyricsBgAlpha > 0 && (
        <div
          data-mini-lyrics-backdrop
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-1 rounded-[16px] transition-[opacity,box-shadow] duration-200"
          style={{
            backgroundColor: cssRgb(songTrio.deep, 1),
            backgroundImage: cssSongAmbientGradient(songTrio),
            opacity: lyricsBgAlpha,
            boxShadow: `inset 0 0 0 1px rgba(255, 255, 255, ${Math.min(0.18, lyricsBgAlpha * 0.28).toFixed(3)})`,
          }}
        />
      )}

      {lyricsOpen && (
        <div
          data-mini-lyrics
          className={`flex min-h-0 flex-1 flex-col transition-colors duration-200 ${
            hideChrome || transparentLyricsStrip ? 'border-b border-transparent' : 'border-b border-white/12'
          }`}
        >
          <MiniLyricsBody
            lyricsState={lyricsState}
            extras={extras}
            transparentShadow={transparentLyricsStrip}
            highlightMode={transparentLyricsStrip && snapshot.settings.lyricsAutohide}
            darkBackdrop={!transparentLyricsStrip}
            showToggles={!hideChrome}
            onDoubleClickExit={() => void exit()}
          />
        </div>
      )}

      <div
        data-mini-player-bar
        className={`relative flex items-center gap-3 px-3 transition-all duration-200 ${
          lyricsOpen ? 'h-[112px] flex-none pb-4' : 'min-h-0 flex-1 pt-2.5 pb-6'
        } ${
          hideChrome ? 'pointer-events-none translate-y-3 opacity-0' : 'translate-y-0 opacity-100'
        } ${
          transparentLyricsStrip
            ? 'isolate mx-1.5 mb-1.5 overflow-hidden rounded-[14px] bg-[#121212] shadow-[0_10px_28px_rgba(0,0,0,0.55)] ring-1 ring-white/15'
            : ''
        }`}
      >
        {transparentLyricsStrip && (
          <MeshBackdrop
            artworkUrl={nowPlaying?.artworkUrl ?? null}
            playing={playing}
            active={!hideChrome}
            variant={fullScreenTheme}
          />
        )}
        {/* Artwork — double-click or click button expands back to full window */}
      <button
        type="button"
        aria-label={`Open full window (${miniHint})`}
        title={`Double-click to open full window (${miniHint})`}
        onDoubleClick={() => void exit()}
        className={`group/art relative flex-none overflow-hidden rounded-[9px] bg-quinary shadow-[0_4px_14px_rgb(0_0_0/0.3)] ${
          lyricsOpen ? 'size-[78px]' : 'aspect-square h-full max-h-[260px] min-h-[58px]'
        }`}
      >
        {artSrc ? (
          <img
            src={artSrc}
            alt=""
            referrerPolicy="no-referrer"
            className="size-full object-cover"
          />
        ) : (
          <div className="grid size-full place-items-center text-tertiary">
            <Music size={28} />
          </div>
        )}
        {motion && (
          <MotionArtwork
            motion={motion}
            playing={playing}
            className="pointer-events-none absolute inset-0 size-full"
          />
        )}
        <span
          className="absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 transition-opacity duration-150 group-hover/art:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            void exit();
          }}
        >
          <Maximize2 size={16} />
        </span>
      </button>

      {/* Top-right floating action pill */}
      {ghostMode && !lyricsOpen && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 right-1.5 z-20 flex items-center gap-1 rounded-[7px] bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white/80 ring-1 ring-white/15 backdrop-blur-md"
        >
          <Ghost size={10} />
          <span>Ctrl+Alt+G</span>
        </div>
      )}
      <div
        data-no-drag
        className={`absolute top-1.5 right-1.5 z-20 flex items-center gap-0.5 rounded-[9px] bg-black/45 px-1 py-0.5 shadow-sm ring-1 ring-white/15 backdrop-blur-md transition-opacity duration-150 ${
          hovered && !ghostMode
            ? 'opacity-100'
            : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={() => void updateSettings({ lyrics: !lyricsOpen })}
          aria-label="Lyrics"
          aria-pressed={lyricsOpen}
          title="Lyrics (L)"
          className={`grid size-7 place-items-center rounded-[6px] transition-colors hover:bg-quinary ${
            lyricsOpen ? 'text-key' : 'text-secondary hover:text-primary'
          }`}
        >
          <MicVocal size={14} />
        </button>
        <button
          type="button"
          onClick={() => {
            const next = !ghostMode;
            void setGhostMode(next);
            if (next) toast('Ghost Mode aktif — tekan Ctrl+Alt+G atau klik ikon Tray untuk keluar');
          }}
          aria-label="Ghost mode (click-through)"
          aria-pressed={ghostMode}
          title="Ghost mode: click-through (Ctrl+Alt+G or click Tray icon to unlock)"
          className={`grid size-7 place-items-center rounded-[6px] transition-colors hover:bg-quinary ${
            ghostMode ? 'text-key' : 'text-secondary hover:text-primary'
          }`}
        >
          <Ghost size={14} />
        </button>
        <button
          type="button"
          onClick={() => void setPinned(!snapshot.pinned)}
          aria-label={snapshot.pinned ? 'Unpin from top' : 'Keep on top'}
          title={snapshot.pinned ? 'Unpin from top' : 'Keep on top'}
          className={`grid size-7 place-items-center rounded-[6px] transition-colors hover:bg-quinary ${
            snapshot.pinned ? 'text-primary' : 'text-secondary hover:text-primary'
          }`}
        >
          {snapshot.pinned ? <Pin size={14} /> : <PinOff size={14} />}
        </button>
        <button
          type="button"
          onClick={() => void exit()}
          aria-label={`Full window (${miniHint})`}
          title={`Full window (${miniHint})`}
          className="grid size-7 place-items-center rounded-[6px] text-secondary transition-colors hover:bg-quinary hover:text-primary"
        >
          <Maximize2 size={14} />
        </button>
        <button
          type="button"
          onClick={() => desktop?.windowControls?.close()}
          aria-label="Close"
          title="Close"
          className="grid size-7 place-items-center rounded-[6px] text-secondary transition-colors hover:bg-red hover:text-white"
        >
          <X size={14} />
        </button>
      </div>

      {/* Right column: title/artist + transport */}
      <div className="my-auto flex max-h-[112px] min-w-0 flex-1 flex-col justify-between self-stretch py-1">
        <div className="min-w-0 pr-2">
          <div className="flex min-w-0 items-center gap-1">
            <span className="truncate type-title-3-emphasized text-primary">
              {nowPlaying?.title || 'Nothing playing'}
            </span>
            {track?.explicit && <ExplicitBadge size={11} />}
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <span className="truncate type-callout text-secondary">{nowPlaying?.artist || ''}</span>
            <QualityBadge compact />
          </div>
        </div>

        {/* Transport & volume */}
        <div
          ref={volWrapRef}
          data-no-drag
          className="relative flex items-center justify-center gap-2"
          onMouseEnter={() => clearVolTimer()}
          onMouseLeave={() => scheduleVolClose()}
        >
          {volOpen ? (
            <div className="flex flex-1 items-center gap-2 pr-1">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={level}
                disabled={exclusiveActive}
                aria-label="Volume"
                style={{ '--fill': volPct } as CSSProperties}
                onChange={(e) => setVolume(Number(e.currentTarget.value))}
                className={`h-5 w-full cursor-pointer appearance-none bg-transparent disabled:opacity-45 ${rangeLook}`}
              />
            </div>
          ) : (
            <>
              <FavoriteButton
                videoId={nowPlaying?.videoId ?? null}
                size={16}
                className="grid size-7 place-items-center rounded-full text-secondary transition-colors hover:bg-quinary hover:text-primary"
              />
              <button
                type="button"
                disabled={!hasTrack}
                onClick={previous}
                aria-label="Previous"
                className="grid size-8 place-items-center rounded-full text-secondary transition-colors hover:text-primary disabled:opacity-35"
              >
                <BackwardIcon size={20} pulse={prevPulse} />
              </button>
              <button
                type="button"
                disabled={!hasTrack}
                onClick={togglePlay}
                aria-label={loading ? 'Loading' : playing ? 'Pause' : 'Play'}
                className="grid size-9 place-items-center rounded-full text-primary transition-transform hover:scale-105 active:scale-95 disabled:opacity-35"
              >
                {loading ? <PillLoader size={20} /> : <PlayPauseIcon playing={playing} size={24} />}
              </button>
              <button
                type="button"
                disabled={!hasTrack || !hasNext}
                onClick={next}
                aria-label="Next"
                className="grid size-8 place-items-center rounded-full text-secondary transition-colors hover:text-primary disabled:opacity-35"
              >
                <ForwardIcon size={20} pulse={nextPulse} />
              </button>
            </>
          )}

          <button
            type="button"
            disabled={exclusiveActive}
            onClick={toggleMute}
            onMouseEnter={() => {
              clearVolTimer();
              setVolOpen(true);
            }}
            aria-label={muted ? 'Unmute' : 'Mute'}
            title={exclusiveActive ? 'Volume locked at 100%' : `Volume ${volPct}`}
            className="grid size-7 flex-none place-items-center rounded-full text-secondary transition-colors hover:bg-quinary hover:text-primary disabled:opacity-35"
          >
            <VolumeIcon level={level} size={17} />
          </button>
        </div>
        </div>
      </div>

      <MiniSeekStrip
        className={
          hideSeekBar
            ? 'pointer-events-none opacity-0 transition-opacity duration-200'
            : `opacity-100 transition-opacity duration-200 ${hideChrome ? 'drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]' : ''}`
        }
      />
      {!ghostMode && <MiniResizeHandles hovered={hovered} showOutline={transparentLyricsStrip} />}
    </div>
  );
}

function CardSeekBar() {
  const { bar, elapsed, remaining, handlers } = useScrubber(false);
  const [showRemaining, setShowRemaining] = useState(true);
  const durationSec = usePlayer((s) => s.nowPlaying?.durationSec ?? 0);

  return (
    <div data-no-drag className="flex flex-col gap-1.5">
      <div
        className="group/scrub relative flex h-4 cursor-pointer touch-none items-center"
        data-scrubber
        {...handlers}
      >
        <div className="h-1 w-full overflow-hidden rounded-full bg-white/18 transition-[height] duration-150 group-hover/scrub:h-1.5">
          <div ref={bar} className="size-full origin-left [transform:scaleX(0)] bg-key" />
        </div>
      </div>
      <div className="flex items-center justify-between type-footnote tabular-nums text-tertiary">
        <span ref={elapsed}>0:00</span>
        <button
          type="button"
          onClick={() => setShowRemaining((v) => !v)}
          className="cursor-pointer hover:text-primary"
          title="Toggle remaining / total duration"
        >
          <span ref={remaining} className={showRemaining ? undefined : 'hidden'}>
            -{clock(durationSec)}
          </span>
          {!showRemaining && <span>{clock(durationSec)}</span>}
        </button>
      </div>
    </div>
  );
}

function PillAndCardView() {
  const snapshot = useMiniPlayer((s) => s.snapshot);
  const { exit, setPinned, setCardExpanded, updateSettings } = useMiniPlayer.getState();
  const miniHint = useMiniShortcutHint();
  const fullScreenTheme = useUi((s) => s.fullScreenTheme);

  const { settings, cardExpanded, cardOpensUp, transparentCapable } = snapshot;
  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const { track, source } = useNowPlayingTrack();
  const status = usePlayer((s) => s.status);
  const playing = status === 'playing';
  const loading = status === 'loading' || status === 'buffering';
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const hasNext = usePlayer(
    (s) => s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0),
  );
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const exclusiveActive = usePlayer((s) => Boolean(s.exclusiveState?.active));
  const { togglePlay, next, previous, toggleShuffle, cycleRepeat, setVolume, toggleMute } =
    usePlayer.getState();

  const showRomanization = useLyricsSettings((s) => s.showRomanization);
  const showTranslation = useLyricsSettings((s) => s.showTranslation);
  const translationTarget = useLyricsSettings((s) => s.translationTarget);

  const hasTrack = nowPlaying !== null;
  const lyricsState = useActiveMiniLyric(settings.lyrics && hasTrack);
  const extras = useLyricsExtras({
    videoId: nowPlaying?.videoId ?? null,
    lines: lyricsState.lineTexts,
    romanize: settings.lyrics && hasTrack && showRomanization,
    translate: settings.lyrics && hasTrack && showTranslation,
    targetLang: translationTarget,
  });
  const [hovered, setHovered] = useState(false);
  const { dragHandlers, isDraggingRef } = useMiniWindowDrag();
  const [volHud, setVolHud] = useState<number | null>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const volHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ignoringRef = useRef<boolean | null>(null);

  const ringRadius = 18;
  const circumference = 2 * Math.PI * ringRadius;
  const ringCircleRef = useCircularProgressRef(circumference);

  // Forward clicks outside the pill/card bounds when running in a transparent window.
  useEffect(() => {
    if (!transparentCapable || !desktop?.miniPlayer) return;
    const api = desktop.miniPlayer;
    const setIgnore = (ignore: boolean) => {
      if (ignoringRef.current === ignore) return;
      ignoringRef.current = ignore;
      api.setIgnoreMouseEvents(ignore);
    };
    const onMove = (e: MouseEvent) => {
      if (isDraggingRef.current) return;
      const el = surfaceRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      setIgnore(!inside);
      setHovered((prev) => (prev === inside ? prev : inside));
    };
    window.addEventListener('mousemove', onMove);
    return () => {
      window.removeEventListener('mousemove', onMove);
      api.setIgnoreMouseEvents(false);
    };
  }, [transparentCapable, cardExpanded]);

  useEffect(
    () => () => {
      if (volHudTimerRef.current) clearTimeout(volHudTimerRef.current);
    },
    [],
  );

  const level = muted ? 0 : exclusiveActive ? 1 : volume;
  const volPct = `${Math.round(level * 100)}%`;
  const artSmall = nowPlaying?.artworkUrl ? sizedArtwork(nowPlaying.artworkUrl, 136) : null;
  const artBackdrop = nowPlaying?.artworkUrl ? highestArtwork(nowPlaying.artworkUrl) : null;

  const pillOpen = hovered || (settings.lyrics && settings.pillExtended);
  const lyricsMode = cardExpanded && settings.lyrics && hasTrack;
  const hideChrome = lyricsMode && settings.lyricsAutohide && !hovered;
  const transparentLyricsCard = lyricsMode && settings.transparentLyrics && transparentCapable;

  const handleLyricsWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (exclusiveActive) return;
    const nextVol = nextVolumeFromWheel(usePlayer.getState().volume, e.deltaY);
    setVolume(nextVol);
    setVolHud(Math.round(nextVol * 100));
    if (volHudTimerRef.current) clearTimeout(volHudTimerRef.current);
    volHudTimerRef.current = setTimeout(() => setVolHud(null), 1200);
  };

  if (!cardExpanded) {
    return (
      <div className="flex h-screen w-screen items-center justify-end p-[2px] select-none">
        <div
          ref={surfaceRef}
          data-full-screen
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          {...dragHandlers}
          onDoubleClick={(e) => {
            if (!isInteractiveTarget(e.target)) void exit();
          }}
          className={`relative isolate flex h-[56px] items-center gap-2.5 overflow-hidden rounded-full bg-[#121212] pr-2 pl-2 text-primary shadow-[0_8px_24px_rgb(0_0_0/0.45)] ring-1 ring-white/15 backdrop-blur-xl transition-[width] duration-200 ease-out ${
            pillOpen ? 'w-[316px]' : 'w-[216px]'
          }`}
        >
          <MeshBackdrop
            artworkUrl={nowPlaying?.artworkUrl ?? null}
            playing={playing}
            active
            variant={fullScreenTheme}
          />
          {/* Circular artwork inside progress ring */}
          <button
            type="button"
            onDoubleClick={() => void exit()}
            onClick={() => (hasTrack ? togglePlay() : void exit())}
            aria-label={hasTrack ? (playing ? 'Pause' : 'Play') : 'Open full window'}
            title={`Click to play/pause · Double-click for full window (${miniHint})`}
            className="relative grid size-10 flex-none place-items-center rounded-full"
          >
            <svg className="pointer-events-none absolute inset-0 -rotate-90" width="40" height="40" viewBox="0 0 40 40">
              <circle
                cx="20"
                cy="20"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.16"
                strokeWidth="2"
              />
              <circle
                ref={ringCircleRef}
                cx="20"
                cy="20"
                r={ringRadius}
                fill="none"
                stroke="var(--keyColor, #fa586a)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference}
              />
            </svg>
            <span className="size-8 overflow-hidden rounded-full bg-quinary">
              {artSmall ? (
                <img src={artSmall} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
              ) : (
                <span className="grid size-full place-items-center text-tertiary">
                  <Music size={14} />
                </span>
              )}
            </span>
          </button>

          {/* Song metadata or live single-line lyric */}
          <div className="min-w-0 flex-1">
            {settings.lyrics && lyricsState.activeText ? (
              <>
                <p className="truncate type-callout-emphasized text-primary">{lyricsState.activeText}</p>
                {((showTranslation && extras.trans[lyricsState.activeIndex]) ||
                  (showRomanization && extras.roman[lyricsState.activeIndex])) && (
                  <p className="truncate type-footnote text-secondary">
                    {(showTranslation && extras.trans[lyricsState.activeIndex]) ||
                      extras.roman[lyricsState.activeIndex]}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="truncate type-callout-emphasized text-primary">
                  {nowPlaying?.title || 'Nothing playing'}
                </p>
                <p className="truncate type-footnote text-secondary">
                  {nowPlaying?.artist || 'BitChord'}
                </p>
              </>
            )}
          </div>

          {/* Hover controls */}
          <div
            data-no-drag
            className={`flex flex-none items-center gap-0.5 transition-opacity duration-150 ${
              hovered ? 'opacity-100' : 'pointer-events-none w-0 overflow-hidden opacity-0'
            }`}
          >
            <button
              type="button"
              disabled={!hasTrack}
              onClick={previous}
              aria-label="Previous"
              className="grid size-6 place-items-center rounded-full text-secondary hover:bg-quinary hover:text-primary disabled:opacity-35"
            >
              <BackwardIcon size={15} />
            </button>
            <button
              type="button"
              disabled={!hasTrack}
              onClick={togglePlay}
              aria-label={playing ? 'Pause' : 'Play'}
              className="grid size-7 place-items-center rounded-full bg-primary text-page hover:scale-105 disabled:opacity-35"
            >
              {loading ? <PillLoader size={14} /> : <PlayPauseIcon playing={playing} size={16} />}
            </button>
            <button
              type="button"
              disabled={!hasTrack || !hasNext}
              onClick={next}
              aria-label="Next"
              className="grid size-6 place-items-center rounded-full text-secondary hover:bg-quinary hover:text-primary disabled:opacity-35"
            >
              <ForwardIcon size={15} />
            </button>
            <button
              type="button"
              onClick={() => void updateSettings({ lyrics: !settings.lyrics })}
              aria-label="Lyrics"
              title="Toggle lyrics"
              className={`grid size-6 place-items-center rounded-full hover:bg-quinary ${
                settings.lyrics ? 'text-key' : 'text-secondary hover:text-primary'
              }`}
            >
              <MicVocal size={13} />
            </button>
            <button
              type="button"
              onClick={() => void setCardExpanded(true)}
              aria-label="Expand card"
              title="More"
              className="grid size-6 place-items-center rounded-full text-secondary hover:bg-quinary hover:text-primary"
            >
              {cardOpensUp ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            <button
              type="button"
              onClick={() => desktop?.windowControls?.close()}
              aria-label="Close"
              title="Close"
              className="grid size-6 place-items-center rounded-full text-secondary hover:bg-red hover:text-white"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen items-center justify-end p-[2px] select-none">
      <div
        ref={surfaceRef}
        data-full-screen
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        {...dragHandlers}
        onDoubleClick={(e) => {
          if (!isInteractiveTarget(e.target)) void exit();
        }}
        className={`relative isolate flex h-[256px] w-[316px] flex-col overflow-hidden rounded-[22px] text-primary transition-colors duration-200 ${
          transparentLyricsCard
            ? 'bg-transparent ring-0'
            : 'bg-[#121212] shadow-[0_14px_34px_rgb(0_0_0/0.55)] ring-1 ring-white/15'
        }`}
      >
        {!transparentLyricsCard && (
          <MeshBackdrop
            artworkUrl={nowPlaying?.artworkUrl ?? null}
            playing={playing}
            active
            variant={fullScreenTheme}
          />
        )}

        {/* Blurred cover art backdrop */}
        {!transparentLyricsCard && settings.coverBg && artBackdrop && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <img
              src={artBackdrop}
              alt=""
              referrerPolicy="no-referrer"
              style={{
                filter: `blur(${settings.coverBlur * 2}px)`,
                opacity: settings.coverOpacity / 100,
              }}
              className="size-full scale-110 object-cover"
            />
            <div className="absolute inset-0 bg-black/45" />
          </div>
        )}

        {/* Header (auto-hides in lyrics mode when configured) */}
        <header
          className={`relative z-10 flex h-[46px] flex-none items-center justify-between px-4 transition-all duration-200 ${
            hideChrome ? 'pointer-events-none -translate-y-3 opacity-0' : 'translate-y-0 opacity-100'
          } ${transparentLyricsCard && !hideChrome ? 'bg-black/45 backdrop-blur-md' : ''}`}
        >
          <div className="min-w-0 pr-2">
            {source?.title ? (
              <>
                <p className="truncate text-[10px] leading-tight text-tertiary">Playing from</p>
                <p className="truncate type-callout-emphasized text-primary">{source.title}</p>
              </>
            ) : (
              <p className="truncate type-callout-emphasized text-secondary">Now Playing</p>
            )}
          </div>

          <div data-no-drag className="flex flex-none items-center gap-0.5">
            <button
              type="button"
              disabled={!hasTrack}
              onClick={() => void updateSettings({ lyrics: !settings.lyrics })}
              aria-label="Lyrics"
              title="Lyrics"
              className={`grid size-7 place-items-center rounded-full transition-colors hover:bg-white/10 disabled:opacity-35 ${
                settings.lyrics ? 'text-key' : 'text-secondary hover:text-primary'
              }`}
            >
              <MicVocal size={14} />
            </button>
            <button
              type="button"
              onClick={() => void setPinned(!snapshot.pinned)}
              aria-label={snapshot.pinned ? 'Unpin' : 'Keep on top'}
              title={snapshot.pinned ? 'Unpin from top' : 'Keep on top'}
              className={`grid size-7 place-items-center rounded-full transition-colors hover:bg-white/10 ${
                snapshot.pinned ? 'text-primary' : 'text-secondary hover:text-primary'
              }`}
            >
              {snapshot.pinned ? <Pin size={14} /> : <PinOff size={14} />}
            </button>
            <button
              type="button"
              onClick={() => void exit()}
              aria-label={`Full window (${miniHint})`}
              title={`Full window (${miniHint})`}
              className="grid size-7 place-items-center rounded-full text-secondary transition-colors hover:bg-white/10 hover:text-primary"
            >
              <Maximize2 size={14} />
            </button>
            <button
              type="button"
              onClick={() => void setCardExpanded(false)}
              aria-label="Collapse card"
              title="Collapse"
              className="grid size-7 place-items-center rounded-full text-secondary transition-colors hover:bg-white/10 hover:text-primary"
            >
              {cardOpensUp ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            </button>
          </div>
        </header>

        {/* Body: Lyrics mode OR Standard expanded card */}
        {lyricsMode ? (
          <div className="relative z-10 flex min-h-0 flex-1 flex-col">
            <MiniLyricsBody
              lyricsState={lyricsState}
              extras={extras}
              transparentShadow={transparentLyricsCard}
              highlightMode={transparentLyricsCard && settings.lyricsAutohide}
              darkBackdrop={!transparentLyricsCard}
              showToggles={!hideChrome}
              onDoubleClickExit={() => void exit()}
            />

            {/* Right-edge scroll volume zone */}
            <div
              data-no-drag
              onWheel={handleLyricsWheel}
              title="Scroll to adjust volume"
              className="absolute top-2 right-0 bottom-12 z-20 flex w-7 items-start justify-center pt-2"
            >
              {volHud !== null && (
                <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {volHud}%
                </span>
              )}
            </div>

            {/* Bottom floating control capsule (auto-hides on leave) */}
            <div
              data-no-drag
              className={`mx-2 mb-2 flex h-12 flex-none items-center gap-2 rounded-full px-2.5 transition-all duration-200 ${
                hideChrome
                  ? 'pointer-events-none translate-y-4 opacity-0'
                  : 'translate-y-0 opacity-100'
              } ${
                transparentLyricsCard
                  ? 'bg-black/60 ring-1 ring-white/15 backdrop-blur-md'
                  : 'bg-black/35 ring-1 ring-white/12 backdrop-blur-md'
              }`}
            >
              <span className="size-7 flex-none overflow-hidden rounded-full bg-quinary">
                {artSmall ? (
                  <img src={artSmall} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
                ) : (
                  <span className="grid size-full place-items-center text-tertiary">
                    <Music size={12} />
                  </span>
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold text-white">{nowPlaying?.title}</p>
                <p className="truncate text-[10.5px] text-white/65">{nowPlaying?.artist}</p>
              </div>
              <button
                type="button"
                onClick={previous}
                aria-label="Previous"
                className="grid size-7 place-items-center rounded-full text-white/75 hover:text-white"
              >
                <BackwardIcon size={16} />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="grid size-8 place-items-center rounded-full bg-white text-black"
              >
                {loading ? <PillLoader size={15} /> : <PlayPauseIcon playing={playing} size={18} />}
              </button>
              <button
                type="button"
                disabled={!hasNext}
                onClick={next}
                aria-label="Next"
                className="grid size-7 place-items-center rounded-full text-white/75 hover:text-white disabled:opacity-35"
              >
                <ForwardIcon size={16} />
              </button>
            </div>
          </div>
        ) : (
          <div className="relative z-10 flex flex-1 flex-col justify-between px-[18px] pb-3.5">
            {/* Artwork + metadata + like */}
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                disabled={!hasTrack}
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="relative size-[68px] flex-none overflow-hidden rounded-[10px] bg-quinary shadow-[0_6px_16px_rgb(0_0_0/0.35)] transition-transform active:scale-95"
              >
                {artSmall ? (
                  <img src={artSmall} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
                ) : (
                  <div className="grid size-full place-items-center text-tertiary">
                    <Music size={24} />
                  </div>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="truncate text-[14.5px] font-semibold text-primary">
                    {nowPlaying?.title || 'Nothing playing'}
                  </p>
                  {track?.explicit && <ExplicitBadge size={11} />}
                </div>
                <p className="truncate text-[12px] text-secondary">{nowPlaying?.artist || ''}</p>
                {track?.album?.name && (
                  <p className="truncate text-[11px] text-tertiary">{track.album.name}</p>
                )}
              </div>

              <div data-no-drag>
                <FavoriteButton
                  videoId={nowPlaying?.videoId ?? null}
                  size={17}
                  className="grid size-8 place-items-center rounded-full text-secondary hover:bg-white/10 hover:text-primary"
                />
              </div>
            </div>

            {/* Seek bar */}
            <CardSeekBar />

            {/* Transport row */}
            <div data-no-drag className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Shuffle"
                aria-pressed={shuffle}
                className={`relative grid size-8 place-items-center rounded-full hover:bg-white/10 ${
                  shuffle ? 'text-key' : 'text-secondary hover:text-primary'
                }`}
              >
                <ShuffleIcon size={20} />
              </button>
              <button
                type="button"
                disabled={!hasTrack}
                onClick={previous}
                aria-label="Previous"
                className="grid size-8 place-items-center rounded-full text-secondary hover:text-primary disabled:opacity-35"
              >
                <BackwardIcon size={22} />
              </button>
              <button
                type="button"
                disabled={!hasTrack}
                onClick={togglePlay}
                aria-label={loading ? 'Loading' : playing ? 'Pause' : 'Play'}
                className="grid size-11 place-items-center rounded-full bg-primary text-page transition-transform hover:scale-105 active:scale-95 disabled:opacity-35"
              >
                {loading ? <PillLoader size={20} /> : <PlayPauseIcon playing={playing} size={24} />}
              </button>
              <button
                type="button"
                disabled={!hasTrack || !hasNext}
                onClick={next}
                aria-label="Next"
                className="grid size-8 place-items-center rounded-full text-secondary hover:text-primary disabled:opacity-35"
              >
                <ForwardIcon size={22} />
              </button>
              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat'}
                aria-pressed={repeat !== 'off'}
                className={`relative grid size-8 place-items-center rounded-full hover:bg-white/10 ${
                  repeat !== 'off' ? 'text-key' : 'text-secondary hover:text-primary'
                }`}
              >
                {repeat === 'one' ? <RepeatOneIcon size={20} /> : <RepeatIcon size={20} />}
              </button>
            </div>

            {/* Volume slider */}
            <div data-no-drag className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={exclusiveActive}
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="grid size-6 flex-none place-items-center rounded-full text-secondary hover:text-primary disabled:opacity-35"
              >
                <VolumeIcon level={level} size={16} />
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={level}
                disabled={exclusiveActive}
                aria-label="Volume"
                style={{ '--fill': volPct } as CSSProperties}
                onChange={(e) => setVolume(Number(e.currentTarget.value))}
                className={`h-5 w-full cursor-pointer appearance-none bg-transparent disabled:opacity-45 ${rangeLook}`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function VideoPipView() {
  const snapshot = useMiniPlayer((s) => s.snapshot);
  const { exit, setPinned, setGhostMode } = useMiniPlayer.getState();
  const miniHint = useMiniShortcutHint();

  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const video = useHasVideo(nowPlaying?.videoId);
  const status = usePlayer((s) => s.status);
  const playing = status === 'playing';
  const loading = status === 'loading' || status === 'buffering';
  const hasNext = usePlayer(
    (s) => s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0),
  );
  const { togglePlay, next, previous } = usePlayer.getState();
  const { hovered, setHovered, hoverHandlers } = useWindowHover();
  const { dragHandlers } = useMiniWindowDrag();
  const ghostMode = Boolean(snapshot.ghostMode);

  useEffect(() => {
    if (ghostMode) setHovered(false);
  }, [ghostMode, setHovered]);

  // Sync window aspect ratio to the natural dimensions of the playing music video.
  useEffect(() => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const el = getVideoElement();
    const syncAspect = () => {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        api.setAspectRatio(el.videoWidth / el.videoHeight);
      }
    };
    syncAspect();
    el.addEventListener('loadedmetadata', syncAspect);
    el.addEventListener('resize', syncAspect);
    return () => {
      el.removeEventListener('loadedmetadata', syncAspect);
      el.removeEventListener('resize', syncAspect);
    };
  }, [nowPlaying?.videoId, video]);

  const artSrc = nowPlaying?.artworkUrl ? highestArtwork(nowPlaying.artworkUrl) : null;

  return (
    <div
      className={`relative h-screen w-screen overflow-hidden bg-black text-white select-none ${
        ghostMode ? 'pointer-events-none opacity-85' : ''
      }`}
      {...dragHandlers}
      onPointerEnter={hoverHandlers.onPointerEnter}
      onPointerLeave={hoverHandlers.onPointerLeave}
      onPointerMove={(e) => {
        hoverHandlers.onPointerMove();
        dragHandlers.onPointerMove(e);
      }}
      onDoubleClick={(e) => {
        if (!isInteractiveTarget(e.target)) void exit();
      }}
    >
      {video ? (
        <VideoSurface fit="contain" mode="full" className="pointer-events-none size-full" />
      ) : artSrc ? (
        <img
          src={artSrc}
          alt=""
          referrerPolicy="no-referrer"
          className="pointer-events-none size-full object-contain"
        />
      ) : (
        <div className="grid size-full place-items-center text-white/35">
          <Music size={40} />
        </div>
      )}

      {/* Hover overlay */}
      <div
        className={`pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/60 transition-opacity duration-200 ${
          hovered && !ghostMode ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Top-right controls */}
      <div
        data-no-drag
        className={`absolute top-2.5 right-2.5 z-20 flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-1 ring-1 ring-white/15 backdrop-blur-md transition-opacity duration-200 ${
          hovered && !ghostMode ? 'opacity-100' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            const next = !ghostMode;
            void setGhostMode(next);
            if (next) toast('Ghost Mode aktif — tekan Ctrl+Alt+G atau klik ikon Tray untuk keluar');
          }}
          aria-label="Ghost mode (click-through)"
          aria-pressed={ghostMode}
          title="Ghost mode: click-through (Ctrl+Alt+G or click Tray icon to unlock)"
          className={`grid size-7 place-items-center rounded-full hover:bg-white/15 ${
            ghostMode ? 'text-key' : 'text-white/80 hover:text-white'
          }`}
        >
          <Ghost size={14} />
        </button>
        <button
          type="button"
          onClick={() => void setPinned(!snapshot.pinned)}
          aria-label={snapshot.pinned ? 'Unpin' : 'Keep on top'}
          title={snapshot.pinned ? 'Unpin from top' : 'Keep on top'}
          className="grid size-7 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
        >
          {snapshot.pinned ? <Pin size={14} /> : <PinOff size={14} />}
        </button>
        <button
          type="button"
          onClick={() => void exit()}
          aria-label={`Full window (${miniHint})`}
          title={`Full window (${miniHint})`}
          className="grid size-7 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
        >
          <Maximize2 size={14} />
        </button>
        <button
          type="button"
          onClick={() => desktop?.windowControls?.close()}
          aria-label="Close"
          title="Close"
          className="grid size-7 place-items-center rounded-full text-white/80 hover:bg-red hover:text-white"
        >
          <X size={14} />
        </button>
      </div>

      {/* Center transport */}
      <div
        data-no-drag
        className={`absolute top-1/2 left-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-4 rounded-full bg-black/50 px-4 py-2 ring-1 ring-white/15 backdrop-blur-md transition-opacity duration-200 ${
          hovered && !ghostMode ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <button
          type="button"
          onClick={previous}
          aria-label="Previous"
          className="grid size-8 place-items-center rounded-full text-white/85 hover:text-white"
        >
          <BackwardIcon size={22} />
        </button>
        <button
          type="button"
          onClick={togglePlay}
          aria-label={loading ? 'Loading' : playing ? 'Pause' : 'Play'}
          className="grid size-10 place-items-center rounded-full bg-white text-black transition-transform hover:scale-105"
        >
          {loading ? <PillLoader size={18} /> : <PlayPauseIcon playing={playing} size={22} />}
        </button>
        <button
          type="button"
          disabled={!hasNext}
          onClick={next}
          aria-label="Next"
          className="grid size-8 place-items-center rounded-full text-white/85 hover:text-white disabled:opacity-35"
        >
          <ForwardIcon size={22} />
        </button>
      </div>

      <MiniSeekStrip className={hovered && !ghostMode ? 'opacity-100' : 'opacity-0 transition-opacity duration-200'} />
      {!ghostMode && <MiniResizeHandles hovered={hovered} />}
    </div>
  );
}

/** Desktop compact miniplayer window (Strip, Pill/Card, or Video Picture-in-Picture). */
export function MiniPlayer() {
  const mode = useMiniPlayer((s) => s.snapshot.mode);
  if (mode === 'video') return <VideoPipView />;
  if (mode === 'pill') return <PillAndCardView />;
  return <StripView />;
}

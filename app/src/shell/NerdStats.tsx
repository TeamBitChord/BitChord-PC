import { tr } from '@/i18n';
import { useEffect, useReducer, useState } from 'react';
import { useUpgrades } from '@/addons/upgrade';
import { getCachedExclusiveCapabilities, useDesktopSettings } from '@/desktop';
import { useParty } from '@/party/listenTogether';
import type { AutoDJSnapshot } from '@/playback/automix';
import type { analyzer as Analyzer } from '@/playback/automix/analysis/analyzer';
import type { NowPlaying } from '@/state/player';
import { usePlayer } from '@/state/player';

/**
 * Stats for nerds, under the artist in the full-screen player (the phone's
 * SleeveNerdStats): the stream as it plays, and under it, dimmer, what
 * Automix is doing. Nothing at all while the setting is off.
 */
export function NerdStats() {
  const show = usePlayer((s) => s.showNerdStats);
  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const automix = usePlayer((s) => s.automix);
  const exclusive = usePlayer((s) => s.exclusiveState);
  const desktopSettings = useDesktopSettings();
  const bitPerfectPref = Boolean(desktopSettings.data?.bitPerfectAudio);
  const upgrading = useUpgrades((s) => !!nowPlaying && s.upgrading.includes(nowPlaying.videoId));
  if (!show || !nowPlaying) return null;
  const stream = describeStream(nowPlaying);
  const caps = getCachedExclusiveCapabilities();
  const exclusiveLine = exclusive?.active
    ? [
        'Bit-Perfect WASAPI',
        exclusive.outputBitDepth ? `${exclusive.outputBitDepth}-bit` : null,
        exclusive.outputSampleRateHz ? `${+(exclusive.outputSampleRateHz / 1000).toFixed(1)} kHz` : null,
        exclusive.latencyMs ? `${exclusive.latencyMs.toFixed(1)} ms` : null,
        exclusive.deviceName || null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;
  return (
    // The phone's shadow: free on the dark mesh, and what keeps it legible over a bright music video.
    <div className="mt-1 flex min-w-0 flex-col gap-px type-[500_11px/14px] tabular-nums [text-shadow:0_1px_4px_rgb(0_0_0/0.55)]">
      <span className="truncate text-secondary">
        {stream ?? tr("Measuring the stream…")}
        {/* The phone's "Upgrading Quality": a second look is running on the addons. */}
        {upgrading && (bitPerfectPref ? tr(" · Upgrading To Bit-Perfect…") : tr(" · Upgrading quality…"))}
      </span>
      {exclusiveLine && <span className="truncate text-emerald-300/85">{exclusiveLine}</span>}
      {automix && <AutomixLine videoId={nowPlaying.videoId} />}
    </div>
  );
}

/** "Opus · 48 kHz · 141 kbps · Stereo · itag 251 · VISIONOS direct", as much as is known. */
export function describeStream(np: NowPlaying): string | null {
  const s = np.stream;
  if (!s) return null;
  const parts = [
    s.codec,
    s.bitDepth ? `${s.bitDepth}-bit` : null,
    s.sampleRateHz ? `${+(s.sampleRateHz / 1000).toFixed(1)} kHz` : null,
    s.bitrateKbps ? `${s.bitrateKbps} kbps` : null,
    s.channels ? ({ 1: 'Mono', 2: tr("Stereo") } as Record<number, string>)[s.channels] ?? tr("{0} channels", s.channels) : null,
    s.itag ? `itag ${s.itag}` : null,
    // Local Storage download, an addon by name ("Unified addon"), or YouTube by client and mode.
    s.mode === 'local' ? tr("Local Storage") : s.mode === 'addon' ? tr("{0} addon", s.client) : `${s.client} ${s.mode}`,
  ];
  return parts.filter(Boolean).join(' · ');
}

/** Automix's line: both songs' analysis while it waits, the blend once one is planned. Both sides always named. */
function AutomixLine({ videoId }: { videoId: string }) {
  const state = usePlayer((s) => s.automixState);
  const nextInQueue = usePlayer((s) => s.queue[s.index + 1]?.track.videoId ?? null);
  const inParty = useParty((s) => !!s.code);
  const analyzer = useAnalyzer();

  let text: string;
  if (inParty) text = tr("Automix: stopped in Listen Together");
  else if (state?.state === 'scheduled' && state.plan) text = describeBlend(state);
  else if (state?.loop) text = tr("Automix · loop mix ready · {0}", describeLoop(state));
  else {
    // This song is read where it will be mixed out (its ending's grid), the next where it comes in (its opening's).
    const label = (id: string | null, outgoing: boolean) => {
      if (!id || !analyzer) return 'waiting';
      const a = analyzer.get(id);
      if (a) {
        const g = outgoing && a.tailGrid !== undefined ? a.tailGrid : a.bpm ? { bpm: a.bpm, gridConfidence: a.gridConfidence } : null;
        const key = a.camelot ? ` ${a.camelot.num}${a.camelot.letter}` : '';
        const video = a.musicVideo ? tr(", music video: no loop") : '';
        if (!g) return tr("analysed (no beat{0}{1})", key, video);
        const grid = g.gridConfidence >= 0.2 ? tr("grid {0}", g.gridConfidence.toFixed(2)) : tr("weak grid {0}", g.gridConfidence.toFixed(2));
        return tr("analysed ({0} BPM{1}, {2}{3})", Math.round(g.bpm), key, grid, video);
      }
      const status = analyzer.statusOf(id);
      return status === 'analyzing' ? 'analysing…' : status === 'error' ? 'failed' : 'waiting';
    };
    const next = state?.nextKey ?? nextInQueue;
    text = tr("Automix · this song: {0} · next: {1}", label(videoId, true), next ? label(next, false) : 'none');
  }
  // Dimmer than the stream line: that one describes the audio, this one the app.
  return <span className="truncate text-tertiary">{text}</span>;
}

/** "out 4-bar loop, clear by lyrics · in 2-bar, clear by mask · 111 → 85 BPM over 11 bars". */
function describeLoop(state: AutoDJSnapshot): string {
  const l = state.loop!;
  const from = Math.round(l.out.bpm);
  const to = Math.round(l.in.bpm / l.fold);
  const tempo = from === to ? `${from} BPM` : tr("{0} → {1} BPM over {2} bars", from, to, l.rampBars);
  const fold = l.fold === 1 ? '' : l.fold > 1 ? tr(" (next in double time)") : tr(" (next in half time)");
  const side = (p: typeof l.out) => tr("{0}-bar, clear by {1}", p.bars, p.checkedBy);
  return tr("out {0} · in {1} · {2}{3}", side(l.out), side(l.in), tempo, fold);
}

function describeBlend(state: AutoDJSnapshot): string {
  const plan = state.plan!;
  const when =
    state.startsInSec !== null && state.startsInSec > 0 ? tr("in {0} s", Math.ceil(state.startsInSec)) : 'now';
  if (plan.style === 'loop' && state.loop) {
    return `Automix · ${state.startsInSec !== null && state.startsInSec > 0 ? tr("loop mix {0}", when) : 'looping'} · ${describeLoop(state)}`;
  }
  if (plan.style === 'crossfade') return tr("Automix · crossfading {0} · {1} s · {2}", when, Math.round(plan.durationSec), plan.reason ?? tr("no beat match"));
  const bars = state.beatSec ? Math.round(plan.durationSec / (4 * state.beatSec)) : null;
  if (plan.style === 'filter') return tr("Automix · filter mix {0} · {1} · {2}", when, bars ? tr("{0} bars", bars) : `${plan.durationSec.toFixed(1)} s`, plan.reason);
  const stretch = Math.abs(plan.rate - 1) < 0.0005 ? tr("same tempo") : tr("next at {0}×", plan.rate.toFixed(3));
  return tr("Automix · mixing {0} · {1} · {2}", when, bars ? tr("{0} bars", bars) : `${plan.durationSec.toFixed(1)} s`, stretch);
}

/** The analysis queue, once the Automix code is loaded; re-renders as its statuses change. */
function useAnalyzer(): typeof Analyzer | null {
  const [instance, setInstance] = useState<typeof Analyzer | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let live = true;
    void import('@/playback/automix/analysis/analyzer').then(({ analyzer }) => {
      if (!live) return;
      setInstance(analyzer);
      unsubscribe = analyzer.subscribe(bump);
    });
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, []);
  return instance;
}

/**
 * The stretch of the seek bar the next Automix blend covers (the phone's
 * transitionWindow): brighter than the unplayed track, under the played
 * fill, feathered at both ends because a blend has no hard edge in time.
 * Once the blend runs it steps aside for the fill's own beat pulse
 * (useScrubber). Place it inside the bar's track, before the fill.
 */
export function MixWindowHighlight() {
  const mix = usePlayer((s) => s.automixState?.window ?? null);
  const startsIn = usePlayer((s) => s.automixState?.startsInSec ?? null);
  const videoId = usePlayer((s) => s.nowPlaying?.videoId);
  const duration = usePlayer((s) => s.nowPlaying?.durationSec ?? 0);
  const automix = usePlayer((s) => s.automix);
  // The last window stays drawn while it fades out.
  const [shown, setShown] = useState(mix);
  useEffect(() => {
    if (mix) setShown(mix);
  }, [mix]);
  const visible = automix && !!mix && mix.videoId === videoId && duration > 0;
  const w = shown;
  if (!w || duration <= 0) return null;
  const left = Math.max(0, Math.min(1, w.startSec / duration));
  const right = Math.max(left, Math.min(1, w.endSec / duration));
  // once the blend runs, the bar's own fill covers it and breathes on the beat (useScrubber)
  const blending = startsIn !== null && startsIn <= 0;
  return (
    <div
      className="pointer-events-none absolute inset-y-0 transition-opacity duration-500"
      style={{ left: `${left * 100}%`, width: `${(right - left) * 100}%`, opacity: visible && !blending ? 1 : 0 }}
      aria-hidden="true"
    >
      <div
        className="size-full bg-tertiary"
        style={{
          maskImage: 'linear-gradient(to right, transparent, #000 30%, #000 70%, transparent)',
        }}
      />
    </div>
  );
}

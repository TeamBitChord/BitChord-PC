/**
 * How loud the music is right now, for visuals that breathe with it.
 *
 * Playback runs straight from the `<audio>` element to the OS mixer, so there is
 * no graph to listen on. `captureStream()` copies the element's output into a
 * MediaStream that a detached AnalyserNode can read: nothing is inserted in the
 * audio path, and nothing new is sent to the speakers.
 *
 * Bit-Perfect output bypasses the element, and a phone playing through BitChord
 * Connect has no local element, so both leave the level at 0.
 *
 * Callers subscribe while their visual is on screen and unsubscribe when it
 * isn't; the loop only exists in between.
 */
import { getAudio } from '@/state/player';

type Capturable = HTMLAudioElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

/** A hit reaches full height in about this long... */
const ATTACK_SEC = 0.12;
/** ...and a decay takes about this long to sink back. */
const RELEASE_SEC = 0.4;

/**
 * Loudness is only useful to a visual as a range it rarely reaches the top of, so the
 * band average is scaled down and then curved: ordinary playing sits low, and a chorus
 * lifts the backdrop rather than pinning it.
 */
const GAIN = 1.15;
const CURVE = 1.5;

const LOW_BAND_HZ = 250;
const HIGH_BAND_HZ = 4000;

const listeners = new Set<(energy: number) => void>();

let context: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let source: MediaStreamAudioSourceNode | null = null;
let bins: Uint8Array<ArrayBuffer> | null = null;
let tapped: HTMLAudioElement | null = null;
let smoothed = 0;
let lastSec = 0;
let frame = 0;

function ensureContext(): AudioContext | null {
  if (context) return context;
  const Ctor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    context = new Ctor({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
  return context;
}

function releaseTap() {
  source?.disconnect();
  analyser?.disconnect();
  source = null;
  analyser = null;
  bins = null;
  tapped = null;
}

/** Re-taps when the deck in front changes, which is every track. */
function hasTap(): boolean {
  const audio = getAudio() as Capturable | null;
  if (analyser && audio === tapped) return true;
  releaseTap();
  if (!audio) return false;
  const stream = audio.captureStream?.() ?? audio.mozCaptureStream?.();
  const ctx = stream ? ensureContext() : null;
  if (!stream || !ctx) return false;

  const node = ctx.createMediaStreamSource(stream);
  const meter = ctx.createAnalyser();
  meter.fftSize = 2048;
  // The analyser averages a little; the attack/release below is what makes a
  // hit snap up and a decay sink slowly.
  meter.smoothingTimeConstant = 0.3;
  node.connect(meter);

  tapped = audio;
  source = node;
  analyser = meter;
  bins = new Uint8Array(meter.frequencyBinCount);
  void ctx.resume().catch(() => undefined);
  return true;
}

/** The weighted band average, 0..1. Bass carries it: that is the part people see as a pulse. */
function measure(): number {
  if (!analyser || !bins) return 0;
  analyser.getByteFrequencyData(bins);
  const binHz = analyser.context.sampleRate / 2 / bins.length;
  const low = Math.max(1, Math.min(bins.length, Math.round(LOW_BAND_HZ / binHz)));
  const high = Math.max(low, Math.min(bins.length, Math.round(HIGH_BAND_HZ / binHz)));
  let bass = 0;
  let full = 0;
  for (let i = 0; i < low; i++) bass += bins[i]!;
  for (let i = 0; i < high; i++) full += bins[i]!;
  const raw = (bass / low / 255) * 0.7 * GAIN + (full / high / 255) * 0.3 * GAIN;
  return Math.min(1, raw ** CURVE);
}

function tick(nowMs: number) {
  frame = 0;
  const now = nowMs / 1000;
  const dt = Math.min(0.1, Math.max(0.001, now - lastSec));
  lastSec = now;

  const target = document.hidden || !hasTap() ? 0 : measure();
  const tau = target > smoothed ? ATTACK_SEC : RELEASE_SEC;
  smoothed += (target - smoothed) * (1 - Math.exp(-dt / tau));
  if (!target && smoothed < 0.001) smoothed = 0;

  for (const listener of listeners) listener(smoothed);
  if (listeners.size) frame = requestAnimationFrame(tick);
}

/** Calls `onEnergy` with a smoothed 0..1 level every frame until unsubscribed. */
export function subscribeEnergy(onEnergy: (energy: number) => void): () => void {
  listeners.add(onEnergy);
  lastSec = performance.now() / 1000;
  onEnergy(smoothed);
  if (!frame) frame = requestAnimationFrame(tick);
  return () => {
    listeners.delete(onEnergy);
    if (listeners.size) return;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    smoothed = 0;
    releaseTap();
  };
}

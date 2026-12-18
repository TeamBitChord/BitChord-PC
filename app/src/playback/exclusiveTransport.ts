import { isLossless } from '@/addons/format';
import type { ResolvedAddonStream } from '@/addons/resolve';
import { desktop, loadDesktopSettings, type ExclusiveAudioState, type ExclusiveStartResult } from '@/desktop';
import { probeAudioContainerBytes, type AudioContainerProbeResult } from '@/playback/audioContainerProbe';
import { fetchManifestAudio } from '@/playback/manifestFile';

export interface ExclusiveCallMeta {
  volume?: number;
  trackGeneration?: number;
}

let lastFallbackReason: string | null = null;
let activePlayheadGetter: (() => number | null) | null = null;

export function setActiveExclusivePlayhead(getter: (() => number | null) | null): void {
  activePlayheadGetter = getter;
}

export function getActiveExclusivePlayheadSec(): number | null {
  return activePlayheadGetter?.() ?? null;
}

export function getExclusiveFallbackReason(): string | null {
  return lastFallbackReason;
}

export function clearExclusiveFallbackReason(): void {
  lastFallbackReason = null;
}

export async function isExclusiveAudioRequested(): Promise<boolean> {
  if (!desktop?.exclusiveAudio) return false;
  const settings = await loadDesktopSettings();
  if (!settings?.bitPerfectAudio) {
    lastFallbackReason = null;
    return false;
  }
  const supported = await desktop.exclusiveAudio.supported().catch(() => false);
  return supported;
}

export async function releaseExclusiveSession(): Promise<void> {
  await desktop?.exclusiveAudio?.stop().catch(() => {});
}

export async function startExclusiveForLocal(
  filePath: string,
  startSec: number,
  autoplay: boolean,
  meta: ExclusiveCallMeta = {},
): Promise<ExclusiveStartResult | null> {
  if (!desktop?.exclusiveAudio) return null;
  const result = await desktop.exclusiveAudio.start({
    path: filePath,
    startSec,
    paused: !autoplay,
    ...(typeof meta.volume === 'number' ? { volume: meta.volume } : {}),
    ...(typeof meta.trackGeneration === 'number' ? { trackGeneration: meta.trackGeneration } : {}),
  });
  lastFallbackReason = result && !result.ok ? result.fallbackReason || result.error || null : null;
  return result;
}

export function isEligibleAddonStreamForExclusive(resolved: ResolvedAddonStream): boolean {
  return isLossless(resolved.format) === true || resolved.transport === null;
}

export type PreparedExclusiveAddonPayload =
  | { url: string; probe?: null }
  | { bytes: Uint8Array; probe?: AudioContainerProbeResult };

/** Downloads/assembles lossless addon audio without touching hardware so current playback stays uninterrupted. */
export async function prepareExclusiveAddonPayload(
  resolved: ResolvedAddonStream,
  signal?: AbortSignal,
): Promise<PreparedExclusiveAddonPayload> {
  if (resolved.transport === null && /^https?:\/\//i.test(resolved.url)) {
    return { url: resolved.url, probe: null };
  }
  if (resolved.transport === 'dash' || resolved.transport === 'hls') {
    const assembled = await fetchManifestAudio(resolved.url, resolved.transport, resolved.format.codec, () => {}, signal);
    return { bytes: assembled.bytes, probe: assembled.probe };
  }
  const response = await fetch(resolved.url, { credentials: 'omit', signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { bytes, probe: probeAudioContainerBytes(bytes) };
}

export async function openExclusivePreparedPayload(
  payload: PreparedExclusiveAddonPayload,
  startSec: number,
  autoplay: boolean,
  isStillCurrent: () => boolean,
  meta: ExclusiveCallMeta = {},
): Promise<ExclusiveStartResult | null> {
  if (!desktop?.exclusiveAudio || !isStillCurrent()) return null;
  const startPayload = 'url' in payload ? { url: payload.url } : { bytes: payload.bytes };
  const result = await desktop.exclusiveAudio.start({
    ...startPayload,
    startSec,
    paused: !autoplay,
    ...(typeof meta.volume === 'number' ? { volume: meta.volume } : {}),
    ...(typeof meta.trackGeneration === 'number' ? { trackGeneration: meta.trackGeneration } : {}),
  });
  if (!isStillCurrent()) {
    if (result?.ok) await desktop.exclusiveAudio.stop().catch(() => {});
    return null;
  }
  lastFallbackReason = result && !result.ok ? result.fallbackReason || result.error || null : null;
  return result;
}

export async function startExclusiveForAddon(
  resolved: ResolvedAddonStream,
  startSec: number,
  autoplay: boolean,
  isStillCurrent: () => boolean,
  signal?: AbortSignal,
  meta: ExclusiveCallMeta = {},
): Promise<{ result: ExclusiveStartResult | null; probe: AudioContainerProbeResult | null }> {
  if (!desktop?.exclusiveAudio || !isEligibleAddonStreamForExclusive(resolved)) {
    return { result: null, probe: null };
  }
  const payload = await prepareExclusiveAddonPayload(resolved, signal);
  const result = await openExclusivePreparedPayload(payload, startSec, autoplay, isStillCurrent, meta);
  return { result, probe: payload.probe ?? null };
}

export function formatExclusiveSummary(state: ExclusiveAudioState): string {
  const khz = state.outputSampleRateHz / 1000;
  const rateLabel = Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
  const modeLabel = state.backend === 'asio' ? 'ASIO' : 'WASAPI Exclusive';
  return `${state.outputBitDepth}-bit / ${rateLabel} ${modeLabel}`;
}

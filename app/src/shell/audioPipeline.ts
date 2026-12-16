import { t } from '@/i18n';
import { fallbackExclusiveCapabilities } from '@/desktop';
import { qualityOf } from '@/shell/quality';
import type { AudioPipelineRuntime, NowPlaying } from '@/state/player';

export interface PipelineRow {
  label: string;
  value: string;
  accent?: 'good' | 'muted';
}

export type PipelineStageId = 'track' | 'decoder' | 'resampler' | 'dsp' | 'output';

export interface PipelineStage {
  id: PipelineStageId;
  title: string;
  rows: PipelineRow[];
}

export interface AudioPipelineModel {
  subtitle: string;
  stages: PipelineStage[];
}

export interface AudioPipelineInput {
  nowPlaying: Pick<NowPlaying, 'title' | 'stream' | 'format' | 'loudnessDb'> | null;
  upgrading: boolean;
  runtime: AudioPipelineRuntime;
  volume: number;
  muted: boolean;
  crossfadeSec: number;
  automix: boolean;
  automixBars: number;
  mixing: boolean;
  outputDeviceLabel: string | null;
  platform: string | null;
  isDesktop: boolean;
}

const LOSSLESS_CODECS = new Set(['FLAC', 'ALAC', 'WAV', 'PCM', 'AIFF', 'DSD', 'MLP', 'TRUEHD']);

export function formatSampleRate(hz: number | null | undefined): string {
  if (!hz || !Number.isFinite(hz) || hz <= 0) return '—';
  const khz = hz / 1000;
  return Number.isInteger(khz) ? t('{0}.0 kHz', { 0: khz }) : t('{0} kHz', { 0: khz.toFixed(1) });
}

export function formatChannels(channels: number | null | undefined): string {
  if (!channels || !Number.isFinite(channels) || channels <= 0) return '—';
  if (channels === 1) return t('Mono');
  if (channels === 2) return t('Stereo');
  return t('{0} (Surround)', { 0: channels });
}

function isLosslessCodec(codec: string | null | undefined, bitDepth: number | null | undefined): boolean {
  if (typeof bitDepth === 'number' && bitDepth > 0) return true;
  if (!codec) return false;
  return LOSSLESS_CODECS.has(codec.trim().toUpperCase());
}

function transportLabel(isDesktop: boolean, platform: string | null): string {
  if (!isDesktop) return t('Browser Audio');
  switch (platform) {
    case 'win32':
      return t('Electron · Windows');
    case 'darwin':
      return t('Electron · macOS');
    case 'linux':
      return t('Electron · Linux');
    default:
      return platform ? t('Electron · {0}', { 0: platform }) : t('Electron Desktop');
  }
}

function qualitySubtitle(input: AudioPipelineInput): string {
  const { nowPlaying, upgrading } = input;
  const stream = nowPlaying?.stream ?? null;
  if (upgrading && !stream) return t('Upgrading quality…');
  if (!stream) return t('Playback signal path');

  const tier = qualityOf(stream, upgrading);
  const tierName =
    tier === 'upgrading'
      ? 'Upgrading quality'
      : tier === 'dolby'
        ? 'Dolby Atmos'
        : tier === 'hi-res'
          ? 'Hi-Res Lossless'
          : tier === 'lossless'
            ? 'Lossless'
            : tier === 'high'
              ? 'High quality'
              : (stream.codec ?? 'Audio');

  const details: string[] = [];
  if (stream.bitDepth) details.push(`${stream.bitDepth}-bit`);
  else if (stream.codec && tierName !== stream.codec) details.push(stream.codec);
  if (stream.sampleRateHz) details.push(formatSampleRate(stream.sampleRateHz));

  return details.length > 0 ? `${tierName} · ${details.join(' · ')}` : tierName;
}

function bitExactVerdict(input: AudioPipelineInput): string {
  const { nowPlaying, runtime, volume, muted, mixing, platform } = input;
  const stream = nowPlaying?.stream ?? null;
  if (!stream) return '—';
  const ext = runtime.exclusive;
  if (ext?.active) {
    const caps = fallbackExclusiveCapabilities(platform);
    if (!isLosslessCodec(stream.codec, stream.bitDepth)) {
      return t('Pass-through (lossy {0} via {1})', { 0: stream.codec ?? 'source', 1: caps.backendLabel });
    }
    return t('Yes — {0} ({1}-bit · {2})', { 0: caps.backendLabel, 1: ext.outputBitDepth, 2: formatSampleRate(ext.outputSampleRateHz) });
  }
  if (!isLosslessCodec(stream.codec, stream.bitDepth)) {
    return t('No — lossy compressed source');
  }
  if (muted) return t('No — output muted');
  const volumePct = Math.round(Math.min(1, Math.max(0, volume)) * 100);
  if (volumePct < 100) return t('No — digital volume ({0}%)', { 0: volumePct });
  if (mixing || runtime.deckGain < 0.999) return t('No — active mix gain');
  if (runtime.playbackRate != null && Math.abs(runtime.playbackRate - 1) > 0.001) {
    return t('No — phase-lock rate nudge');
  }
  if (runtime.exclusiveFallbackReason) {
    return t('No — {0}', { 0: runtime.exclusiveFallbackReason });
  }
  if (
    runtime.outputSampleRateHz != null &&
    stream.sampleRateHz != null &&
    runtime.outputSampleRateHz !== stream.sampleRateHz
  ) {
    return t('No — resampled ({0} → {1})', { 0: formatSampleRate(stream.sampleRateHz), 1: formatSampleRate(runtime.outputSampleRateHz) });
  }
  return runtime.webAudioActive ? t('No — Chromium Float32 OS mixer') : t('No — shared OS audio mixer');
}

export function buildAudioPipeline(input: AudioPipelineInput): AudioPipelineModel {
  const { nowPlaying, runtime, volume, muted, crossfadeSec, automix, automixBars, mixing } = input;
  const stream = nowPlaying?.stream ?? null;
  const lossless = isLosslessCodec(stream?.codec, stream?.bitDepth);
  const ext = runtime.exclusive?.active ? runtime.exclusive : null;
  const caps = fallbackExclusiveCapabilities(input.platform);

  const sourceValue = !stream
    ? '—'
    : stream.mode === 'local'
      ? 'Local Storage'
      : stream.mode === 'addon'
        ? stream.client
        : `YouTube (${stream.client})`;

  const formatValue = !stream
    ? '—'
    : stream.codec && stream.itag
      ? `${stream.codec} (itag ${stream.itag})`
      : (stream.codec ?? nowPlaying?.format ?? '—');

  const bitDepthValue = lossless && stream?.bitDepth ? `${stream.bitDepth}-bit` : '—';
  const sampleRateValue = formatSampleRate(stream?.sampleRateHz);
  const bitrateValue = stream?.bitrateKbps ? `${stream.bitrateKbps} kbps` : '—';
  const pcmRateValue =
    stream?.sampleRateHz && stream?.bitDepth && stream?.channels
      ? `${Math.round((stream.sampleRateHz * stream.bitDepth * stream.channels) / 1000)} kbps`
      : '—';
  const channelsValue = formatChannels(stream?.channels);

  const decoderValue = !stream
    ? '—'
    : ext
      ? caps.decoderLabel
      : stream.mode === 'SABR'
        ? 'Shaka SABR / Chromium'
        : stream.mode === 'direct'
          ? 'Shaka DASH / Chromium'
          : 'Chromium Media Engine';
  const decoderOutValue = !stream
    ? '—'
    : ext
      ? `${ext.outputBitDepth}-bit Integer PCM`
      : runtime.webAudioActive
        ? 'Float32 PCM'
        : 'System PCM';

  const inRate = formatSampleRate(ext ? ext.sourceSampleRateHz : stream?.sampleRateHz);
  const outRate = ext
    ? formatSampleRate(ext.outputSampleRateHz)
    : runtime.outputSampleRateHz
      ? formatSampleRate(runtime.outputSampleRateHz)
      : stream
        ? 'System'
        : '—';
  const ioRateValue = !stream ? '—' : `${inRate} → ${outRate}`;
  const bothRatesKnown = Boolean((ext ? ext.sourceSampleRateHz : stream?.sampleRateHz) && runtime.outputSampleRateHz);
  const ratesMatch = ext
    ? ext.sourceSampleRateHz === ext.outputSampleRateHz
    : bothRatesKnown && stream!.sampleRateHz === runtime.outputSampleRateHz;
  const resamplerType = !stream
    ? '—'
    : ext
      ? 'None (Hardware Pass-through)'
      : !runtime.webAudioActive
        ? 'OS Audio Mixer'
        : ratesMatch
          ? 'None (Passthrough)'
          : 'Web Audio SRC';
  const resamplerQuality = !stream || !bothRatesKnown
    ? '—'
    : ext
      ? 'Bit-Exact Pass-through'
      : ratesMatch
        ? 'Passthrough'
        : 'Resampled';

  const dspFormat = !stream
    ? '—'
    : ext
      ? `${ext.outputBitDepth}-bit in ${ext.outputContainerBits}-bit Integer`
      : runtime.webAudioActive
        ? 'Float32 PCM'
        : 'System Mixer';
  const loudnessValue = ext
    ? 'Bypassed (Unity)'
    : nowPlaying?.loudnessDb != null
      ? `${nowPlaying.loudnessDb >= 0 ? '+' : ''}${nowPlaying.loudnessDb.toFixed(1)} dB (source)`
      : 'Flat';
  const blendValue = ext
    ? 'Bypassed (Exclusive Mode)'
    : mixing
      ? 'AutoMix Loop Mix'
      : runtime.deckGain < 0.999
        ? 'Crossfade Active'
        : automix
          ? `AutoMix (${automixBars} bars)`
          : crossfadeSec > 0
            ? `Crossfade (${crossfadeSec}s)`
            : 'Bypassed';
  const gainValue = ext
    ? muted
      ? 'Muted (Hardware Silence)'
      : 'Bypassed (Unity 100%)'
    : muted
      ? 'Muted (0%)'
      : `${Math.round(Math.min(1, Math.max(0, volume)) * 100)}%`;
  const latencyTotalMs = ext
    ? Math.round(ext.latencyMs)
    : runtime.outputLatencyMs != null || runtime.baseLatencyMs != null
      ? (runtime.outputLatencyMs ?? 0) + (runtime.baseLatencyMs ?? 0)
      : null;
  const latencyValue = ext
    ? `${ext.latencyMs.toFixed(1)} ms (${ext.bufferFrames} frames)`
    : latencyTotalMs != null
      ? `${latencyTotalMs} ms`
      : runtime.bufferedAheadSec != null
        ? `${runtime.bufferedAheadSec.toFixed(1)}s buffered`
        : '—';
  const outputApi = ext ? caps.backendLabel : runtime.webAudioActive ? 'Web Audio API' : 'HTMLAudioElement';
  const bitExactGood = Boolean(ext && isLosslessCodec(stream?.codec, stream?.bitDepth));

  const outputRateParts = [
    runtime.outputSampleRateHz ? formatSampleRate(runtime.outputSampleRateHz) : null,
    stream?.channels ? formatChannels(stream.channels) : null,
  ].filter(Boolean);

  return {
    subtitle: qualitySubtitle(input),
    stages: [
      {
        id: 'track',
        title: t('Track Info'),
        rows: [
          { label: t('Source'), value: sourceValue },
          { label: t('Format'), value: formatValue },
          { label: t('Bit depth'), value: bitDepthValue },
          { label: t('Sample rate'), value: sampleRateValue },
          { label: t('Bitrate'), value: bitrateValue },
          { label: t('PCM rate'), value: pcmRateValue },
          { label: t('Channels'), value: channelsValue },
        ],
      },
      {
        id: 'decoder',
        title: t('Decoder'),
        rows: [
          { label: t('Decoder'), value: decoderValue },
          { label: t('Output'), value: decoderOutValue },
        ],
      },
      {
        id: 'resampler',
        title: t('Resampler'),
        rows: [
          { label: t('I / O rate'), value: ioRateValue },
          { label: t('Type'), value: resamplerType },
          { label: t('Quality'), value: resamplerQuality, accent: ratesMatch ? 'good' : undefined },
        ],
      },
      {
        id: 'dsp',
        title: t('DSP & Mixer'),
        rows: [
          { label: t('Format'), value: dspFormat },
          { label: t('Sample rate'), value: runtime.outputSampleRateHz ? formatSampleRate(runtime.outputSampleRateHz) : '—' },
          { label: t('Loudness'), value: loudnessValue },
          { label: t('Blend / FX'), value: blendValue },
          { label: t('Output gain'), value: gainValue },
          { label: t('Latency'), value: latencyValue },
          { label: t('Output API'), value: outputApi },
          { label: t('Bit-exact'), value: bitExactVerdict(input), accent: bitExactGood ? 'good' : 'muted' },
        ],
      },
      {
        id: 'output',
        title: t('Output Device'),
        rows: [
          { label: t('Device'), value: ext?.deviceName || input.outputDeviceLabel || 'System Default' },
          {
            label: t('Transport'),
            value: ext ? `${caps.osName} ${caps.backendLabel} · Direct Hardware` : transportLabel(input.isDesktop, input.platform),
          },
          {
            label: t('Mixer out'),
            value: ext
              ? `Bypassed (${ext.outputBitDepth}-bit · ${formatSampleRate(ext.outputSampleRateHz)})`
              : outputRateParts.length > 0
                ? outputRateParts.join(' · ')
                : 'System Default',
            accent: ext ? 'good' : undefined,
          },
        ],
      },
    ],
  };
}

/** Smooth cosine stage glow matching Android's AudioPipelineDialog pulse activation. */
export function calculateStageActivation(
  nodeCenterY: number,
  firstCenterY: number,
  lastCenterY: number,
  progress: number,
  pulseAlpha: number,
): number {
  if (pulseAlpha <= 0 || lastCenterY <= firstCenterY) return 0;
  let headY = -1;
  let strength = 0;
  if (progress <= 0.85) {
    const s = progress / 0.85;
    headY = firstCenterY + (lastCenterY - firstCenterY) * s;
    strength = 1;
  } else if (progress <= 0.95) {
    headY = lastCenterY;
    strength = 1 - (progress - 0.85) / 0.1;
  }
  if (headY < 0 || strength <= 0) return 0;

  const interactionRadius = 24;
  const dist = Math.abs(nodeCenterY - headY);
  const p = Math.max(0, Math.min(1, 1 - dist / interactionRadius));
  const bell = 0.5 - 0.5 * Math.cos(p * Math.PI);
  return bell * pulseAlpha * strength;
}

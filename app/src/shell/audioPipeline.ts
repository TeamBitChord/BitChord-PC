import { tr } from '@/i18n';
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
  return Number.isInteger(khz) ? `${khz}.0 kHz` : `${khz.toFixed(1)} kHz`;
}

export function formatChannels(channels: number | null | undefined): string {
  if (!channels || !Number.isFinite(channels) || channels <= 0) return '—';
  if (channels === 1) return 'Mono';
  if (channels === 2) return tr("Stereo");
  return tr("{0} (Surround)", channels);
}

function isLosslessCodec(codec: string | null | undefined, bitDepth: number | null | undefined): boolean {
  if (typeof bitDepth === 'number' && bitDepth > 0) return true;
  if (!codec) return false;
  return LOSSLESS_CODECS.has(codec.trim().toUpperCase());
}

function transportLabel(isDesktop: boolean, platform: string | null): string {
  if (!isDesktop) return tr("Browser Audio");
  switch (platform) {
    case 'win32':
      return 'Electron · Windows';
    case 'darwin':
      return 'Electron · macOS';
    case 'linux':
      return 'Electron · Linux';
    default:
      return platform ? `Electron · ${platform}` : tr("Electron Desktop");
  }
}

function qualitySubtitle(input: AudioPipelineInput): string {
  const { nowPlaying, upgrading } = input;
  const stream = nowPlaying?.stream ?? null;
  if (upgrading && !stream) return tr("Upgrading quality…");
  if (!stream) return tr("Playback signal path");

  const tier = qualityOf(stream, upgrading);
  const tierName =
    tier === 'upgrading'
      ? tr("Upgrading quality")
      : tier === 'dolby'
        ? 'Dolby Atmos'
        : tier === 'hi-res'
          ? tr("Hi-Res Lossless")
          : tier === 'lossless'
            ? tr("Lossless")
            : tier === 'high'
              ? tr("High quality")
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
      return tr("Pass-through (lossy {0} via {1})", stream.codec ?? 'source', caps.backendLabel);
    }
    return tr("Yes — {0} ({1}-bit · {2})", caps.backendLabel, ext.outputBitDepth, formatSampleRate(ext.outputSampleRateHz));
  }
  if (!isLosslessCodec(stream.codec, stream.bitDepth)) {
    return tr("No — lossy compressed source");
  }
  if (muted) return tr("No — output muted");
  const volumePct = Math.round(Math.min(1, Math.max(0, volume)) * 100);
  if (volumePct < 100) return tr("No — digital volume ({0}%)", volumePct);
  if (mixing || runtime.deckGain < 0.999) return tr("No — active mix gain");
  if (runtime.playbackRate != null && Math.abs(runtime.playbackRate - 1) > 0.001) {
    return tr("No — phase-lock rate nudge");
  }
  if (runtime.exclusiveFallbackReason) {
    return `No — ${runtime.exclusiveFallbackReason}`;
  }
  if (
    runtime.outputSampleRateHz != null &&
    stream.sampleRateHz != null &&
    runtime.outputSampleRateHz !== stream.sampleRateHz
  ) {
    return tr("No — resampled ({0} → {1})", formatSampleRate(stream.sampleRateHz), formatSampleRate(runtime.outputSampleRateHz));
  }
  return runtime.webAudioActive ? tr("No — Chromium Float32 OS mixer") : tr("No — shared OS audio mixer");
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
      ? tr("Local Storage")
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
          : tr("Chromium Media Engine");
  const decoderOutValue = !stream
    ? '—'
    : ext
      ? tr("{0}-bit Integer PCM", ext.outputBitDepth)
      : runtime.webAudioActive
        ? tr("Float32 PCM")
        : tr("System PCM");

  const inRate = formatSampleRate(ext ? ext.sourceSampleRateHz : stream?.sampleRateHz);
  const outRate = ext
    ? formatSampleRate(ext.outputSampleRateHz)
    : runtime.outputSampleRateHz
      ? formatSampleRate(runtime.outputSampleRateHz)
      : stream
        ? tr("System")
        : '—';
  const ioRateValue = !stream ? '—' : `${inRate} → ${outRate}`;
  const bothRatesKnown = Boolean((ext ? ext.sourceSampleRateHz : stream?.sampleRateHz) && runtime.outputSampleRateHz);
  const ratesMatch = ext
    ? ext.sourceSampleRateHz === ext.outputSampleRateHz
    : bothRatesKnown && stream!.sampleRateHz === runtime.outputSampleRateHz;
  const resamplerType = !stream
    ? '—'
    : ext
      ? tr("None (Hardware Pass-through)")
      : !runtime.webAudioActive
        ? tr("OS Audio Mixer")
        : ratesMatch
          ? tr("None (Passthrough)")
          : 'Web Audio SRC';
  const resamplerQuality = !stream || !bothRatesKnown
    ? '—'
    : ext
      ? tr("Bit-Exact Pass-through")
      : ratesMatch
        ? tr("Passthrough")
        : tr("Resampled");

  const dspFormat = !stream
    ? '—'
    : ext
      ? tr("{0}-bit in {1}-bit Integer", ext.outputBitDepth, ext.outputContainerBits)
      : runtime.webAudioActive
        ? tr("Float32 PCM")
        : tr("System Mixer");
  const loudnessValue = ext
    ? tr("Bypassed (Unity)")
    : nowPlaying?.loudnessDb != null
      ? tr("{0}{1} dB (source)", nowPlaying.loudnessDb >= 0 ? '+' : '', nowPlaying.loudnessDb.toFixed(1))
      : tr("Flat");
  const blendValue = ext
    ? tr("Bypassed (Exclusive Mode)")
    : mixing
      ? tr("AutoMix Loop Mix")
      : runtime.deckGain < 0.999
        ? tr("Crossfade Active")
        : automix
          ? tr("AutoMix ({0} bars)", automixBars)
          : crossfadeSec > 0
            ? tr("Crossfade ({0}s)", crossfadeSec)
            : tr("Bypassed");
  const gainValue = ext
    ? muted
      ? tr("Muted (Hardware Silence)")
      : tr("Bypassed (Unity 100%)")
    : muted
      ? tr("Muted (0%)")
      : `${Math.round(Math.min(1, Math.max(0, volume)) * 100)}%`;
  const latencyTotalMs = ext
    ? Math.round(ext.latencyMs)
    : runtime.outputLatencyMs != null || runtime.baseLatencyMs != null
      ? (runtime.outputLatencyMs ?? 0) + (runtime.baseLatencyMs ?? 0)
      : null;
  const latencyValue = ext
    ? tr("{0} ms ({1} frames)", ext.latencyMs.toFixed(1), ext.bufferFrames)
    : latencyTotalMs != null
      ? `${latencyTotalMs} ms`
      : runtime.bufferedAheadSec != null
        ? tr("{0}s buffered", runtime.bufferedAheadSec.toFixed(1))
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
        title: tr("Track Info"),
        rows: [
          { label: tr("Source"), value: sourceValue },
          { label: tr("Format"), value: formatValue },
          { label: tr("Bit depth"), value: bitDepthValue },
          { label: tr("Sample rate"), value: sampleRateValue },
          { label: tr("Bitrate"), value: bitrateValue },
          { label: tr("PCM rate"), value: pcmRateValue },
          { label: tr("Channels"), value: channelsValue },
        ],
      },
      {
        id: 'decoder',
        title: tr("Decoder"),
        rows: [
          { label: tr("Decoder"), value: decoderValue },
          { label: tr("Output"), value: decoderOutValue },
        ],
      },
      {
        id: 'resampler',
        title: tr("Resampler"),
        rows: [
          { label: tr("I / O rate"), value: ioRateValue },
          { label: tr("Type"), value: resamplerType },
          { label: tr("Quality"), value: resamplerQuality, accent: ratesMatch ? 'good' : undefined },
        ],
      },
      {
        id: 'dsp',
        title: tr("DSP & Mixer"),
        rows: [
          { label: tr("Format"), value: dspFormat },
          { label: tr("Sample rate"), value: runtime.outputSampleRateHz ? formatSampleRate(runtime.outputSampleRateHz) : '—' },
          { label: tr("Loudness"), value: loudnessValue },
          { label: tr("Blend / FX"), value: blendValue },
          { label: tr("Output gain"), value: gainValue },
          { label: tr("Latency"), value: latencyValue },
          { label: tr("Output API"), value: outputApi },
          { label: tr("Bit-exact"), value: bitExactVerdict(input), accent: bitExactGood ? 'good' : 'muted' },
        ],
      },
      {
        id: 'output',
        title: tr("Output Device"),
        rows: [
          { label: tr("Device"), value: ext?.deviceName || input.outputDeviceLabel || tr("System Default") },
          {
            label: tr("Transport"),
            value: ext ? tr("{0} {1} · Direct Hardware", caps.osName, caps.backendLabel) : transportLabel(input.isDesktop, input.platform),
          },
          {
            label: tr("Mixer out"),
            value: ext
              ? tr("Bypassed ({0}-bit · {1})", ext.outputBitDepth, formatSampleRate(ext.outputSampleRateHz))
              : outputRateParts.length > 0
                ? outputRateParts.join(' · ')
                : tr("System Default"),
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

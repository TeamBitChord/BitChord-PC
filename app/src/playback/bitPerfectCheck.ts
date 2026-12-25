/**
 * Canonical end-to-end Bit-Perfect verification gate for BitChord Desktop.
 *
 * Truthfulness rule: bitPerfect === true ONLY when every link in the chain
 * (authentic lossless container -> zero DSP -> unity 1.0 volume -> exclusive/ASIO
 * hardware lock -> matching rate/channels -> lossless wire precision -> ring drained)
 * is verified simultaneously.
 */

import type { AudioContainerProbeResult } from './audioContainerProbe';

export type BitPerfectSignalState = 'bit-perfect' | 'dsp-bypassed' | 'shared-dsp';

export interface BitPerfectCheckInput {
  exclusiveActive: boolean;
  backend: 'wasapi' | 'asio' | 'none' | string;
  sourceCodec?: string | null;
  sourceLossless?: boolean | null;
  isDolbyAtmos?: boolean;
  containerProbe?: AudioContainerProbeResult | null;
  sourceSampleRateHz?: number | null;
  sourceBitDepth?: number | null;
  sourceChannels?: number | null;
  decodedChannels?: number | null;
  pipelineSampleRateHz?: number | null;
  outputSampleRateHz?: number | null;
  outputBitDepth?: number | null;
  outputContainerBits?: number | null;
  outputChannels?: number | null;
  wireFormat?: string | null;
  resampled?: boolean;
  channelRemixed?: boolean;
  upsampledFromSub8k?: boolean;
  float32Intermediate?: boolean;
  dspActive: boolean;
  dspReasons?: string[];
  playbackRate?: number;
  volume: number;
  sleepTimerFading?: boolean;
  pureFromMs?: number | null;
  nowMs?: number;
}

export interface BitPerfectCheckResult {
  bitPerfect: boolean;
  state: BitPerfectSignalState;
  bitPerfectBlock: string | null;
  reasons: string[];
  wirePrecisionBits: number;
  zeroPadded: boolean;
  paddingLabel: string | null;
}

const LOSSY_CODECS = new Set(['aac', 'he-aac', 'opus', 'mp3', 'vorbis', 'eac3', 'eac3-joc', 'ec3-joc', 'ac3', 'dolby-atmos', 'webm', 'ogg']);
const LOSSLESS_CODECS = new Set(['flac', 'alac', 'wav', 'pcm', 'aiff', 'ape', 'wv']);

const WIRE_PRECISION_TABLE: Record<string, number> = {
  I16: 16,
  I16BE: 16,
  LSB16: 16,
  MSB16: 16,
  I32Lsb16: 16,
  I32Msb16: 16,
  LSB18: 18,
  MSB18: 18,
  I32Lsb18: 18,
  I32Msb18: 18,
  LSB20: 20,
  MSB20: 20,
  I32Lsb20: 20,
  I32Msb20: 20,
  I24: 24,
  I24BE: 24,
  I24In32: 24,
  I32: 24,
  I32BE: 24,
  LSB24: 24,
  MSB24: 24,
  I32Lsb24: 24,
  I32Msb24: 24,
  F32: 24,
  F32BE: 24,
  F64: 53,
  F64BE: 53,
};

export function wirePrecisionBits(wireFormat: string | null | undefined, outputBitDepth?: number | null): number {
  if (wireFormat && Object.prototype.hasOwnProperty.call(WIRE_PRECISION_TABLE, wireFormat)) {
    return WIRE_PRECISION_TABLE[wireFormat]!;
  }
  if (outputBitDepth && outputBitDepth > 0) {
    return outputBitDepth >= 53 ? 53 : Math.min(24, outputBitDepth);
  }
  return 0;
}

export function computeDrainWindowMs(hardwareLatencyMs?: number | null, ringLatencyMs?: number | null): number {
  const hw = Number.isFinite(hardwareLatencyMs) && (hardwareLatencyMs ?? 0) > 0 ? Number(hardwareLatencyMs) : 0;
  const ring = Number.isFinite(ringLatencyMs) && (ringLatencyMs ?? 0) > 0 ? Number(ringLatencyMs) : 0;
  return Math.max(0, Math.round(hw + ring));
}

function formatRateKhz(hz: number): string {
  return `${(hz / 1000).toFixed(1).replace(/\.0$/, '')} kHz`;
}

export function checkBitPerfect(input: BitPerfectCheckInput): BitPerfectCheckResult {
  const reasons: string[] = [];
  const isExclusiveBackend = input.exclusiveActive && (input.backend === 'wasapi' || input.backend === 'asio');
  const wireBits = wirePrecisionBits(input.wireFormat, input.outputBitDepth);

  // Determine effective verified source properties (container probe takes precedence over addon hints)
  const probe = input.containerProbe ?? null;
  const codec = (probe?.codec ?? input.sourceCodec ?? null)?.toLowerCase() ?? null;
  const sourceRate = probe?.sampleRateHz ?? input.sourceSampleRateHz ?? null;
  const sourceBits = probe ? probe.bitDepth : (input.sourceBitDepth ?? null);
  const sourceChannels = probe?.channels ?? input.sourceChannels ?? null;

  // 1. Output exclusivity
  if (!isExclusiveBackend) {
    reasons.push('shared output');
  }

  // 2. DSP & playback speed
  const playbackRate = input.playbackRate ?? 1.0;
  const rateChanged = Math.abs(playbackRate - 1.0) > 1e-6;
  const dspOn = Boolean(input.dspActive) || rateChanged;
  if (dspOn) {
    if (input.dspReasons && input.dspReasons.length > 0) {
      reasons.push(`DSP active (${input.dspReasons.join(', ')})`);
    } else if (rateChanged) {
      reasons.push(`DSP active (${playbackRate.toFixed(2)}x speed)`);
    } else {
      reasons.push('DSP active');
    }
  }

  // 3. Exact unity gain (never allow 0.999 rounding or active fades)
  if (input.sleepTimerFading) {
    reasons.push('fading / sleep timer');
  } else if (!Number.isFinite(input.volume) || input.volume !== 1.0) {
    reasons.push('volume < 100%');
  }

  // 4. Pre-bypass ring buffer drain holdback
  const nowMs = input.nowMs ?? Date.now();
  if (input.pureFromMs != null && nowMs < input.pureFromMs) {
    reasons.push('fading / ring draining');
  }

  // 5. Authentic lossless container verification
  const containerExplicitlyLossy = probe !== null && probe.valid && !probe.lossless;
  if (input.isDolbyAtmos || (codec && (codec === 'eac3-joc' || codec === 'ec3-joc' || codec === 'dolby-atmos'))) {
    reasons.push('lossy source (Dolby Atmos)');
  } else if (containerExplicitlyLossy && probe.codec && LOSSY_CODECS.has(probe.codec.toLowerCase())) {
    reasons.push(`lossy source (${probe.codec.toUpperCase()})`);
  } else if (codec && LOSSY_CODECS.has(codec)) {
    reasons.push(`lossy source (${codec.toUpperCase()})`);
  } else if (input.sourceLossless === false || (probe !== null && !probe.lossless && !probe.reason.includes('bit depth'))) {
    reasons.push('lossy source');
  } else if (!codec || (!LOSSLESS_CODECS.has(codec) && probe === null)) {
    reasons.push('unverified lossless container');
  }

  // Unknown source bit depth blocks bit-perfect even if metadata hints claim lossless
  if (sourceBits == null || sourceBits <= 0) {
    reasons.push('unknown source bit depth');
  }

  // Channel count conservation
  if (
    sourceChannels != null &&
    sourceChannels > 0 &&
    input.decodedChannels != null &&
    input.decodedChannels > 0 &&
    input.decodedChannels !== sourceChannels
  ) {
    reasons.push('channel downmix');
  }

  // 6. Hardware clock, resampling & channel preservation (strict when exclusive)
  const outRate = input.outputSampleRateHz ?? null;
  const pipeRate = input.pipelineSampleRateHz ?? null;
  if ((sourceRate != null && sourceRate > 0 && sourceRate < 8000) || (outRate != null && outRate > 0 && outRate < 8000) || input.upsampledFromSub8k) {
    reasons.push('resampling (< 8 kHz upsample)');
  } else if (isExclusiveBackend) {
    if (
      input.resampled ||
      (sourceRate != null && pipeRate != null && pipeRate > 0 && sourceRate !== pipeRate) ||
      (sourceRate != null && outRate != null && outRate > 0 && sourceRate !== outRate)
    ) {
      const rateDetail =
        sourceRate && outRate && sourceRate !== outRate
          ? `resampling (${formatRateKhz(sourceRate)} -> ${formatRateKhz(outRate)})`
          : 'resampling';
      reasons.push(rateDetail);
    }
    if (
      input.channelRemixed ||
      (sourceChannels != null && input.outputChannels != null && input.outputChannels > 0 && sourceChannels !== input.outputChannels)
    ) {
      reasons.push('channel remix');
    }
  }

  // 7. Wire precision & float32 intermediate guard
  if (sourceBits != null && sourceBits > 0) {
    if (sourceBits > 24 && input.float32Intermediate) {
      reasons.push(`bit-depth truncated (${sourceBits}-bit on float32 bus)`);
    } else if (isExclusiveBackend && wireBits > 0 && sourceBits > wireBits) {
      reasons.push(`bit-depth truncated (${sourceBits} -> ${wireBits}-bit)`);
    }
  }

  const bitPerfect = reasons.length === 0;
  const zeroPadded =
    bitPerfect &&
    sourceBits != null &&
    wireBits > sourceBits;
  const paddingLabel =
    zeroPadded && sourceBits != null ? `${sourceBits} -> ${wireBits}-bit padded` : null;

  let state: BitPerfectSignalState;
  if (bitPerfect) {
    state = 'bit-perfect';
  } else if (isExclusiveBackend && !dspOn) {
    state = 'dsp-bypassed';
  } else {
    state = 'shared-dsp';
  }

  return {
    bitPerfect,
    state,
    bitPerfectBlock: bitPerfect ? null : reasons[0] ?? 'unverified',
    reasons,
    wirePrecisionBits: wireBits,
    zeroPadded,
    paddingLabel,
  };
}

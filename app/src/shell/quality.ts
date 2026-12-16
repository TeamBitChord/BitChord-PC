import { isDolbyAtmos, isLossless } from '@/addons/format';
import type { StreamStats } from '@/playback/youtube/engine';

/** Past CD quality, the line Tidal, Qobuz and Apple Music draw (NerdStats.Snapshot.isHiRes). */
const HI_RES_BITS = 16;
const HI_RES_RATE_HZ = 48_000;
/** Lossy, but the good end of it: a 320 kbps tier rather than YouTube's Opus (HI_QUALITY_KBPS). */
const HI_QUALITY_KBPS = 256;

export type Quality = 'upgrading' | 'dolby' | 'hi-res' | 'lossless' | 'high' | null;

/**
 * What the stream playing is, read off what's decoded, in the phone's badge's terms (LosslessOrStats).
 */
export function qualityOf(stream: Pick<StreamStats, 'codec' | 'bitDepth' | 'sampleRateHz' | 'bitrateKbps'> | null, upgrading: boolean): Quality {
  const codec = stream?.codec?.toLowerCase().replace(/[\s_]+/g, '-') ?? null;
  const dolby = !!codec && (isDolbyAtmos({ codec, kbps: null, sampleRateHz: null, bitDepth: null }) || codec.includes('dolby'));
  if (dolby) return 'dolby';
  const lossless = !!codec && isLossless({ codec, kbps: null, sampleRateHz: null, bitDepth: null }) === true;
  if (upgrading && !lossless) return 'upgrading';
  if (lossless) return (stream!.bitDepth ?? 0) > HI_RES_BITS || (stream!.sampleRateHz ?? 0) > HI_RES_RATE_HZ ? 'hi-res' : 'lossless';
  if ((stream?.bitrateKbps ?? 0) >= HI_QUALITY_KBPS) return 'high';
  return null;
}

/**
 * The badge's short name for a stream: the tier, and the codec when the
 * decoder named one (the phone's NerdStats.codecLabel).
 *
 * Never a fixed word. A FLAC says FLAC, an AAC says AAC, a hi-res stream says
 * Hi-Res, and the tier's own name is only reached when the decoder named no
 * codec at all. A stream with neither a premium tier nor a codec has no label,
 * and the badge draws nothing for it.
 */
export function qualityLabel(tier: Quality, codec: string | null | undefined): string | null {
  const named = codec?.trim() || null;
  switch (tier) {
    case 'dolby':
      return 'Dolby Atmos';
    case 'hi-res':
      return 'Hi-Res';
    case 'lossless':
      return named ?? 'Lossless';
    case 'high':
      return named ?? 'High quality';
    case 'upgrading':
      return 'Upgrading quality';
    default:
      return named;
  }
}


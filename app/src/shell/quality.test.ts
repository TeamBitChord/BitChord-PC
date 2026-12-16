import { describe, expect, it } from 'vitest';
import { qualityLabel, qualityOf } from './quality';

const stream = (codec: string, extra: Partial<{ bitDepth: number; sampleRateHz: number; bitrateKbps: number }> = {}) => ({
  codec,
  itag: null,
  bitrateKbps: extra.bitrateKbps ?? null,
  sampleRateHz: extra.sampleRateHz ?? null,
  channels: 2,
  bitDepth: extra.bitDepth,
  mode: 'addon' as const,
  client: 'Unified',
});

describe('qualityOf (the phone badge)', () => {
  it('names CD-quality FLAC Lossless and past it Hi-Res Lossless', () => {
    expect(qualityOf(stream('FLAC', { bitDepth: 16, sampleRateHz: 44_100 }), false)).toBe('lossless');
    expect(qualityOf(stream('FLAC', { bitDepth: 24, sampleRateHz: 48_000 }), false)).toBe('hi-res');
    expect(qualityOf(stream('FLAC', { bitDepth: 16, sampleRateHz: 96_000 }), false)).toBe('hi-res');
  });
  it('calls 256 kbps+ lossy High quality, and says nothing for YouTube Opus', () => {
    expect(qualityOf(stream('MP3', { bitrateKbps: 320 }), false)).toBe('high');
    expect(qualityOf(stream('Opus', { bitrateKbps: 175 }), false)).toBe(null);
  });
  it('shows Upgrading quality over a lossy stream while a look runs, never over lossless', () => {
    expect(qualityOf(stream('Opus', { bitrateKbps: 175 }), true)).toBe('upgrading');
    expect(qualityOf(stream('FLAC', { bitDepth: 16 }), true)).toBe('lossless');
  });
  it('detects Dolby Atmos codecs directly', () => {
    expect(qualityOf(stream('eac3-joc', { bitrateKbps: 768 }), false)).toBe('dolby');
    expect(qualityOf(stream('Dolby Atmos'), false)).toBe('dolby');
  });
});

describe('qualityLabel (what the badge says)', () => {
  it('names the codec the decoder reported, never a fixed word', () => {
    expect(qualityLabel('lossless', 'FLAC')).toBe('FLAC');
    expect(qualityLabel('lossless', 'ALAC')).toBe('ALAC');
    expect(qualityLabel(null, 'AAC')).toBe('AAC');
    expect(qualityLabel(null, 'MP3')).toBe('MP3');
  });

  it('keeps the tier names where the tier is the point', () => {
    expect(qualityLabel('hi-res', 'FLAC')).toBe('Hi-Res');
    expect(qualityLabel('dolby', 'EC3-JOC')).toBe('Dolby Atmos');
    expect(qualityLabel('upgrading', 'Opus')).toBe('Upgrading quality');
    expect(qualityLabel('high', 'MP3')).toBe('MP3');
  });

  it('falls back to the tier only when no codec was named', () => {
    expect(qualityLabel('lossless', null)).toBe('Lossless');
    expect(qualityLabel('high', undefined)).toBe('High quality');
    expect(qualityLabel(null, null)).toBeNull();
  });
});

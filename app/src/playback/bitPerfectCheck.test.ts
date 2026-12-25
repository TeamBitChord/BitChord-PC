import { describe, expect, it } from 'vitest';
import { parseFlacStreamInfo, probeAudioContainerBytes } from './audioContainerProbe';
import { checkBitPerfect, computeDrainWindowMs, wirePrecisionBits, type BitPerfectCheckInput } from './bitPerfectCheck';

function makeFlacWithDepth(sampleRateHz: number, channels: number, bitDepth: number): Uint8Array {
  const bytes = new Uint8Array(42);
  bytes.set([0x66, 0x4c, 0x61, 0x43], 0); // fLaC
  bytes[4] = 0x80; // last metadata block, type 0 (STREAMINFO)
  bytes[7] = 34;
  const si = bytes.subarray(8, 42);
  si[10] = (sampleRateHz >> 12) & 0xff;
  si[11] = (sampleRateHz >> 4) & 0xff;
  const bpsMinus1 = bitDepth - 1;
  si[12] = ((sampleRateHz & 0x0f) << 4) | (((channels - 1) & 0x07) << 1) | ((bpsMinus1 >> 4) & 0x01);
  si[13] = (bpsMinus1 & 0x0f) << 4;
  return bytes;
}

function be32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function box(type: string, payload: number[]): number[] {
  const total = 8 + payload.length;
  return [...be32(total), ...Array.from(type, (c) => c.charCodeAt(0)), ...payload];
}

function makeMinimalMp4StsdEntry(entryType: 'mp4a' | 'fLaC' | 'alac', extraSubBox: number[]): Uint8Array {
  // AudioSampleEntry = 28 zero bytes + subBoxes
  const audioEntryPayload = new Array<number>(28).fill(0);
  // Write default channel=2 (at offset 16..17), sampleSize=16 (at 18..19), sampleRate=44100 (at 24..25)
  audioEntryPayload[17] = 2;
  audioEntryPayload[19] = 16;
  audioEntryPayload[24] = 0xac;
  audioEntryPayload[25] = 0x44;
  const entryBox = box(entryType, [...audioEntryPayload, ...extraSubBox]);
  const stsd = box('stsd', [0, 0, 0, 0, ...be32(1), ...entryBox]);
  const stbl = box('stbl', stsd);
  const minf = box('minf', stbl);
  const mdia = box('mdia', minf);
  const trak = box('trak', mdia);
  const moov = box('moov', trak);
  const ftyp = box('ftyp', Array.from('M4A \x00\x00\x00\x00M4A ', (c) => c.charCodeAt(0)));
  return new Uint8Array([...ftyp, ...moov]);
}

function makeBasePassInput(overrides: Partial<BitPerfectCheckInput> = {}): BitPerfectCheckInput {
  return {
    exclusiveActive: true,
    backend: 'wasapi',
    sourceCodec: 'FLAC',
    sourceLossless: true,
    sourceSampleRateHz: 96000,
    sourceBitDepth: 24,
    sourceChannels: 2,
    outputSampleRateHz: 96000,
    outputBitDepth: 24,
    outputContainerBits: 32,
    outputChannels: 2,
    wireFormat: 'I24In32',
    resampled: false,
    channelRemixed: false,
    dspActive: false,
    playbackRate: 1.0,
    volume: 1.0,
    sleepTimerFading: false,
    pureFromMs: null,
    nowMs: 1000,
    ...overrides,
  };
}

describe('audioContainerProbe', () => {
  it('fixes FLAC STREAMINFO 32-bit bit-depth operator precedence bug (31 + 1 == 32, never 16)', () => {
    const flac32 = makeFlacWithDepth(96000, 2, 32);
    const parsed = parseFlacStreamInfo(flac32.subarray(8, 42));
    expect(parsed).toEqual({ sampleRateHz: 96000, channels: 2, bitDepth: 32 });

    const probed = probeAudioContainerBytes(flac32);
    expect(probed).toMatchObject({
      valid: true,
      lossless: true,
      container: 'flac',
      codec: 'flac',
      sampleRateHz: 96000,
      bitDepth: 32,
      channels: 2,
    });
  });

  it('rejects AAC disguised inside .m4a even when external metadata claims Lossless', () => {
    const aacInMp4 = makeMinimalMp4StsdEntry('mp4a', []);
    const probed = probeAudioContainerBytes(aacInMp4);
    expect(probed.valid).toBe(true);
    expect(probed.lossless).toBe(false);
    expect(probed.codec).toBe('aac');

    const verdict = checkBitPerfect(
      makeBasePassInput({
        sourceCodec: 'FLAC',
        sourceLossless: true, // Spoofed metadata label ignored!
        containerProbe: probed,
      }),
    );
    expect(verdict.bitPerfect).toBe(false);
    expect(verdict.state).toBe('dsp-bypassed');
    expect(verdict.bitPerfectBlock).toContain('lossy source');
  });

  it('blocks Bit-perfect when DASH dfLa lacks FLAC STREAMINFO bit depth', () => {
    const dflaEmpty = box('dfLa', [0, 0, 0, 0]);
    const cmafFlacMissingInfo = makeMinimalMp4StsdEntry('fLaC', dflaEmpty);
    const probed = probeAudioContainerBytes(cmafFlacMissingInfo);
    expect(probed.valid).toBe(true);
    expect(probed.lossless).toBe(false);
    expect(probed.bitDepth).toBeNull();

    const verdict = checkBitPerfect(makeBasePassInput({ containerProbe: probed }));
    expect(verdict.bitPerfect).toBe(false);
    expect(verdict.reasons).toContain('unknown source bit depth');
  });

  it('accepts authentic dfLa and ALAC magic cookies with exact bit depths', () => {
    const flac24 = makeFlacWithDepth(192000, 2, 24);
    const dflaValid = box('dfLa', [0, 0, 0, 0, ...Array.from(flac24.subarray(4, 42))]);
    const mp4Flac = makeMinimalMp4StsdEntry('fLaC', dflaValid);
    expect(probeAudioContainerBytes(mp4Flac)).toMatchObject({
      valid: true,
      lossless: true,
      codec: 'flac',
      sampleRateHz: 192000,
      bitDepth: 24,
    });

    const alacCfg = new Array<number>(24).fill(0);
    alacCfg[5] = 24; // bitDepth
    alacCfg[9] = 2; // channels
    alacCfg.splice(20, 4, ...be32(44100));
    const alacBox = box('alac', [0, 0, 0, 0, ...alacCfg]);
    const mp4Alac = makeMinimalMp4StsdEntry('alac', alacBox);
    expect(probeAudioContainerBytes(mp4Alac)).toMatchObject({
      valid: true,
      lossless: true,
      codec: 'alac',
      sampleRateHz: 44100,
      bitDepth: 24,
      channels: 2,
    });
  });
});

describe('checkBitPerfect strict gate', () => {
  it('enforces exact wire precision table and integer zero-padding vs truncation', () => {
    expect(wirePrecisionBits('I16')).toBe(16);
    expect(wirePrecisionBits('I32Lsb18')).toBe(18);
    expect(wirePrecisionBits('I32Msb20')).toBe(20);
    expect(wirePrecisionBits('I24In32')).toBe(24);
    expect(wirePrecisionBits('I32')).toBe(24);
    expect(wirePrecisionBits('F32')).toBe(24);
    expect(wirePrecisionBits('F64')).toBe(53);

    // 16-bit source into 24/32-bit zero-padded DAC IS lossless Bit-perfect
    const padded = checkBitPerfect(
      makeBasePassInput({
        sourceSampleRateHz: 44100,
        outputSampleRateHz: 44100,
        sourceBitDepth: 16,
        outputBitDepth: 24,
        outputContainerBits: 32,
        wireFormat: 'I24In32',
      }),
    );
    expect(padded.bitPerfect).toBe(true);
    expect(padded.state).toBe('bit-perfect');
    expect(padded.zeroPadded).toBe(true);
    expect(padded.paddingLabel).toBe('16 -> 24-bit padded');

    // 24-bit source into 16-bit DAC -> truncated!
    const trunc = checkBitPerfect(
      makeBasePassInput({
        sourceBitDepth: 24,
        outputBitDepth: 16,
        outputContainerBits: 16,
        wireFormat: 'I16',
      }),
    );
    expect(trunc.bitPerfect).toBe(false);
    expect(trunc.bitPerfectBlock).toContain('bit-depth truncated');

    // 32-bit int into F32 or float32 bus -> truncated (mantissa is only 24-bit exact), whereas F64 (53-bit) preserves 32-bit!
    const f32Trunc = checkBitPerfect(
      makeBasePassInput({
        sourceBitDepth: 32,
        outputBitDepth: 24,
        outputContainerBits: 32,
        wireFormat: 'F32',
      }),
    );
    expect(f32Trunc.bitPerfect).toBe(false);
    expect(f32Trunc.bitPerfectBlock).toContain('bit-depth truncated');

    const floatBusTrunc = checkBitPerfect(
      makeBasePassInput({
        sourceBitDepth: 32,
        outputBitDepth: 64,
        outputContainerBits: 64,
        wireFormat: 'F64',
        float32Intermediate: true,
      }),
    );
    expect(floatBusTrunc.bitPerfect).toBe(false);

    const f64Pass = checkBitPerfect(
      makeBasePassInput({
        backend: 'asio',
        sourceBitDepth: 32,
        outputBitDepth: 53,
        outputContainerBits: 64,
        wireFormat: 'F64',
      }),
    );
    expect(f64Pass.bitPerfect).toBe(true);
  });

  it('rejects 0.999 non-unity volume, sub-8kHz upsampling, clock-locked ASIO 44.1->48, and ring-drain holdback', () => {
    const vol999 = checkBitPerfect(makeBasePassInput({ volume: 0.999 }));
    expect(vol999.bitPerfect).toBe(false);
    expect(vol999.state).toBe('dsp-bypassed');
    expect(vol999.bitPerfectBlock).toBe('volume < 100%');

    const sub8k = checkBitPerfect(makeBasePassInput({ sourceSampleRateHz: 4000, outputSampleRateHz: 48000 }));
    expect(sub8k.bitPerfect).toBe(false);
    expect(sub8k.bitPerfectBlock).toContain('< 8 kHz');

    const clockLockedAsio = checkBitPerfect(
      makeBasePassInput({
        backend: 'asio',
        sourceSampleRateHz: 44100,
        outputSampleRateHz: 48000,
        resampled: true,
      }),
    );
    expect(clockLockedAsio.bitPerfect).toBe(false);
    expect(clockLockedAsio.state).toBe('dsp-bypassed');
    expect(clockLockedAsio.bitPerfectBlock).toContain('44.1 kHz -> 48 kHz');

    const drainMs = computeDrainWindowMs(40, 125);
    expect(drainMs).toBe(165);
    const draining = checkBitPerfect(makeBasePassInput({ pureFromMs: 2000, nowMs: 1999 }));
    expect(draining.bitPerfect).toBe(false);
    expect(draining.bitPerfectBlock).toBe('fading / ring draining');
    const drained = checkBitPerfect(makeBasePassInput({ pureFromMs: 2000, nowMs: 2000 }));
    expect(drained.bitPerfect).toBe(true);
    expect(drained.state).toBe('bit-perfect');
  });

  it('returns shared-dsp when shared mixer or active DSP runs', () => {
    const shared = checkBitPerfect(makeBasePassInput({ exclusiveActive: false, backend: 'none' }));
    expect(shared.bitPerfect).toBe(false);
    expect(shared.state).toBe('shared-dsp');

    const speedChanged = checkBitPerfect(makeBasePassInput({ dspActive: false, playbackRate: 1.05 }));
    expect(speedChanged.bitPerfect).toBe(false);
    expect(speedChanged.state).toBe('shared-dsp');
  });
});

import { describe, expect, it } from 'vitest';
import { PAD, STRIDE, separate } from './mdx';

describe('KARA 2 MDX', () => {
  it('uses UVR chunk geometry and preserves requested output length', async () => {
    expect(STRIDE).toBe(256000); expect(PAD).toBe(2560);
    const input = new Float32Array(24);
    const output = await separate(input, async x => new Float32Array(x.length), 2, 10);
    expect(output.length).toBe(20); expect([...output].every(Number.isFinite)).toBe(true);
  });
  it('round trips both channels without shifting audio by the context length', async () => {
    const mix = Float32Array.from({ length: 2 * (STRIDE + 2 * PAD) }, (_, i) =>
      0.4 * Math.sin((i >> 1) * (i % 2 ? 0.06 : 0.1)));
    const out = await separate(mix, async x => x, PAD, STRIDE);
    let error = 0;
    for (let i = 0; i < out.length; i++) error = Math.max(error, Math.abs(out[i]! - mix[2 * PAD + i]! * 1.065));
    expect(error).toBeLessThan(0.0001);
  });
  it('rejects wrong model tensor size', async () => {
    await expect(separate(new Float32Array(2), async () => new Float32Array(1))).rejects.toThrow('wrong size');
  });
  it('uses supplied left context at the selected range edge', async () => {
    const pcm = new Float32Array(12);
    pcm[2] = 1; // left channel, immediately before selected range
    let firstBin = 0;
    await separate(pcm, async x => { firstBin = x[0]!; return new Float32Array(x.length); }, 2, 4);
    expect(firstBin).not.toBe(0);
  });
});

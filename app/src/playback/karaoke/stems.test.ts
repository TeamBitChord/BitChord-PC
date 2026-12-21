import { describe, expect, it } from 'vitest';
import { StemMixer, STRIDE } from './stems';

function render(mixer: StemMixer, frame: number, level = 0, rate = 44100) {
  const source = [new Float32Array(1024).fill(0.8), new Float32Array(1024).fill(-0.8)];
  const sink = [new Float32Array(1024), new Float32Array(1024)];
  mixer.mix(source, sink, frame / 44100, rate, level, 1);
  return sink[0]!;
}

describe('progressive Karaoke', () => {
  it('uses the original stream until ready and after a seek or a track change', () => {
    const mixer = new StemMixer();
    expect(render(mixer, 0)[0]).toBeCloseTo(0.8);
    mixer.add(0, new Float32Array(4096), new Float32Array(4096).fill(0.4));
    expect(render(mixer, 0, 0.5)[999]).toBeCloseTo(0.2);
    expect(render(mixer, STRIDE * 3)[0]).toBeCloseTo(0.8);
    expect(render(mixer, 0)[999]).toBeCloseTo(0);
    expect(render(mixer, 0, 1)[999]).toBeCloseTo(0.8);
    mixer.clear();
    expect(render(mixer, 0)[999]).toBeCloseTo(0.8);
  });

  it('crosses a chunk boundary at 48 kHz and evicts distant chunks', () => {
    const mixer = new StemMixer();
    const first = new Float32Array(2 * STRIDE).fill(0.2);
    const second = new Float32Array(4096).fill(0.4);
    mixer.add(0, first, first);
    mixer.add(1, second, second);
    const out = render(mixer, STRIDE - 600, 0, 48000);
    expect(out[650]).toBeCloseTo(0.2);
    expect(out[655]).toBeCloseTo(0.4);
    mixer.add(6, second, second);
    expect(render(mixer, 0)[999]).toBeCloseTo(0.8);
  });
});

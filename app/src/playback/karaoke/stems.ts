import { MODEL_RATE } from './masks';

// KARA 2 produces 255 hops of 1024 frames, with half an FFT of context at each end.
export const PAD = 2560;
export const STRIDE = 255 * 1024 - 2 * PAD;

export class StemMixer {
  private chunks = new Map<number, { pcm: Float32Array; original: Float32Array }>();
  private wet = 0;
  private vocal = 1;

  clear() {
    this.chunks.clear();
    this.wet = 0;
  }

  add(index: number, pcm: Float32Array, original: Float32Array) {
    for (const k of this.chunks.keys()) if (Math.abs(k - index) > 2) this.chunks.delete(k);
    this.chunks.set(index, { pcm, original });
  }

  mix(source: Float32Array[], sink: Float32Array[], sec: number, rate: number, level: number, speed: number) {
    const step = MODEL_RATE * speed / rate;
    const glide = 1 / (rate * 0.01);
    let position = sec * MODEL_RATE;
    for (let i = 0; i < sink[0]!.length; i++, position += step) {
      const frame = Math.floor(position);
      const index = Math.floor(frame / STRIDE);
      const chunk = this.chunks.get(index);
      const p = 2 * (frame - index * STRIDE);
      const available = chunk && p < chunk.pcm.length;
      const remaining = available ? (chunk.pcm.length - p) / 2 : 0;
      const fade = remaining < 512 && !this.chunks.has(index + 1) ? remaining / 512 : 1;
      this.vocal += Math.max(-glide, Math.min(glide, level - this.vocal));
      const target = available && level < 1 ? fade : 0;
      this.wet = available ? this.wet + Math.max(-glide, Math.min(glide, target - this.wet)) : 0;
      for (let c = 0; c < 2; c++) {
        const dry = source[c]![i]!;
        if (!available || !this.wet) {
          sink[c]![i] = dry;
          continue;
        }
        // Mix the exact PCM supplied to MDX. The HTML media clock can be
        // several milliseconds off, causing comb filtering if mixed directly.
        const next = remaining === 1 ? this.chunks.get(index + 1) : undefined;
        const a = chunk.pcm[p + c]!, b = chunk.pcm[p + c + 2] ?? next?.pcm[c] ?? a;
        const x = chunk.original[p + c]!, y = chunk.original[p + c + 2] ?? next?.original[c] ?? x;
        const instrumental = a + (b - a) * (position - frame);
        const original = x + (y - x) * (position - frame);
        const mixed = instrumental + (original - instrumental) * this.vocal;
        sink[c]![i] = dry + (mixed - dry) * this.wet;
      }
    }
  }
}

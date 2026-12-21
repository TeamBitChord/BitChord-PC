// UVR MDX-Net Karaoke 2. The model takes 256 centred STFT frames, with four
// planes (left real/imaginary, right real/imaginary) and 2048 frequency bins.
const FFT = 5120;
const HOP = 1024;
const BINS = 2048;
const STEPS = 256;
const CHUNK = HOP * (STEPS - 1);
export const PAD = FFT / 2;
export const STRIDE = CHUNK - 2 * PAD;
const COMPENSATE = 1.065;

// 5120 = 5 x 1024. Five radix-2 transforms followed by a five-way butterfly.
// The worker processes one chunk at a time, so scratch space is reusable.
const M = FFT / 5;
const cos = Float64Array.from({ length: FFT }, (_, i) => Math.cos(2 * Math.PI * i / FFT));
const sin = Float64Array.from({ length: FFT }, (_, i) => -Math.sin(2 * Math.PI * i / FFT));
const hann = cos.map(c => 0.5 - 0.5 * c);
const reverse = Uint16Array.from({ length: M }, (_, i) => {
  let r = 0;
  for (let n = M; n > 1; n >>= 1, i >>= 1) r = (r << 1) | (i & 1);
  return r;
});
const tr = new Float64Array(FFT);
const ti = new Float64Array(FFT);

function fft(re: Float64Array, im: Float64Array, inverse = false) {
  for (let r = 0; r < 5; r++) {
    const base = r * M;
    for (let j = 0; j < M; j++) {
      const dest = base + reverse[j]!;
      tr[dest] = re[r + 5 * j]!;
      ti[dest] = inverse ? -im[r + 5 * j]! : im[r + 5 * j]!;
    }
    for (let len = 2; len <= M; len *= 2) {
      const half = len / 2;
      for (let s = base; s < base + M; s += len) {
        for (let j = 0; j < half; j++) {
          const w = j * (FFT / len);
          const a = s + j, b = a + half;
          const xr = tr[b]! * cos[w]! - ti[b]! * sin[w]!;
          const xi = tr[b]! * sin[w]! + ti[b]! * cos[w]!;
          tr[b] = tr[a]! - xr;
          ti[b] = ti[a]! - xi;
          tr[a] = tr[a]! + xr;
          ti[a] = ti[a]! + xi;
        }
      }
    }
  }
  for (let k = 0; k < FFT; k++) {
    let sr = 0, si = 0;
    for (let r = 0; r < 5; r++) {
      const w = (r * k) % FFT, j = r * M + k % M;
      sr += tr[j]! * cos[w]! - ti[j]! * sin[w]!;
      si += tr[j]! * sin[w]! + ti[j]! * cos[w]!;
    }
    re[k] = inverse ? sr / FFT : sr;
    im[k] = inverse ? -si / FFT : si;
  }
}

const index = (plane: number, bin: number, step: number) => (plane * BINS + bin) * STEPS + step;

export async function separate(pcm: Float32Array, run: (input: Float32Array) => Promise<Float32Array>,
  offset = 0, count = pcm.length / 2): Promise<Float32Array> {
  if (pcm.length % 2 || !Number.isInteger(offset) || !Number.isInteger(count) ||
      offset < 0 || count < 1 || count > STRIDE || offset + count > pcm.length / 2) {
    throw new RangeError('Invalid stereo PCM range');
  }
  const input = new Float32Array(4 * BINS * STEPS);
  const re = new Float64Array(FFT), im = new Float64Array(FFT);
  for (let t = 0; t < STEPS; t++) {
    for (let i = 0; i < FFT; i++) {
      const j = t * HOP + i - PAD;
      const reflected = j < 0 ? -j : j >= CHUNK ? 2 * (CHUNK - 1) - j : j;
      const p = 2 * (reflected + offset - PAD);
      re[i] = (pcm[p] ?? 0) * hann[i]!;
      im[i] = (pcm[p + 1] ?? 0) * hann[i]!;
    }
    fft(re, im);
    // Recover the two real spectra from FFT(left + i * right).
    for (let f = 0; f < BINS; f++) {
      const g = (FFT - f) % FFT;
      input[index(0, f, t)] = (re[f]! + re[g]!) / 2;
      input[index(1, f, t)] = (im[f]! - im[g]!) / 2;
      input[index(2, f, t)] = (im[f]! + im[g]!) / 2;
      input[index(3, f, t)] = (re[g]! - re[f]!) / 2;
    }
  }
  const spec = await run(input);
  if (spec.length !== input.length) throw new Error('Model output has the wrong size');
  const out = new Float32Array(count * 2);
  const weight = new Float64Array(count);
  for (let t = 0; t < STEPS; t++) {
    re.fill(0);
    im.fill(0);
    for (let f = 0; f < BINS; f++) {
      const lr = spec[index(0, f, t)]!, li = f ? spec[index(1, f, t)]! : 0;
      const rr = spec[index(2, f, t)]!, ri = f ? spec[index(3, f, t)]! : 0;
      re[f] = lr - ri;
      im[f] = li + rr;
      if (f) {
        re[FFT - f] = lr + ri;
        im[FFT - f] = rr - li;
      }
    }
    fft(re, im, true);
    // Remove both the centred STFT padding and the model's context.
    const start = t * HOP - 2 * PAD;
    for (let i = Math.max(0, -start); i < Math.min(FFT, count - start); i++) {
      const j = start + i, w = hann[i]!;
      out[2 * j] = out[2 * j]! + re[i]! * w;
      out[2 * j + 1] = out[2 * j + 1]! + im[i]! * w;
      weight[j] = weight[j]! + w * w;
    }
  }
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! * COMPENSATE / weight[i >> 1]!;
    if (!Number.isFinite(out[i])) throw new Error('Invalid model output');
  }
  return out;
}

import { utilityProcess, type UtilityProcess } from 'electron';
import { join } from 'node:path';

let worker: UtilityProcess | undefined;
let pending: ((error: Error) => void) | undefined;

export async function dispose() {
  const old = worker;
  worker = undefined;
  pending?.(new Error('Karaoke stopped'));
  old?.kill();
}

// One request at a time per DirectML session. A crashed or stalled driver must not block playback.
export async function separate(modelPath: string, pcm: Float32Array, offset: number, count: number) {
  if (pending) throw new Error('Karaoke is busy');
  const child = worker ??= utilityProcess.fork(join(__dirname, 'dist', 'karaoke.cjs'));
  return new Promise<Float32Array>((resolve, reject) => {
    const timeout = setTimeout(() => void dispose(), 30_000);
    function finish(error?: Error, data?: Float32Array) {
      clearTimeout(timeout);
      child.off('message', receive);
      child.off('exit', exited);
      pending = undefined;
      if (error) reject(error);
      else resolve(data!);
    }
    function receive(data: unknown) {
      if (data instanceof Float32Array && data.length === count * 2) finish(undefined, data);
      else finish(new Error(typeof data === 'string' ? data : 'Invalid instrumental'));
    }
    function exited() {
      worker = undefined;
      finish(new Error('Karaoke worker exited'));
    }
    pending = finish;
    child.once('message', receive);
    child.once('exit', exited);
    try { child.postMessage({ modelPath, pcm, offset, count }); }
    catch (error) { finish(error as Error); }
  });
}

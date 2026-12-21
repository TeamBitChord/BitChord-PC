import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { app, ipcMain } from 'electron';
import { STRIDE, PAD } from './mdx';
import { dispose, separate } from './client';

const fileName = 'UVR_MDXNET_KARA_2.onnx';
const hash = 'bf32e15105a09c0f7dddd2b67346146334d6f3ecb399ed7638eba2ab07cbf5f4';
const bytes = 52_786_726;
const url = `https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/${fileName}`;
const modelPath = () => join(app.getPath('userData'), 'models', fileName);
let verified: { path: string; size: number; mtimeMs: number } | undefined;
let mutation = Promise.resolve();
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const next = mutation.then(work, work);
  mutation = next.then(() => undefined, () => undefined);
  return next;
}

async function installed() {
  try {
    const path = modelPath();
    const info = await stat(path);
    if (info.size !== bytes) return false;
    if (verified?.path === path && verified.size === info.size && verified.mtimeMs === info.mtimeMs) return true;
    const h = createHash('sha256');
    for await (const chunk of createReadStream(path)) h.update(chunk);
    const valid = h.digest('hex') === hash;
    verified = valid ? { path, size: info.size, mtimeMs: info.mtimeMs } : undefined;
    return valid;
  } catch {
    return false;
  }
}

export function registerKaraoke(validSender: (e: Electron.IpcMainInvokeEvent) => boolean): void {
  let generation = 0;
  ipcMain.handle('karaoke:installed', (e) => validSender(e) ? installed() : false);
  ipcMain.handle('karaoke:download', async (e) => {
    if (!validSender(e)) return false;
    return serialize(async () => {
      const path = modelPath();
      if (await installed()) return true;
      const part = `${path}.part`;
      try {
        await mkdir(join(app.getPath('userData'), 'models'), { recursive: true });
        const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });
        if (!response.ok || !response.body) throw new Error('Model download failed');
        let size = 0;
        const h = createHash('sha256');
        const meter = new Transform({
          transform(chunk, _encoding, done) {
            size += chunk.length;
            if (size > bytes) return done(new Error('Model too large'));
            h.update(chunk);
            done(null, chunk);
          },
        });
        await pipeline(response.body, meter, createWriteStream(part));
        if (size !== bytes || h.digest('hex') !== hash) throw new Error('Model checksum mismatch');
        await rename(part, path);
        verified = { path, size: bytes, mtimeMs: (await stat(path)).mtimeMs };
        return true;
      } finally {
        await rm(part, { force: true });
      }
    });
  });
  ipcMain.handle('karaoke:remove', async (e) => {
    if (!validSender(e)) return false;
    return serialize(async () => {
      generation++;
      await dispose();
      await rm(modelPath(), { force: true });
      verified = undefined;
      return true;
    });
  });
  ipcMain.handle('karaoke:separate', async (e, pcm: unknown, offset: unknown, count: unknown) => {
    const request = generation;
    if (!validSender(e) || !(pcm instanceof Float32Array) || pcm.length % 2 !== 0 ||
        pcm.length > 2 * (STRIDE + 2 * PAD) || typeof offset !== 'number' || typeof count !== 'number' ||
        !Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset < 0 || offset > PAD ||
        count < 1 || count > STRIDE || offset + count > pcm.length / 2 || !(await installed()) || generation !== request) {
      throw new Error('Invalid Karaoke request or missing model');
    }
    return separate(modelPath(), pcm, offset, count);
  });
  ipcMain.handle('karaoke:dispose', async (e) => {
    if (!validSender(e)) return;
    generation++;
    await dispose();
  });
}

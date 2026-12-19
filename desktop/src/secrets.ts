import { app, safeStorage } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Small named secrets kept out of settings.json, sealed by the OS keychain
 * when it has one (DPAPI on Windows, Keychain on macOS, libsecret on Linux).
 * The renderer reaches this through bitchordDesktop.secrets only; it never
 * sees the file.
 */

interface Sealed {
  sealed: boolean;
  data: string;
}

let cache: Record<string, Sealed> | null = null;

const file = () => join(app.getPath('userData'), 'secrets.json');

function load(): Record<string, Sealed> {
  if (cache) return cache;
  try {
    cache = JSON.parse(readFileSync(file(), 'utf8')) as Record<string, Sealed>;
  } catch {
    cache = {};
  }
  return cache;
}

function flush(data: Record<string, Sealed>): void {
  const path = file();
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
  renameSync(temp, path);
}

export function getSecret(name: string): string | null {
  const entry = load()[name];
  if (!entry) return null;
  try {
    return entry.sealed ? safeStorage.decryptString(Buffer.from(entry.data, 'base64')) : entry.data;
  } catch (error) {
    console.warn(`BitChord: could not unseal secret ${name}`, error);
    return null;
  }
}

export function setSecret(name: string, value: string | null): void {
  const data = load();
  if (value === null || value === '') {
    delete data[name];
  } else {
    data[name] = safeStorage.isEncryptionAvailable()
      ? { sealed: true, data: safeStorage.encryptString(value).toString('base64') }
      : { sealed: false, data: value };
  }
  flush(data);
}

import { app, net } from 'electron';
import { existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Readable } from 'node:stream';

/** Bit-Perfect is Windows-only (WASAPI Exclusive & Steinberg ASIO); macOS and Linux keep the shared Chromium output. */
export type ExclusiveBackend = 'wasapi' | 'asio' | 'none';
export type BitPerfectBackendPref = 'auto' | 'wasapi' | 'asio';

export interface ExclusiveCapabilities {
  platform: NodeJS.Platform;
  osName: string;
  backend: ExclusiveBackend;
  backendLabel: string;
  decoderLabel: string;
  supported: boolean;
  asioAvailable?: boolean;
  reason?: string;
}

export interface ExclusiveOutputDevice {
  id: string;
  name: string;
  backend?: 'wasapi' | 'asio';
  kind: string;
  enumerator: string;
  isDefault: boolean;
  isExternal: boolean;
  isBluetooth?: boolean;
  supportsControlPanel?: boolean;
  defaultSampleRateHz: number;
  defaultChannels: number;
  defaultBitDepth: number;
}

export interface ExclusiveState {
  active: boolean;
  paused: boolean;
  ended: boolean;
  deviceLost: boolean;
  clockFlowing?: boolean;
  backend?: ExclusiveBackend | string;
  deviceId: string;
  deviceName: string;
  driverName?: string;
  currentTimeSec: number;
  durationSec: number;
  sourceSampleRateHz: number;
  sourceBitDepth: number;
  sourceChannels: number;
  sourceCodec?: string;
  sourceLossless?: boolean;
  outputSampleRateHz: number;
  outputBitDepth: number;
  outputContainerBits: number;
  outputChannels?: number;
  wireFormat?: string;
  resampled?: boolean;
  channelRemixed?: boolean;
  bufferFrames: number;
  latencyMs: number;
  ringLatencyMs?: number;
  trackGeneration?: number;
  error: string;
}

export interface ExclusiveStartOptions {
  path?: string;
  url?: string;
  bytes?: Uint8Array;
  deviceId?: string | null;
  backend?: BitPerfectBackendPref;
  autoExternalOnly?: boolean;
  startSec?: number;
  paused?: boolean;
  volume?: number;
  trackGeneration?: number;
}

export interface ExclusiveStartResult {
  ok: boolean;
  error: string;
  fallbackReason?: string;
  state: ExclusiveState;
}

interface NativeAudioModule {
  listDevices(options?: { refresh?: boolean } | boolean): ExclusiveOutputDevice[];
  openControlPanel?(options?: { deviceId?: string } | string): { ok: boolean; error: string };
  start(options: {
    path?: string;
    bytes?: Uint8Array;
    deviceId?: string;
    backend?: BitPerfectBackendPref;
    startSec?: number;
    paused?: boolean;
    volume?: number;
    trackGeneration?: number;
  }): ExclusiveStartResult;
  startAsync(options: {
    path?: string;
    bytes?: Uint8Array;
    deviceId?: string;
    backend?: BitPerfectBackendPref;
    startSec?: number;
    paused?: boolean;
    volume?: number;
    trackGeneration?: number;
  }): Promise<ExclusiveStartResult>;
  pause(): void;
  resume(): void;
  setVolume?(volume: number): void;
  seek(sec: number): void;
  stop(): void;
  stopAsync(): Promise<void>;
  getState(): ExclusiveState;
}

export const EMPTY_EXCLUSIVE_STATE: ExclusiveState = {
  active: false,
  paused: false,
  ended: false,
  deviceLost: false,
  clockFlowing: false,
  backend: 'none',
  deviceId: '',
  deviceName: '',
  driverName: '',
  currentTimeSec: 0,
  durationSec: 0,
  sourceSampleRateHz: 0,
  sourceBitDepth: 0,
  sourceChannels: 0,
  sourceCodec: '',
  sourceLossless: false,
  outputSampleRateHz: 0,
  outputBitDepth: 0,
  outputContainerBits: 0,
  outputChannels: 0,
  wireFormat: '',
  resampled: false,
  channelRemixed: false,
  bufferFrames: 0,
  latencyMs: 0,
  ringLatencyMs: 0,
  trackGeneration: 0,
  error: '',
};

let nativeCache: NativeAudioModule | null | undefined;
let capabilitiesCache: ExclusiveCapabilities | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let stateListener: ((state: ExclusiveState) => void) | null = null;
let activeStreamProxy: Server | null = null;
let opSeq = 0;

function nativeFilenameForPlatform(platform: NodeJS.Platform): string | null {
  return platform === 'win32' ? 'wasapi_exclusive.node' : null;
}

function loadNativeAddon(): NativeAudioModule | null {
  if (nativeCache !== undefined) return nativeCache;
  const addonFile = nativeFilenameForPlatform(process.platform);
  if (!addonFile) {
    nativeCache = null;
    return null;
  }

  const candidates = [join(__dirname, addonFile), join(__dirname, '..', 'out', addonFile)].map((p) =>
    p.includes('app.asar') ? p.replace('app.asar', 'app.asar.unpacked') : p,
  );

  const target = candidates.find((p) => existsSync(p));
  if (!target) {
    nativeCache = null;
    return null;
  }

  try {
    const req = createRequire(typeof __filename !== 'undefined' ? __filename : import.meta.url);
    nativeCache = req(target) as NativeAudioModule;
    return nativeCache;
  } catch (error) {
    console.warn(`BitChord: failed to load native audio addon at ${target}:`, error);
    nativeCache = null;
    return null;
  }
}

export function detectExclusiveCapabilities(
  platform: NodeJS.Platform = process.platform,
  nativeAvailable = platform === process.platform ? loadNativeAddon() !== null : false,
  asioAvailable = false,
): ExclusiveCapabilities {
  switch (platform) {
    case 'win32':
      return {
        platform,
        osName: 'Windows',
        backend: 'wasapi',
        backendLabel: asioAvailable ? 'WASAPI Exclusive / ASIO' : 'WASAPI Exclusive',
        decoderLabel: 'Windows Media Foundation (Native)',
        supported: nativeAvailable,
        ...(asioAvailable ? { asioAvailable: true } : {}),
        ...(nativeAvailable ? {} : { reason: 'Native WASAPI Exclusive / ASIO module (wasapi_exclusive.node) is not built' }),
      };
    default:
      return {
        platform,
        osName: platform,
        backend: 'none',
        backendLabel: 'Unsupported OS',
        decoderLabel: 'Unavailable',
        supported: false,
        reason: 'Bit-Perfect output is only available on Windows (WASAPI Exclusive / ASIO)',
      };
  }
}

/** Auto-detects the OS native bit-perfect backend once and caches it in main-process memory. */
export function getExclusiveCapabilities(refresh = false): ExclusiveCapabilities {
  if (!capabilitiesCache || refresh) {
    const mod = loadNativeAddon();
    let asioAvailable = false;
    if (mod) {
      try {
        asioAvailable = mod.listDevices({ refresh }).some((d) => d.backend === 'asio');
      } catch {
        asioAvailable = false;
      }
    }
    capabilitiesCache = detectExclusiveCapabilities(process.platform, mod !== null, asioAvailable);
  }
  return capabilitiesCache;
}

export function isExclusiveSupported(): boolean {
  return getExclusiveCapabilities().supported;
}

export function listExclusiveDevices(refresh = false): ExclusiveOutputDevice[] {
  const mod = loadNativeAddon();
  if (!mod) return [];
  try {
    return mod.listDevices({ refresh });
  } catch (error) {
    console.warn('BitChord: listExclusiveDevices failed:', error);
    return [];
  }
}

export function openExclusiveControlPanel(deviceId?: string | null): { ok: boolean; error: string } {
  const mod = loadNativeAddon();
  if (!mod || !mod.openControlPanel) {
    return { ok: false, error: 'Native ASIO control panel bridge is unavailable' };
  }
  try {
    return mod.openControlPanel({ deviceId: typeof deviceId === 'string' ? deviceId : '' });
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

export function setExclusiveVolume(volume: number): void {
  const mod = loadNativeAddon();
  if (!mod || !mod.setVolume) return;
  const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1.0;
  mod.setVolume(clamped);
}

export function isBluetoothAudioDevice(
  device: Pick<ExclusiveOutputDevice, 'name' | 'enumerator' | 'isBluetooth'>,
): boolean {
  if (device.isBluetooth) return true;
  const enumerator = device.enumerator ?? '';
  const name = device.name ?? '';
  return /^bth/i.test(enumerator) || /bluetooth/i.test(enumerator) || /\bbluetooth\b/i.test(name) || /hands-free ag/i.test(name);
}

/** Non-Bluetooth wired/internal/USB/HDMI/ASIO endpoints are eligible; hardware negotiation governs truth. */
export function isBitPerfectEligibleDevice(
  device: Pick<ExclusiveOutputDevice, 'name' | 'enumerator' | 'isExternal' | 'isBluetooth'>,
): boolean {
  return !isBluetoothAudioDevice(device);
}

function isAsioDevice(device: Pick<ExclusiveOutputDevice, 'id' | 'backend'>): boolean {
  return device.backend === 'asio' || /^asio:/i.test(device.id);
}

/**
 * Chooses the best active external non-Bluetooth WASAPI output (USB DAC, SPDIF, line out, headphones).
 */
export function pickAutoExternalDevice(devices: ExclusiveOutputDevice[]): ExclusiveOutputDevice | null {
  const eligible = devices.filter((d) => !isAsioDevice(d) && Boolean(d.isExternal) && !isBluetoothAudioDevice(d));
  const defaultExt = eligible.find((d) => d.isDefault);
  if (defaultExt) return defaultExt;
  const usbExt = eligible.find((d) => /usb/i.test(d.enumerator));
  if (usbExt) return usbExt;
  return eligible[0] ?? null;
}

/** Resolves the WASAPI or ASIO endpoint to open universally while strictly blocking Bluetooth. */
export function resolveExclusiveTargetDevice(
  devices: ExclusiveOutputDevice[],
  requestedId: string | null | undefined,
  autoExternalOnly = false,
  backendPref: BitPerfectBackendPref = 'auto',
): { device: ExclusiveOutputDevice | null; reason?: string } {
  if (devices.length === 0) return { device: null, reason: 'No active Windows audio output devices found' };
  const cleanId = typeof requestedId === 'string' && requestedId.trim() ? requestedId.trim() : null;
  if (cleanId) {
    const cleanLower = cleanId.toLowerCase();
    const exact = devices.find((d) => d.id.toLowerCase() === cleanLower);
    if (!exact) return { device: null, reason: 'Selected audio device is disconnected' };
    if (isBluetoothAudioDevice(exact)) {
      return { device: null, reason: 'Bit-Perfect output is not available on Bluetooth devices' };
    }
    return { device: exact };
  }

  if (backendPref === 'asio') {
    const asioDevices = devices.filter((d) => isAsioDevice(d) && !isBluetoothAudioDevice(d));
    if (asioDevices.length === 0) {
      return { device: null, reason: 'No ASIO audio driver installed' };
    }
    const defaultAsio = asioDevices.find((d) => d.isDefault) ?? asioDevices[0]!;
    return { device: defaultAsio };
  }

  const wasapiDevices = devices.filter((d) => !isAsioDevice(d));
  if (wasapiDevices.some((d) => d.isDefault && isBluetoothAudioDevice(d))) {
    return { device: null, reason: 'Bit-Perfect output is not available on Bluetooth devices' };
  }
  const defaultDev = wasapiDevices.find((d) => d.isDefault);

  if (autoExternalOnly) {
    const ext = pickAutoExternalDevice(wasapiDevices);
    if (!ext) {
      return {
        device: null,
        reason: 'No external speaker or USB DAC connected',
      };
    }
    return { device: ext };
  }

  if (defaultDev) {
    return { device: defaultDev };
  }

  const externalCandidate = pickAutoExternalDevice(wasapiDevices);
  if (externalCandidate) return { device: externalCandidate };

  const nonBtWasapi = wasapiDevices.find(isBitPerfectEligibleDevice);
  if (nonBtWasapi) return { device: nonBtWasapi };

  if (wasapiDevices.some(isBluetoothAudioDevice)) {
    return { device: null, reason: 'Bit-Perfect output is not available on Bluetooth devices' };
  }

  const asioFallback = devices.find((d) => isAsioDevice(d) && isBitPerfectEligibleDevice(d));
  if (asioFallback) return { device: asioFallback };

  return { device: null, reason: 'No active non-Bluetooth audio output devices found' };
}

function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function closeStreamProxy(): void {
  if (!activeStreamProxy) return;
  const server = activeStreamProxy;
  activeStreamProxy = null;
  try {
    server.closeAllConnections?.();
    server.close();
  } catch {
    // Ignore close errors.
  }
}

async function openLoopbackHttpProxy(remoteUrl: string): Promise<string> {
  closeStreamProxy();
  const userAgent = `BitChord/v${app.getVersion()} (desktop; ${process.platform})`;
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    try {
      const headers: Record<string, string> = { 'User-Agent': userAgent };
      if (typeof req.headers.range === 'string') headers.Range = req.headers.range;
      const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
      const upstream = await net.fetch(remoteUrl, {
        method,
        headers,
        credentials: 'omit',
        signal: abort.signal,
        bypassCustomProtocolHandlers: true,
      });
      const outHeaders: Record<string, string> = {};
      for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const v = upstream.headers.get(name);
        if (v) outHeaders[name] = v;
      }
      res.writeHead(upstream.status, outHeaders);
      if (method === 'HEAD' || !upstream.body) {
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  activeStreamProxy = server;
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    closeStreamProxy();
    throw new Error('Failed starting local exclusive media proxy');
  }
  return `http://127.0.0.1:${addr.port}/audio`;
}

function startPolling(mod: NativeAudioModule): void {
  stopPolling();
  pollTimer = setInterval(() => {
    try {
      const state = mod.getState();
      stateListener?.(state);
      if (!state.active || state.ended || state.deviceLost) {
        if (state.ended || state.deviceLost) {
          mod.stop();
          closeStreamProxy();
        }
        stopPolling();
      }
    } catch {
      stopPolling();
    }
  }, 50);
}

export function onExclusiveState(listener: (state: ExclusiveState) => void): void {
  stateListener = listener;
}

export async function startExclusivePlayback(options: ExclusiveStartOptions): Promise<ExclusiveStartResult> {
  const mySeq = ++opSeq;
  const mod = loadNativeAddon();
  const caps = getExclusiveCapabilities();
  if (!mod || !caps.supported) {
    return {
      ok: false,
      error: caps.reason ?? `Bit-Perfect output is unavailable on ${caps.osName}`,
      state: { ...EMPTY_EXCLUSIVE_STATE },
    };
  }

  const backendPref: BitPerfectBackendPref =
    options.backend === 'asio' || options.backend === 'wasapi' ? options.backend : 'auto';
  const autoExternalOnly = Boolean(options.autoExternalOnly);
  let devices = listExclusiveDevices(false);
  let target = resolveExclusiveTargetDevice(devices, options.deviceId, autoExternalOnly, backendPref);
  if (!target.device && options.deviceId) {
    devices = listExclusiveDevices(true);
    target = resolveExclusiveTargetDevice(devices, options.deviceId, autoExternalOnly, backendPref);
  }
  if (!target.device) {
    await mod.stopAsync().catch(() => mod.stop());
    closeStreamProxy();
    stopPolling();
    const empty = { ...EMPTY_EXCLUSIVE_STATE };
    stateListener?.(empty);
    return {
      ok: false,
      error: target.reason ?? 'Target audio output unavailable',
      fallbackReason: target.reason,
      state: empty,
    };
  }

  let bytes: Uint8Array | undefined;
  if (options.bytes instanceof Uint8Array) bytes = options.bytes;
  else if (ArrayBuffer.isView(options.bytes)) {
    const view = options.bytes as ArrayBufferView;
    bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }

  await mod.stopAsync().catch(() => mod.stop());
  closeStreamProxy();
  if (mySeq !== opSeq) {
    return { ok: false, error: 'Cancelled by newer playback request', state: { ...EMPTY_EXCLUSIVE_STATE } };
  }

  let sourcePath = typeof options.path === 'string' ? options.path : undefined;
  if (!sourcePath && !bytes && typeof options.url === 'string' && /^https?:\/\//i.test(options.url)) {
    sourcePath = await openLoopbackHttpProxy(options.url);
    if (mySeq !== opSeq) {
      closeStreamProxy();
      return { ok: false, error: 'Cancelled by newer playback request', state: { ...EMPTY_EXCLUSIVE_STATE } };
    }
  }

  const effectiveBackend: BitPerfectBackendPref = isAsioDevice(target.device)
    ? 'asio'
    : backendPref === 'auto'
      ? 'wasapi'
      : backendPref;

  const res = await mod.startAsync({
    path: sourcePath,
    bytes,
    deviceId: target.device.id,
    backend: effectiveBackend,
    startSec: typeof options.startSec === 'number' && Number.isFinite(options.startSec) ? options.startSec : 0,
    paused: Boolean(options.paused),
    volume: typeof options.volume === 'number' && Number.isFinite(options.volume) ? Math.max(0, Math.min(1, options.volume)) : 1.0,
    trackGeneration: typeof options.trackGeneration === 'number' && Number.isFinite(options.trackGeneration) ? options.trackGeneration : 0,
  });

  if (mySeq !== opSeq) {
    await mod.stopAsync().catch(() => mod.stop());
    closeStreamProxy();
    stopPolling();
    return { ok: false, error: 'Cancelled by newer playback request', state: { ...EMPTY_EXCLUSIVE_STATE } };
  }

  if (!res.ok) closeStreamProxy();
  stateListener?.(res.state);
  if (res.ok) startPolling(mod);
  else stopPolling();
  return res;
}

export function pauseExclusivePlayback(): void {
  const mod = loadNativeAddon();
  if (!mod) return;
  mod.pause();
  stateListener?.(mod.getState());
}

export function resumeExclusivePlayback(): void {
  const mod = loadNativeAddon();
  if (!mod) return;
  mod.resume();
  stateListener?.(mod.getState());
}

export function seekExclusivePlayback(sec: number): void {
  const mod = loadNativeAddon();
  if (!mod) return;
  mod.seek(Number.isFinite(sec) ? Math.max(0, sec) : 0);
  stateListener?.(mod.getState());
}

export async function stopExclusivePlayback(): Promise<void> {
  opSeq++;
  stopPolling();
  const mod = loadNativeAddon();
  if (mod) await mod.stopAsync().catch(() => mod.stop());
  closeStreamProxy();
  stateListener?.({ ...EMPTY_EXCLUSIVE_STATE });
}

export function disposeExclusiveSync(): void {
  opSeq++;
  stopPolling();
  const mod = loadNativeAddon();
  if (mod) mod.stop();
  closeStreamProxy();
}

export function getExclusivePlaybackState(): ExclusiveState {
  const mod = loadNativeAddon();
  if (!mod) return { ...EMPTY_EXCLUSIVE_STATE };
  return mod.getState();
}

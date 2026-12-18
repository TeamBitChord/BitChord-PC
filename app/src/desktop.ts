import { useMutation, useQuery } from '@tanstack/react-query';
import type { ConnectEvent, ConnectSnapshot, SessionMessage } from '@bitchord/shared/connect';
import type { Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';
import { queryClient } from '@/lib/queryClient';

/**
 * The desktop app's own API (desktop/src/preload.ts), present only when
 * the site runs there. The bridge itself goes through window messages, as
 * with the extension; this is just the app's window behaviour.
 */
export interface DesktopSettings {
  /** Closing the window keeps BitChord running in the system tray (the menu bar on macOS). */
  closeToTray: boolean;
  /** Windows WASAPI Exclusive & Steinberg ASIO direct pass-through (Bit-Perfect, bypass DSP). */
  bitPerfectAudio?: boolean;
  /** Preferred native exclusive backend ('auto' | 'wasapi' | 'asio'). */
  bitPerfectBackend?: 'auto' | 'wasapi' | 'asio';
  /** Specific WASAPI endpoint id or `asio:<Driver Name>`, or null for automatic output selection. */
  bitPerfectDeviceId?: string | null;
  /** Optional filter: restrict automatic WASAPI selection to external USB/SPDIF DACs only. */
  bitPerfectAutoExternalOnly?: boolean;
  /** When enabled, snaps software volume to 100% unity and locks slider/keyboard/mute controls. */
  bitPerfectLockVolume?: boolean;
}

/** Bit-Perfect is Windows-only (WASAPI Exclusive & Steinberg ASIO). */
export type ExclusiveBackend = 'wasapi' | 'asio' | 'none';

export interface ExclusiveCapabilities {
  platform: string;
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

/** Returns true for Bluetooth audio endpoints, which always re-encode and cannot carry bit-perfect PCM. */
export function isBluetoothOutputDevice(
  device: Pick<ExclusiveOutputDevice, 'name' | 'enumerator' | 'isBluetooth'>,
): boolean {
  if (device.isBluetooth) return true;
  const enumerator = device.enumerator ?? '';
  const name = device.name ?? '';
  return /^bth/i.test(enumerator) || /bluetooth/i.test(enumerator) || /\bbluetooth\b/i.test(name) || /hands-free ag/i.test(name);
}

/** Excludes Bluetooth endpoints while allowing wired internal/PCIe/HDMI/USB DACs and ASIO drivers. */
export function isBitPerfectEligibleDevice(
  device: Pick<ExclusiveOutputDevice, 'name' | 'enumerator' | 'isExternal' | 'isBluetooth'>,
): boolean {
  return !isBluetoothOutputDevice(device);
}

export interface ExclusiveAudioState {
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

export interface ExclusiveStartResult {
  ok: boolean;
  error: string;
  fallbackReason?: string;
  state: ExclusiveAudioState;
}

export interface SavedPlayback {
  accountId: string | null;
  track: Track;
  aliasVideoIds?: string[];
  recentVideoIds?: string[];
  positionSec: number;
  durationSec: number;
  source: QueueSource | null;
  lastYtVideoId?: string | null;
  savedAt: number;
}

interface WindowControls {
  minimize(): void;
  maximize(): void;
  close(): void;
  /** macOS only: shows or hides the native traffic lights (an older shell may lack it). */
  setVisible?(on: boolean): void;
}

interface DesktopWindow {
  state(): Promise<{ maximized: boolean; fullscreen: boolean }>;
  setFullScreen(on: boolean): Promise<boolean>;
  onStateChange?(callback: (state: { maximized: boolean; fullscreen: boolean }) => void): () => void;
}

export type ThumbarAction = 'toggleShuffle' | 'previous' | 'togglePlay' | 'next' | 'cycleRepeat';
export type TrayAction =
  | 'togglePlay'
  | 'previous'
  | 'next'
  | 'toggleShuffle'
  | 'cycleRepeat'
  | 'repeatOff'
  | 'repeatAll'
  | 'repeatOne'
  | 'toggleMute'
  | 'toggleLike'
  | 'startRadio'
  | 'openArtist'
  | 'openSong';

export interface ThumbarState {
  hasTrack: boolean;
  playing: boolean;
  hasNext: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
}

export interface TrayState extends ThumbarState {
  muted: boolean;
  canRate: boolean;
  canRadio?: boolean;
  radioActive?: boolean;
  liked: boolean;
  title: string | null;
  artist: string | null;
  artworkUrl: string | null;
}

export interface TrayPlaylistOption {
  playlistId: string;
  title: string;
}

export type TrayRpcRequest =
  | { id: number; type: 'getPlaylists' }
  | { id: number; type: 'addToPlaylist'; playlistId: string };

export type TrayRpcResult = {
  id: number;
  ok: boolean;
  playlists?: TrayPlaylistOption[];
  error?: string;
};

export interface ListedDownloadFile {
  path: string;
  fileName: string;
  stem: string;
  ext: string;
  sizeBytes: number;
  mtimeMs: number;
  lyricsExt: 'ttml' | 'lrc' | null;
  animatedArtExt: string | null;
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  durationSec?: number;
  hasCover?: boolean;
  coverUrl?: string | null;
}

interface DesktopApi {
  platform: string;
  deviceHeading?: () => Promise<string | null>;
  settings: {
    get(): Promise<DesktopSettings>;
    set(change: Partial<DesktopSettings>): Promise<DesktopSettings>;
  };
  paths?: {
    root(): Promise<string>;
  };
  downloads?: {
    /** Saves into Music/BitChord/songs; the full path, or null when refused. */
    save(name: string, extension: string, bytes: Uint8Array): Promise<string | null>;
    /** Saves lyrics (`.ttml` or `.lrc`) into Music/BitChord/lyrics; the full path, or null when refused. */
    saveLyrics?(name: string, extension: 'ttml' | 'lrc', content: string): Promise<string | null>;
    /** Reads sidecar lyrics (`.ttml` or `.lrc`) saved in Music/BitChord/lyrics for a downloaded track path. */
    readLyrics?(path: string): Promise<{ ext: 'ttml' | 'lrc'; content: string } | null>;
    /** Saves animated cover art (`.mp4` / `.ts`) into Music/BitChord/thumbnails; the full path, or null when refused. */
    saveAnimatedArt?(name: string, extension: string, bytes: Uint8Array): Promise<string | null>;
    /** Looks up saved animated art in Music/BitChord/thumbnails by song path, album, or title/artist. */
    findAnimatedArt?(query: {
      songPath?: string | null;
      title?: string | null;
      artist?: string | null;
      album?: string | null;
    }): Promise<{ fileName: string; ext: string; url: string } | null>;
    /** Whether a saved song file still exists on disk. */
    exists?(path: string): Promise<boolean>;
    /** Lists saved songs on disk inside Music/BitChord/songs. */
    list?(): Promise<ListedDownloadFile[]>;
    /** Removes a saved song file (and matching sidecar lyrics) from disk. */
    remove?(path: string): Promise<boolean>;
    /** Shows a saved file in the file manager (the songs folder, given null). */
    reveal(path: string | null): Promise<boolean>;
  };
  config?: {
    get(): Promise<Record<string, unknown>>;
    set(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  playback?: {
    get(): Promise<SavedPlayback | null>;
    set(state: SavedPlayback): Promise<SavedPlayback | null>;
    saveNow(state: SavedPlayback): void;
    updateThumbar?(state: ThumbarState): void;
    onThumbarAction?(callback: (action: ThumbarAction) => void): () => void;
    updateTray?(state: TrayState): void;
    onTrayAction?(callback: (action: TrayAction) => void): () => void;
    onTrayRpc?(callback: (request: TrayRpcRequest) => void): () => void;
    sendTrayRpcResult?(result: TrayRpcResult): void;
  };
  windowControls?: WindowControls;
  window?: DesktopWindow;
  openExternal?(url: string): void;
  exclusiveAudio?: {
    supported(): Promise<boolean>;
    capabilities?(options?: { refresh?: boolean }): Promise<ExclusiveCapabilities | null>;
    listDevices(options?: { refresh?: boolean }): Promise<ExclusiveOutputDevice[]>;
    openControlPanel?(options?: { deviceId?: string | null } | string): Promise<{ ok: boolean; error: string }>;
    state(): Promise<ExclusiveAudioState | null>;
    start(options: {
      path?: string;
      url?: string;
      bytes?: Uint8Array;
      deviceId?: string | null;
      backend?: 'auto' | 'wasapi' | 'asio';
      autoExternalOnly?: boolean;
      startSec?: number;
      paused?: boolean;
      volume?: number;
      trackGeneration?: number;
    }): Promise<ExclusiveStartResult | null>;
    pause(): Promise<void>;
    resume(): Promise<void>;
    setVolume?(volume: number): Promise<void>;
    seek(sec: number): Promise<void>;
    stop(): Promise<void>;
    onStateChange(callback: (state: ExclusiveAudioState) => void): () => void;
  };
  /** Software updates from the app's GitHub releases (desktop/src/updates.ts). */
  updates?: {
    snapshot(): Promise<UpdateSnapshot | null>;
    check(): Promise<UpdateSnapshot | null>;
    download(): Promise<void>;
    cancel(): Promise<void>;
    install(): Promise<boolean>;
    openRelease(): Promise<void>;
    /** The running version's own release notes (GitHub), for the version number's "What's new". */
    notes?(): Promise<{ version: string; notes: string | null; releaseUrl: string | null } | null>;
    onChange(callback: (snapshot: UpdateSnapshot) => void): () => void;
  };
  /** BitChord Connect: phones running BitChord on this network (desktop/src/connect). */
  connect?: {
    snapshot(): Promise<ConnectSnapshot | null>;
    set(change: { enabled?: boolean; name?: string | null; form?: 'laptop' | 'desktop' }): Promise<ConnectSnapshot | null>;
    pair(id: string): Promise<void>;
    cancelPairing(): Promise<void>;
    forget(id: string): Promise<void>;
    rescan(): Promise<void>;
    send(id: string, message: SessionMessage): Promise<boolean>;
    onEvent(callback: (event: ConnectEvent) => void): () => void;
  };
}

/** A release of TeamBitChord/BitChord-PC newer than this app (desktop/src/updateRelease.ts). */
export interface AvailableUpdate {
  version: string;
  releaseUrl: string;
  notes: string | null;
  asset: { name: string; url: string; size: number | null; sha256: string | null } | null;
}

export type UpdateDownload =
  | { state: 'idle' }
  | { state: 'downloading'; fraction: number | null }
  | { state: 'ready' }
  | { state: 'failed'; message: string };

/** Where software updates stand (desktop/src/updates.ts). */
export interface UpdateSnapshot {
  currentVersion: string;
  available: AvailableUpdate | null;
  download: UpdateDownload;
  /** How Install works here: nsis (Windows), dmg (macOS), appimage or deb (Linux). */
  installKind: 'nsis' | 'dmg' | 'appimage' | 'deb';
}

export const desktop: DesktopApi | null =
  typeof window !== 'undefined' ? ((window as { bitchordDesktop?: DesktopApi }).bitchordDesktop ?? null) : null;

let cachedDeviceHeading: { api: DesktopApi; heading: string } | null = null;

/** Fetches and caches the desktop OS/version log heading from the Electron main process. */
export async function warmDesktopLogHeading(api: DesktopApi | null = desktop): Promise<string | null> {
  if (!api?.deviceHeading) return null;
  const heading = await api.deviceHeading().catch(() => null);
  if (heading) cachedDeviceHeading = { api, heading };
  return heading;
}

if (desktop?.deviceHeading) {
  void warmDesktopLogHeading(desktop);
}

/** Returns `[BITCHORD DESKTOP ...]` for copied logs on desktop, or null in plain web browsers. */
export function getDesktopLogHeading(api: DesktopApi | null = desktop): string | null {
  if (!api) return null;
  if (cachedDeviceHeading?.api === api) return cachedDeviceHeading.heading;
  const os =
    api.platform === 'win32'
      ? 'Windows'
      : api.platform === 'darwin'
        ? 'macOS'
        : api.platform === 'linux'
          ? 'Linux'
          : api.platform;
  return `[BITCHORD DESKTOP ${os}]`;
}

/** Resets cached heading; intended for unit tests. */
export function resetDesktopLogHeadingForTests(): void {
  cachedDeviceHeading = null;
}

export const desktopSettingsKey = ['desktop', 'settings'] as const;
const settingsKey = desktopSettingsKey;
const exclusiveSupportedKey = ['desktop', 'exclusiveSupported'] as const;
const exclusiveCapabilitiesKey = ['desktop', 'exclusiveCapabilities'] as const;
export const exclusiveDevicesKey = ['desktop', 'exclusiveDevices'] as const;

/**
 * Bit-Perfect is hidden for now: Settings → Playback leaves out its section,
 * and the app reads the setting as off everywhere, so nobody is left with it
 * switched on and no way to switch it off. The saved choice is kept in the
 * desktop settings file; set this back to false to bring it all back.
 */
export const BIT_PERFECT_HIDDEN = false;

function withHiddenFeatures(settings: DesktopSettings | null): DesktopSettings | null {
  return settings && BIT_PERFECT_HIDDEN ? { ...settings, bitPerfectAudio: false } : settings;
}

const fetchDesktopSettings = async () => withHiddenFeatures(await desktop!.settings.get());

export function useDesktopSettings() {
  return useQuery({ queryKey: settingsKey, queryFn: fetchDesktopSettings, enabled: !!desktop, staleTime: Infinity }, queryClient);
}

export function getCachedDesktopSettings(): DesktopSettings | null {
  return queryClient.getQueryData<DesktopSettings>(settingsKey) ?? null;
}

export function isBitPerfectVolumeLockedSetting(): boolean {
  const s = getCachedDesktopSettings();
  return Boolean(desktop?.exclusiveAudio && s?.bitPerfectAudio && s?.bitPerfectLockVolume);
}

export async function loadDesktopSettings(): Promise<DesktopSettings | null> {
  if (!desktop?.settings) return null;
  if (desktop.exclusiveAudio?.capabilities) {
    void queryClient
      .ensureQueryData({
        queryKey: exclusiveCapabilitiesKey,
        queryFn: async () => (await desktop!.exclusiveAudio!.capabilities!()) ?? fallbackExclusiveCapabilities(),
        staleTime: Infinity,
      })
      .catch(() => {});
  }
  const cached = getCachedDesktopSettings();
  if (cached) return cached;
  return queryClient.ensureQueryData({ queryKey: settingsKey, queryFn: fetchDesktopSettings, staleTime: Infinity }).catch(() => null);
}

export function useExclusiveSupported() {
  return useQuery(
    {
      queryKey: exclusiveSupportedKey,
      queryFn: () => desktop!.exclusiveAudio!.supported(),
      enabled: Boolean(desktop?.exclusiveAudio),
      staleTime: Infinity,
    },
    queryClient,
  );
}

export function fallbackExclusiveCapabilities(platform = desktop?.platform ?? null): ExclusiveCapabilities {
  switch (platform) {
    case 'win32':
      return {
        platform: 'win32',
        osName: 'Windows',
        backend: 'wasapi',
        backendLabel: 'WASAPI Exclusive',
        decoderLabel: 'Windows Media Foundation (Native)',
        supported: false,
      };
    default:
      return {
        platform: platform ?? 'unknown',
        osName: platform ?? 'Desktop',
        backend: 'none',
        backendLabel: 'Native Exclusive Audio',
        decoderLabel: 'Chromium Media Engine',
        supported: false,
      };
  }
}

export function useExclusiveCapabilities() {
  return useQuery(
    {
      queryKey: exclusiveCapabilitiesKey,
      queryFn: async () => (await desktop!.exclusiveAudio!.capabilities?.()) ?? fallbackExclusiveCapabilities(),
      enabled: Boolean(desktop?.exclusiveAudio),
      staleTime: Infinity,
    },
    queryClient,
  );
}

export function getCachedExclusiveCapabilities(): ExclusiveCapabilities {
  return queryClient.getQueryData<ExclusiveCapabilities>(exclusiveCapabilitiesKey) ?? fallbackExclusiveCapabilities();
}

export function useExclusiveDevices(enabled = true) {
  return useQuery(
    {
      queryKey: exclusiveDevicesKey,
      queryFn: () => desktop!.exclusiveAudio!.listDevices({ refresh: false }),
      enabled: Boolean(desktop?.exclusiveAudio) && enabled,
      staleTime: 30_000,
    },
    queryClient,
  );
}

export function refreshExclusiveDevices() {
  return queryClient.fetchQuery({
    queryKey: exclusiveDevicesKey,
    queryFn: () => desktop!.exclusiveAudio!.listDevices({ refresh: true }),
    staleTime: 0,
  });
}

function isAsioDeviceEntry(device: Pick<ExclusiveOutputDevice, 'id' | 'backend'>): boolean {
  return device.backend === 'asio' || /^asio:/i.test(device.id);
}

/** Previews which eligible non-Bluetooth endpoint Bit-Perfect will target given current preferences. */
export function resolveExclusivePreviewDevice(
  devices: readonly ExclusiveOutputDevice[],
  deviceId: string | null | undefined,
  backendPref: 'auto' | 'wasapi' | 'asio' = 'auto',
): ExclusiveOutputDevice | null {
  const cleanId = typeof deviceId === 'string' && deviceId.trim() ? deviceId.trim().toLowerCase() : null;
  if (cleanId) {
    const exact = devices.find((d) => d.id.toLowerCase() === cleanId) ?? null;
    return exact && isBitPerfectEligibleDevice(exact) ? exact : null;
  }
  if (backendPref === 'asio') {
    const asio = devices.filter((d) => isAsioDeviceEntry(d) && isBitPerfectEligibleDevice(d));
    return asio.find((d) => d.isDefault) ?? asio[0] ?? null;
  }
  const wasapi = devices.filter((d) => !isAsioDeviceEntry(d));
  if (wasapi.some((d) => d.isDefault && isBluetoothOutputDevice(d))) return null;
  const defaultDev = wasapi.find((d) => d.isDefault);
  if (defaultDev) return defaultDev;
  const eligible = wasapi.filter(isBitPerfectEligibleDevice);
  const ext = eligible.find((d) => d.isExternal && /usb/i.test(d.enumerator)) ?? eligible.find((d) => d.isExternal);
  return ext ?? eligible[0] ?? null;
}

/** True when Bit-Perfect is enabled and at least one eligible non-Bluetooth output is active or targeted. */
export function isBitPerfectBypassActive({
  bitPerfectAudio,
  supported,
  exclusiveActive,
  deviceId,
  backendPref = 'auto',
  devices,
}: {
  bitPerfectAudio: boolean;
  supported: boolean;
  exclusiveActive: boolean;
  deviceId: string | null | undefined;
  backendPref?: 'auto' | 'wasapi' | 'asio';
  devices: readonly ExclusiveOutputDevice[];
}): boolean {
  if (!bitPerfectAudio || !supported) return false;
  if (exclusiveActive) return true;
  return resolveExclusivePreviewDevice(devices, deviceId, backendPref) !== null;
}

export function useBitPerfectBypass(exclusiveActive: boolean): boolean {
  const settings = useDesktopSettings();
  const capabilities = useExclusiveCapabilities();
  const exclusiveSupported = useExclusiveSupported();
  const supported = Boolean(
    desktop?.exclusiveAudio &&
      (capabilities.data?.backend ?? 'none') !== 'none' &&
      exclusiveSupported.data,
  );
  const devices = useExclusiveDevices(supported && Boolean(settings.data?.bitPerfectAudio));
  return isBitPerfectBypassActive({
    bitPerfectAudio: Boolean(settings.data?.bitPerfectAudio),
    supported,
    exclusiveActive,
    deviceId: settings.data?.bitPerfectDeviceId ?? null,
    backendPref: settings.data?.bitPerfectBackend ?? 'auto',
    devices: devices.data ?? [],
  });
}

export function useSetDesktopSettings() {
  return useMutation(
    {
      mutationFn: (change: Partial<DesktopSettings>) => desktop!.settings.set(change),
      onMutate: (change) => {
        const before = queryClient.getQueryData<DesktopSettings>(settingsKey);
        if (before) queryClient.setQueryData(settingsKey, { ...before, ...change });
        return before;
      },
      onSuccess: (settings) => queryClient.setQueryData(settingsKey, withHiddenFeatures(settings)),
      onError: (_error, _change, before) => before && queryClient.setQueryData(settingsKey, before),
    },
    queryClient,
  );
}

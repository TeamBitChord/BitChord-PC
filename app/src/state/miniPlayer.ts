import { create } from 'zustand';
import { desktop, type MiniPlayerSettings, type MiniPlayerSnapshot } from '@/desktop';

export const DEFAULT_MINI_PLAYER_SETTINGS: MiniPlayerSettings = {
  style: 'strip',
  pinned: true,
  lyrics: false,
  lyricsAutohide: true,
  alwaysShowWave: false,
  transparentLyrics: false,
  lyricsOpacity: 20,
  coverBg: true,
  pillExtended: false,
  coverBlur: 3,
  coverOpacity: 69,
};

export const DEFAULT_MINI_PLAYER_SNAPSHOT: MiniPlayerSnapshot = {
  mode: 'full',
  pinned: false,
  ghostMode: false,
  cardExpanded: false,
  cardOpensUp: true,
  transparentCapable: false,
  restartRequired: false,
  settings: { ...DEFAULT_MINI_PLAYER_SETTINGS },
};

interface MiniPlayerState {
  snapshot: MiniPlayerSnapshot;
  applySnapshot: (snapshot: MiniPlayerSnapshot | null | undefined) => void;
  toggle: (preferVideo?: boolean) => Promise<void>;
  enter: (preferVideo?: boolean) => Promise<void>;
  exit: () => Promise<void>;
  setPinned: (pinned: boolean) => Promise<void>;
  setGhostMode: (enabled: boolean) => Promise<void>;
  setCardExpanded: (expanded: boolean) => Promise<void>;
  updateSettings: (patch: Partial<MiniPlayerSettings>) => Promise<void>;
  relaunch: () => Promise<void>;
}

export const useMiniPlayer = create<MiniPlayerState>()((set) => ({
  snapshot: DEFAULT_MINI_PLAYER_SNAPSHOT,
  applySnapshot: (snapshot) => {
    if (!snapshot) return;
    set({ snapshot });
  },
  toggle: async (preferVideo = false) => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const next = await api.toggle(preferVideo);
    if (next) set({ snapshot: next });
  },
  enter: async (preferVideo = false) => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const next = await api.enter(preferVideo);
    if (next) set({ snapshot: next });
  },
  exit: async () => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const next = await api.exit();
    if (next) set({ snapshot: next });
  },
  setPinned: async (pinned) => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const next = await api.setPinned(pinned);
    if (next) set({ snapshot: next });
  },
  setGhostMode: async (enabled) => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const next = await api.setGhostMode(enabled);
    if (next) set({ snapshot: next });
  },
  setCardExpanded: async (expanded) => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const next = await api.setCard(expanded);
    if (next) set({ snapshot: next });
  },
  updateSettings: async (patch) => {
    const api = desktop?.miniPlayer;
    if (!api) return;
    const next = await api.setSettings(patch);
    if (next) set({ snapshot: next });
  },
  relaunch: async () => {
    await desktop?.miniPlayer?.relaunch();
  },
}));

/** Subscribes to Electron miniplayer snapshots and hydrates initial state. */
export function initMiniPlayer(): () => void {
  const api = desktop?.miniPlayer;
  if (!api) return () => {};
  const off = api.onStateChange((snapshot) => useMiniPlayer.getState().applySnapshot(snapshot));
  void api
    .snapshot()
    .then((snapshot) => useMiniPlayer.getState().applySnapshot(snapshot))
    .catch(() => undefined);
  return off;
}

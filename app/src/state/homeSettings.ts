import { create } from 'zustand';

interface HomeSettings {
  hideRecentlyPlayed: boolean;
  hideVideos: boolean;
  squareVideoThumbnails: boolean;
  hiddenSections: string[];
  sectionOrder: string[];
}

interface HomeSettingsState extends HomeSettings {
  setHideRecentlyPlayed: (hide: boolean) => void;
  setHideVideos: (hide: boolean) => void;
  setSectionHidden: (key: string, hidden: boolean) => void;
  setSectionOrder: (keys: string[]) => void;
  resetHomeLayout: () => void;
  setSquareVideoThumbnails: (square: boolean) => void;
}

const HOME_SETTINGS_KEY = 'bitchord:home-settings';
const DEFAULT_SETTINGS: HomeSettings = {
  hideRecentlyPlayed: false,
  hideVideos: false,
  squareVideoThumbnails: false,
  hiddenSections: [],
  sectionOrder: [],
};

function readSettings(): HomeSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(HOME_SETTINGS_KEY) ?? '{}') as Partial<HomeSettings>;
    return {
      hideRecentlyPlayed: saved.hideRecentlyPlayed === true,
      hideVideos: saved.hideVideos === true,
      squareVideoThumbnails: saved.squareVideoThumbnails === true,
      hiddenSections: Array.isArray(saved.hiddenSections)
        ? saved.hiddenSections.filter((key): key is string => typeof key === 'string')
        : DEFAULT_SETTINGS.hiddenSections,
      sectionOrder: Array.isArray(saved.sectionOrder)
        ? saved.sectionOrder.filter((key): key is string => typeof key === 'string')
        : DEFAULT_SETTINGS.sectionOrder,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function persist(settings: HomeSettings) {
  localStorage.setItem(HOME_SETTINGS_KEY, JSON.stringify(settings));
}

function settingsOf(state: HomeSettingsState): HomeSettings {
  return {
    hideRecentlyPlayed: state.hideRecentlyPlayed,
    hideVideos: state.hideVideos,
    squareVideoThumbnails: state.squareVideoThumbnails,
    hiddenSections: state.hiddenSections,
    sectionOrder: state.sectionOrder,
  };
}

export const useHomeSettings = create<HomeSettingsState>()((set, get) => ({
  ...readSettings(),
  setHideRecentlyPlayed(hideRecentlyPlayed) {
    set({ hideRecentlyPlayed });
    persist(settingsOf(get()));
  },
  setHideVideos(hideVideos) {
    set({ hideVideos });
    persist(settingsOf(get()));
  },
  setSquareVideoThumbnails(squareVideoThumbnails) {
    set({ squareVideoThumbnails });
    persist(settingsOf(get()));
  },
  setSectionHidden(key, hidden) {
    const hiddenSections = new Set(get().hiddenSections);
    if (hidden) hiddenSections.add(key);
    else hiddenSections.delete(key);
    const list = [...hiddenSections];
    set({ hiddenSections: list });
    persist(settingsOf(get()));
  },
  setSectionOrder(keys) {
    const current = get().sectionOrder;
    const included = new Set(keys);
    const sectionOrder = keys.length ? [...keys, ...current.filter((key) => !included.has(key))] : [];
    set({ sectionOrder });
    persist(settingsOf(get()));
  },
  resetHomeLayout() {
    set({ hiddenSections: [], sectionOrder: [] });
    persist(settingsOf(get()));
  },
}));

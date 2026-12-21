/**
 * The settings pages' words in the desktop app, where there is no extension
 * and no browser: BitChord is its own bridge, and sign-ins happen in its own
 * windows (desktop/src/windows.ts). The web build keeps its own wording.
 */
export const desktopCopy = {
  /** Spotify's row when no Spotify session is there yet. */
  notSignedIn: 'Not signed in',
  spotifySignInDetail: 'Sign in to Spotify in a BitChord window to see your playlists here.',
  spotifyDisconnectedDetail: 'You’re signed in to Spotify on this computer. Connect to see your playlists here.',
  updateTitle: 'Update BitChord',
  spotifyMissingDetail: 'This version of BitChord doesn’t include Spotify yet.',
  notInThisVersion: 'Not in this version of BitChord',
  notAvailable: 'Not available',
  shareHistoryNeedsUpdate: 'Update BitChord to share: this version can’t send plays to YouTube.',
} as const;

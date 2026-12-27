/**
 * What the vendored Beautiful Lyrics renderer needs from BitChord: the
 * playhead now (seconds), a frame loop to step its springs, and a seek.
 */
export interface RendererClock {
  /** The current lyric position, in seconds. */
  timestamp(): number;
  /** Steps once per animation frame; returns an unsubscribe. */
  onStep(callback: (deltaTime: number, skipped?: true) => void): () => void;
  /** Seeks the player, in seconds. */
  seekTo(seconds: number): void;
}

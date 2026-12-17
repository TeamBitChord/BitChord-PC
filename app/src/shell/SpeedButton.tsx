import { usePlayer } from '@/state/player';

/** "1×", "1.5×", "1.75×". */
export const speedText = (speed: number) => `${speed}×`;

/**
 * An episode's playback speed: a tap steps to the next one and saves it for the
 * show (playback/podcast/speed.ts). Nothing for music, in a party, on a remote
 * or Bit-Perfect, where the player leaves the rate alone.
 */
export function SpeedButton({ className = '' }: { className?: string }) {
  const speed = usePlayer((s) => s.episodeSpeed);
  const cycleSpeed = usePlayer((s) => s.cycleSpeed);
  if (speed === null) return null;
  const label = `Playback speed, ${speedText(speed)}`;
  return (
    <button
      className={`rounded-pill border border-current px-2 type-[600_11px/16px] tabular-nums ${className}`}
      aria-label={label}
      title={label}
      onClick={cycleSpeed}
    >
      {speedText(speed)}
    </button>
  );
}

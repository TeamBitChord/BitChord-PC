import { SKIP_BACK_MS, SKIP_FORWARD_MS } from '@/playback/podcast/skip';
import { usePlayer } from '@/state/player';

// Material Icons "replay" (Apache 2.0); mirrored for forward, the number stays upright.
const REPLAY =
  'M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z';

/**
 * Back 15 or forward 30, shown only while a podcast episode is the track in
 * front; music gets nothing. Goes through usePlayer.skip, so a party hears it.
 */
export function EpisodeSkips({
  forward,
  className,
  size,
  disabled = false,
}: {
  forward: boolean;
  className: string;
  size: number;
  disabled?: boolean;
}) {
  const episode = usePlayer((s) => {
    const track = s.queue[s.index]?.track;
    return track?.isPodcast === true && track.videoId === s.nowPlaying?.videoId;
  });
  if (!episode) return null;
  const seconds = (forward ? SKIP_FORWARD_MS : SKIP_BACK_MS) / 1000;
  const label = forward ? `Forward ${seconds} seconds` : `Back ${seconds} seconds`;
  return (
    <button
      className={className}
      disabled={disabled}
      aria-label={label}
      title={label}
      onClick={() => usePlayer.getState().skip(forward ? seconds : -seconds)}
    >
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={REPLAY} transform={forward ? 'matrix(-1 0 0 1 24 0)' : undefined} />
        <text x="12" y="16.3" textAnchor="middle" fontSize="6.5" fontWeight="700">
          {seconds}
        </text>
      </svg>
    </button>
  );
}

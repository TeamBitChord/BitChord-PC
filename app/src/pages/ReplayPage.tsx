import { useQuery } from '@tanstack/react-query';
import { BarChart3, Clock, Disc3, Play, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Artwork } from '@/components/music/Artwork';
import { PageHeader } from '@/components/PageHeader';
import { aggregateReplay, clearPlays, getPlays } from '@/playback/replayDb';
import { usePlayer } from '@/state/player';

type Range = 'all' | 'year' | 'month';

const RANGES: readonly { value: Range; label: string }[] = [
  { value: 'all', label: 'All Time' },
  { value: 'year', label: 'This Year' },
  { value: 'month', label: 'This Month' },
];

function startOfRange(range: Range): number | undefined {
  if (range === 'all') return undefined;
  const now = new Date();
  if (range === 'year') return new Date(now.getFullYear(), 0, 1).getTime();
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

function formatDurationTotal(seconds: number): string {
  const totalMin = Math.round(seconds / 60);
  if (totalMin < 1) return `${Math.round(seconds)}s`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins}m`;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function formatPlayedAt(ts: number): string {
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function ReplayPage() {
  const [range, setRange] = useState<Range>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const sinceMs = useMemo(() => startOfRange(range), [range]);

  const { data: plays = [], isLoading } = useQuery({
    queryKey: ['replay', range],
    queryFn: () => getPlays(sinceMs),
  });

  const summary = useMemo(() => aggregateReplay(plays), [plays]);

  const handleClear = async () => {
    await clearPlays();
    setConfirmClear(false);
  };

  return (
    <div className="mx-auto max-w-[1060px] pb-10">
      <PageHeader title="Replay" />
      <div className="mx-(--body-gutter) mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex rounded-[9px] bg-segmented p-[3px]"
            role="tablist"
            aria-label="Timeframe"
          >
            {RANGES.map((item) => {
              const active = range === item.value;
              return (
                <button
                  key={item.value}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRange(item.value)}
                  className={[
                    'rounded-[7px] px-3 py-1 type-callout-emphasized transition-colors',
                    active ? 'bg-segmented-selected text-primary shadow-sm' : 'text-secondary hover:text-primary',
                  ].join(' ')}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {summary.totalPlays > 0 && (
            <div className="flex items-center gap-2">
              {confirmClear ? (
                <>
                  <button
                    onClick={() => void handleClear()}
                    className="rounded-pill bg-destructive px-3 py-1 type-callout-emphasized text-white"
                  >
                    Confirm Clear
                  </button>
                  <button
                    onClick={() => setConfirmClear(false)}
                    className="rounded-pill bg-quinary px-3 py-1 type-callout-emphasized text-secondary hover:bg-quaternary"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 rounded-pill bg-quinary px-3 py-1 type-callout-emphasized text-secondary hover:bg-quaternary hover:text-primary"
                >
                  <Trash2 size={13} />
                  <span>Clear History</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Summary metrics */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-[10px] bg-quinary px-4 py-3.5">
            <div className="flex items-center gap-2 type-callout text-secondary">
              <Play size={13} />
              <span>Total Plays</span>
            </div>
            <p className="mt-1 type-title-1-emphasized text-primary tabular-nums">{summary.totalPlays}</p>
          </div>
          <div className="rounded-[10px] bg-quinary px-4 py-3.5">
            <div className="flex items-center gap-2 type-callout text-secondary">
              <Clock size={13} />
              <span>Listening Time</span>
            </div>
            <p className="mt-1 type-title-1-emphasized text-primary tabular-nums">
              {formatDurationTotal(summary.totalListenedSec)}
            </p>
          </div>
          <div className="rounded-[10px] bg-quinary px-4 py-3.5">
            <div className="flex items-center gap-2 type-callout text-secondary">
              <Disc3 size={13} />
              <span>Unique Tracks</span>
            </div>
            <p className="mt-1 type-title-1-emphasized text-primary tabular-nums">{summary.uniqueTracks}</p>
          </div>
        </div>

        {isLoading ? (
          <div className="mt-10 text-center type-body text-secondary">Loading your Replay stats…</div>
        ) : summary.totalPlays === 0 ? (
          <div className="mt-10 flex flex-col items-center rounded-[12px] bg-quinary px-6 py-12 text-center">
            <BarChart3 size={32} className="text-tertiary" />
            <h2 className="mt-3 type-title-2-emphasized text-primary">No listening history yet</h2>
            <p className="mt-1 max-w-md type-body text-secondary">
              Songs you listen to for at least 10 seconds are saved locally on this device to build your personal Replay stats.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Top Tracks */}
              <section>
                <h2 className="mb-2.5 type-title-2-emphasized text-primary">Top Tracks</h2>
                <ul className="overflow-hidden rounded-[10px] bg-quinary">
                  {summary.topTracks.map((track, idx) => (
                    <li
                      key={`${track.videoId}-${idx}`}
                      className="flex items-center gap-3 px-3 py-2.5 hover:bg-tracklist-hover [&+&]:border-t-[0.5px] [&+&]:border-t-divider"
                    >
                      <span className="w-5 flex-none text-center type-callout-emphasized text-secondary tabular-nums">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-3 text-start"
                        onClick={() =>
                          void usePlayer.getState().playVideo(track.videoId, {
                            title: track.title,
                            artist: track.artist,
                            artworkUrl: track.artworkUrl,
                            durationSec: track.durationSec,
                          })
                        }
                      >
                        <div className="size-10 flex-none">
                          <Artwork src={track.artworkUrl} displayWidth={40} radius="var(--radius-artwork-sm)" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate type-body-emphasized text-primary">{track.title}</p>
                          <p className="truncate type-callout text-secondary">{track.artist}</p>
                        </div>
                      </button>
                      <div className="flex-none text-right">
                        <p className="type-callout-emphasized text-primary tabular-nums">
                          {track.plays} {track.plays === 1 ? 'play' : 'plays'}
                        </p>
                        <p className="type-caption-2 text-secondary tabular-nums">
                          {formatDurationTotal(track.listenedSec)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Top Artists */}
              <section>
                <h2 className="mb-2.5 type-title-2-emphasized text-primary">Top Artists</h2>
                <ul className="overflow-hidden rounded-[10px] bg-quinary">
                  {summary.topArtists.map((artist, idx) => (
                    <li
                      key={`${artist.artist}-${idx}`}
                      className="flex items-center gap-3 px-3 py-2.5 [&+&]:border-t-[0.5px] [&+&]:border-t-divider"
                    >
                      <span className="w-5 flex-none text-center type-callout-emphasized text-secondary tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="size-10 flex-none">
                        <Artwork src={artist.artworkUrl} displayWidth={40} radius="50%" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate type-body-emphasized text-primary">{artist.artist}</p>
                        <p className="type-callout text-secondary tabular-nums">
                          {formatDurationTotal(artist.listenedSec)} listened
                        </p>
                      </div>
                      <span className="flex-none type-callout-emphasized text-primary tabular-nums">
                        {artist.plays} {artist.plays === 1 ? 'play' : 'plays'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            {/* Recent Plays */}
            <section className="mt-7">
              <h2 className="mb-2.5 type-title-2-emphasized text-primary">Recent Plays</h2>
              <ul className="overflow-hidden rounded-[10px] bg-quinary">
                {summary.recentPlays.map((play, idx) => (
                  <li
                    key={play.id ?? `${play.videoId}-${play.playedAt}-${idx}`}
                    className="flex items-center gap-3 px-3 py-2 hover:bg-tracklist-hover [&+&]:border-t-[0.5px] [&+&]:border-t-divider"
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-3 text-start"
                      onClick={() =>
                        void usePlayer.getState().playVideo(play.videoId, {
                          title: play.title,
                          artist: play.artist,
                          artworkUrl: play.artworkUrl,
                          durationSec: play.durationSec,
                        })
                      }
                    >
                      <div className="size-9 flex-none">
                        <Artwork src={play.artworkUrl} displayWidth={36} radius="var(--radius-artwork-sm)" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate type-body-emphasized text-primary">{play.title}</p>
                        <p className="truncate type-callout text-secondary">{play.artist}</p>
                      </div>
                    </button>
                    <span className="flex-none type-callout text-secondary tabular-nums">
                      {formatPlayedAt(play.playedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

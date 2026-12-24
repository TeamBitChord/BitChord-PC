/**
 * Home's "Top Picks for You": Apple Music's lead row of tall portrait cards,
 * each one a station, a mood, an artist or a new release picked for this
 * listener. Tapping a card starts its queue or opens its page.
 */

import { useCallback, useState } from 'react';
import { PlayIcon } from '@/components/icons/Transport';
import { Artwork } from './Artwork';
import { ExplicitBadge } from './ExplicitBadge';
import { hrefFor } from './links';
import { playTrack, toTrack } from './play';
import { usePlayer } from '@/state/player';
import type { MusicItem } from '@/data/music/types';
import type { TopPick } from '@/data/topPicks';

const card = 'flex min-w-0 flex-col [contain:layout_style]';
const artworkBox = 'relative overflow-hidden rounded-[16px] bg-shelf aspect-[3/4]';
const caption = 'mt-2 flex min-w-0 flex-col gap-px';
const eyebrow = 'truncate type-callout-emphasized text-key';
const title = 'flex min-w-0 items-center type-callout [&>:first-child]:truncate';
const subtitle = 'truncate type-callout text-secondary';

/** One Top Picks card: artwork, eyebrow, title, subtitle, hover play platter. */
function TopPickCard({
  pick,
  listenerName,
  onPlay,
  onOpen,
}: {
  pick: TopPick;
  listenerName: string | null;
  onPlay: (pick: TopPick) => void;
  onOpen: (pick: TopPick) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const player = usePlayer((s) => s.nowPlaying?.videoId);
  const isCurrent = pick.kind !== 'LATEST_RELEASE' && pick.watch?.videoId === player;
  const isPlaying = isCurrent && usePlayer.getState().status === 'playing';
  const href = pick.browseId ? hrefFor({ kind: 'playlist' as const, id: pick.browseId }) : null;
  const seedTrack = pick.seedVideoId
    ? { videoId: pick.seedVideoId, title: pick.title, artists: [], album: null, durationSec: null, explicit: false, thumbnail: pick.images[0] ?? null, index: null, plays: null }
    : null;

  const artwork = pick.images[0] ?? null;
  const isVideo = false;

  return (
    <div
      className={card}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className={artworkBox}>
        <Artwork src={artwork} displayWidth={280} aspect={3 / 4} radius="var(--radius-artwork-medium)" />
        {isCurrent && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-1" />
        )}
        {href ? (
          <a href={href} className="absolute inset-0 z-1 rounded-[inherit]" aria-label={pick.title} />
        ) : (
          <button
            className="absolute inset-0 z-1 rounded-[inherit] opacity-0 hover:opacity-100 transition-opacity"
            aria-label={`Play ${pick.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onPlay(pick);
            }}
          />
        )}
        {hovered && seedTrack && (
          <button
            className="absolute bottom-2.5 left-2.5 grid size-[30px] place-items-center rounded-full bg-thin-material text-white hover:bg-key-bg"
            aria-label={`Play ${pick.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              playTrack(seedTrack);
            }}
          >
            <PlayIcon size={16} />
          </button>
        )}
        {!href && !seedTrack && (
          <button
            className="absolute inset-0 z-1 rounded-[inherit] opacity-0 hover:opacity-100 transition-opacity"
            aria-label={`Open ${pick.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onOpen(pick);
            }}
          />
        )}
      </div>
      <div className={caption}>
        <div className={eyebrow}>{pick.kind === 'MOOD' ? 'Mood for You' : pick.kind === 'PERSONAL_STATION' || pick.kind === 'NEW_RELEASE_MIX' || pick.kind === 'DISCOVERY_STATION' ? 'Made for You' : pick.kind === 'LATEST_RELEASE' ? `New from ${pick.artistName ?? ''}` : `Featuring ${pick.artistName ?? ''}`}</div>
        <div className={title}>
          {href ? (
            <a href={href} className="hover:underline">
              {pick.title}
            </a>
          ) : (
            <span>{pick.title}</span>
          )}
        </div>
        {pick.subtitle && <div className={subtitle}>{pick.subtitle}</div>}
      </div>
    </div>
  );
}

/** The row: header, scrolling cards with a fraction of the next card showing. */
export function TopPicksShelf({
  picks,
  listenerName,
  onPlay,
  onOpen,
}: {
  picks: TopPick[];
  listenerName?: string | null;
  onPlay: (pick: TopPick) => void;
  onOpen: (pick: TopPick) => void;
}) {
  if (picks.length === 0) return null;
  return (
    <>
      <section className="pt-9 mx-(--body-gutter) mb-3.5 flex min-h-[22px] items-center type-title-2-emphasized">
        <h2 className="type-title-2-emphasized">Top Picks for You</h2>
      </section>
      <div className="mx-(--shelf-gutter,var(--body-gutter)) -my-[15px] px-(--shelf-gutter,var(--body-gutter)) py-[15px] overflow-x-auto overflow-y-hidden overscroll-x-none snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex gap-4 min-w-[calc(100%+30px)]">
          {picks.map((pick, i) => (
            <div key={i} className="flex-none shrink-0" style={{ width: '60%' }}>
              <TopPickCard
                pick={pick}
                listenerName={listenerName ?? null}
                onPlay={onPlay}
                onOpen={onOpen}
              />
            </div>
          ))}
          <div className="w-8" />
        </div>
      </div>
    </>
  );
}

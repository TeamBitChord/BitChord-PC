/**
 * Home's "Top Picks for You": Apple Music's lead row of tall portrait cards,
 * each one a station, a mood, an artist or a new release picked for this
 * listener. A release opens its album page; every other card starts its queue.
 */

import { useState } from 'react';
import { PlayIcon } from '@/components/icons/Transport';
import { Artwork } from './Artwork';
import { browseHref } from './links';
import { cardText, type TopPick } from '@/data/topPicks';

const card = 'flex min-w-0 flex-col [contain:layout_style]';
const artworkBox = 'relative overflow-hidden rounded-[16px] bg-shelf aspect-[3/4]';
const caption = 'mt-2 flex min-w-0 flex-col gap-px';
const eyebrow = 'truncate type-callout-emphasized text-key';
const title = 'flex min-w-0 items-center type-callout [&>:first-child]:truncate';
const subtitle = 'truncate type-callout text-secondary';

/** A card's backdrop when no photo or mix art is available: the phone's mood/station gradient. */
function cardGradient(pick: TopPick): string {
  switch (pick.kind) {
    case 'MOOD':
      return 'linear-gradient(150deg, #7c3aed 0%, #db2777 65%, #f97316 100%)';
    case 'PERSONAL_STATION':
      return 'linear-gradient(150deg, #e11d48 0%, #f97316 100%)';
    case 'DISCOVERY_STATION':
      return 'linear-gradient(150deg, #2563eb 0%, #7c3aed 100%)';
    case 'NEW_RELEASE_MIX':
      return 'linear-gradient(150deg, #059669 0%, #0891b2 100%)';
    default:
      return 'linear-gradient(150deg, #52525b 0%, #27272a 100%)';
  }
}

/** One Top Picks card: artwork, eyebrow, title, subtitle, hover play platter. */
function TopPickCard({
  pick,
  listenerName,
  onPlay,
}: {
  pick: TopPick;
  listenerName: string | null;
  onPlay: (pick: TopPick) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const text = cardText(pick, listenerName);
  const isRelease = pick.kind === 'LATEST_RELEASE' && !!pick.browseId;
  const href = isRelease ? browseHref({ browseId: pick.browseId!, params: null }) : null;
  const artwork = pick.images[0] ?? null;
  const extras = pick.images.slice(1, 3);

  return (
    <div
      className={card}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className={artworkBox} style={artwork ? undefined : { background: cardGradient(pick) }}>
        {artwork ? (
          <Artwork src={artwork} displayWidth={280} aspect={3 / 4} radius="var(--radius-artwork-medium)" />
        ) : (
          <div className="flex size-full flex-col justify-end p-4" aria-hidden="true">
            <span className="text-white/75 type-callout-emphasized">{text.eyebrow}</span>
            <span className="text-white type-title-2-emphasized leading-tight">{text.title}</span>
          </div>
        )}
        {/* Artist-and-similar cards carry up to two related faces beside the lead's. */}
        {extras.length > 0 && (
          <div className="absolute right-2 bottom-2 flex -space-x-2">
            {extras.map((src, i) => (
              <div key={i} className="size-9 overflow-hidden rounded-full ring-2 ring-black/40">
                <Artwork src={src} displayWidth={40} />
              </div>
            ))}
          </div>
        )}
        {href ? (
          <a href={href} className="absolute inset-0 z-1 rounded-[inherit]" aria-label={text.title} />
        ) : (
          <button
            className="absolute inset-0 z-1 rounded-[inherit] opacity-0 hover:opacity-100 transition-opacity"
            aria-label={`Play ${text.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onPlay(pick);
            }}
          />
        )}
        {hovered && !href && (
          <button
            className="absolute bottom-2.5 left-2.5 z-2 grid size-[30px] place-items-center rounded-full bg-thin-material text-white hover:bg-key-bg"
            aria-label={`Play ${text.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onPlay(pick);
            }}
          >
            <PlayIcon size={16} />
          </button>
        )}
      </div>
      <div className={caption}>
        <div className={eyebrow}>{text.eyebrow}</div>
        <div className={title}>
          {href ? (
            <a href={href} className="hover:underline">
              {text.title}
            </a>
          ) : (
            <span>{text.title}</span>
          )}
        </div>
        {text.subtitle && <div className={subtitle}>{text.subtitle}</div>}
      </div>
    </div>
  );
}

/** The row: header, scrolling cards with a fraction of the next card showing. */
export function TopPicksShelf({
  picks,
  listenerName,
  onPlay,
}: {
  picks: TopPick[];
  listenerName?: string | null;
  onPlay: (pick: TopPick) => void;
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
            <div key={`${pick.kind}-${i}`} className="flex-none shrink-0" style={{ width: '60%' }}>
              <TopPickCard
                pick={pick}
                listenerName={listenerName ?? null}
                onPlay={onPlay}
              />
            </div>
          ))}
          <div className="w-8" />
        </div>
      </div>
    </>
  );
}

/**
 * Find Your Mood: the seven core mood tiles in a row, plus a Show all that
 * opens the full grid. Tapping a tile plays that mood's station.
 */

import { useCallback, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Shelves } from './ShelfView';
import { useLocalTaste } from '@/state/localTaste';
import { buildTopPicks, type TopPick } from '@/data/topPicks';
import { moodById, coreMoods, type Mood, MOODS } from '@/lib/moods';
import type { TopPicksDeps } from '@/data/topPicks';

const tile = 'flex flex-col items-center gap-2 cursor-pointer';

export function MoodTile({ mood, onPlay }: { mood: Mood; onPlay: (mood: Mood) => void }) {
  return (
    <div
      className={`${tile} min-w-[96px] rounded-[14px] bg-quinary p-3`}
      onClick={() => onPlay(mood)}
      aria-label={mood.label}
    >
      <div className="size-48 rounded-full bg-quaternary flex items-center justify-center">
        <span className="text-key font-medium">{mood.label.charAt(0)}</span>
      </div>
      <span className="type-body-emphasized truncate" style={{ maxWidth: '80px' }}>{mood.label}</span>
      <span className="type-callout text-secondary text-center" style={{ maxWidth: '80px' }}>{mood.line}</span>
    </div>
  );
}

/** Show all moods in a grid, rendered inside Home as an overlay. */
export function MoodGridPage({ onClose, onPlay }: { onClose: () => void; onPlay: (mood: Mood) => void }) {
  const core = coreMoods();
  const others = MOODS.filter((m) => !m.isCore);
  return (
    <div className="fixed inset-0 z-(--z-modal) grid place-items-center bg-scrim p-6" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-w-[640px] flex-col rounded-[20px] border-[0.5px] border-vibrant-divider bg-page shadow-[0_24px_64px_var(--dialogShadowColor)]">
        <header className="flex items-center justify-between border-b-[0.5px] border-divider px-5 py-4">
          <h2 className="type-title-2-emphasized">Find Your Mood</h2>
          <button
            className="grid size-[30px] place-items-center rounded-full text-secondary hover:text-primary"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>
        <div className="overflow-y-auto px-5 pt-4 pb-5">
          <section className="mx-(--body-gutter) mt-5 mb-3.5 flex min-h-[22px] items-center type-title-2-emphasized">
            <h2 className="type-title-2-emphasized">Find Your Mood</h2>
          </section>
          <div className="grid grid-cols-4 gap-x-4 gap-y-6 [--gap:20px] [--n:4] min-[1260px]:[--n:5] min-[1580px]:[--n:6] min-[1940px]:[--n:7]">
            {core.map((mood) => (
              <MoodTile key={mood.id} mood={mood} onPlay={onPlay} />
            ))}
            {others.map((mood) => (
              <MoodTile key={mood.id} mood={mood} onPlay={onPlay} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useMemo } from 'react';
import { ArrowDown, ArrowUp, Music } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { homeSectionKey, moveHomeSection, sortHomeShelves } from '@/data/music/homeLayout';
import { useHome } from '@/data/music/queries';
import { useHomeSettings } from '@/state/homeSettings';
import { usePlayer } from '@/state/player';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

/** Home feed visibility and music-only playback preferences. */
export default function ContentSettingsPage() {
  const preferMusicOnly = usePlayer((s) => s.preferMusicOnly);
  const setPreferMusicOnly = usePlayer.getState().setPreferMusicOnly;
  const home = useHome();
  const hideRecentlyPlayed = useHomeSettings((s) => s.hideRecentlyPlayed);
  const hideVideos = useHomeSettings((s) => s.hideVideos);
  const hiddenSections = useHomeSettings((s) => s.hiddenSections);
  const sectionOrder = useHomeSettings((s) => s.sectionOrder);
  const setHideRecentlyPlayed = useHomeSettings((s) => s.setHideRecentlyPlayed);
  const setHideVideos = useHomeSettings((s) => s.setHideVideos);
  const setSectionHidden = useHomeSettings((s) => s.setSectionHidden);
  const setSectionOrder = useHomeSettings((s) => s.setSectionOrder);
  const resetHomeLayout = useHomeSettings((s) => s.resetHomeLayout);
  const shelves = useMemo(() => home.data?.pages.flatMap((page) => page.data) ?? [], [home.data]);
  const orderedShelves = useMemo(() => sortHomeShelves(shelves, sectionOrder), [shelves, sectionOrder]);
  const hidden = useMemo(() => new Set(hiddenSections), [hiddenSections]);
  const sectionKeys = orderedShelves.map(homeSectionKey);

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Content Preference" back fallback="/settings" />
      <div className={settingsUi.body}>
        <h2 className={settingsUi.sectionHeaderFirst}>Home</h2>
        <section className={settingsUi.group}>
          <Toggle
            label="Hide Recently Played"
            detail="Remove your listening history from the Home feed."
            checked={hideRecentlyPlayed}
            onChange={setHideRecentlyPlayed}
          />
          <Toggle
            label="Hide music videos"
            detail="Remove music-video tracks from Home shelves; empty shelves are hidden."
            checked={hideVideos}
            onChange={setHideVideos}
          />
          {home.isError && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 type-callout text-secondary hairline-[16px]">
              <span>Could not load Home sections: {home.error instanceof Error ? home.error.message : 'Unknown error'}</span>
              <button type="button" className={settingsUi.inlineButton} onClick={() => void home.refetch()}>
                Retry
              </button>
            </div>
          )}
          {!shelves.length && !home.isError && (
            <p className="px-4 py-3 type-callout text-secondary">
              {home.isFetching ? 'Loading Home sections…' : 'Open Home while signed in to load sections you can customize.'}
            </p>
          )}
          {orderedShelves.map((shelf, index) => {
            const key = sectionKeys[index]!;
            return (
              <div key={key} className="flex items-center gap-1 hairline-[16px]">
                <div className="min-w-0 flex-1">
                  <Toggle
                    label={shelf.title}
                    detail="Show this section on Home."
                    checked={!hidden.has(key)}
                    onChange={(visible) => setSectionHidden(key, !visible)}
                  />
                </div>
                <div className="flex flex-none items-center gap-1 pe-2">
                  <button
                    type="button"
                    className="grid size-8 place-items-center rounded-[6px] text-secondary hover:bg-quaternary hover:text-primary disabled:opacity-30"
                    aria-label={`Move ${shelf.title} up`}
                    disabled={index === 0}
                    onClick={() => setSectionOrder(moveHomeSection(sectionKeys, index, -1))}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    type="button"
                    className="grid size-8 place-items-center rounded-[6px] text-secondary hover:bg-quaternary hover:text-primary disabled:opacity-30"
                    aria-label={`Move ${shelf.title} down`}
                    disabled={index === orderedShelves.length - 1}
                    onClick={() => setSectionOrder(moveHomeSection(sectionKeys, index, 1))}
                  >
                    <ArrowDown size={16} />
                  </button>
                </div>
              </div>
            );
          })}
          {(sectionOrder.length > 0 || hiddenSections.length > 0) && (
            <button
              type="button"
              className="w-full px-4 py-3 text-start type-callout-emphasized text-secondary hover:bg-quaternary hover:text-primary"
              onClick={resetHomeLayout}
            >
              Restore Home section defaults
            </button>
          )}
        </section>

        <h2 className={settingsUi.sectionHeader}>Playback</h2>
        <section className={settingsUi.group}>
          <Toggle
            label="Prefer Music Only"
            detail="Music videos play their catalogue song, without the picture. Off in Listen Together, where everyone hears the same cut."
            icon={<Music size={18} />}
            checked={preferMusicOnly}
            onChange={setPreferMusicOnly}
          />
        </section>
      </div>
    </div>
  );
}

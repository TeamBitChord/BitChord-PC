/**
 * Settings › Content Preferences (Android's Content Preferences group):
 * Customize Home, Prefer Music Only, and the three Home section hide switches.
 * Rows follow the desktop app's own grouped settings idiom and mirror the
 * phone's order and labels.
 */

import { useMemo, useState } from 'react';
import { ChevronRight, EyeOff, Music2, SlidersHorizontal, Sparkles, Star } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { HomeLayoutDialog } from '@/components/HomeLayoutDialog';
import { useHome } from '@/data/music/queries';
import { homeNaturalSections, RECENT_TITLE } from '@/data/homeSections';
import { usePlayer } from '@/state/player';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

/** Content preferences, in the phone's own order with PC settings styling. */
export default function ContentSettingsPage() {
  const preferMusicOnly = usePlayer((s) => s.preferMusicOnly);
  const hideRecents = usePlayer((s) => s.hideRecents);
  const hideTopPicks = usePlayer((s) => s.hideTopPicks);
  const hideHomeMoods = usePlayer((s) => s.hideHomeMoods);
  const setPreferMusicOnly = usePlayer((s) => s.setPreferMusicOnly);
  const setHideRecents = usePlayer((s) => s.setHideRecents);
  const setHideTopPicks = usePlayer((s) => s.setHideTopPicks);
  const setHideHomeMoods = usePlayer((s) => s.setHideHomeMoods);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // The feed's own order for the Customize Home editor, as Home draws it.
  const home = useHome();
  const shelves = useMemo(() => {
    const feed = home.data?.pages.flatMap((page) => page.data) ?? [];
    // Home's dedicated Recents row is drawn from history, as on the phone.
    return [{ title: RECENT_TITLE }, ...feed.filter((s) => s.title.trim().toLowerCase() !== RECENT_TITLE.toLowerCase())];
  }, [home.data]);
  const natural = useMemo(
    () =>
      homeNaturalSections(shelves, {
        includeTopPicks: !hideTopPicks,
        includeMoods: !hideHomeMoods,
        includeRecents: !hideRecents,
      }),
    [shelves, hideTopPicks, hideHomeMoods, hideRecents],
  );

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Content Preferences" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <button
            type="button"
            className={`${settingsUi.controlRow} w-full text-left`}
            onClick={() => setCustomizeOpen(true)}
          >
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <SlidersHorizontal size={18} />
            </span>
            <span className={settingsUi.rowText}>
              <span className="type-title-3-emphasized">Customize Home</span>
              <span className={settingsUi.rowDetail}>Reorder and show/hide Home sections</span>
            </span>
            <ChevronRight size={16} className="flex-none text-tertiary" aria-hidden="true" />
          </button>
          <Toggle
            label="Prefer Music Only"
            detail="Music videos play their catalogue song, without the picture. Off in Listen Together, where everyone hears the same cut."
            icon={<Music2 size={18} />}
            checked={preferMusicOnly}
            onChange={setPreferMusicOnly}
          />
          <Toggle
            label="Hide Recents"
            detail="Keep your recently played songs off Home."
            icon={<EyeOff size={18} />}
            checked={hideRecents}
            onChange={setHideRecents}
          />
          <Toggle
            label="Hide Top Picks"
            detail="Keep learned recommendations off Home."
            icon={<Sparkles size={18} />}
            checked={hideTopPicks}
            onChange={setHideTopPicks}
          />
          <Toggle
            label="Hide Home Moods"
            detail="Keep the Find Your Mood row off Home."
            icon={<Star size={18} />}
            checked={hideHomeMoods}
            onChange={setHideHomeMoods}
          />
        </section>
      </div>
      {customizeOpen && (
        <HomeLayoutDialog natural={natural} onClose={() => setCustomizeOpen(false)} />
      )}
    </div>
  );
}

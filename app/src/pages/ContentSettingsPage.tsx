/**
 * Settings › Content Preferences (Android's Content Preferences group, minus
 * the Top Picks and Home Moods rows): Customize Home, Prefer Music Only and
 * Hide Recents. Rows follow the desktop app's own grouped settings idiom.
 */

import { useMemo, useState } from 'react';
import { ChevronRight, EyeOff, Music2, SlidersHorizontal } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { HomeLayoutDialog } from '@/components/HomeLayoutDialog';
import { useHome } from '@/data/music/queries';
import { homeNaturalSections, RECENT_TITLE } from '@/data/homeSections';
import { usePlayer } from '@/state/player';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

/** Content preferences, with PC settings styling. */
export default function ContentSettingsPage() {
  const preferMusicOnly = usePlayer((s) => s.preferMusicOnly);
  const hideRecents = usePlayer((s) => s.hideRecents);
  const setPreferMusicOnly = usePlayer((s) => s.setPreferMusicOnly);
  const setHideRecents = usePlayer((s) => s.setHideRecents);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // The feed's own order for the Customize Home editor, as Home draws it.
  const home = useHome();
  const shelves = useMemo(() => {
    const feed = home.data?.pages.flatMap((page) => page.data) ?? [];
    // Home's dedicated Recents row is drawn from history, as on the phone.
    return [{ title: RECENT_TITLE }, ...feed.filter((s) => s.title.trim().toLowerCase() !== RECENT_TITLE.toLowerCase())];
  }, [home.data]);
  const natural = useMemo(() => homeNaturalSections(shelves, { includeRecents: !hideRecents }), [shelves, hideRecents]);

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
        </section>
      </div>
      {customizeOpen && (
        <HomeLayoutDialog natural={natural} onClose={() => setCustomizeOpen(false)} />
      )}
    </div>
  );
}

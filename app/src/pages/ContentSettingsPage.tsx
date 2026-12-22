import { tr } from '@/i18n';
import { Music } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { usePlayer } from '@/state/player';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

/** Content preference: music-only playback. */
export default function ContentSettingsPage() {
  const preferMusicOnly = usePlayer((s) => s.preferMusicOnly);
  const setPreferMusicOnly = usePlayer.getState().setPreferMusicOnly;

  return (
    <div className={settingsUi.centered}>
      <PageHeader title={tr("Content Preference")} back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <Toggle
            label={tr("Prefer Music Only")}
            detail={tr("Music videos play their catalogue song, without the picture. Off in Listen Together, where everyone hears the same cut.")}
            icon={<Music size={18} />}
            checked={preferMusicOnly}
            onChange={setPreferMusicOnly}
          />
        </section>
      </div>
    </div>
  );
}

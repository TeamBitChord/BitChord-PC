import { Monitor, Power } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { desktop, useDesktopSettings, useSetDesktopSettings } from '@/desktop';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

/** Desktop app window and tray/menu bar behaviour. */
export default function DesktopSettingsPage() {
  const settings = useDesktopSettings(true);
  const set = useSetDesktopSettings();
  const mac = desktop?.platform === 'darwin';

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Desktop" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <Toggle
            label={mac ? 'Keep in Menu Bar When Closed' : 'Keep in System Tray When Closed'}
            detail={
              mac
                ? 'Closing the window keeps the music playing. Quit from the menu bar icon or with ⌘Q.'
                : 'Closing the window keeps the music playing. Quit from the tray icon.'
            }
            icon={<Monitor size={18} />}
            checked={settings.data?.closeToTray ?? true}
            onChange={(on) => set.mutate({ closeToTray: on })}
          />
          {desktop?.platform === 'win32' && settings.data && (
            <Toggle
              label="Launch at Login"
              detail={settings.data.launchAtLogin === undefined
                ? 'Available in the installed Windows app.'
                : 'Start BitChord when you sign in to Windows.'}
              icon={<Power size={18} />}
              checked={settings.data.launchAtLogin ?? false}
              disabled={settings.data.launchAtLogin === undefined || set.isPending}
              onChange={(on) => set.mutate({ launchAtLogin: on })}
            />
          )}
        </section>
        {set.isError && <p role="alert" className={settingsUi.footer}>Couldn’t update desktop settings. Try again.</p>}
      </div>
    </div>
  );
}

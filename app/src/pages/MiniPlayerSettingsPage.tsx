import { AudioWaveform, EyeOff, Languages, Layers, Pin, RotateCw, Sparkles, Speech } from 'lucide-react';
import type { CSSProperties } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { Select } from '@/components/Select';
import { useLyricsSettings } from '@/lyrics/settings';
import { TRANSLATION_LANGUAGES } from '@/lyrics/translate';
import { rangeLook } from '@/shell/VolumeControl';
import { useMiniPlayer } from '@/state/miniPlayer';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

/** Settings -> Mini Player: Strip vs Pill style, Keep on top, and Pill/Card lyrics customization. */
export default function MiniPlayerSettingsPage() {
  const snapshot = useMiniPlayer((s) => s.snapshot);
  const { updateSettings, relaunch } = useMiniPlayer.getState();
  const { settings, restartRequired } = snapshot;
  const lyricsOpacity = settings.lyricsOpacity ?? 20;
  const showRomanization = useLyricsSettings((s) => s.showRomanization);
  const showTranslation = useLyricsSettings((s) => s.showTranslation);
  const translationTarget = useLyricsSettings((s) => s.translationTarget);
  const { setShowRomanization, setShowTranslation, setTranslationTarget } = useLyricsSettings.getState();

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Mini Player" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <Toggle
            label="Keep on top"
            detail="The mini player stays above other windows."
            icon={<Pin size={18} />}
            checked={settings.pinned}
            onChange={(pinned) => void updateSettings({ pinned })}
          />
          {restartRequired && (
            <div className={`${settingsUi.row} gap-3 bg-white/[0.03]`}>
              <div className={settingsUi.rowText}>
                <span className="type-callout-emphasized text-primary">Takes effect on next start</span>
                <span className={settingsUi.rowDetail}>
                  Enabling or disabling transparent lyrics background requires restarting BitChord.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void relaunch()}
                className={`${settingsUi.primaryButton} inline-flex items-center gap-1.5`}
              >
                <RotateCw size={14} />
                <span>Restart Now</span>
              </button>
            </div>
          )}
        </section>

        <h2 className={settingsUi.sectionHeader}>Lyrics Mode</h2>
        <section className={settingsUi.group}>
          <Toggle
            label="Auto-hide controls in lyrics mode"
            detail="In lyrics mode, the player bar and buttons fade out until you point at the mini player."
            icon={<EyeOff size={18} />}
            checked={settings.lyricsAutohide}
            onChange={(lyricsAutohide) => void updateSettings({ lyricsAutohide })}
          />
          {settings.lyricsAutohide && (
            <Toggle
              label="Keep equalizer bar visible when hidden"
              detail="Keep the waving progress bar visible at the bottom even while auto-hide fades out the player controls."
              icon={<AudioWaveform size={18} />}
              checked={settings.alwaysShowWave ?? false}
              onChange={(alwaysShowWave) => void updateSettings({ alwaysShowWave })}
            />
          )}
          <Toggle
            label="Transparent lyrics background"
            detail="In lyrics mode, hide the mini player background and highlight readable floating lyrics on screen."
            icon={<Sparkles size={18} />}
            checked={settings.transparentLyrics}
            onChange={(transparentLyrics) => void updateSettings({ transparentLyrics })}
          />
          {settings.transparentLyrics && (
            <div className={settingsUi.row}>
              <span className={settingsUi.rowIcon} aria-hidden="true">
                <Layers size={18} />
              </span>
              <span className={settingsUi.rowText}>
                <span>Lyrics background opacity</span>
                <span className={settingsUi.rowDetail}>
                  Adjust how transparent or shaded the lyrics background is (0% = fully clear).
                </span>
              </span>
              <div className="flex w-44 items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={lyricsOpacity}
                  aria-label="Lyrics background opacity"
                  style={{ '--fill': `${lyricsOpacity}%` } as CSSProperties}
                  onChange={(e) => void updateSettings({ lyricsOpacity: Number(e.currentTarget.value) })}
                  className={`h-5 w-full cursor-pointer appearance-none bg-transparent ${rangeLook}`}
                />
                <span className="w-9 text-right type-callout tabular-nums text-secondary">
                  {lyricsOpacity}%
                </span>
              </div>
            </div>
          )}
        </section>

        <h2 className={settingsUi.sectionHeader}>Lyrics &amp; Translation</h2>
        <section className={settingsUi.group}>
          <Toggle
            label="Romanji (Romanization)"
            detail="Show phonetic reading under non-Latin lyrics (Japanese, Korean, Chinese, etc.)."
            icon={<Speech size={18} />}
            checked={showRomanization}
            onChange={setShowRomanization}
          />
          <Toggle
            label="Translate lyrics"
            detail="Show translated lyrics under each line in the mini player and lyrics panel."
            icon={<Languages size={18} />}
            checked={showTranslation}
            onChange={setShowTranslation}
          />
          <label className={settingsUi.controlRow}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <Languages size={18} />
            </span>
            <span className={settingsUi.rowText}>
              <span>Translation language</span>
              <span className={settingsUi.rowDetail}>Target language used when Translate is enabled.</span>
            </span>
            <Select
              label="Translation language"
              value={translationTarget}
              options={[...TRANSLATION_LANGUAGES]}
              onChange={setTranslationTarget}
            />
          </label>
        </section>
      </div>
    </div>
  );
}

import { ArrowDown, ArrowUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { config } from '@/config';
import { LiquidSwitch } from '@/components/LiquidSwitch';
import { dialogUi, SettingsDialog } from '@/components/SettingsDialog';
import { getBridge } from '@/extension/bridge';
import { LYRIC_EXTENSION_ORIGINS as EXTENSION_ORIGINS } from '@/lyrics/http';
import { useLyricsSettings } from '@/lyrics/settings';
import { sourceById } from '@/lyrics/sources';

const { section, note, group, row, moveButton } = dialogUi;

/**
 * Lyric providers, as the desktop's settings have them: toggle each on or off,
 * put them in order, and prefer syllable timing.
 */
export function LyricsSettings({ onClose }: { onClose: () => void }) {
  const { order, disabled, setEnabled, move, reset } = useLyricsSettings();
  const [granted, setGranted] = useState<string[] | null>(null);

  useEffect(() => {
    const check = () =>
      void getBridge()
        ?.call('lyrics.permissions', { origins: EXTENSION_ORIGINS })
        .then((r) => setGranted(r.granted))
        .catch(() => setGranted(null));
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);

  const missing = granted ? EXTENSION_ORIGINS.filter((o) => !granted.includes(o)) : [];

  return (
    <SettingsDialog title="Lyric Sources" label="Lyric settings" onClose={onClose}>
      <h3 className={`${section} mt-0`}>Providers</h3>
      <p className={note}>Asked all at once; the first in this order with word-timed lyrics wins.</p>
      <ol className={group}>
        {order.map((id, index) => {
          const source = sourceById(id);
          if (!source) return null;
          const on = !disabled.includes(id);
          return (
            <li key={id} className={`${row} [&+&]:border-t-[0.5px] [&+&]:border-t-divider`}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="type-body-emphasized">{source.label}</span>
                  <span className="truncate type-callout text-secondary">{source.detail}</span>
                </span>
              </label>
              <div className="flex flex-none items-center gap-3">
                <span className="flex flex-none items-center gap-0.5">
                  <button
                    type="button"
                    className={moveButton}
                    aria-label={`Move ${source.label} up`}
                    disabled={index === 0}
                    onClick={() => move(id, -1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className={moveButton}
                    aria-label={`Move ${source.label} down`}
                    disabled={index === order.length - 1}
                    onClick={() => move(id, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                </span>
                <LiquidSwitch checked={on} onChange={(next) => setEnabled(id, next)} />
              </div>
            </li>
          );
        })}
      </ol>

      {/* The desktop app reaches every provider itself. */}
      {!config.desktop && (
        <>
          <h3 className={section}>Extension access</h3>
          {granted === null ? (
            <p className={note}>KuGou and Genius need the BitChord extension.</p>
          ) : missing.length ? (
            <div className={`${group} flex items-center justify-between gap-3 px-4 py-3`}>
              <p className="min-w-0 type-callout text-secondary">
                KuGou and Genius don’t let web pages ask them directly. Allow the extension to, once.
              </p>
              <button
                className="flex-none rounded-pill bg-key px-3.5 py-1.5 type-callout-emphasized text-white"
                onClick={() => void getBridge()?.call('lyrics.requestPermissions', { origins: missing })}
              >
                Allow
              </button>
            </div>
          ) : (
            <p className={note}>All providers are reachable.</p>
          )}
        </>
      )}
      <div className="mt-4 flex justify-end">
        <button
          className="rounded-pill px-3 py-1.5 type-callout-emphasized text-key transition-colors hover:bg-quinary"
          onClick={reset}
        >
          Restore Defaults
        </button>
      </div>
    </SettingsDialog>
  );
}

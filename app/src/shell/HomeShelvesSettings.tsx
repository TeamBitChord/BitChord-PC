import { ArrowDown, ArrowUp } from 'lucide-react';
import { LiquidSwitch } from '@/components/LiquidSwitch';
import { dialogUi, SettingsDialog } from '@/components/SettingsDialog';
import { entryLabel, useHomeShelves } from '@/home/layout';

const { section, note, group, row, moveButton, textButton } = dialogUi;

/** Which Home shelves come first and which are shown, laid out as Lyric Sources is. */
export function HomeShelvesSettings({ onClose }: { onClose: () => void }) {
  const { order, disabled, seen, present, move, setEnabled, reset } = useHomeShelves();
  const byId = new Map(seen.map((e) => [e.id, e]));
  // The saved order, then anything seen since, as Home shows it.
  const ids = [...order.filter((id) => byId.has(id)), ...seen.map((e) => e.id).filter((id) => !order.includes(id))];

  return (
    <SettingsDialog title="Home Shelves" label="Home shelf settings" onClose={onClose}>
      <h3 className={`${section} mt-0`}>Shelves</h3>
      {ids.length ? (
        <>
          <p className={note}>Shown on Home in this order. New shelves from YouTube go at the end.</p>
          <ol className={group}>
            {ids.map((id, index) => {
              const name = entryLabel(byId.get(id)!);
              return (
                <li key={id} className={`${row} [&+&]:border-t-[0.5px] [&+&]:border-t-divider`}>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate type-body-emphasized" data-name>
                      {name}
                    </span>
                    {present.length > 0 && !present.includes(id) && (
                      <span className="truncate type-callout text-secondary">Not on Home right now</span>
                    )}
                  </span>
                  <div className="flex flex-none items-center gap-3">
                    <span className="flex flex-none items-center gap-0.5">
                      <button type="button" className={moveButton} aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => move(id, -1)}>
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className={moveButton}
                        aria-label={`Move ${name} down`}
                        disabled={index === ids.length - 1}
                        onClick={() => move(id, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                    </span>
                    <label>
                      <span className="sr-only">Show {name}</span>
                      <LiquidSwitch checked={!disabled.includes(id)} onChange={(on) => setEnabled(id, on)} />
                    </label>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <p className={note}>Open Home once and its shelves will be listed here.</p>
      )}
      <div className="mt-4 flex justify-end">
        <button className={textButton} onClick={reset}>
          Restore Defaults
        </button>
      </div>
    </SettingsDialog>
  );
}

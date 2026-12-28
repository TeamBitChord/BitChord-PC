import { ArrowDown, ArrowUp } from 'lucide-react';
import { LiquidSwitch } from '@/components/LiquidSwitch';
import { ReorderGrip, ReorderList, reorderRow } from '@/components/ReorderList';
import { dialogUi, SettingsDialog } from '@/components/SettingsDialog';
import { entryLabel, shelfList, useHomeShelves } from '@/home/layout';

const { section, note, group, row, moveButton, textButton } = dialogUi;

/** Which Home shelves come first and which are shown: Lyric Sources' list, with a grip to drag each row by. */
export function HomeShelvesSettings({ onClose }: { onClose: () => void }) {
  const { order, disabled, seen, present, move, setEnabled, reset } = useHomeShelves();
  const byId = new Map(seen.map((e) => [e.id, e]));
  const ids = shelfList({ order, present, seen });
  const names = ids.map((id) => entryLabel(byId.get(id)!));

  return (
    <SettingsDialog title="Home Shelves" label="Home shelf settings" onClose={onClose}>
      <h3 className={`${section} mt-0`}>Shelves</h3>
      {ids.length ? (
        <>
          <p className={note}>Drag to change the order on Home. New shelves from YouTube go at the end.</p>
          <ReorderList ids={ids} names={names} label="Shelves" className={group} onMove={(from, to) => move(ids[from]!, to - from)}>
            {ids.map((id, index) => {
              const name = names[index]!;
              return (
                <li key={id} className={`group/shelf ${row} ${reorderRow} cursor-grab [&+&]:border-t-[0.5px] [&+&]:border-t-divider`}>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate type-body-emphasized" data-name>
                      {name}
                    </span>
                    {present.length > 0 && !present.includes(id) && (
                      <span className="truncate type-callout text-secondary">Not on Home right now</span>
                    )}
                  </span>
                  <div className="flex flex-none items-center gap-3">
                    {/* The way to move a shelf without dragging: there on hover, on focus, and always for touch. */}
                    <span className="flex flex-none items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within/shelf:opacity-100 group-hover/shelf:opacity-100 any-pointer-coarse:opacity-100">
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
                    <ReorderGrip name={name} />
                  </div>
                </li>
              );
            })}
          </ReorderList>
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

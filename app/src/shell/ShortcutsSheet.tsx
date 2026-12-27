import { Fragment, useEffect, useRef } from 'react';
import { create } from 'zustand';
import { Dialog, DialogButton } from '@/components/Dialog';

/** Whether the shortcuts sheet is up: opened by "?" (useKeyboardShortcuts) or the account menu. */
export const useShortcutsSheet = create<{ open: boolean; toggle: () => void; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  toggle: () => set((s) => ({ open: !s.open })),
  setOpen: (open) => set({ open }),
}));

// The command key as this computer names it.
const MOD = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';

/** Each shortcut as its keys (alternatives separated by "or") and what it does; kept in step with useKeyboardShortcuts. */
const GROUPS: { title: string; rows: [keys: string[][], label: string][] }[] = [
  {
    title: 'Playback',
    rows: [
      [[['Space']], 'Play or pause'],
      [[['←'], ['→']], 'Back or forward 10 seconds'],
      // Ctrl/⌘+←/→ do the same; one pair per action keeps the row within the card.
      [[['Shift', '←'], ['Shift', '→']], 'Previous or next song'],
      [[['↑'], ['↓']], 'Volume up or down'],
      [[['M']], 'Mute or unmute'],
    ],
  },
  {
    title: 'View',
    rows: [
      [[['F']], 'Open or close the full-screen player'],
      [[['L']], 'Show or hide lyrics'],
      [[['Q']], 'Show or hide Up Next'],
      [[['Esc']], 'Close the player or side panel'],
      [[['/'], [MOD, 'F']], 'Search'],
      [[['?']], 'Show keyboard shortcuts'],
    ],
  },
];

const key = 'inline-grid h-6 min-w-6 place-items-center rounded-[6px] bg-quinary px-1.5 type-footnote text-primary';

function Keys({ keys }: { keys: string[][] }) {
  return (
    <span className="flex flex-none items-center gap-1.5 type-footnote text-secondary">
      {keys.map((combo, i) => (
        <Fragment key={i}>
          {i > 0 && <span>or</span>}
          <span className="flex items-center gap-1">
            {combo.map((k) => (
              <kbd key={k} className={key}>
                {k}
              </kbd>
            ))}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** The keyboard shortcuts in the app's popup (Dialog): what each does, then its keys. */
function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Done is all there is to Tab to, and the page behind is modal-hidden: keep the focus on it.
      if (e.key === 'Tab') return e.preventDefault();
      // Scrolls the list in a short window, rather than changing the volume behind it.
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        return list.current?.scrollBy({ top: e.key === 'ArrowDown' ? 36 : -36 });
      }
      if (e.key !== 'Escape') return;
      // Ahead of the app's own Esc (and Dialog's), so it doesn't also close the player behind.
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <Dialog
      title="Keyboard Shortcuts"
      onClose={onClose}
      actions={
        <DialogButton tone="primary" autoFocus onClick={onClose}>
          Done
        </DialogButton>
      }
    >
      {/* Scrolls in a short window; the title and Done stay put. */}
      <div ref={list} className="flex max-h-[calc(100vh-170px)] flex-col gap-3 overflow-y-auto">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="pb-1 type-callout-emphasized text-secondary">{group.title}</h3>
            <dl className="flex flex-col">
              {group.rows.map(([keys, label]) => (
                <div key={label} className="flex min-h-9 items-center justify-between gap-4 border-b-[0.5px] border-b-divider last:border-b-0">
                  <dt className="type-body">{label}</dt>
                  <dd>
                    <Keys keys={keys} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

/** Mounted once in the shell, so the sheet can open from any page. */
export function ShortcutsHost() {
  const open = useShortcutsSheet((s) => s.open);
  const setOpen = useShortcutsSheet((s) => s.setOpen);
  return open ? <ShortcutsSheet onClose={() => setOpen(false)} /> : null;
}

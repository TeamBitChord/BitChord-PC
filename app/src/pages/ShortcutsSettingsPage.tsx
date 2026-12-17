import { Globe, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogButton } from '@/components/Dialog';
import { PageHeader } from '@/components/PageHeader';
import { config } from '@/config';
import { desktop, type GlobalShortcutCmd, type GlobalShortcutsSnapshot } from '@/desktop';
import {
  SHORTCUT_META,
  comboHasModifier,
  defaultCombo,
  eventToCombo,
  findConflict,
  formatKeycaps,
  parseCombo,
  shortcutLabel,
  useKeybinds,
  type ShortcutCmd,
} from '@/state/keybinds';
import { toast } from '@/state/toast';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);

function heldModifierLabels(mods: { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }): string[] {
  const names: string[] = [];
  if (mods.ctrl) names.push('Ctrl');
  if (mods.alt) names.push(isMac ? '⌥' : 'Alt');
  if (mods.shift) names.push('Shift');
  if (mods.meta) names.push(isMac ? '⌘' : 'Cmd');
  return names;
}

function CaptureShortcutDialog({
  cmd,
  onClose,
}: {
  cmd: ShortcutCmd;
  onClose: () => void;
}) {
  const bindings = useKeybinds((s) => s.bindings);
  const setBinding = useKeybinds((s) => s.setBinding);
  const [held, setHeld] = useState({ ctrl: false, alt: false, shift: false, meta: false });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const syncHeld = (e: KeyboardEvent) => {
      setHeld({ ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      syncHeld(e);

      if (e.key === 'Escape') {
        onClose();
        return;
      }

      const combo = eventToCombo(e);
      if (!combo) return;

      const conflict = findConflict(bindings, combo, cmd);
      if (conflict) {
        setError(`That’s already ${shortcutLabel(conflict).toLowerCase()}.`);
        return;
      }

      setBinding(cmd, combo);
      toast(`${shortcutLabel(cmd)} is now on ${formatKeycaps(combo).join(' + ')}`);
      onClose();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      syncHeld(e);
    };

    const onBlur = () => onClose();

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [bindings, cmd, onClose, setBinding]);

  const modNames = heldModifierLabels(held);
  const previewText = modNames.length > 0 ? `${modNames.join(' + ')} + …` : 'Waiting for a key…';

  return (
    <Dialog
      title={shortcutLabel(cmd)}
      description="Press the new shortcut, or Esc to cancel."
      onClose={onClose}
      actions={
        <DialogButton tone="secondary" onClick={onClose}>
          Cancel
        </DialogButton>
      }
    >
      <div className="rounded-[10px] bg-quinary px-4 py-3 text-center type-title-3-emphasized text-primary ring-1 ring-white/10">
        {previewText}
      </div>
      {error && <p className="type-callout text-red">{error}</p>}
    </Dialog>
  );
}

const GLOBAL_META: ReadonlyArray<{ cmd: GlobalShortcutCmd; label: string }> = [
  { cmd: 'togglePlay', label: 'Play / pause' },
  { cmd: 'next', label: 'Next song' },
  { cmd: 'prev', label: 'Previous song' },
  { cmd: 'miniPlayer', label: 'Toggle mini player' },
  { cmd: 'lyrics', label: 'Toggle mini lyrics' },
  { cmd: 'ghostMode', label: 'Toggle Ghost Mode (click-through)' },
];

function globalShortcutLabel(cmd: GlobalShortcutCmd): string {
  return GLOBAL_META.find((m) => m.cmd === cmd)?.label ?? cmd;
}

function CaptureGlobalShortcutDialog({
  cmd,
  snapshot,
  onSave,
  onClose,
}: {
  cmd: GlobalShortcutCmd;
  snapshot: GlobalShortcutsSnapshot;
  onSave: (cmd: GlobalShortcutCmd, combo: string) => Promise<void>;
  onClose: () => void;
}) {
  const [held, setHeld] = useState({ ctrl: false, alt: false, shift: false, meta: false });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const syncHeld = (e: KeyboardEvent) => {
      setHeld({ ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      syncHeld(e);

      if (e.key === 'Escape') {
        onClose();
        return;
      }

      const combo = eventToCombo(e);
      if (!combo) return;
      const parsed = parseCombo(combo);
      if (!parsed) return;
      const isFn = /^F([1-9]|1[0-2])$/.test(parsed.key);
      if (!comboHasModifier(parsed) && !isFn) {
        setError('Global shortcuts require Ctrl, Alt, Shift, Cmd, or an F1–F12 key.');
        return;
      }

      const duplicate = GLOBAL_META.find((item) => item.cmd !== cmd && snapshot.bindings[item.cmd] === combo);
      if (duplicate) {
        setError(`That’s already used by ${duplicate.label.toLowerCase()}.`);
        return;
      }

      void onSave(cmd, combo).then(() => {
        toast(`Global ${globalShortcutLabel(cmd)} is now on ${formatKeycaps(combo).join(' + ')}`);
        onClose();
      });
    };

    const onKeyUp = (e: KeyboardEvent) => syncHeld(e);
    const onBlur = () => onClose();

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [cmd, onClose, onSave, snapshot.bindings]);

  const modNames = heldModifierLabels(held);
  const previewText = modNames.length > 0 ? `${modNames.join(' + ')} + …` : 'Waiting for a key…';

  return (
    <Dialog
      title={`Global: ${globalShortcutLabel(cmd)}`}
      description="Press the new global shortcut (include Ctrl/Alt/Shift or F1–F12), or Esc to cancel."
      onClose={onClose}
      actions={
        <DialogButton tone="secondary" onClick={onClose}>
          Cancel
        </DialogButton>
      }
    >
      <div className="rounded-[10px] bg-quinary px-4 py-3 text-center type-title-3-emphasized text-primary ring-1 ring-white/10">
        {previewText}
      </div>
      {error && <p className="type-callout text-red">{error}</p>}
    </Dialog>
  );
}

/** Settings -> Keyboard Shortcuts: customize all playback and navigation shortcuts. */
export default function ShortcutsSettingsPage() {
  const bindings = useKeybinds((s) => s.bindings);
  const capturing = useKeybinds((s) => s.capturing);
  const setCapturing = useKeybinds((s) => s.setCapturing);
  const resetBinding = useKeybinds((s) => s.resetBinding);
  const resetAll = useKeybinds((s) => s.resetAll);

  const [globalSnap, setGlobalSnap] = useState<GlobalShortcutsSnapshot | null>(null);
  const [capturingGlobal, setCapturingGlobal] = useState<GlobalShortcutCmd | null>(null);

  useEffect(() => {
    const api = desktop?.globalShortcuts;
    if (!api) return;
    let live = true;
    void api.snapshot().then((snap) => {
      if (live && snap) setGlobalSnap(snap);
    });
    const off = api.onStateChange((snap) => setGlobalSnap(snap));
    return () => {
      live = false;
      off();
    };
  }, []);

  const visibleShortcuts = useMemo(
    () => SHORTCUT_META.filter((item) => config.desktop || !item.desktopOnly),
    [],
  );

  const anyCustomized = useMemo(
    () => visibleShortcuts.some(({ cmd }) => bindings[cmd] !== defaultCombo(cmd)),
    [bindings, visibleShortcuts],
  );

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Keyboard Shortcuts" back fallback="/settings" />
      <div className={settingsUi.body}>
        {config.desktop && globalSnap && (
          <>
            <h2 className={settingsUi.sectionHeader}>Global OS Shortcuts</h2>
            <section className={settingsUi.group}>
              <Toggle
                label="Enable Global OS Shortcuts"
                detail="Work globally even when BitChord is unfocused or in Ghost Mode."
                icon={<Globe size={18} />}
                checked={globalSnap.enabled}
                onChange={(enabled) =>
                  void desktop?.globalShortcuts?.setEnabled(enabled).then((next) => next && setGlobalSnap(next))
                }
              />
              {GLOBAL_META.map(({ cmd, label }) => {
                const combo = globalSnap.bindings[cmd];
                const caps = formatKeycaps(combo);
                const failed = globalSnap.enabled && globalSnap.failed.includes(cmd);
                return (
                  <div key={cmd} className={settingsUi.row}>
                    <div className="flex min-w-0 flex-1 items-center gap-2 pr-3">
                      <span className="truncate">{label}</span>
                      {failed && (
                        <span className="rounded-[5px] bg-red/15 px-1.5 py-0.5 type-footnote text-red">
                          In use by OS
                        </span>
                      )}
                    </div>
                    <div className="flex flex-none items-center gap-3">
                      <span className="flex items-center gap-1">
                        {caps.map((cap, idx) => (
                          <span key={`${cap}-${idx}`} className="inline-flex items-center gap-1">
                            {idx > 0 && <span className="type-callout text-tertiary">+</span>}
                            <kbd className="inline-flex min-w-6 items-center justify-center rounded-[6px] bg-quaternary px-1.5 py-0.5 font-mono type-callout-emphasized text-primary ring-1 ring-white/12">
                              {cap}
                            </kbd>
                          </span>
                        ))}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCapturingGlobal(cmd)}
                        className={settingsUi.inlineButton}
                      >
                        Change
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
            <div className="mt-2 mb-6 flex justify-end px-1">
              <button
                type="button"
                onClick={() =>
                  void desktop?.globalShortcuts?.resetAll().then((next) => {
                    if (next) setGlobalSnap(next);
                    toast('Global shortcuts reset to defaults');
                  })
                }
                className={settingsUi.secondaryButton}
              >
                Reset Global Defaults
              </button>
            </div>
            <h2 className={settingsUi.sectionHeader}>In-App Shortcuts</h2>
          </>
        )}
        <section className={settingsUi.group}>
          {visibleShortcuts.map(({ cmd, label }) => {
            const combo = bindings[cmd];
            const caps = formatKeycaps(combo);
            const customized = combo !== defaultCombo(cmd);

            return (
              <div key={cmd} className={settingsUi.row}>
                <div className="flex min-w-0 flex-1 items-center gap-3 pr-3">
                  <span className="truncate">{label}</span>
                  {customized && (
                    <button
                      type="button"
                      onClick={() => {
                        resetBinding(cmd);
                        toast(`${label} reset to ${formatKeycaps(defaultCombo(cmd)).join(' + ')}`);
                      }}
                      className="inline-flex items-center gap-1 type-callout text-secondary hover:text-primary"
                    >
                      <RotateCcw size={12} />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-none items-center gap-3">
                  <span className="flex items-center gap-1">
                    {caps.map((cap, idx) => (
                      <span key={`${cap}-${idx}`} className="inline-flex items-center gap-1">
                        {idx > 0 && <span className="type-callout text-tertiary">+</span>}
                        <kbd className="inline-flex min-w-6 items-center justify-center rounded-[6px] bg-quaternary px-1.5 py-0.5 font-mono type-callout-emphasized text-primary ring-1 ring-white/12">
                          {cap}
                        </kbd>
                      </span>
                    ))}
                  </span>

                  <button
                    type="button"
                    onClick={() => setCapturing(cmd)}
                    className={settingsUi.inlineButton}
                  >
                    Change
                  </button>
                </div>
              </div>
            );
          })}
        </section>

        <div className="mt-4 flex items-center justify-between px-1">
          <p className="type-callout text-secondary">
            Esc always keeps its own role (closing dialogs, Now Playing, or collapsing the mini player card).
          </p>
          {anyCustomized && (
            <button
              type="button"
              onClick={() => {
                resetAll();
                toast('All keyboard shortcuts reset to defaults');
              }}
              className={settingsUi.secondaryButton}
            >
              Reset All to Defaults
            </button>
          )}
        </div>
      </div>

      {capturing && <CaptureShortcutDialog cmd={capturing} onClose={() => setCapturing(null)} />}
      {capturingGlobal && globalSnap && (
        <CaptureGlobalShortcutDialog
          cmd={capturingGlobal}
          snapshot={globalSnap}
          onSave={async (cmd, combo) => {
            const next = await desktop?.globalShortcuts?.setBinding(cmd, combo);
            if (next) setGlobalSnap(next);
          }}
          onClose={() => setCapturingGlobal(null)}
        />
      )}
    </div>
  );
}

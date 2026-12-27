/**
 * Customize Home: drag sections by their handle to reorder, toggle each
 * section's visibility, and Restore Default puts the feed's own order back.
 * Every reorder and toggle persists immediately, as on the phone, with live
 * drag feedback and keyboard-friendly controls for the desktop app.
 */

import { useRef, useState } from 'react';
import { Dialog, DialogButton } from '@/components/Dialog';
import { LiquidSwitch } from '@/components/LiquidSwitch';
import { GripVertical } from 'lucide-react';
import { useHomeLayout } from '@/data/homeLayout';
import type { HomeSectionPref } from '@/data/homeLayout';
import { editableSections } from '@/data/homeLayout';

const row = 'relative flex items-center justify-between gap-3 px-4 py-[12px] type-title-3 transition-[background-color,box-shadow,opacity] duration-150';
const handle = 'grid size-6 place-items-center text-secondary cursor-grab active:cursor-grabbing select-none touch-none';

/** A row the listener can toggle on or off; reordering is driven by the
 *  up/down buttons beside it and by dragging its handle. */
function LayoutRow({
  section,
  index,
  total,
  dragging,
  onToggle,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  section: HomeSectionPref;
  index: number;
  total: number;
  dragging: boolean;
  onToggle: (key: string) => void;
  onMove: (key: string, from: number, to: number) => void;
  onDragStart: (key: string) => void;
  onDragEnd: () => void;
}) {
  const dragRef = useRef<{ startY: number; liveIndex: number; pitch: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in tests have no active pointer to capture.
    }
    const height = e.currentTarget.closest('[data-layout-row]')?.getBoundingClientRect().height ?? 46;
    dragRef.current = { startY: e.clientY, liveIndex: index, pitch: Math.max(height * 0.7, 20) };
    onDragStart(section.key);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = e.clientY - drag.startY;
    if (Math.abs(delta) < drag.pitch) return;
    const target = Math.max(0, Math.min(total - 1, drag.liveIndex + Math.sign(delta)));
    if (target !== drag.liveIndex) {
      onMove(section.key, drag.liveIndex, target);
      drag.liveIndex = target;
      drag.startY = e.clientY;
    }
  };

  const finishDrag = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    onDragEnd();
  };

  return (
    <div
      data-layout-row=""
      className={`${row} ${dragging ? 'z-10 rounded-[10px] bg-quaternary shadow-[0_8px_24px_rgb(0_0_0/0.35)]' : 'hover:bg-white/5'}`}
    >
      <span
        className={handle}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        aria-label="Drag to reorder"
        title="Drag to reorder"
      >
        <GripVertical size={16} />
      </span>
      <button
        type="button"
        className={`flex-1 cursor-pointer text-left hover:text-primary ${section.visible ? 'text-primary' : 'text-secondary opacity-60'}`}
        onClick={() => onToggle(section.key)}
        title={section.visible ? `Hide ${section.title}` : `Show ${section.title}`}
      >
        {section.title}
      </button>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="grid size-6 place-items-center rounded-full text-secondary hover:text-primary disabled:opacity-30"
          disabled={index === 0}
          onClick={() => onMove(section.key, index, index - 1)}
          aria-label={`Move ${section.title} up`}
          title="Move up"
        >
          &#9650;
        </button>
        <button
          type="button"
          className="grid size-6 place-items-center rounded-full text-secondary hover:text-primary disabled:opacity-30"
          disabled={index === total - 1}
          onClick={() => onMove(section.key, index, index + 1)}
          aria-label={`Move ${section.title} down`}
          title="Move down"
        >
          &#9660;
        </button>
        <LiquidSwitch checked={section.visible} onChange={() => onToggle(section.key)} />
      </div>
    </div>
  );
}

/** The dialog. [natural] is the feed's own order, every row visible. */
export function HomeLayoutDialog({
  natural,
  onClose,
}: {
  /** The feed's sections in feed order, each visible, keyed by shelfKey or a reserved key. */
  natural: HomeSectionPref[];
  onClose: () => void;
}) {
  const { layout, setLayout, reset } = useHomeLayout();
  const editable = editableSections(layout, natural);
  const canReset = !layout.isDefault;
  const [draggingKey, setDraggingKey] = useState<string | null>(null);

  // Read the whole list afresh: a reorder may have saved one since this row's
  // callback was made.
  const onToggle = (key: string) => {
    const current = editableSections(useHomeLayout.getState().layout, natural);
    setLayout(current.map((s) => (s.key === key ? { ...s, visible: !s.visible } : s)));
  };

  const onMove = (key: string, from: number, to: number) => {
    const current = editableSections(useHomeLayout.getState().layout, natural);
    const next = [...current];
    const [entry] = next.splice(from, 1);
    if (!entry || to < 0 || to >= current.length) return;
    next.splice(to, 0, entry);
    setLayout(next);
  };

  return (
    <Dialog
      title="Customize Home"
      description="Drag a section by its handle to reorder, or click a row or its switch to show or hide it."
      onClose={onClose}
      actions={
        <>
          <DialogButton onClick={reset} disabled={!canReset}>
            Restore Default
          </DialogButton>
          <DialogButton tone="primary" onClick={onClose} autoFocus>
            Done
          </DialogButton>
        </>
      }
    >
      <div className="flex flex-col gap-1 max-h-[70vh] overflow-y-auto">
        {editable.map((section: HomeSectionPref, index: number) => (
          <div key={section.key} className="relative">
            <LayoutRow
              section={section}
              index={index}
              total={editable.length}
              dragging={draggingKey === section.key}
              onToggle={onToggle}
              onMove={onMove}
              onDragStart={setDraggingKey}
              onDragEnd={() => setDraggingKey(null)}
            />
            {index < editable.length - 1 && (
              <div className="mx-4 h-[0.5px] bg-divider" />
            )}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

export { editableSections };

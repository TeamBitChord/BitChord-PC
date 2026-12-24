/**
 * Customize Home: drag sections by their handle to reorder, toggle each
 * section's visibility, and Restore Default puts the feed's own order back.
 * Done closes the dialog and persists the layout.
 */

import { useCallback, useRef, useState } from 'react';
import { Dialog, DialogButton } from '@/components/Dialog';
import { LiquidSwitch } from '@/components/LiquidSwitch';
import { GripVertical } from 'lucide-react';
import { useHomeLayout } from '@/data/homeLayout';
import type { HomeSectionPref } from '@/data/homeLayout';
import { editableSections } from '@/data/homeLayout';

const row = 'flex items-center justify-between gap-3 px-4 py-[12px] type-title-3';
const handle = 'grid size-6 place-items-center text-secondary cursor-grab active:cursor-grabbing select-none';

/** A row the listener can toggle on or off; reordering is driven by the
 *  up/down buttons beside it and by dragging its handle. */
function LayoutRow({
  section,
  index,
  total,
  onToggle,
  onMove,
}: {
  section: HomeSectionPref;
  index: number;
  total: number;
  onToggle: (key: string) => void;
  onMove: (key: string, by: -1 | 1) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startIndex: number; startY: number; total: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragRef.current = { startIndex: index, startY: e.clientY, total: 0 };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    dragRef.current.total = e.clientY - dragRef.current.startY;
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!d) return;
    const threshold = 24;
    if (d.total < -threshold && d.startIndex > 0) onMove(section.key, -1);
    else if (d.total > threshold && d.startIndex < total - 1) onMove(section.key, 1);
  };

  return (
    <div className={row}>
      <span
        className={handle}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        aria-label="Drag to reorder"
        style={{ opacity: dragging ? 0.5 : 1 }}
      >
        <GripVertical size={16} />
      </span>
      <span className={`flex-1 ${section.visible ? 'text-primary' : 'text-secondary opacity-60'}`}>
        {section.title}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="grid size-6 place-items-center rounded-full text-secondary disabled:opacity-30"
          disabled={index === 0}
          onClick={() => onMove(section.key, -1)}
          aria-label={`Move ${section.title} up`}
        >
          &#9650;
        </button>
        <button
          type="button"
          className="grid size-6 place-items-center rounded-full text-secondary disabled:opacity-30"
          disabled={index === total - 1}
          onClick={() => onMove(section.key, 1)}
          aria-label={`Move ${section.title} down`}
        >
          &#9660;
        </button>
        <LiquidSwitch checked={section.visible} onChange={(next) => onToggle(section.key)} />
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
  const [order, setOrder] = useState(editable);

  const onToggle = (key: string) => {
    setOrder((prev: HomeSectionPref[]) =>
      prev.map((s: HomeSectionPref) => (s.key === key ? { ...s, visible: !s.visible } : s)),
    );
  };

  const onMove = (key: string, by: -1 | 1) => {
    setOrder((prev: HomeSectionPref[]) => {
      const at = prev.findIndex((s: HomeSectionPref) => s.key === key);
      const to = at + by;
      if (at < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[at], next[to]] = [next[to]!, next[at]!];
      return next;
    });
  };

  const onSave = () => {
    setLayout(order);
    onClose();
  };

  const canReset = !layout.isDefault;

  return (
    <Dialog
      title="Customize Home"
      description="Drag a section by its handle to reorder, or tap its switch to show or hide it."
      onClose={onClose}
      actions={
        <>
          <DialogButton onClick={() => { reset(); onClose(); }} disabled={!canReset}>
            Restore Default
          </DialogButton>
          <DialogButton tone="primary" onClick={onSave} autoFocus>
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
              onToggle={onToggle}
              onMove={onMove}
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

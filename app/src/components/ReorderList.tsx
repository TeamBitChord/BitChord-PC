import { GripVertical } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

/** For each row (an `li`): how it looks while lifted. The page shows through it, blurred, as through a menu. */
export const reorderRow =
  'relative data-dragging:bg-thick-material data-dragging:rounded-[12px] data-dragging:shadow-[0_0_0_0.5px_var(--systemQuaternary),0_10px_28px_var(--dialogShadowColor)] data-dragging:[backdrop-filter:blur(20px)]';

/** The handle at the end of a row. Focused, the arrow keys move the row. */
export function ReorderGrip({ name, disabled }: { name: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      data-grip
      disabled={disabled}
      aria-label={`Reorder ${name}`}
      aria-description="Drag, or press the up and down arrow keys"
      title="Drag to reorder"
      className="grid size-7 flex-none cursor-grab touch-none place-items-center rounded-full text-tertiary transition-colors duration-100 enabled:hover:bg-quaternary enabled:hover:text-primary"
    >
      <GripVertical size={16} aria-hidden="true" />
    </button>
  );
}

const rowsOf = (list: HTMLElement) => [...list.children] as HTMLElement[];

/** How far a row is drawn from its place, mid-slide included. */
function shiftOf(row: HTMLElement): number {
  const { transform } = getComputedStyle(row);
  return transform && transform !== 'none' ? new DOMMatrix(transform).m42 : 0;
}

/** Lets a row slide home from wherever it is drawn; a lifted one stays on top, and opaque, until it lands. */
function release(row: HTMLElement) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  row.style.transition = still
    ? 'none'
    : 'transform 0.36s var(--spring-soft), box-shadow 0.3s ease-out, background-color 0.15s ease-out 0.2s, z-index 0s 0.36s';
  row.style.transform = '';
  row.style.zIndex = '0';
  delete row.dataset.dragging;
}

function scrollerOf(element: HTMLElement): HTMLElement {
  for (let el = element.parentElement; el; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return document.documentElement;
}

/** Past the ends of the list a row follows less and less. */
const resist = (past: number) => (past * 60 * 0.55) / (60 + 0.55 * Math.abs(past));

/**
 * A list rearranged by dragging. The held row follows the pointer, the others
 * slide out of its way, and it settles where they have made room; near an
 * edge the page scrolls. Any other change of [ids] slides the rows too. One
 * [onMove] per drag, on release: Escape puts the row back.
 *
 * Children are one `li` per id, with `reorderRow` and a ReorderGrip. A mouse can
 * take hold of the whole row; a finger only of the grip, so it can still scroll.
 */
export function ReorderList({
  ids,
  names,
  label,
  disabled = false,
  className = '',
  onMove,
  children,
}: {
  ids: readonly string[];
  /** What each row is called when a move is read out. */
  names: readonly string[];
  label: string;
  disabled?: boolean;
  className?: string;
  onMove: (from: number, to: number) => void;
  children: ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null);
  const tops = useRef(new Map<HTMLElement, number>());
  const letGo = useRef<(() => void) | null>(null);
  const refocus = useRef<HTMLElement | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // The rows are in their new places by now: draw each where it was, then let it slide.
  const key = ids.join('\n');
  useLayoutEffect(() => {
    letGo.current?.();
    const rows = rowsOf(list.current!);
    const before = tops.current;
    tops.current = new Map(rows.map((row) => [row, row.offsetTop]));
    const moved = rows
      .map((row) => ({ row, by: before.has(row) ? before.get(row)! + shiftOf(row) - tops.current.get(row)! : 0 }))
      .filter(({ row, by }) => by || row.style.transform);
    for (const { row } of moved) Object.assign(row.style, { transition: 'none', transform: '' });
    // React may have taken the row out and put it back, and the focus with it.
    const keyed = refocus.current;
    refocus.current = null;
    if (keyed) {
      keyed.querySelector<HTMLElement>('[data-grip]')?.focus({ preventScroll: true });
      keyed.scrollIntoView({ block: 'nearest' });
      // Lifted for the slide, so it passes over its neighbour.
      keyed.dataset.dragging = '';
      keyed.style.zIndex = '1';
    }
    for (const { row, by } of moved) if (by) row.style.transform = `translateY(${by}px)`;
    void list.current!.offsetHeight;
    for (const { row } of moved) release(row);
  }, [key]);

  // Listening before a surrounding dialog does (its effects run after ours), so Escape drops the row and not the dialog.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !letGo.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      letGo.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      letGo.current?.();
    };
  }, []);

  const move = (from: number, to: number) => {
    onMove(from, to);
    setAnnouncement(`${names[from]}, position ${to + 1} of ${ids.length}`);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    const target = event.target as Element;
    if (!by || disabled || letGo.current || !target.closest('[data-grip]')) return;
    event.preventDefault();
    event.stopPropagation();
    const row = target.closest('li')!;
    const from = rowsOf(list.current!).indexOf(row);
    const to = from + by;
    if (to < 0 || to >= ids.length) return;
    refocus.current = row;
    move(from, to);
  };

  const onPointerDown = (event: PointerEvent) => {
    const target = event.target as Element;
    const held = target.closest('li');
    if (!held || disabled || letGo.current || event.button !== 0) return;
    if (!target.closest('[data-grip]') && (event.pointerType !== 'mouse' || target.closest('button, a, input, label'))) return;

    const ol = list.current!;
    const { pointerId, clientY: startY } = event;
    const rows = rowsOf(ol);
    const from = rows.indexOf(held);
    const boxes = rows.map((row) => ({ top: row.offsetTop, height: row.offsetHeight }));
    tops.current = new Map(rows.map((row, i) => [row, boxes[i]!.top]));
    const middle = (i: number) => boxes[i]!.top + boxes[i]!.height / 2;
    const { top, height } = boxes[from]!;
    const last = boxes[boxes.length - 1]!;
    const highest = boxes[0]!.top - top;
    const lowest = last.top + last.height - height - top;
    const scroller = scrollerOf(ol);
    const startScroll = scroller.scrollTop;
    // Not nought when it's caught still sliding from the last drag.
    const startShift = shiftOf(held);
    let y = startY;
    let to = from;

    const draw = () => {
      const pulled = startShift + y - startY + scroller.scrollTop - startScroll;
      const shift = pulled < highest ? highest + resist(pulled - highest) : pulled > lowest ? lowest + resist(pulled - lowest) : pulled;
      held.style.transform = `translateY(${shift}px)`;
      let next = from;
      while (next > 0 && top + shift < middle(next - 1)) next--;
      if (next === from) while (next < rows.length - 1 && top + shift + height > middle(next + 1)) next++;
      if (next === to) return pulled;
      to = next;
      rows.forEach((row, i) => {
        if (i === from) return;
        const by = i > from && i <= to ? -height : i < from && i >= to ? height : 0;
        const transform = by ? `translateY(${by}px)` : '';
        if (row.style.transform === transform) return;
        release(row);
        row.style.transform = transform;
      });
      return pulled;
    };

    let frame = 0;
    let then = performance.now();
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const pulled = draw();
      const view = scroller.getBoundingClientRect();
      const edge = Math.min(96, view.height / 5);
      const past = Math.max(-edge, Math.min(edge, y < view.top + edge ? y - view.top - edge : Math.max(0, y - view.bottom + edge)));
      // Only the way it is being taken, and not beyond the list.
      if (past < 0 ? y < startY && pulled > highest : y > startY && pulled < lowest) scroller.scrollTop += (past * (now - then)) / 100;
      then = now;
    };

    const listening = new AbortController();
    const stop = () => {
      cancelAnimationFrame(frame);
      listening.abort();
      letGo.current = null;
      delete ol.dataset.dragging;
      if (ol.hasPointerCapture?.(pointerId)) ol.releasePointerCapture(pointerId);
    };
    letGo.current = () => {
      stop();
      rows.forEach((row) => row.style.transform && release(row));
      release(held);
    };
    const on = (type: 'pointermove' | 'pointerup' | 'pointercancel', then: (y: number) => void) =>
      window.addEventListener(type, (e) => e.pointerId === pointerId && then(e.clientY), { signal: listening.signal });
    on('pointermove', (at) => {
      y = at;
      draw();
    });
    on('pointercancel', () => letGo.current?.());
    on('pointerup', (at) => {
      y = at;
      draw();
      if (to === from) return letGo.current?.();
      stop();
      move(from, to);
    });

    try {
      ol.setPointerCapture(pointerId);
    } catch {
      // A made-up event has no pointer to capture.
    }
    ol.dataset.dragging = '';
    held.dataset.dragging = '';
    Object.assign(held.style, { transition: 'box-shadow 0.2s ease-out', zIndex: '1' });
    draw();
    frame = requestAnimationFrame(tick);
  };

  return (
    <>
      <ol
        ref={list}
        aria-label={label}
        className={`relative select-none data-dragging:cursor-grabbing ${className}`}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        // Landed: the row's own transitions (its hover) are its own again.
        onTransitionEnd={(event) => {
          const row = event.target as HTMLElement;
          if (event.propertyName === 'transform' && row.parentElement === list.current) row.style.transition = '';
        }}
      >
        {children}
      </ol>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </>
  );
}

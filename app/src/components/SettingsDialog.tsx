import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useUi } from '@/state/ui';

/** Class names for the settings lists inside a SettingsDialog (Lyric Sources, Home Shelves). */
export const dialogUi = {
  section: 'mx-1 mt-5 mb-1.5 type-subhead-emphasized uppercase tracking-[0.06em] text-secondary',
  note: 'mx-1 mb-2.5 type-callout text-secondary',
  group: 'overflow-hidden rounded-[14px] bg-quinary ring-1 ring-white/10',
  row: 'flex items-center justify-between gap-4 px-4 py-3 transition-colors duration-150 hover:bg-white/[0.03]',
  moveButton:
    'grid size-7 flex-none place-items-center rounded-full text-secondary transition-colors duration-100 enabled:hover:bg-quaternary enabled:hover:text-primary disabled:opacity-30',
  textButton: 'rounded-pill px-3 py-1.5 type-callout-emphasized text-key transition-colors hover:bg-quinary',
};

/**
 * The settings card that springs up over Appearance: title, close button, and
 * a scrolling body. Escape, the backdrop and ✕ close it; reduced motion skips the spring.
 */
export function SettingsDialog({ title, label, onClose, children }: { title: string; label: string; onClose: () => void; children: ReactNode }) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const backdropRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    // Start springing the background surface forward immediately as the modal dismisses.
    useUi.getState().popModalDepth();

    const backdrop = backdropRef.current;
    const card = cardRef.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!backdrop || !card || reducedMotion) {
      onClose();
      return;
    }

    backdrop.style.transition = 'opacity 0.22s ease-in';
    backdrop.style.opacity = '0';
    card.style.transition = 'transform 0.24s var(--spring-close), opacity 0.2s ease-in';
    card.style.transform = 'translate3d(0, 14px, 0) scale(0.92)';
    card.style.opacity = '0';

    closeTimer.current = setTimeout(() => onClose(), 240);
  }, [onClose]);

  // Push background depth on mount; pop on unmount only if not already popped by requestClose.
  useEffect(() => {
    useUi.getState().pushModalDepth();
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      if (!closingRef.current) useUi.getState().popModalDepth();
    };
  }, []);

  useLayoutEffect(() => {
    const backdrop = backdropRef.current;
    const card = cardRef.current;
    if (!backdrop || !card) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    backdrop.style.transition = 'none';
    backdrop.style.opacity = '0';
    card.style.transition = 'none';
    card.style.opacity = '0';
    card.style.transform = 'translate3d(0, 18px, 0) scale(0.92)';
    void card.offsetHeight;

    const raf = requestAnimationFrame(() => {
      backdrop.style.transition = 'opacity 0.28s ease-out';
      backdrop.style.opacity = '1';
      card.style.transition = 'transform 0.48s var(--spring-hero), opacity 0.22s ease-out';
      card.style.transform = 'translate3d(0, 0, 0) scale(1)';
      card.style.opacity = '1';
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [requestClose]);

  return createPortal(
    <div
      ref={backdropRef}
      className={`fixed inset-0 z-(--z-modal) grid place-items-center bg-scrim pt-12${closing ? ' pointer-events-none' : ''}`}
      onPointerDown={(e) => e.target === e.currentTarget && requestClose()}
    >
      <div
        ref={cardRef}
        className="flex max-h-[min(720px,calc(100vh-48px))] w-[min(540px,calc(100vw-32px))] flex-col rounded-[20px] border-[0.5px] border-vibrant-divider bg-page shadow-[0_24px_64px_var(--dialogShadowColor)]"
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <header className="flex items-center justify-between border-b-[0.5px] border-divider px-5 py-4">
          <h2 className="type-title-2-emphasized">{title}</h2>
          <button
            className="grid size-[30px] place-items-center rounded-full bg-quaternary text-secondary transition-colors duration-100 hover:bg-tertiary/30 hover:text-primary"
            aria-label="Close"
            onClick={requestClose}
          >
            <X size={16} />
          </button>
        </header>

        <div className="overflow-y-auto px-5 pt-4 pb-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

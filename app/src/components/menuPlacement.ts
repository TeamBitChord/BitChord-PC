/** The panel's distance from the window's edges. */
const MENU_MARGIN = 8;
/** Between a row and the menu hung off it. */
const GAP = 6;
/** The tallest anchor counted as a row rather than a card. */
const ROW_HEIGHT = 72;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a right-click's menu goes and the corner it grows from: its corner
 * sits on the pointer, flipped to whichever side has room, and never over the
 * row it's for.
 */
export function placeMenu(
  anchor: Box,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  point: { x: number; y: number },
): { left: number; top: number; maxHeight: number; origin: string } {
  const clampX = (x: number) => Math.min(Math.max(MENU_MARGIN, x), Math.max(MENU_MARGIN, viewport.width - MENU_MARGIN - size.width));
  // A row (or the player bar) is short enough to hang the menu off, above or
  // below it, so the row stays in view; a card is not.
  const row = anchor.bottom - anchor.top <= ROW_HEIGHT;
  const below = row ? anchor.bottom + GAP : point.y;
  const above = row ? anchor.top - GAP : point.y;
  const right = point.x + size.width > viewport.width - MENU_MARGIN;
  const roomBelow = viewport.height - MENU_MARGIN - below;
  const roomAbove = Math.min(above, viewport.height - MENU_MARGIN) - MENU_MARGIN;
  // Below if it fits, else above if it fits, else the roomier side, scrolling there: never over the row.
  const up = size.height > roomBelow && (size.height <= roomAbove || roomAbove > roomBelow);
  const maxHeight = Math.max(0, up ? roomAbove : roomBelow);
  const height = Math.min(size.height, maxHeight);
  return {
    left: clampX(right ? point.x - size.width : point.x),
    top: Math.max(MENU_MARGIN, up ? MENU_MARGIN + roomAbove - height : below),
    maxHeight,
    origin: `${right ? 'right' : 'left'} ${up ? 'bottom' : 'top'}`,
  };
}

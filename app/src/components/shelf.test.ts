import { describe, expect, it } from 'vitest';
import { pageOffset } from './shelf';

/** Items of these widths in a row scrolled by [scrolled]. */
function row(widths: number[], gap: number, scrolled = 0) {
  let left = -scrolled;
  return widths.map((width) => {
    const item = { left, right: left + width };
    left += width + gap;
    return item;
  });
}

describe('pageOffset', () => {
  // Songs in the smallest desktop window: one whole column, and part of the next.
  const songs = [270, 270, 270, 270];

  it('goes on to the item cut off at the end', () => {
    expect(pageOffset(row(songs, 10), 450, 1)).toBe(280);
  });

  it('goes back only as far as keeps the item cut off at the start in view', () => {
    // At the end of the row, 660px along: the third column starts 100px before the view.
    expect(pageOffset(row(songs, 10, 660), 450, -1)).toBe(-100);
  });

  it('moves a full view when the columns fill it exactly', () => {
    const fit = Array<number>(10).fill(172);
    expect(pageOffset(row(fit, 20), 940, 1)).toBe(960);
    expect(pageOffset(row(fit, 20, 960), 940, -1)).toBe(-960);
  });

  it('counts a first item of another width', () => {
    expect(pageOffset(row([400, 310, 310, 310], 20), 660, 1)).toBe(420);
  });

  it('still moves past an item wider than the view', () => {
    expect(pageOffset(row([298, 298, 298], 10), 200, 1)).toBe(308);
    expect(pageOffset(row([298, 298, 298], 10, 308), 200, -1)).toBe(-308);
  });
});

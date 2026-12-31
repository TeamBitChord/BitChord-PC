/**
 * What Auto climbs to: H.264 tops out here on YouTube and every browser
 * decodes it in hardware, so Auto never asks the machine for a VP9 2K or 4K
 * frame it may have to decode in software. Above this is the listener's call,
 * in the quality switcher.
 */
const AUTO_MAX_HEIGHT = 1080;

/**
 * Auto's ceiling: the smallest rendition that fills the front surface, never above the H.264
 * ceiling.
 */
export function autoHeight(displayHeight: number, heights: readonly number[]): number {
  return Math.min(AUTO_MAX_HEIGHT, ...heights.filter((h) => h >= displayHeight));
}

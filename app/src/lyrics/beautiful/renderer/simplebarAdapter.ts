/**
 * The slice of SimpleBar the lyrics scroller asks for, over native overflow
 * scrolling. The port keeps Beautiful Lyrics' scroller logic; the custom
 * scrollbar is BitChord's own business (the container is styled in
 * lyrics.scss), so no SimpleBar dependency is needed.
 *
 * scrollTop is animated here rather than left to CSS `scroll-behavior`: the
 * scroller retargets on every active line (and on seeks), and the browser's
 * fixed-duration smooth scroll restarts jerkily on each retarget. An
 * exponential follower with a frame-rate-independent step glides through
 * retargets instead. `isScrolling` stays true while it runs, so the scroller
 * can tell its own animation from a listener's wheel.
 */
const TIME_CONSTANT_MS = 110;

export default class SimpleBarAdapter {
  /** True while the eased scroll is running, so scroll events are ours. */
  isScrolling = false;

  private readonly element: HTMLElement;
  private readonly setNative: (value: number) => void;
  private current: number;
  private target: number;
  private frame = 0;
  private lastAt = 0;

  constructor(element: HTMLElement) {
    this.element = element;
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    this.setNative = descriptor?.set ? descriptor.set.bind(element) : (value: number) => element.scrollTo({ top: value });
    this.current = element.scrollTop;
    this.target = this.current;
    Object.defineProperty(element, 'scrollTop', {
      configurable: true,
      get: () => this.current,
      set: (value: number) => {
        this.target = Math.max(0, value);
        this.isScrolling = true;
        if (!this.frame) {
          this.lastAt = 0;
          this.frame = requestAnimationFrame(this.step);
        }
      },
    });
  }

  private step = (now: number): void => {
    this.frame = 0;
    const delta = this.lastAt ? Math.min(64, Math.max(1, now - this.lastAt)) : 16;
    this.lastAt = now;
    const distance = this.target - this.current;
    if (Math.abs(distance) < 0.5) {
      this.current = this.target;
      this.setNative(this.current);
      this.isScrolling = false;
      return;
    }
    this.current += distance * (1 - Math.exp(-delta / TIME_CONSTANT_MS));
    this.setNative(this.current);
    this.frame = requestAnimationFrame(this.step);
  };

  getScrollElement(): HTMLElement {
    return this.element;
  }

  unMount(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.isScrolling = false;
  }

  recalculate(): void {}

  scrollY(): void {}
}

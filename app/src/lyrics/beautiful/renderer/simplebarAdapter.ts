/**
 * The slice of SimpleBar the lyrics scroller asks for, over native overflow
 * scrolling. The port keeps Beautiful Lyrics' scroller logic; the custom
 * scrollbar is BitChord's own business (the container is styled in
 * lyrics.scss), so no SimpleBar dependency is needed.
 *
 * scrollTop is animated here rather than left to CSS `scroll-behavior`: the
 * scroller retargets on every active line (and on seeks), and the browser's
 * fixed-duration smooth scroll restarts jerkily on each retarget. A critically
 * damped spring follows the target instead: it eases in and out from rest,
 * carries its velocity through a retarget, and never ticks or snaps at a line
 * boundary.
 *
 * Native scroll offsets move in whole pixels, so the spring's slow tail would
 * crawl a pixel at a time. The native offset is therefore kept on the nearest
 * pixel and the fractional remainder is put on the content's compositor
 * transform: the text glides by sub-pixel amounts all the way to rest, and the
 * transform is cleared at the end so stationary text stays crisp.
 */
const SPRING_OMEGA = 8.2 // rad/s, settles about .6s after a line-height jump
const REST_DISTANCE = 0.06 // px
const REST_SPEED = 0.5 // px/s
const PROGRAMMATIC_GRACE_MS = 120 // a scroll event this soon after our write is ours

const nowMs = (): number => globalThis.performance?.now?.() ?? Date.now();

export default class SimpleBarAdapter {
  /** True while the eased scroll is running, so scroll events are ours. */
  isScrolling = false;

  private readonly element: HTMLElement;
  private readonly content?: HTMLElement;
  private readonly readNative: () => number;
  private readonly setNative: (value: number) => void;
  private current: number;
  private target: number;
  private velocity = 0;
  private frame = 0;
  private lastAt = 0;
  private writtenBase: number | null = null;
  private lastTransform = '';
  private lastProgrammaticWrite = Number.NEGATIVE_INFINITY;

  constructor(element: HTMLElement, content?: HTMLElement) {
    this.element = element;
    this.content = content;
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    this.readNative = descriptor?.get ? descriptor.get.bind(element) : () => element.scrollTop;
    this.setNative = descriptor?.set ? descriptor.set.bind(element) : (value: number) => element.scrollTo({ top: value });
    this.current = this.readNative();
    this.target = this.current;
    Object.defineProperty(element, 'scrollTop', {
      configurable: true,
      // Read the real position, not the last animated sample: a wheel or
      // touch scroll moves the element natively and must be seen immediately.
      get: () => this.readNative(),
      set: (value: number) => this.scrollTo(value),
    });
  }

  private clampTarget(value: number): number {
    const max = Math.max(0, this.element.scrollHeight - this.element.clientHeight);
    return Math.round(Math.min(Math.max(0, value), max));
  }

  private markProgrammatic(): void {
    this.lastProgrammaticWrite = nowMs();
  }

  /** Whether a scroll event here came from our own easing (or a seek snap). */
  isProgrammaticScroll(): boolean {
    return this.isScrolling || (nowMs() - this.lastProgrammaticWrite) < PROGRAMMATIC_GRACE_MS;
  }

  private setTransform(fraction: number): void {
    if (!this.content) return;
    const offset = -fraction;
    const value = Math.abs(offset) < 0.0005 ? '' : `translate3d(0, ${offset.toFixed(3)}px, 0)`;
    if (value === this.lastTransform) return;
    this.lastTransform = value;
    this.content.style.transform = value;
  }

  private commitVisual(final: boolean): void {
    if (!this.content) {
      this.setNative(this.current);
      this.markProgrammatic();
      return;
    }
    const base = Math.round(this.current);
    if (final || base !== this.writtenBase) {
      this.setNative(final ? this.target : base);
      this.writtenBase = final ? this.target : base;
      this.markProgrammatic();
    }
    this.setTransform(final ? 0 : (this.current - base));
  }

  private scrollTo(value: number): void {
    const target = this.clampTarget(value);
    if (this.element.classList.contains('InstantScroll')) {
      this.jumpTo(target);
      return;
    }
    if (!this.isScrolling) {
      this.current = this.readNative();
      this.velocity = 0;
      if (target === this.current) {
        this.target = target;
        return;
      }
    }
    this.target = target;
    this.isScrolling = true;
    this.writtenBase = null;
    if (!this.frame) {
      this.lastAt = 0;
      this.frame = requestAnimationFrame(this.step);
    }
  }

  private step = (now: number): void => {
    this.frame = 0;
    const dt = (this.lastAt ? Math.min(64, Math.max(1, now - this.lastAt)) : 16) / 1000;
    this.lastAt = now;

    // Exact solution for a critically damped spring over dt: x(t) =
    // (x0 + (v0 + w*x0) t) e^(-w t), where x is distance to target.
    const w = SPRING_OMEGA;
    const x = this.current - this.target;
    const v = this.velocity;
    const decay = Math.exp(-w * dt);
    const slope = v + w * x;
    this.current = this.target + (x + slope * dt) * decay;
    this.velocity = (v - w * slope * dt) * decay;

    if (
      Math.abs(this.current - this.target) < REST_DISTANCE
      && Math.abs(this.velocity) < REST_SPEED
    ) {
      this.current = this.target;
      this.velocity = 0;
      this.isScrolling = false;
      this.commitVisual(true);
      return;
    }

    this.commitVisual(false);
    this.frame = requestAnimationFrame(this.step);
  };

  /** Snap to a position at once, with no animation (seeks, first layout). */
  jumpTo(value: number): void {
    const target = this.clampTarget(value);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.current = target;
    this.target = target;
    this.velocity = 0;
    this.isScrolling = false;
    this.writtenBase = target;
    this.setNative(target);
    this.setTransform(0);
    this.markProgrammatic();
  }

  /** Stop animating and pick up the position a wheel or touch scroll moved to. */
  cancel(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.isScrolling = false;
    this.velocity = 0;
    this.current = this.readNative();
    this.target = this.current;
    this.writtenBase = null;
    this.setTransform(0);
    // The next scroll event is the user's, not the tail of a frame we wrote.
    this.lastProgrammaticWrite = Number.NEGATIVE_INFINITY;
  }

  getScrollElement(): HTMLElement {
    return this.element;
  }

  unMount(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.isScrolling = false;
    this.setTransform(0);
  }

  recalculate(): void {}

  scrollY(): void {}
}

// timeline-keeper.ts — keeps one date in place on <Gantt>'s timeline.
// <Gantt> keeps only a pixel offset, so a new time scale, or an earlier task,
// would show other dates. Scrolling by the user picks the date; after changes
// of the timeline it is put back.

import {
  Timeline,
  TimelineAnchor,
  anchorAfterStart,
  anchorAt,
  sameTimeline,
  scrollLeftFor,
} from "./timeline-position";

/** Frames the position must hold: <Gantt> sets its own scroll after mounting. */
const STABLE_FRAMES = 3;
/** Zoomed out, browsers round scroll positions by up to this much. */
const ROUNDING_PX = 2;
/** Frames to wait for <Gantt> to draw the timeline we expect, then give up. */
const MAX_FRAMES = 120;

export interface GanttScroll {
  /** The horizontal scrollbar; <Gantt> follows it. */
  readonly bar: HTMLElement;
  /** The timeline itself, scrolled by <Gantt> to match the bar. */
  readonly chart: HTMLElement;
}

export class TimelineKeeper {
  private _anchor: TimelineAnchor = "start";
  private _now = 0;
  private _byUser = false;
  private _timeline: Timeline | null = null;
  private _scroll: GanttScroll | null = null;
  private _observer: ResizeObserver | null = null;
  private _frame = 0;
  /** While true, scrolling is <Gantt>'s or ours, not the user's. */
  private _settling = false;
  /** Where we last saw the bar, to notice scrolling whose event is still due. */
  private _seen = { left: 0, viewportPx: 0 };

  public goTo(anchor: "today" | "start"): void {
    this._anchor = anchor;
    this._now = Date.now();
    this._byUser = false;
    this.settle();
  }

  /** After every change of what <Gantt> shows. */
  public update(scroll: GanttScroll | null, timeline: Timeline | null): void {
    this.readPendingScroll();
    const before = this._timeline;
    const same = sameTimeline(before, timeline);
    if (before && timeline && this._byUser && this._anchor === "start") {
      this._anchor = anchorAfterStart(before, timeline, this._seen.viewportPx);
    }
    this._timeline = timeline;
    if (scroll?.bar !== this._scroll?.bar) {
      this.detach();
      this.attach(scroll);
      this.settle();
    } else if (!same) {
      this.settle();
    }
    // Otherwise nothing moved: settling would only get in the user's way.
  }

  public detach(): void {
    cancelAnimationFrame(this._frame);
    this._observer?.disconnect();
    this._scroll?.bar.removeEventListener("scroll", this.handleScroll);
    this._scroll = null;
  }

  private attach(scroll: GanttScroll | null): void {
    this._scroll = scroll;
    if (!scroll) {
      return;
    }
    scroll.bar.addEventListener("scroll", this.handleScroll);
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    // The bar: the control or the list got another width, or was hidden until
    // now. Its content: <Gantt> has drawn the new timeline.
    this._observer = new ResizeObserver(() => this.settle());
    this._observer.observe(scroll.bar);
    if (scroll.bar.firstElementChild) {
      this._observer.observe(scroll.bar.firstElementChild);
    }
  }

  private readonly handleScroll = (): void => {
    const bar = this._scroll?.bar;
    // Without a width the chart is hidden or gone, and always reads 0.
    if (this._timeline && bar && bar.clientWidth > 0 && !this._settling) {
      this._anchor = anchorAt(this._timeline, bar.scrollLeft, bar.clientWidth);
      this._byUser = true;
      this.look(bar);
    }
  };

  /** The browser reports scrolling a frame late; a change may come first. */
  private readPendingScroll(): void {
    const bar = this._scroll?.bar;
    // Another width of the bar or its content moves it too: not the user.
    if (
      bar &&
      this.isDrawn(bar) &&
      bar.clientWidth === this._seen.viewportPx &&
      Math.abs(bar.scrollLeft - this._seen.left) > 1
    ) {
      this.handleScroll();
    }
  }

  private look(bar: HTMLElement): void {
    this._seen = { left: bar.scrollLeft, viewportPx: bar.clientWidth };
  }

  /** Whether <Gantt> shows the timeline we know, and not one before or after it. */
  private isDrawn(bar: HTMLElement): boolean {
    const drawnPx = bar.firstElementChild?.clientWidth ?? 0;
    return bar.clientWidth > 0 && this._timeline !== null && Math.abs(drawnPx - this._timeline.widthPx) <= 1;
  }

  /** Puts the anchor in place and watches it until <Gantt> has come to rest. */
  private settle(): void {
    cancelAnimationFrame(this._frame);
    this._settling = true;
    let stable = this.place() ? 1 : 0;
    let frames = 0;
    const next = () => {
      const bar = this._scroll?.bar;
      if (!bar || bar.clientWidth === 0) {
        // Nothing to scroll, or hidden: the observer calls again.
        return;
      }
      // <Gantt> ignores one scroll event after the mouse wheel; by now it listens.
      bar.dispatchEvent(new Event("scroll"));
      stable = this.place() ? stable + 1 : 0;
      frames += 1;
      if (stable >= STABLE_FRAMES || frames >= MAX_FRAMES) {
        this._settling = false;
      } else {
        this._frame = requestAnimationFrame(next);
      }
    };
    this._frame = requestAnimationFrame(next);
  }

  /** Whether the anchor already was in place; if not, and possible, puts it there. */
  private place(): boolean {
    if (!this._scroll || !this._timeline || !this.isDrawn(this._scroll.bar)) {
      return false;
    }
    const { bar, chart } = this._scroll;
    const target = scrollLeftFor(this._timeline, this._anchor, bar.clientWidth, this._now);
    const inPlace = Math.abs(bar.scrollLeft - target) <= ROUNDING_PX;
    if (!inPlace) {
      bar.scrollLeft = target;
      // <Gantt> would follow a frame later; moving both avoids a flash.
      chart.scrollLeft = target;
    }
    this.look(bar);
    return inPlace;
  }
}

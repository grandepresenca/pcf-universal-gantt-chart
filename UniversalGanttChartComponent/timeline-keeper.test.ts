// timeline-keeper.test.ts — the keeper against a fake scrollbar, frame by frame.

import { ViewMode } from "gantt-task-react";
import { TimelineKeeper } from "./timeline-keeper";
import { Timeline, buildTimeline } from "./timeline-position";

const DAY = 60;
const VIEWPORT = 800;
const NOW = new Date(2026, 5, 1);
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d);

function timelineOf(from: Date, to: Date, mode = ViewMode.Day, columnWidth = DAY): Timeline {
  const timeline = buildTimeline([{ start: from, end: to }], mode, columnWidth, false);
  if (!timeline) {
    throw new Error("no timeline");
  }
  return timeline;
}
const YEAR = timelineOf(at(2026, 1, 10), at(2026, 12, 10));
const MONTHS = timelineOf(at(2026, 1, 10), at(2026, 12, 10), ViewMode.Month, 300);
const LONGER = timelineOf(at(2025, 1, 10), at(2026, 12, 10));
/** 2026-06-01 a quarter into the view: day 143 from January 9. */
const TODAY = 143 * DAY - VIEWPORT / 4;

let frames: (() => void)[] = [];
let observers: { fire: () => void; live: boolean }[] = [];
/** Runs frames until none is asked for; returns how many. */
const rest = (): number => {
  let count = 0;
  for (; frames.length > 0 && count < 1000; count++) {
    frames.splice(0).forEach((f) => f());
  }
  return count;
};

/** A scrollbar like the browser's: it clamps, and reports scrolling a frame late. */
function fakeGantt(contentPx: number, viewportPx = VIEWPORT) {
  const listeners = new Set<() => void>();
  let left = 0;
  const content = { clientWidth: contentPx };
  const bar = {
    clientWidth: viewportPx,
    firstElementChild: content as { clientWidth: number } | null,
    get scrollLeft() {
      return Math.max(0, Math.min(left, content.clientWidth - bar.clientWidth));
    },
    set scrollLeft(value: number) {
      left = value;
    },
    addEventListener: (_type: string, f: () => void) => listeners.add(f),
    removeEventListener: (_type: string, f: () => void) => listeners.delete(f),
    dispatchEvent: () => listeners.forEach((f) => f()),
  };
  const chart = { scrollLeft: 0 };
  return {
    bar,
    chart,
    content,
    listeners,
    scroll: { bar, chart } as unknown as Parameters<TimelineKeeper["update"]>[0],
    /** The user scrolls, and the event arrives. */
    scrollTo: (px: number) => {
      bar.scrollLeft = px;
      bar.dispatchEvent();
    },
  };
}

/** A chart that opened at today, at rest. */
function opened(timeline = YEAR, anchor: "today" | "start" = "today") {
  const gantt = fakeGantt(timeline.widthPx);
  const keeper = new TimelineKeeper();
  keeper.goTo(anchor);
  keeper.update(gantt.scroll, timeline);
  rest();
  /** <Gantt> draws the new dates only after the keeper has heard of them. */
  const change = (next: Timeline) => {
    keeper.update(gantt.scroll, next);
    gantt.content.clientWidth = next.widthPx;
    rest();
  };
  return { gantt, keeper, change };
}

const originals = { raf: global.requestAnimationFrame, caf: global.cancelAnimationFrame, ro: global.ResizeObserver };
beforeEach(() => {
  jest.spyOn(Date, "now").mockReturnValue(NOW.getTime());
  frames = [];
  observers = [];
  let id = 0;
  const pending = new Map<number, () => void>();
  global.requestAnimationFrame = (f) => {
    id += 1;
    const run = () => f(0);
    pending.set(id, run);
    frames.push(run);
    return id;
  };
  global.cancelAnimationFrame = (n) => {
    frames = frames.filter((f) => f !== pending.get(n));
  };
  global.ResizeObserver = class {
    private readonly _entry: { fire: () => void; live: boolean };
    public constructor(callback: ResizeObserverCallback) {
      this._entry = { fire: () => callback([], this as unknown as ResizeObserver), live: true };
      observers.push(this._entry);
    }
    public observe(): void { /* fired by the tests */ }
    public unobserve(): void { /* unused */ }
    public disconnect(): void { this._entry.live = false; }
  };
});
afterEach(() => {
  jest.restoreAllMocks();
  global.requestAnimationFrame = originals.raf;
  global.cancelAnimationFrame = originals.caf;
  global.ResizeObserver = originals.ro;
});

test("opens at today, or at the start, and then stops", () => {
  const { gantt } = opened();
  expect(gantt.bar.scrollLeft).toBe(TODAY);
  expect(gantt.chart.scrollLeft).toBe(TODAY);
  expect(frames).toHaveLength(0);
  expect(opened(YEAR, "start").gantt.bar.scrollLeft).toBe(0);
});

test("puts today back when <Gantt> resets the scroll after mounting", () => {
  const gantt = fakeGantt(YEAR.widthPx);
  const keeper = new TimelineKeeper();
  keeper.goTo("today");
  keeper.update(gantt.scroll, YEAR);
  gantt.bar.scrollLeft = 0;
  rest();
  expect(gantt.bar.scrollLeft).toBe(TODAY);
});

test("another scale keeps the date, and going back restores the position", () => {
  const { gantt, change } = opened();
  gantt.scrollTo(12000);
  change(MONTHS);
  expect(gantt.bar.scrollLeft).toBeGreaterThan(0);
  change(YEAR);
  expect(Math.abs(gantt.bar.scrollLeft - 12000)).toBeLessThanOrEqual(1);
});

test("earlier tasks that arrive keep the dates, also for a user back at the beginning", () => {
  const year = 365 * DAY;
  const { gantt, change } = opened();
  gantt.scrollTo(5000);
  change(LONGER);
  expect(Math.abs(gantt.bar.scrollLeft - 5000 - year)).toBeLessThanOrEqual(1);

  const back = opened();
  back.gantt.scrollTo(500);
  back.gantt.scrollTo(0);
  back.change(LONGER);
  expect(Math.abs(back.gantt.bar.scrollLeft - year)).toBeLessThanOrEqual(1);

  const start = opened(YEAR, "start");
  start.change(LONGER);
  expect(start.gantt.bar.scrollLeft).toBe(0);
});

test("a finished project keeps its last task in sight on every scale", () => {
  const start = at(2026, 1, 5);
  const end = at(2026, 2, 7);
  const { gantt, change } = opened(timelineOf(start, end));
  change(timelineOf(start, end, ViewMode.Month, 300));
  // February starts 600px in; today (June) is drawn at 1800px, in the empty margin.
  expect(gantt.bar.scrollLeft).toBeGreaterThan(400);
  expect(gantt.bar.scrollLeft).toBeLessThan(500);
});

test("an update that moves nothing leaves the user's scrolling alone", () => {
  const { gantt, keeper } = opened();
  gantt.bar.scrollLeft = 9000; // its event is still due
  keeper.update(gantt.scroll, { ...YEAR });
  expect(rest()).toBe(0);
  expect(gantt.bar.scrollLeft).toBe(9000);
});

test("scrolling whose event is still due counts when the timeline changes", () => {
  const { gantt, change } = opened();
  gantt.bar.scrollLeft = 9000;
  change(LONGER);
  expect(Math.abs(gantt.bar.scrollLeft - 9000 - 365 * DAY)).toBeLessThanOrEqual(1);
});

test("Today wins over where the user was", () => {
  const { gantt, keeper } = opened();
  gantt.scrollTo(3000);
  keeper.goTo("today");
  rest();
  expect(gantt.bar.scrollLeft).toBe(TODAY);
});

test("hidden at first: opens at today once shown, without asking for frames meanwhile", () => {
  const gantt = fakeGantt(YEAR.widthPx, 0);
  const keeper = new TimelineKeeper();
  keeper.goTo("today");
  keeper.update(gantt.scroll, YEAR);
  expect(rest()).toBe(1);
  gantt.bar.clientWidth = VIEWPORT;
  observers[0].fire();
  rest();
  expect(gantt.bar.scrollLeft).toBe(TODAY);
});

test("a scroll event that arrives once the chart is hidden does not count", () => {
  const { gantt } = opened();
  gantt.scrollTo(5000);
  gantt.bar.clientWidth = 0;
  gantt.scrollTo(0);
  gantt.bar.clientWidth = VIEWPORT;
  observers[0].fire();
  rest();
  expect(Math.abs(gantt.bar.scrollLeft - 5000)).toBeLessThanOrEqual(1);
});

test("a browser that rounds scroll positions still comes to rest", () => {
  const gantt = fakeGantt(YEAR.widthPx);
  const bar = Object.create(gantt.bar, {
    scrollLeft: {
      get: () => Math.floor(gantt.bar.scrollLeft / 3) * 3,
      set: (px: number) => { gantt.bar.scrollLeft = px; },
    },
  }) as HTMLElement;
  const keeper = new TimelineKeeper();
  keeper.goTo("today");
  keeper.update({ bar, chart: gantt.chart as unknown as HTMLElement }, YEAR);
  expect(TODAY % 3).toBe(1);
  keeper.goTo("today");
  expect(rest()).toBeLessThan(10);
  expect(TODAY - bar.scrollLeft).toBeLessThanOrEqual(2);
});

test("a narrower chart keeps the date at the same share of the view", () => {
  const { gantt } = opened();
  gantt.bar.clientWidth = 400;
  observers[0].fire();
  rest();
  expect(gantt.bar.scrollLeft).toBe(TODAY + 100);
});

test("gives up when <Gantt> never draws the expected timeline, and then follows the user", () => {
  const gantt = fakeGantt(1234);
  const keeper = new TimelineKeeper();
  keeper.goTo("today");
  keeper.update(gantt.scroll, YEAR);
  expect(rest()).toBe(120);
  gantt.scrollTo(300);
  gantt.content.clientWidth = YEAR.widthPx;
  observers[0].fire();
  rest();
  expect(gantt.bar.scrollLeft).toBe(300);
});

test("a remounted or removed chart is let go of, and the date survives", () => {
  const { gantt, keeper } = opened();
  gantt.scrollTo(7000);
  keeper.update(null, null);
  rest();
  expect(gantt.listeners.size).toBe(0);
  expect(observers[0].live).toBe(false);

  const next = fakeGantt(YEAR.widthPx);
  keeper.update(next.scroll, YEAR);
  rest();
  expect(Math.abs(next.bar.scrollLeft - 7000)).toBeLessThanOrEqual(1);

  keeper.goTo("today");
  keeper.detach();
  expect(frames).toHaveLength(0);
  expect(next.listeners.size).toBe(0);
  expect(observers[1].live).toBe(false);
});

test("a scrollbar without content is left alone", () => {
  const gantt = fakeGantt(YEAR.widthPx);
  gantt.bar.firstElementChild = null;
  const keeper = new TimelineKeeper();
  keeper.update(gantt.scroll, YEAR);
  rest();
  expect(gantt.bar.scrollLeft).toBe(0);
});

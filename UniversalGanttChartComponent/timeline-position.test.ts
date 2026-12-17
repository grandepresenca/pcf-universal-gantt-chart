import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Gantt, Task, ViewMode } from "gantt-task-react";
import {
  Timeline,
  TimelineAnchor,
  anchorAfterStart,
  anchorAt,
  buildTimeline,
  sameTimeline,
  scrollLeftFor as scrollLeftAt,
} from "./timeline-position";

const task = (start: Date, end: Date): Task => ({
  id: String(start.getTime()), name: "t", type: "task", progress: 0, start, end,
});
const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h);
const MODES = [ViewMode.QuarterDay, ViewMode.HalfDay, ViewMode.Day, ViewMode.Week, ViewMode.Month];
const VIEWPORT = 800;
const NOW = at(2026, 7, 1).getTime();
const scrollLeftFor = (timeline: Timeline, anchor: TimelineAnchor, viewportPx: number, now = NOW) =>
  scrollLeftAt(timeline, anchor, viewportPx, now);

function timelineOf(tasks: readonly Task[], mode = ViewMode.Day, rtl = false, columnWidth = 60): Timeline {
  const timeline = buildTimeline(tasks, mode, columnWidth, rtl);
  if (!timeline) {
    throw new Error("no timeline");
  }
  return timeline;
}

/** 2026, one year: longer than the viewport on every scale but Month. */
const YEAR = [task(at(2026, 3, 10, 8), at(2026, 6, 1)), task(at(2026, 1, 15, 8), at(2026, 12, 18, 17))];

describe("buildTimeline — the same columns as <Gantt>", () => {
  const widthInGantt = (tasks: Task[], viewMode: ViewMode) =>
    Number(/<svg[^>]* width="(\d+)"/.exec(
      renderToStaticMarkup(React.createElement(Gantt, { tasks, viewMode, columnWidth: 60 }))
    )?.[1]);
  const spans: readonly [string, Date, Date][] = [
    ["a year", at(2026, 1, 15, 8), at(2026, 12, 18, 17)],
    ["one moment", at(2026, 2, 2, 8), at(2026, 2, 2, 8)],
    ["a Sunday to the 31st", at(2026, 3, 1, 23), at(2026, 10, 31, 1)],
    ["a Monday, over a leap day", at(2024, 1, 1), at(2025, 3, 31)],
    ["from a December", at(2023, 12, 31, 12), at(2026, 1, 31, 12)],
    ["clock changes of most zones", at(2026, 3, 7, 5), at(2026, 11, 2, 5)],
  ];
  for (const mode of MODES) {
    test.each(spans)(`${mode}: %s`, (_name, start, end) => {
      const tasks = [task(start, end)];
      const svgWidth = widthInGantt(tasks, mode);
      const timeline = timelineOf(tasks, mode);
      expect(timeline.widthPx).toBe(svgWidth);
      expect(timeline.edges).toHaveLength(svgWidth / 60 + 1);
    });
  }

  const reversed = task(at(2027, 2, 8), at(2026, 12, 20));
  test.each([
    ["first", [reversed, ...YEAR]],
    ["last", [...YEAR, reversed]],
    ["alone", [reversed]],
  ])("a task that ends before it starts, %s", (_name, tasks) => {
    for (const mode of MODES) {
      expect(timelineOf(tasks, mode).widthPx).toBe(widthInGantt(tasks, mode));
    }
  });
});

describe("buildTimeline", () => {
  test("starts where the library does", () => {
    const first = (mode: ViewMode) => new Date(timelineOf(YEAR, mode).edges[0]);
    expect(first(ViewMode.Day)).toEqual(at(2026, 1, 14));
    expect(first(ViewMode.HalfDay)).toEqual(at(2026, 1, 14));
    expect(first(ViewMode.QuarterDay)).toEqual(at(2026, 1, 14));
    expect(first(ViewMode.Week)).toEqual(at(2026, 1, 5));
    expect(first(ViewMode.Month)).toEqual(at(2025, 12, 1));
    // 2026-03-01 is a Sunday: its week began on February 23.
    expect(new Date(timelineOf([task(at(2026, 3, 1), at(2026, 3, 2))], ViewMode.Week).edges[0])).toEqual(at(2026, 2, 16));
  });

  test("nothing to scroll without tasks, valid dates or a column width", () => {
    expect(buildTimeline([], ViewMode.Day, 60, false)).toBeNull();
    expect(buildTimeline([task(new Date(NaN), at(2026, 1, 1))], ViewMode.Day, 60, false)).toBeNull();
    expect(buildTimeline(YEAR, ViewMode.Day, 0, false)).toBeNull();
  });
});

describe("scrollLeftFor", () => {
  test("puts the date a quarter into the visible part", () => {
    // Day 100 of the timeline: 100 columns of 60px, minus 200px.
    const day100 = new Date(2026, 0, 14 + 100).getTime();
    expect(scrollLeftFor(timelineOf(YEAR), day100, VIEWPORT)).toBe(5800);
  });

  test("uses each month's own length", () => {
    const timeline = timelineOf(YEAR, ViewMode.Month, false, 300);
    // December and January before it, then half of February's 28 days.
    expect(scrollLeftFor(timeline, at(2026, 2, 15).getTime(), VIEWPORT)).toBe(2.5 * 300 - 200);
  });

  test("right to left is the mirror image", () => {
    const day100 = new Date(2026, 0, 14 + 100).getTime();
    const rtl = timelineOf(YEAR, ViewMode.Day, true);
    expect(scrollLeftFor(rtl, day100, VIEWPORT)).toBe(rtl.widthPx - VIEWPORT - 5800);
    expect(scrollLeftFor(rtl, "start", VIEWPORT)).toBe(rtl.widthPx - VIEWPORT);
  });

  test("never scrolls past either end", () => {
    const timeline = timelineOf(YEAR);
    expect(scrollLeftFor(timeline, timeline.edges[0], VIEWPORT)).toBe(0);
    expect(scrollLeftFor(timeline, timeline.edges[timeline.edges.length - 1] - 1, VIEWPORT)).toBe(timeline.widthPx - VIEWPORT);
    expect(scrollLeftFor(timeline, at(2026, 6, 1).getTime(), timeline.widthPx + 500)).toBe(0);
    expect(scrollLeftFor(timelineOf(YEAR, ViewMode.Day, true), "start", 1e6)).toBe(0);
  });

  test("today shows the nearest task when it lies in the empty margin after the last one", () => {
    const month = timelineOf([task(at(2026, 1, 5), at(2026, 2, 7))], ViewMode.Month, false, 300);
    const today = at(2026, 12, 17).getTime();
    expect(scrollLeftFor(month, "today", VIEWPORT, today)).toBe(scrollLeftFor(month, at(2026, 2, 7).getTime(), VIEWPORT));
    // A date the user scrolled to stays, or every refresh would move them.
    expect(scrollLeftFor(month, today, VIEWPORT)).toBe(month.widthPx - VIEWPORT);
    expect(scrollLeftFor(timelineOf(YEAR), "today", VIEWPORT, today)).toBe(scrollLeftFor(timelineOf(YEAR), today, VIEWPORT));
  });

  test("a date outside the timeline shows the nearest task, not the empty margin", () => {
    const timeline = timelineOf(YEAR);
    const lastEnd = scrollLeftFor(timeline, at(2026, 12, 18, 17).getTime(), VIEWPORT);
    expect(scrollLeftFor(timeline, at(2030, 1, 1).getTime(), VIEWPORT)).toBe(lastEnd);
    expect(lastEnd).toBeLessThan(timeline.widthPx - VIEWPORT);
    expect(scrollLeftFor(timeline, at(2020, 1, 1).getTime(), VIEWPORT)).toBe(0);
  });
});

describe("anchorAt", () => {
  test("is the inverse of scrollLeftFor on every scale and in both directions", () => {
    for (const rtl of [false, true]) {
      for (const mode of MODES) {
        const timeline = timelineOf(YEAR, mode, rtl, 250);
        const max = timeline.widthPx - VIEWPORT;
        for (const share of [0.1, 0.37, 0.5, 0.92]) {
          const left = Math.round(max * share);
          const anchor = anchorAt(timeline, left, VIEWPORT);
          expect(Math.abs(scrollLeftFor(timeline, anchor, VIEWPORT) - left)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test("keeps the date from one scale to another", () => {
    const date = at(2026, 8, 12).getTime();
    const day = timelineOf(YEAR, ViewMode.Day);
    const anchor = anchorAt(day, scrollLeftFor(day, date, VIEWPORT), VIEWPORT);
    const month = timelineOf(YEAR, ViewMode.Month, false, 300);
    expect(Math.abs(scrollLeftFor(month, anchor, VIEWPORT) - scrollLeftFor(month, date, VIEWPORT))).toBeLessThanOrEqual(1);
  });

  test("the very beginning stays the beginning, whatever the width", () => {
    expect(anchorAt(timelineOf(YEAR), 0, VIEWPORT)).toBe("start");
    const rtl = timelineOf(YEAR, ViewMode.Day, true);
    expect(anchorAt(rtl, rtl.widthPx - VIEWPORT, VIEWPORT)).toBe("start");
  });
});

describe("anchorAfterStart", () => {
  const early = timelineOf([task(at(2023, 5, 1), at(2023, 6, 1)), ...YEAR]);
  const late = timelineOf(YEAR);

  test("tasks that start earlier keep the dates in sight", () => {
    const left = scrollLeftFor(early, anchorAfterStart(late, early, VIEWPORT), VIEWPORT);
    // The same first column, now further on; a clock change may move it by a few px.
    expect(Math.abs(left - (early.edges.indexOf(late.edges[0]) * 60))).toBeLessThanOrEqual(1);
  });

  test("another scale, or fewer tasks, still shows the beginning", () => {
    expect(anchorAfterStart(late, timelineOf(YEAR, ViewMode.Month), VIEWPORT)).toBe("start");
    expect(anchorAfterStart(early, late, VIEWPORT)).toBe("start");
  });
});

test("sameTimeline notices every difference that moves a date", () => {
  const year = timelineOf(YEAR);
  expect(sameTimeline(year, timelineOf([...YEAR].reverse()))).toBe(true);
  expect(sameTimeline(null, null)).toBe(true);
  for (const other of [
    null,
    timelineOf(YEAR, ViewMode.HalfDay),
    timelineOf(YEAR, ViewMode.Day, true),
    timelineOf(YEAR, ViewMode.Day, false, 61),
    timelineOf([YEAR[1], task(at(2026, 1, 15, 8), at(2026, 12, 18, 18))]),
    timelineOf([...YEAR, task(at(2026, 1, 15, 7), at(2026, 3, 1))]),
    timelineOf([...YEAR, task(at(2025, 1, 15), at(2026, 3, 1))]),
  ]) {
    expect(sameTimeline(year, other)).toBe(false);
    expect(sameTimeline(other, year)).toBe(false);
  }
});

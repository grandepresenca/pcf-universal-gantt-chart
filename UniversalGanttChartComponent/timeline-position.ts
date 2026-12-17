// timeline-position.ts — where a date sits on the timeline, and which date sits
// at a scroll position. Pure. gantt-task-react can neither scroll to a date nor
// say which columns it drew, so the columns are worked out here the way the
// library does (its ganttDateRange and seedDates); the tests compare the two.

import { Task, ViewMode } from "gantt-task-react";

/** What the timeline shows: a point in time, today, or its very beginning. */
export type TimelineAnchor = number | "today" | "start";

/** The columns drawn for a set of tasks. */
export interface Timeline {
  /** Column edges in time: column i runs from edges[i] to edges[i + 1]. */
  readonly edges: readonly number[];
  readonly columnWidth: number;
  /** The whole timeline's width in px. */
  readonly widthPx: number;
  /** The earliest start and the latest end among the tasks; empty margin lies beyond. */
  readonly firstTask: number;
  readonly lastTask: number;
  /** Time runs from right to left. */
  readonly rtl: boolean;
}

/**
 * The anchored date sits this far into the visible part, from the side where
 * time starts: some of the recent past stays in sight.
 */
const ANCHOR_SHARE = 0.25;

interface DateParts {
  readonly months?: number;
  readonly days?: number;
  readonly hours?: number;
}

/**
 * Calendar arithmetic in local time, so a day with a clock change is one day.
 * As in the library, a month before March 31 is "February 31", in March.
 */
function add(date: Date, { months = 0, days = 0, hours = 0 }: DateParts): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth() + months,
    date.getDate() + days,
    date.getHours() + hours,
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds()
  );
}

const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const startOfMonth = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), 1);

/** The Monday of the date's week, where Sunday ends the week. */
const monday = (d: Date): Date => add(d, { days: -((d.getDay() + 6) % 7) });

interface Scale {
  readonly step: DateParts;
  /** The first column, from the earliest start. */
  readonly from: (first: Date) => Date;
  /** Columns are added until this is reached, from the latest end. */
  readonly until: (last: Date) => Date;
}

const dayBefore = (first: Date): Date => add(startOfDay(first), { days: -1 });

const SCALES: Readonly<Record<ViewMode, Scale>> = {
  [ViewMode.QuarterDay]: {
    step: { hours: 6 },
    from: dayBefore,
    until: (last) => add(startOfDay(last), { hours: 66 }),
  },
  [ViewMode.HalfDay]: {
    step: { hours: 12 },
    from: dayBefore,
    until: (last) => add(startOfDay(last), { hours: 108 }),
  },
  [ViewMode.Day]: {
    step: { days: 1 },
    from: dayBefore,
    until: (last) => add(startOfDay(last), { days: 19 }),
  },
  [ViewMode.Week]: {
    step: { days: 7 },
    from: (first) => add(monday(startOfDay(first)), { days: -7 }),
    until: (last) => add(startOfDay(last), { months: 1 }),
  },
  [ViewMode.Month]: {
    step: { months: 1 },
    from: (first) => startOfMonth(add(first, { months: -1 })),
    until: (last) => new Date(last.getFullYear() + 1, 0, 1),
  },
};

/** The timeline <Gantt> draws, or null when there is none to scroll. */
export function buildTimeline(
  tasks: readonly Pick<Task, "start" | "end">[],
  viewMode: ViewMode,
  columnWidth: number,
  rtl: boolean
): Timeline | null {
  // As in the library: a start after every end counts for the first task only.
  let first = tasks.length > 0 ? tasks[0].start.getTime() : NaN;
  let last = first;
  for (const { start, end } of tasks) {
    first = start.getTime() < first ? start.getTime() : first;
    last = end.getTime() > last ? end.getTime() : last;
  }
  if (Number.isNaN(first) || !(columnWidth > 0)) {
    return null;
  }
  const { step, from, until } = SCALES[viewMode];
  const end = until(new Date(last)).getTime();
  let edge = from(new Date(first));
  const edges = [edge.getTime()];
  while (edge.getTime() < end) {
    edge = add(edge, step);
    edges.push(edge.getTime());
  }
  // The library draws a column for the last date too; this is its far edge.
  edges.push(add(edge, step).getTime());
  return {
    edges,
    columnWidth,
    widthPx: (edges.length - 1) * columnWidth,
    firstTask: first,
    lastTask: last,
    rtl,
  };
}

/** The column that holds `time`, which lies within the timeline. */
function columnAt(edges: readonly number[], time: number): number {
  let low = 0;
  let high = edges.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (edges[middle] <= time) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** Px from the timeline's beginning to `time`, which lies within it. */
function offsetOf({ edges, columnWidth }: Timeline, time: number): number {
  const i = columnAt(edges, time);
  return (i + (time - edges[i]) / (edges[i + 1] - edges[i])) * columnWidth;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

/** A scrollLeft as px from the side where time starts, and back. */
const mirrored = (timeline: Timeline, px: number, viewportPx: number): number =>
  timeline.rtl ? Math.max(0, timeline.widthPx - viewportPx) - px : px;

/**
 * The scrollLeft that shows the anchor. Today, when no task is around it, and a
 * date that is not drawn give way to the nearest task: what lies beyond the
 * tasks is empty. A date the user scrolled to is kept, margin or not.
 */
export function scrollLeftFor(
  timeline: Timeline,
  anchor: TimelineAnchor,
  viewportPx: number,
  now: number
): number {
  if (anchor === "start") {
    return mirrored(timeline, 0, viewportPx);
  }
  const { edges, firstTask, lastTask } = timeline;
  const date = anchor === "today" ? now : anchor;
  const keep = anchor !== "today" && date >= edges[0] && date < edges[edges.length - 1];
  const time = keep ? date : clamp(date, firstTask, lastTask);
  const px = Math.round(offsetOf(timeline, time) - viewportPx * ANCHOR_SHARE);
  return mirrored(timeline, clamp(px, 0, Math.max(0, timeline.widthPx - viewportPx)), viewportPx);
}

/** The date at the anchor's place when scrolled `px` from the beginning. */
function dateAt({ edges, columnWidth }: Timeline, px: number, viewportPx: number): number {
  const columns = (px + viewportPx * ANCHOR_SHARE) / columnWidth;
  const i = clamp(Math.floor(columns), 0, edges.length - 2);
  return edges[i] + (columns - i) * (edges[i + 1] - edges[i]);
}

/** The anchor that a scroll position stands for; scrollLeftFor's inverse. */
export function anchorAt(timeline: Timeline, scrollLeft: number, viewportPx: number): TimelineAnchor {
  const px = mirrored(timeline, scrollLeft, viewportPx);
  return px < 1 ? "start" : dateAt(timeline, px, viewportPx);
}

/**
 * The anchor of a user who scrolled to the beginning, when the timeline
 * changes: another scale or fewer tasks still show the beginning, but tasks
 * that start earlier (more records loaded) must not take the dates away.
 */
export function anchorAfterStart(before: Timeline, after: Timeline, viewportPx: number): TimelineAnchor {
  return after.firstTask < before.firstTask ? dateAt(before, 0, viewportPx) : "start";
}

/** Whether every date is drawn at the same place. */
export function sameTimeline(a: Timeline | null, b: Timeline | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.edges[0] === b.edges[0] &&
      a.edges[1] === b.edges[1] &&
      a.edges.length === b.edges.length &&
      a.columnWidth === b.columnWidth &&
      a.rtl === b.rtl &&
      a.firstTask === b.firstTask &&
      a.lastTask === b.lastTask)
  );
}

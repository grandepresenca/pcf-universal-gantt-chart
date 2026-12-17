// task-mapping.ts — pure pieces of turning a dataset record into a Gantt Task.
//
// Separate from hierarchy.ts on purpose: hierarchy.ts is framework-free tree
// logic, while these helpers speak gantt-task-react's types.

import { Task } from "gantt-task-react";
import type { PrintRow } from "./print-report";
import type { RowStyle } from "./row-styles";
import {
  HierNode,
  HierarchyRow,
  buildRows,
  findCycleIds,
  orderByHierarchy,
  sortByStart,
  visibleRows,
} from "./hierarchy";

/** A built task plus its parent's record id (null if none in the view). */
export interface TaskNode extends HierNode {
  readonly task: Task;
}

/** A task whose recorded end is before its start, with an end <Gantt> can draw. */
interface TaskWithRecordedEnd extends Task {
  readonly recordedEnd?: Date;
}

/**
 * <Gantt> works out its columns from the end dates, so a task that ends before
 * it starts may lie outside them, and then the whole chart fails. Its bar is
 * drawn at the start instead, and cannot be dragged: that would save the end
 * that was made up here.
 */
export function withDrawableEnd(task: Task): Task {
  if (task.end.getTime() >= task.start.getTime()) {
    return task;
  }
  const drawable: TaskWithRecordedEnd = { ...task, end: task.start, isDisabled: true, recordedEnd: task.end };
  return drawable;
}

/** The end to show in texts: the record's, whatever the bar does. */
export function recordedEnd(task: Task): Date {
  return (task as TaskWithRecordedEnd).recordedEnd ?? task.end;
}

/** The tasks that end before they start. */
export function tasksWithBadDates(rows: readonly HierarchyRow<TaskNode>[]): Task[] {
  return rows.map((row) => row.node.task).filter((task) => recordedEnd(task) !== task.end);
}

/** The ordered rows for the list and bars, plus the ids on parent cycles. */
export interface Hierarchy {
  readonly rows: readonly HierarchyRow<TaskNode>[];
  readonly cycleIds: readonly string[];
}

/**
 * The display pipeline: siblings sorted by start (view order breaks ties),
 * then parent-before-children depth-first order with depths, then
 * hasChildren for the expander. cycleIds lists the tasks on a parent cycle
 * (they are still each shown once) for the one-time warning.
 */
export function buildHierarchy(nodes: readonly TaskNode[]): Hierarchy {
  const sorted = sortByStart(nodes, (node) => node.task.start);
  return {
    rows: buildRows(orderByHierarchy(sorted)),
    cycleIds: findCycleIds(nodes),
  };
}

/**
 * The tasks <Gantt> draws: the rows still visible once every collapsed
 * task's whole subtree is hidden (the collapsed task itself stays), in tree
 * order.
 */
export function visibleTasks(
  rows: readonly HierarchyRow<TaskNode>[],
  collapsed: ReadonlySet<string>
): Task[] {
  return visibleRows(rows, collapsed).map((row) => row.node.task);
}

/**
 * The print report's rows: EVERY row of the tree, in tree order, expanded —
 * deliberately not filtered by the on-screen collapse state, so the report is
 * complete. Dates are formatted by the caller (same format as the list).
 * Highlighted rows keep their highlight on paper.
 */
export function toPrintRows(
  rows: readonly HierarchyRow<TaskNode>[],
  formatDate: (value: Date) => string,
  rowStyles: ReadonlyMap<string, RowStyle>
): PrintRow[] {
  return rows.map(({ node, depth, hasChildren }) => {
    const t = node.task;
    return {
      id: t.id,
      name: t.name,
      depth,
      hasChildren,
      start: t.start,
      end: t.end,
      kind: t.type === "milestone" || t.type === "project" ? t.type : "task",
      color: t.styles?.backgroundColor ?? null,
      startText: formatDate(t.start),
      endText: formatDate(recordedEnd(t)),
      highlight: rowStyles.get(t.id),
    };
  });
}

/** How many cycle ids the warning lists before summarizing the rest. */
const MAX_LISTED_CYCLE_IDS = 10;

/**
 * The console warning for tasks on a parent cycle, or undefined when there
 * are none. Maker-facing data error, English only (like the extra-columns
 * notice). Emitting it once per control is the caller's job.
 */
export function cycleWarning(cycleIds: readonly string[]): string | undefined {
  if (cycleIds.length === 0) {
    return undefined;
  }
  const listed = cycleIds.slice(0, MAX_LISTED_CYCLE_IDS).join(", ");
  const more =
    cycleIds.length > MAX_LISTED_CYCLE_IDS
      ? ` and ${cycleIds.length - MAX_LISTED_CYCLE_IDS} more`
      : "";
  return (
    `Hierarchy: ${cycleIds.length} task(s) have parent links that form a cycle ` +
    `(${listed}${more}). Each is still shown once; check their Parent Task values.`
  );
}

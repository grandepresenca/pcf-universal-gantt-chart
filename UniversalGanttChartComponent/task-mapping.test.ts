// task-mapping.test.ts — the display pipeline and the cycle warning.

import { Task } from "gantt-task-react";
import {
  TaskNode,
  buildHierarchy,
  cycleWarning,
  recordedEnd,
  tasksWithBadDates,
  toPrintRows,
  visibleTasks,
  withDrawableEnd,
} from "./task-mapping";

const node = (id: string, parentId: string | null, iso: string, endIso: string = iso): TaskNode => {
  const task: Task = { id, name: id, start: new Date(iso), end: new Date(endIso), progress: 0, type: "task" };
  return { id, parentId, task };
};
const shape = (nodes: TaskNode[]): [string, number, boolean][] =>
  buildHierarchy(nodes).rows.map((r) => [r.node.id, r.depth, r.hasChildren]);

describe("buildHierarchy — display order", () => {
  test("siblings at every level by start; parents before children; depth and hasChildren", () => {
    const nodes = [
      node("p2", null, "2026-05-01"),
      node("p1", null, "2026-01-01"),
      node("p1-late", "p1", "2026-03-01"),
      node("p1-early", "p1", "2026-02-01"),
      node("p1-early-b", "p1-early", "2026-02-20"),
      node("p1-early-a", "p1-early", "2026-02-10"),
    ];
    expect(shape(nodes)).toEqual([
      ["p1", 0, true],
      ["p1-early", 1, true],
      ["p1-early-a", 2, false],
      ["p1-early-b", 2, false],
      ["p1-late", 1, false],
      ["p2", 0, false],
    ]);
  });

  test("a child that starts before its parent still comes after it", () => {
    expect(shape([node("p", null, "2026-02-01"), node("c", "p", "2026-01-01")])).toEqual([
      ["p", 0, true],
      ["c", 1, false],
    ]);
  });

  test("sorted by START, not end", () => {
    const nodes = [node("long", null, "2026-01-01", "2026-12-31"), node("short", null, "2026-02-01", "2026-02-02")];
    expect(shape([...nodes].reverse()).map((r) => r[0])).toEqual(["long", "short"]);
  });

  test("equal starts keep view (input) order", () => {
    const same = "2026-01-01";
    expect(shape([node("z", null, same), node("a", null, same), node("m", null, same)]).map((r) => r[0])).toEqual([
      "z",
      "a",
      "m",
    ]);
  });

});

describe("buildHierarchy — orphans, identity, cycles", () => {
  test("an orphan is a root, placed among the roots by start", () => {
    expect(shape([node("r", null, "2026-03-01"), node("o", "not-loaded", "2026-01-01")])).toEqual([
      ["o", 0, false],
      ["r", 0, false],
    ]);
  });

  test("rows carry the same TaskNode objects (tasks pass through untouched)", () => {
    const nodes = [node("a", null, "2026-01-01")];
    expect(buildHierarchy(nodes).rows[0].node).toBe(nodes[0]);
  });

  test("does not mutate the input; empty input gives no rows and no cycles", () => {
    const nodes = [node("b", null, "2026-02-01"), node("a", null, "2026-01-01")];
    buildHierarchy(nodes);
    expect(nodes.map((n) => n.id)).toEqual(["b", "a"]);
    expect(buildHierarchy([])).toEqual({ rows: [], cycleIds: [] });
  });

  test("a cycle: every task still shown once; cycleIds in view (input) order, not start order", () => {
    // Input order b, a; start order a, b.
    const nodes = [node("b", "a", "2026-02-01"), node("a", "b", "2026-01-01"), node("ok", null, "2026-03-01")];
    const { rows, cycleIds } = buildHierarchy(nodes);
    expect(rows.map((r) => r.node.id).sort()).toEqual(["a", "b", "ok"]);
    expect(cycleIds).toEqual(["b", "a"]);
  });

  test("no cycles in a normal tree", () => {
    expect(buildHierarchy([node("p", null, "2026-01-01"), node("c", "p", "2026-01-02")]).cycleIds).toEqual([]);
  });
});

describe("cycleWarning", () => {
  test("no cycle ids, no warning", () => {
    expect(cycleWarning([])).toBeUndefined();
  });

  test("names the count and the ids", () => {
    expect(cycleWarning(["a", "b"])).toBe(
      "Hierarchy: 2 task(s) have parent links that form a cycle (a, b). Each is still shown once; check their Parent Task values."
    );
  });

  test("lists at most 10 ids and summarizes the rest", () => {
    const ten = Array.from({ length: 10 }, (_v, i) => `t${i}`);
    expect(cycleWarning(ten)).toContain("(t0, t1, t2, t3, t4, t5, t6, t7, t8, t9)");
    expect(cycleWarning(ten)).not.toContain("more");
    const message = cycleWarning([...ten, "t10", "t11"]);
    expect(message).toContain("12 task(s)");
    expect(message).toContain("(t0, t1, t2, t3, t4, t5, t6, t7, t8, t9 and 2 more)");
    expect(message).not.toContain("t10");
  });
});

describe("visibleTasks", () => {
  const tree = buildHierarchy([
    node("p", null, "2026-01-01"),
    node("c", "p", "2026-01-02"),
    node("g", "c", "2026-01-03"),
    node("q", null, "2026-02-01"),
  ]).rows;
  const ids = (collapsed: string[]): string[] => visibleTasks(tree, new Set(collapsed)).map((t) => t.id);

  test("nothing collapsed: every task, in tree order", () => {
    expect(ids([])).toEqual(["p", "c", "g", "q"]);
  });

  test("a collapsed task stays; its whole subtree is hidden", () => {
    expect(ids(["p"])).toEqual(["p", "q"]);
    expect(ids(["c"])).toEqual(["p", "c", "q"]);
  });

  test("returns the tasks themselves (same objects the rows carry)", () => {
    expect(visibleTasks(tree, new Set())[0]).toBe(tree[0].node.task);
  });
});

describe("toPrintRows", () => {
  const tree = buildHierarchy([
    node("p", null, "2026-01-01"),
    node("c", "p", "2026-01-02"),
    node("g", "c", "2026-01-03"),
  ]).rows;

  test("EVERY row, in tree order, with depth and hasChildren (expanded, whatever is collapsed on screen)", () => {
    const rows = toPrintRows(tree, () => "", new Map());
    expect(rows.map((r) => [r.id, r.depth, r.hasChildren])).toEqual([["p", 0, true], ["c", 1, true], ["g", 2, false]]);
  });

  test("names, dates (formatted by the caller), kind and colour come from the task", () => {
    const task = { ...tree[0].node.task, end: new Date("2026-01-20"), type: "milestone" as const, styles: { backgroundColor: "#abcdef" } };
    const styled: TaskNode = { ...tree[0].node, task };
    const [r] = toPrintRows([{ node: styled, depth: 0, hasChildren: false }], (d) => `D${d.getUTCDate()}`, new Map());
    expect(r).toMatchObject({ name: "p", kind: "milestone", color: "#abcdef", startText: "D1", endText: "D20" });
    expect(r.start).toBe(styled.task.start);
  });

  test("project stays project; any other type prints as a task; no styles -> no colour", () => {
    const as = (type: TaskNode["task"]["type"]) => toPrintRows([{ node: { ...tree[0].node, task: { ...tree[0].node.task, type } }, depth: 0, hasChildren: false }], () => "", new Map())[0];
    expect(as("project").kind).toBe("project");
    expect(as("task").kind).toBe("task");
    expect(as("task").color).toBeNull();
  });

  test("a highlighted row carries its style; the others carry none", () => {
    const style = { bold: true, background: "#FFF4CE" };
    const rows = toPrintRows(tree, () => "", new Map([["c", style]]));
    expect(rows.map((r) => r.highlight)).toEqual([undefined, style, undefined]);
  });
});

describe("a task that ends before it starts", () => {
  const { task: fine } = node("fine", null, "2026-02-01", "2026-02-01");
  const { task: bad } = node("bad", null, "2026-02-01", "2025-12-31");
  const drawn = withDrawableEnd(bad);

  test("is drawn at its start and cannot be dragged, so the made-up end is never saved", () => {
    expect(drawn).toMatchObject({ id: "bad", start: bad.start, end: bad.start, isDisabled: true });
    expect(withDrawableEnd(fine)).toBe(fine);
  });

  test("still shows its recorded end, on paper too", () => {
    expect(recordedEnd(drawn)).toEqual(bad.end);
    expect(recordedEnd(fine)).toBe(fine.end);
    const { rows } = buildHierarchy([{ id: "bad", parentId: null, task: drawn }]);
    expect(toPrintRows(rows, (d) => d.toISOString().slice(0, 10), new Map())[0]).toMatchObject({
      startText: "2026-02-01", endText: "2025-12-31", end: bad.start,
    });
  });

  test("is found for the notice", () => {
    const { rows } = buildHierarchy([fine, drawn].map((task) => ({ id: task.id, parentId: null, task })));
    expect(tasksWithBadDates(rows).map((t) => t.id)).toEqual(["bad"]);
  });
});

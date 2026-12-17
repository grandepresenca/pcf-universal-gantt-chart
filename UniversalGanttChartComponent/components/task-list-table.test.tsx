// task-list-table.test.tsx — the list table's hierarchy markup (indentation
// spacer, expander toggle) next to the extra-columns cells, rendered to static
// markup in node, and the toggle's handlers called directly. No DOM, no new
// test dependency. The full collapse interaction is verified on deploy.

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Task } from "gantt-task-react";
import { ExpanderToggle, TaskListTable, TaskListTableProps, sameList } from "./task-list-table";
import { GanttDisplayContext, GanttDisplayContextValue } from "./gantt-display-context";
import { ExtraColumnsContext, ExtraColumnsContextValue } from "./extra-columns-context";
import { HierarchyContext, HierarchyRowInfo } from "./hierarchy-context";
import { RowStylesContext } from "./row-styles-context";
import { TaskListHeader } from "./task-list-header";
import { ExtraColumnDef, layoutColumns } from "../columns";
import { sizeColumns } from "../column-widths";
import { ColumnResizeContext } from "./column-resize";
import { RowStyle } from "../row-styles";

const task = (id: string): Task => ({
  id,
  name: `Name ${id}`,
  start: new Date("2026-01-01T00:00:00Z"),
  end: new Date("2026-01-02T00:00:00Z"),
  progress: 0,
  type: "task",
});

/** The list's columns, 155px wide unless configured or resized. */
const sized = (extras: ExtraColumnDef[], widths: [string, number][] = []) =>
  sizeColumns(layoutColumns(extras), 155, new Map(widths), 0);

function renderHeader(extra: ExtraColumnsContextValue): string {
  return renderToStaticMarkup(
    <GanttDisplayContext.Provider value={DISPLAY}>
      <ExtraColumnsContext.Provider value={extra}>
        <ColumnResizeContext.Provider value={{ resize: () => undefined, showGuide: () => undefined, hint: "Drag" }}>
          <TaskListHeader headerHeight={50} rowWidth="465px" fontFamily="Segoe UI" fontSize="14px" />
        </ColumnResizeContext.Provider>
      </ExtraColumnsContext.Provider>
    </GanttDisplayContext.Provider>
  );
}

const DISPLAY: GanttDisplayContextValue = {
  recordDisplayName: "Title",
  startDisplayName: "Start",
  endDisplayName: "End",
  progressDisplayName: "",
  durationDisplayName: "Duration",
  metricDisplayName: "days",
  includeTime: false,
  formatDateShort: (value: Date) => value.toISOString().slice(0, 10),
  onOpenRecord: () => undefined,
};

function render(
  rows: [string, HierarchyRowInfo][],
  options: { collapsed?: string[]; extra?: ExtraColumnsContextValue; tasks?: string[]; styles?: [string, RowStyle][] } = {}
): string {
  const extra = options.extra ?? { columns: sized([]), cellTexts: new Map() };
  return renderToStaticMarkup(
    <GanttDisplayContext.Provider value={DISPLAY}>
      <ExtraColumnsContext.Provider value={extra}>
        <HierarchyContext.Provider
          value={{ rows: new Map(rows), collapsed: new Set(options.collapsed ?? []), toggle: () => undefined }}
        >
          <RowStylesContext.Provider value={new Map(options.styles ?? [])}>
          <TaskListTable
            rowHeight={40}
            rowWidth="465px"
            fontFamily="Segoe UI"
            fontSize="14px"
            locale="en"
            tasks={(options.tasks ?? rows.map(([id]) => id)).map(task)}
            selectedTaskId=""
            setSelectedTask={() => undefined}
            onExpanderClick={() => undefined}
          />
          </RowStylesContext.Provider>
        </HierarchyContext.Provider>
      </ExtraColumnsContext.Provider>
    </GanttDisplayContext.Provider>
  );
}

/** The markup of one row, found by its name text. */
function rowOf(html: string, id: string): string {
  const rows = html.split('<div class="Gantt-Task-List_Row"').slice(1);
  const row = rows.find((r) => r.includes(`>Name ${id}<`));
  if (row === undefined) {
    throw new Error(`row ${id} not rendered`);
  }
  return row;
}

describe("TaskListTable — indentation", () => {
  test("a root has no spacer; deeper rows get 16px per level", () => {
    const html = render([
      ["root", { depth: 0, hasChildren: true }],
      ["child", { depth: 1, hasChildren: true }],
      ["grandchild", { depth: 2, hasChildren: false }],
    ]);
    expect(rowOf(html, "root")).not.toContain("Gantt-Task-List_Indent");
    expect(rowOf(html, "child")).toContain('style="width:16px;min-width:16px;flex-shrink:0"');
    expect(rowOf(html, "grandchild")).toContain('style="width:32px;min-width:32px;flex-shrink:0"');
  });

  test("capped at half the name cell, as wide as it is now", () => {
    const deep: [string, HierarchyRowInfo][] = [["deep", { depth: 20, hasChildren: false }]];
    expect(rowOf(render(deep), "deep")).toContain("width:77px");
    const extra = { columns: sized([], [["#title", 300]]), cellTexts: new Map() };
    expect(rowOf(render(deep, { extra }), "deep")).toContain("width:150px");
  });

  test("the spacer comes before the expander, inside the name container", () => {
    const row = rowOf(render([["c", { depth: 1, hasChildren: true }]]), "c");
    expect(row.indexOf("Gantt-Task-List_Indent")).toBeLessThan(row.indexOf("Gantt-Task-List_Cell__Expander"));
    expect(row.indexOf("Gantt-Task-List_Name-Container")).toBeLessThan(row.indexOf("Gantt-Task-List_Indent"));
  });

  test("a task missing from the tree renders as a childless root (no crash)", () => {
    const row = rowOf(render([], { tasks: ["ghost"] }), "ghost");
    expect(row).not.toContain("Gantt-Task-List_Indent");
    expect(row).toContain('class="Gantt-Task-List_Cell__Empty-Expander"></div>');
  });
});

describe("TaskListTable — expander and extra columns", () => {
  test("▼ (expanded) / ▶ (collapsed) buttons on parents; a plain empty spacer without children", () => {
    const html = render(
      [
        ["open", { depth: 0, hasChildren: true }],
        ["shut", { depth: 0, hasChildren: true }],
        ["leaf", { depth: 1, hasChildren: false }],
      ],
      { collapsed: ["shut"] }
    );
    expect(rowOf(html, "open")).toContain(
      'class="Gantt-Task-List_Cell__Expander" role="button" tabindex="0" aria-expanded="true">▼<'
    );
    expect(rowOf(html, "shut")).toContain(
      'class="Gantt-Task-List_Cell__Expander" role="button" tabindex="0" aria-expanded="false">▶<'
    );
    expect(rowOf(html, "leaf")).toContain('<div class="Gantt-Task-List_Cell__Empty-Expander"></div>');
    expect(rowOf(html, "leaf")).not.toContain('role="button"');
  });

  test("no loaded children, no expander glyph (whatever the task type)", () => {
    const html = render([["p", { depth: 0, hasChildren: false }]]);
    expect(rowOf(html, "p")).not.toContain("▼");
  });

  test("extra-column cells still follow End on an indented row", () => {
    const extra: ExtraColumnsContextValue = {
      columns: sized([{ name: "klein_wbs", label: "WBS", widthPx: 80, kind: "text" }]),
      cellTexts: new Map([["c", ["5.15.4"]]]),
    };
    const row = rowOf(render([["c", { depth: 2, hasChildren: false }]], { extra }), "c");
    expect(row).toContain("width:32px");
    expect(row.indexOf("2026-01-02")).toBeLessThan(row.indexOf("5.15.4"));
  });
});

describe("column order and row highlights", () => {
  const pct: ExtraColumnDef = { name: "percentcomplete", label: "% Complete", widthPx: 90, kind: "number", slot: 2 };
  const extra: ExtraColumnsContextValue = { columns: sized([pct]), cellTexts: new Map([["c", ["42"]]]) };

  test("an indexed column is in the same place in the header and in the rows", () => {
    const row = rowOf(render([["c", { depth: 0, hasChildren: false }]], { extra }), "c");
    expect(row.indexOf(">Name c<")).toBeLessThan(row.indexOf('title="42"'));
    expect(row.indexOf('title="42"')).toBeLessThan(row.indexOf("2026-01-01"));
    const header = renderHeader(extra);
    const at = ["Title<", "% Complete<", "Start<", "End<"].map((label) => header.indexOf(label));
    expect(at.every((x) => x >= 0)).toBe(true);
    expect(at.slice().sort((a, b) => a - b)).toEqual(at);
  });

  test("only the highlighted row gets bold and a background", () => {
    const html = render(
      [["a", { depth: 0, hasChildren: false }], ["b", { depth: 0, hasChildren: false }]],
      { styles: [["a", { bold: true, background: "#FFF4CE" }]] }
    );
    expect(rowOf(html, "a")).toContain('style="height:40px;font-weight:bold;background-color:#FFF4CE"');
    expect(rowOf(html, "b")).toContain('style="height:40px"');
  });
});

/** Calls ExpanderToggle as a plain function and returns its element's props. */
function toggleProps(hasChildren: boolean, collapsed: boolean, onToggle: () => void) {
  const element = ExpanderToggle({ hasChildren, collapsed, onToggle });
  return element.props as {
    onClick?: (e: { stopPropagation(): void }) => void;
    onKeyDown?: (e: { key: string; preventDefault(): void; stopPropagation(): void }) => void;
  };
}

const fakeEvent = (key = "") => ({ key, preventDefault: jest.fn(), stopPropagation: jest.fn() });

describe("ExpanderToggle — interaction", () => {
  test("a click toggles and does NOT bubble to the row (which would select it)", () => {
    const onToggle = jest.fn();
    const event = fakeEvent();
    toggleProps(true, false, onToggle).onClick?.(event);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  test.each(["Enter", " "])("the %p key toggles, without scrolling or bubbling", (key) => {
    const onToggle = jest.fn();
    const event = fakeEvent(key);
    toggleProps(true, true, onToggle).onKeyDown?.(event);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  test("other keys do nothing (Tab keeps moving focus)", () => {
    const onToggle = jest.fn();
    const event = fakeEvent("Tab");
    toggleProps(true, false, onToggle).onKeyDown?.(event);
    expect(onToggle).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  test("a row without children has no handlers at all", () => {
    const props = toggleProps(false, false, jest.fn());
    expect(props.onClick).toBeUndefined();
    expect(props.onKeyDown).toBeUndefined();
  });
});

describe("sameList — when the list may skip a re-render", () => {
  const props: TaskListTableProps = {
    rowHeight: 50, rowWidth: "155px", fontFamily: "f", fontSize: "14px", locale: "en",
    tasks: [task("a")], selectedTaskId: "", setSelectedTask: () => undefined, onExpanderClick: () => undefined,
  };

  test("a wheel step only brings new callbacks: skip", () => {
    expect(sameList(props, { ...props, setSelectedTask: () => undefined, onExpanderClick: () => undefined })).toBe(true);
  });

  test.each<Partial<TaskListTableProps>>([
    { tasks: [task("a")] }, { selectedTaskId: "a" }, { rowHeight: 40 }, { rowWidth: "1px" }, { fontFamily: "g" }, { fontSize: "1px" },
  ])("%j changes what is shown: render", (change) => {
    expect(sameList(props, { ...props, ...change })).toBe(false);
  });
});

test("a numeric column is centred, in its cells and its header; a text column stays left", () => {
  const column = (name: string, kind: ExtraColumnDef["kind"]): ExtraColumnDef => ({ name, label: name.toUpperCase(), widthPx: 90, kind });
  const extra: ExtraColumnsContextValue = {
    columns: sized([column("pct", "number"), column("wbs", "text")]),
    cellTexts: new Map([["c", ["42", "1.2"]]]),
  };
  const row = rowOf(render([["c", { depth: 0, hasChildren: false }]], { extra }), "c");
  expect(row).toContain('style="min-width:90px;max-width:90px;text-align:center" title="42">42</div>');
  expect(row).toContain('style="min-width:90px;max-width:90px" title="1.2">\u00a01.2</div>');
  const header = renderHeader(extra);
  expect(header).toContain('text-align:center" title="PCT">PCT<div');
  expect(header).toContain('max-width:90px" title="WBS">\u00a0WBS<div');
});

test("header and rows give a resized column the same width, and every column has a handle", () => {
  const pct: ExtraColumnDef = { name: "pct", label: "% Complete", widthPx: 90, kind: "number", slot: 1 };
  const extra: ExtraColumnsContextValue = {
    columns: sized([pct], [["#start", 60], ["pct", 200]]),
    cellTexts: new Map([["c", ["42"]]]),
  };
  const widths = (html: string) => Array.from(html.matchAll(/min-width:(\d+px);max-width:(\d+px)/g), (m) => [m[1], m[2]]);
  const expected = ["200px", "155px", "60px", "155px"].map((w) => [w, w]);
  const header = renderHeader(extra);
  expect(widths(header)).toEqual(expected);
  expect(widths(rowOf(render([["c", { depth: 0, hasChildren: false }]], { extra }), "c"))).toEqual(expected);
  expect(header.match(/role="separator"/g)).toHaveLength(4);
  expect(header).toContain('aria-label="% Complete: Drag" aria-valuenow="200" aria-valuemin="40" aria-valuemax="600" tabindex="0" title="Drag"');
});

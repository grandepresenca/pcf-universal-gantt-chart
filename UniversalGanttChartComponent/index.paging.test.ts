// index.paging.test.ts — the control's wiring for loading every page (ADR-011):
// what it asks the host for and what it draws. The decisions themselves are
// tested in paging.test.ts; here ReactDOM.render is replaced to see the props.

import { readFileSync } from "fs";
import { join } from "path";
import * as ReactDOM from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { IInputs } from "./generated/ManifestTypes";
import { UniversalGanttChartComponent } from "./index";
import { UniversalGanttProps } from "./components/universal-gantt";

jest.mock("react-dom", () => ({ render: jest.fn(), unmountComponentAtNode: jest.fn() }));

const render = ReactDOM.render as unknown as jest.Mock;
/** [rows, loadStatus, maxVisibleRows] of every draw, in order. */
const draws = () =>
  render.mock.calls.map(([element]) => {
    const props = (element as { props: UniversalGanttProps }).props;
    return [props.rows.length, props.loadStatus, props.maxVisibleRows];
  });
const settle = async () => {
  for (let i = 0; i < 1000; i++) await Promise.resolve();
};

function setUp(total: number, firstPage: number, options: { undatedFirst?: boolean; isSubgrid?: string; initialPosition?: string | null; offsetHeight?: number; absent?: readonly string[] | "all"; missingRecord?: boolean; startTime?: string; columns?: readonly string[] } = {}) {
  const ids = Array.from({ length: total }, (_, i) => `t${i}`);
  const records = Object.fromEntries(
    ids.map((id, i) => {
      const values: Record<string, unknown> = { title: id, startTime: options.undatedFirst && i === 0 ? null : options.startTime ?? "2026-01-05T08:00:00Z", endTime: "2026-01-06T08:00:00Z" };
      return [id, { getRecordId: () => id, getValue: (a: string) => values[a] ?? null, getNamedReference: () => ({ etn: "task" }) }];
    })
  );
  if (options.missingRecord) {
    delete records.t0;
  }
  const calls: string[] = [];
  const host = { start: 0, count: firstPage, loading: false, metadata: () => Promise.resolve({ EntityColor: "#2975B2" }) };
  const entityDataSet = {
    columns: (options.columns ?? ["title", "startTime", "endTime"]).map((alias) => ({ alias, name: alias, displayName: alias })),
    records,
    get loading() { return host.loading; },
    get sortedRecordIds() { return ids.slice(host.start, host.start + host.count); },
    refresh: () => calls.push("refresh"),
    paging: {
      pageSize: firstPage,
      totalResultCount: total,
      get hasPreviousPage() { return host.start > 0; },
      get hasNextPage() { return host.start + host.count < total; },
      setPageSize: (size: number) => calls.push(`size ${size}`),
      loadNextPage: () => calls.push("next"),
      loadExactPage: (page: number) => calls.push(`page ${page}`),
    },
  };
  const raw: Record<string, unknown> = { viewMode: "Day", isSubgrid: options.isSubgrid ?? "yes", initialPosition: options.initialPosition ?? null, timeStep: 1, taskTypeMapping: "{}" };
  const context = {
    parameters: new Proxy({ entityDataSet } as Record<string, unknown>, {
      get: (target, key: string) =>
        target[key] ?? (options.absent === "all" || options.absent?.includes(key) ? undefined : { raw: raw[key] ?? null }),
    }),
    resources: { getString: (key: string) => `[${key}]` },
    formatting: { formatDateShort: (date: Date) => date.toISOString() },
    mode: { allocatedHeight: -1, trackContainerResize: () => undefined },
    userSettings: { getTimeZoneOffsetMinutes: () => 0, isRTL: false, languageId: 1033 },
    utils: { getEntityMetadata: () => host.metadata() },
  } as unknown as ComponentFramework.Context<IInputs>;
  const control = new UniversalGanttChartComponent();
  control.init(context, () => undefined, {}, { offsetHeight: options.offsetHeight ?? 0 } as unknown as HTMLDivElement);
  calls.length = 0; // init's own setPageSize
  const update = async () => {
    control.updateView(context);
    await settle();
  };
  /** The host's answer: a loading updateView, then one with `count` records. */
  const answer = async (count: number) => {
    host.loading = true;
    await update();
    host.loading = false;
    host.count = count;
    await update();
  };
  return { control, host, records, calls, update, answer };
}

const original = global.window;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["nextTick"] });
  render.mockClear();
  // The test environment is node: give the control the two window functions it uses.
  global.window = { setTimeout: setTimeout, clearTimeout: clearTimeout } as unknown as typeof global.window;
});
afterEach(() => {
  jest.useRealTimers();
  global.window = original;
});

test("first page at once, then one refresh, then everything in the subgrid's own height", async () => {
  const { calls, update, answer } = setUp(50, 20);
  await update();
  expect(draws()).toEqual([[20, "loading", 20]]);
  expect(calls).toEqual(["size 5000", "refresh"]);
  await answer(50);
  expect(calls).toHaveLength(2);
  expect(draws()).toEqual([[20, "loading", 20], [20, "loading", 20], [50, "complete", 20]]);
});

test("a complete first page asks for nothing and draws once", async () => {
  const { calls, update } = setUp(15, 15);
  await update();
  expect(calls).toEqual([]);
  expect(draws()).toEqual([[15, "complete", 15]]);
});

test("a host that ignores the size is paged, keeping the first page on screen meanwhile", async () => {
  const { calls, update, answer } = setUp(60, 20);
  await update();
  for (const count of [20, 40, 60]) {
    await answer(count);
  }
  expect(calls).toEqual(["size 5000", "refresh", "next", "next"]);
  expect(new Set(draws().slice(0, -1).map((d) => d[0]))).toEqual(new Set([20]));
  expect(draws().pop()).toEqual([60, "complete", 20]);
});

test("no answer: waits while the host loads, then moves on, then says the list is partial", async () => {
  const { host, calls, update } = setUp(60, 20);
  await update();
  host.loading = true;
  jest.advanceTimersByTime(15000);
  await settle();
  expect(calls).toEqual(["size 5000", "refresh"]);
  host.loading = false;
  jest.advanceTimersByTime(15000);
  await settle();
  expect(calls).toEqual(["size 5000", "refresh", "next"]);
  jest.advanceTimersByTime(15000);
  await settle();
  expect(draws().pop()).toEqual([20, "partial", 20]);
  jest.advanceTimersByTime(60000);
  await settle();
  expect(calls).toHaveLength(3);
});

test("rows replaced instead of added -> back to page 1", async () => {
  const { host, calls, update, answer } = setUp(60, 20);
  await update();
  await answer(20);
  host.start = 20;
  await answer(20);
  expect(calls).toEqual(["size 5000", "refresh", "next", "page 1"]);
});

test("of two updateViews waiting at once, only the newer draws", async () => {
  const { host, update } = setUp(20, 20);
  let release: (value: { EntityColor: string }) => void = () => undefined;
  host.metadata = () => new Promise((resolve) => (release = resolve));
  await update();
  await update(); // both now wait for the same metadata
  expect(draws()).toHaveLength(0);
  release({ EntityColor: "#ff0000" });
  await settle();
  expect(draws()).toHaveLength(1);
});

test("destroyed while loading: draws and asks for nothing more", async () => {
  const { control, calls, update } = setUp(60, 20);
  await update();
  control.destroy();
  jest.advanceTimersByTime(60000);
  await settle();
  expect(calls).toEqual(["size 5000", "refresh"]);
  expect(draws()).toHaveLength(1);
});

test("the final draw fails -> the first page stays, marked partial; the next updateView recovers", async () => {
  const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const { update, answer } = setUp(50, 20);
  await update();
  render.mockImplementationOnce(() => undefined); // the "loading" updateView redraws the first page
  render.mockImplementationOnce(() => { throw new Error("boom"); });
  await answer(50);
  expect(draws().pop()).toEqual([20, "partial", 20]);
  await update();
  expect(draws().pop()).toEqual([50, "complete", 20]);
  error.mockRestore();
});

test("a failed colour lookup costs the colour, not the chart, and is asked again next time", async () => {
  const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const { host, update } = setUp(20, 20);
  const metadata = jest.fn(() => Promise.reject(new Error("offline")));
  host.metadata = metadata;
  await update();
  expect(draws()).toEqual([[20, "complete", 20]]);
  expect(error).toHaveBeenCalledTimes(1);
  await update();
  expect(metadata).toHaveBeenCalledTimes(2);
  error.mockRestore();
});

test("entity metadata is asked once, not per record or per updateView", async () => {
  const { host, update } = setUp(20, 20);
  const metadata = jest.fn(host.metadata);
  host.metadata = metadata;
  await update();
  await update();
  expect(metadata).toHaveBeenCalledTimes(1);
});

test("a search without results, cleared: the first page is drawn and loading goes on", async () => {
  const { calls, update, answer } = setUp(50, 20);
  await answer(0);
  calls.length = 0;
  render.mockClear();
  await answer(20);
  expect(draws().some((d) => d[0] === 20)).toBe(true);
  await answer(50);
  expect(draws().pop()).toEqual([50, "complete", expect.any(Number)]);
  await update();
  expect(calls).not.toContain("page 1");
});

test("updateViews while the first page is still being drawn never cause parallel requests", async () => {
  const { host, calls, update } = setUp(60, 20);
  let release: (value: { EntityColor: string }) => void = () => undefined;
  host.metadata = () => new Promise((resolve) => (release = resolve));
  await update();
  host.loading = true;
  await update();
  host.loading = false;
  await update();
  expect(calls).toEqual([]);
  release({ EntityColor: "#2975B2" });
  await settle();
  expect(calls).toEqual(["size 5000", "refresh"]);
  expect(draws().pop()).toEqual([20, "loading", 20]);
});

test("another view's rows replace the old ones at once, not only when it has loaded", async () => {
  const { host, update } = setUp(200, 20);
  await update();
  host.start = 100;
  await update();
  const element = render.mock.calls[render.mock.calls.length - 1][0] as { props: UniversalGanttProps };
  expect(element.props.rows[0].node.id).toBe("t100");
  expect(element.props.loadStatus).toBe("loading");
});

test("month names are in English for a user of any language, without asking the server", async () => {
  const { update } = setUp(1, 1); // the fake context has no webAPI
  await update();
  const element = render.mock.calls[0][0] as { props: UniversalGanttProps };
  expect(element.props.locale).toBe("en");
});

test("a first record without dates (it has no row) does not make every page redraw", async () => {
  const { update, answer } = setUp(60, 20, { undatedFirst: true });
  await update();
  await answer(20);
  await answer(40);
  expect(new Set(draws().map((d) => d[0]))).toEqual(new Set([19]));
  await answer(60);
  expect(draws().pop()).toEqual([59, "complete", 20]);
});

test("a colour lookup that never answers delays the chart, it does not block it", async () => {
  const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const { host, update } = setUp(5, 5);
  host.metadata = () => new Promise(() => undefined);
  await update();
  expect(draws()).toEqual([]);
  jest.advanceTimersByTime(10000);
  await settle();
  expect(draws()).toEqual([[5, "complete", 5]]);
  error.mockRestore();
});

test.each([[0, undefined], [123, undefined], [200, 100], [800, 700]])(
  "a container measuring %s px (no subgrid) gives a chart height of %s",
  async (offsetHeight, expected) => {
    const { update } = setUp(5, 5, { isSubgrid: "no", offsetHeight });
    await update();
    expect((render.mock.calls[0][0] as { props: UniversalGanttProps }).props.ganttHeight).toBe(expected);
  }
);

test.each([[null, "today"], ["today", "today"], ["start", "start"]])(
  "Initial Position %s opens the timeline at %s",
  async (initialPosition, expected) => {
    const { update } = setUp(5, 5, { initialPosition });
    await update();
    expect((render.mock.calls[0][0] as { props: UniversalGanttProps }).props.initialPosition).toBe(expected);
  }
);

// Dynamics does not send a property that the form was saved without, such as
// one that a newer version of the control added (broke build 0.1.12).
const PROPERTIES = Array.from(
  readFileSync(join(__dirname, "ControlManifest.Input.xml"), "utf8").matchAll(/<property name="(\w+)"/g),
  (match) => match[1]
);
test.each([...PROPERTIES.map((name) => [name, [name]] as const), ["every property", "all"] as const])(
  "the chart is drawn when the host does not send %s",
  async (_name, absent) => {
    const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { update } = setUp(5, 5, { absent });
      await update();
      expect(error.mock.calls).toEqual([]);
      expect(draws().map((draw) => draw.slice(0, 2))).toEqual([[5, "complete"]]);
      // The real components too, not only what they are given.
      const html = renderToStaticMarkup(render.mock.calls[0][0] as React.ReactElement);
      expect(error.mock.calls).toEqual([]);
      expect(html).toContain("[Today]");
      expect(html).toContain("Gantt-Table_Header");
    } finally {
      error.mockRestore();
    }
  }
);

test("a record that has not arrived, or a date that is not one, costs its row and not the chart", async () => {
  const missing = setUp(5, 5, { missingRecord: true });
  await missing.update();
  expect(draws().pop()).toEqual([4, "complete", 5]);
  const undated = setUp(5, 5, { startTime: "not a date" });
  await undated.update();
  expect(draws().pop()).toEqual([0, "complete", 5]);
});

/** The text shown instead of the chart, or null when the chart was drawn. */
const messageShown = () => {
  const calls = render.mock.calls;
  const { props } = calls[calls.length - 1][0] as { props: { text?: string } };
  return props.text ?? null;
};

test("a required column that is not chosen is named, instead of an empty control", async () => {
  const { host, update } = setUp(5, 5, { columns: ["title", "progress"] });
  host.loading = true;
  await update();
  expect(render).not.toHaveBeenCalled();
  host.loading = false;
  await update();
  expect(messageShown()).toContain("choose a column for Start, End");
});

test("columns that have not arrived are no mistake of the maker", async () => {
  const { update } = setUp(5, 5, { columns: [] });
  await update();
  expect(render).not.toHaveBeenCalled();
});

describe("failures that nobody foresaw", () => {
  let error: jest.SpyInstance;
  beforeEach(() => {
    error = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => error.mockRestore());
  const boom = () => {
    throw new Error("boom");
  };

  test("a record that cannot be read costs its row only", async () => {
    const { records, update } = setUp(5, 5);
    records.t1.getValue = boom;
    await update();
    expect(draws()).toEqual([[4, "complete", 5]]);
    expect(error).toHaveBeenCalledTimes(1);
  });

  test("when nothing can be read the user is told, and the next good data is drawn", async () => {
    const { records, update } = setUp(1, 1);
    const { getValue } = records.t0;
    records.t0.getValue = boom;
    await update();
    expect(messageShown()).toBe("[Chart_Error]");
    records.t0.getValue = getValue;
    await update();
    expect(messageShown()).toBeNull();
  });

  test("a chart on screen stays there, marked as incomplete", async () => {
    const { records, update } = setUp(1, 1);
    await update();
    records.t0.getValue = boom;
    await update();
    expect(draws().pop()).toEqual([1, "partial", 1]);
  });

  test("an error before drawing starts is told too", async () => {
    const { host, update } = setUp(1, 1);
    Object.defineProperty(host, "loading", { get: boom });
    await update();
    expect(messageShown()).toBe("[Chart_Error]");
  });

  test("nothing is drawn after the control is gone", async () => {
    const { control, records, update } = setUp(1, 1);
    records.t0.getValue = boom;
    control.destroy();
    await update();
    expect(render).not.toHaveBeenCalled();
  });
});

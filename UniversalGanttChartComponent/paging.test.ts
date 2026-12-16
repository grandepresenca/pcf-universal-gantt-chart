// paging.test.ts — loading every page (ADR-011). Single decisions first, then
// whole loads against fake hosts that behave like the ones we may meet.

import {
  INITIAL_PAGING, LoadStatus, MAX_RECORDS, PageSnapshot, PagingAction, PagingMemory,
  chartHeight, hostRowCount, nextPagingStep,
} from "./paging";

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `r${from + i}`);

interface HostOptions {
  total: number;
  firstPage: number;
  /** Largest page after setPageSize; undefined = the page size is ignored. */
  resizeTo?: number;
  /** loadNextPage replaces the rows (canvas) instead of adding. */
  replaces?: boolean;
  /** dataset.loading is reported before each answer. */
  signalsLoading?: boolean;
  /** Requests from this number on are never answered. */
  deafFrom?: number;
  /** loadNextPage answers with the same rows. */
  stuck?: boolean;
}

/** Runs a load to the end: performs each action and feeds back the host's answer. */
function load(opts: HostOptions, start: PagingMemory = INITIAL_PAGING) {
  let size = opts.firstPage;
  let from = 0;
  let to = Math.min(size, opts.total);
  const snap = (loading = false): PageSnapshot => ({
    loading,
    ids: range(from, to),
    hasNextPage: to < opts.total,
    hasPreviousPage: from > 0,
    total: opts.total > 5000 ? -1 : opts.total,
  });
  const actions: PagingAction[] = [];
  const statuses: LoadStatus[] = [];
  let timeouts = 0;
  let step = nextPagingStep(start, snap());
  for (let guard = 0; guard < 1000; guard++) {
    statuses.push(step.status);
    if (step.action === "none") {
      if (step.memory.pending === null) {
        return { actions, statuses, status: step.status, count: to - from, timeouts, memory: step.memory };
      }
      timeouts++;
      step = nextPagingStep(step.memory, snap(), true);
      continue;
    }
    actions.push(step.action);
    const answered = opts.deafFrom === undefined || actions.length < opts.deafFrom;
    if (answered && step.action === "resize") {
      size = opts.resizeTo ?? size;
      to = Math.min(size, opts.total);
    } else if (answered && step.action === "next" && !opts.stuck) {
      from = opts.replaces ? to : 0;
      to = Math.min(to + size, opts.total);
    } else if (step.action === "first") {
      from = 0;
      to = Math.min(size, opts.total);
    }
    if (answered && opts.signalsLoading !== false) {
      step = nextPagingStep(step.memory, snap(true));
      expect(step).toMatchObject({ action: "none", status: "loading" });
    }
    step = nextPagingStep(step.memory, snap());
  }
  throw new Error("never finished");
}

describe("loading every record", () => {
  test("the reported case: a subgrid of 20 rows over 500 records -> one bigger page", () => {
    expect(load({ total: 500, firstPage: 20, resizeTo: 5000 })).toMatchObject({
      actions: ["resize"], status: "complete", count: 500, timeouts: 0,
    });
  });

  test("everything on the first page -> nothing is requested", () => {
    expect(load({ total: 20, firstPage: 20 })).toMatchObject({ actions: [], status: "complete", count: 20 });
  });

  test.each([true, false])("a host that ignores the page size is paged to the end (signals loading: %s)", (signalsLoading) => {
    const result = load({ total: 500, firstPage: 20, signalsLoading });
    expect(result.actions).toEqual(["resize", ...Array(24).fill("next")]);
    expect(result).toMatchObject({ status: "complete", count: 500, timeouts: signalsLoading ? 0 : 1 });
    expect(result.memory.resize).toBe("useless");
  });

  test("a useless page size is remembered; a useful one is asked for again after a refresh", () => {
    const useless = load({ total: 60, firstPage: 20 }).memory;
    expect(load({ total: 60, firstPage: 20 }, useless).actions).toEqual(["next", "next"]);
    const useful = load({ total: 60, firstPage: 20, resizeTo: 5000 }).memory;
    expect(load({ total: 60, firstPage: 20, resizeTo: 5000 }, useful).actions).toEqual(["resize"]);
  });

  test("a host that caps the page size: resize once, then next", () => {
    expect(load({ total: 600, firstPage: 20, resizeTo: 250 })).toMatchObject({
      actions: ["resize", "next", "next"], status: "complete", count: 600,
    });
  });

  test("more than the limit: stops there and says the list is partial", () => {
    expect(load({ total: 12000, firstPage: 20, resizeTo: 5000 })).toMatchObject({
      actions: ["resize"], status: "partial", count: MAX_RECORDS,
    });
  });
});

describe("hosts that misbehave never cause a loop", () => {
  test("loadNextPage brings nothing new -> partial after three tries", () => {
    const result = load({ total: 60, firstPage: 20, stuck: true });
    expect(result).toMatchObject({ actions: ["resize", "next", "next", "next"], status: "partial", count: 20 });
    // Other updateViews (a form resize) don't ask again; other rows do.
    expect(load({ total: 60, firstPage: 20 }, result.memory)).toMatchObject({ actions: [], status: "partial" });
    expect(load({ total: 90, firstPage: 30 }, result.memory)).toMatchObject({ status: "complete", count: 90 });
  });

  test("no answer at all -> the timeout moves on, then gives up", () => {
    expect(load({ total: 60, firstPage: 20, deafFrom: 1 })).toMatchObject({
      actions: ["resize", "next"], status: "partial", timeouts: 2,
    });
  });

  test("loadNextPage replaces the rows (canvas) -> back to page 1, partial, never paged again", () => {
    const result = load({ total: 60, firstPage: 20, replaces: true });
    expect(result.actions).toEqual(["resize", "next", "first"]);
    expect(result.status).toBe("partial");
    expect(load({ total: 90, firstPage: 30, replaces: true }, result.memory)).toMatchObject({ actions: [], status: "partial" });
  });
});

describe("the user refreshes, searches or switches view", () => {
  const HOST = { total: 200, firstPage: 20 }; // ignores the page size
  /** A load caught with a "next" pending at 60 rows. */
  const midLoad = (): PagingMemory => {
    const page = (n: number): PageSnapshot => ({ loading: false, hasNextPage: true, hasPreviousPage: false, ids: range(0, n), total: 200 });
    let step = nextPagingStep(INITIAL_PAGING, page(20));
    step = nextPagingStep(step.memory, page(20), true);
    step = nextPagingStep(step.memory, page(40));
    step = nextPagingStep(step.memory, page(60));
    expect(step.action).toBe("next");
    return step.memory;
  };

  test("a save's refresh mid-load starts over from page 1 and still loads everything", () => {
    expect(load(HOST, midLoad())).toMatchObject({ status: "complete", count: 200 });
  });

  test("a search mid-load is not mistaken for replaced rows", () => {
    const found = nextPagingStep(midLoad(), { loading: false, hasNextPage: false, hasPreviousPage: false, ids: range(300, 315), total: -1 });
    expect(found).toMatchObject({ status: "complete", action: "none", memory: { pending: null, replaces: false } });
    const more = nextPagingStep(midLoad(), { loading: false, hasNextPage: true, hasPreviousPage: false, ids: range(300, 320), total: -1 });
    expect(more).toMatchObject({ status: "loading", action: "next", memory: { replaces: false } });
  });

  test("several saves in one load don't make it give up; a host that shuffles rows for ever does end", () => {
    const at = (n: number, from = 0): PageSnapshot => ({ loading: false, hasNextPage: true, hasPreviousPage: false, ids: range(from, from + n), total: 400 });
    let memory = midLoad();
    for (let i = 0; i < 10; i++) {
      memory = nextPagingStep(memory, at(20)).memory; // a save: back to page 1
      memory = nextPagingStep(memory, at(40)).memory;
    }
    expect(memory.pending).not.toBeNull();
    let requests = 0;
    for (let i = 0; i < 200 && memory.pending !== null; i++, requests++) {
      memory = nextPagingStep(memory, at(20, i % 2 === 0 ? 500 : 0)).memory;
    }
    expect(requests).toBeLessThan(25);
  });

  test("a host that replaces rows and never returns to page 1 is not called complete", () => {
    const replaced = load({ total: 60, firstPage: 20, replaces: true }).memory;
    const last = { loading: false, hasNextPage: false, hasPreviousPage: true, ids: range(40, 60), total: -1 };
    expect(nextPagingStep(replaced, last).status).toBe("partial");
  });

  test("after giving up, a refresh tries again, but not without end", () => {
    let memory = load({ ...HOST, stuck: true }).memory;
    const same: PageSnapshot = { loading: false, hasNextPage: true, hasPreviousPage: false, ids: range(0, 20), total: 200 };
    const refreshed = nextPagingStep(memory, { ...same, loading: true }).memory;
    expect(load(HOST, refreshed)).toMatchObject({ status: "complete", count: 200 });
    let requests = 0;
    for (let i = 0; i < 100; i++) {
      memory = nextPagingStep(memory, { ...same, loading: true }).memory;
      const step = nextPagingStep(memory, same);
      memory = step.memory;
      requests += step.action === "none" ? 0 : 1;
    }
    expect(requests).toBeLessThanOrEqual(15);
    expect(nextPagingStep(memory, same).status).toBe("partial");
  });

  test("loading is reported only while the host loads or a request is pending", () => {
    [load(HOST), load({ ...HOST, stuck: true }), load({ ...HOST, replaces: true })].forEach(({ status, memory }) => {
      expect(memory.pending).toBeNull();
      expect(status).not.toBe("loading");
    });
  });
});

describe("nextPagingStep — single updateViews", () => {
  const page = (over: Partial<PageSnapshot> = {}): PageSnapshot => ({
    loading: false, hasNextPage: true, hasPreviousPage: false, ids: range(0, 20), total: 60, ...over,
  });
  const asked = nextPagingStep(INITIAL_PAGING, page());

  test("an updateView for a resize of the form, with a request pending, asks for nothing", () => {
    expect(nextPagingStep(asked.memory, page())).toEqual({ memory: asked.memory, action: "none", status: "loading" });
  });

  test("pending, same rows, but no next page any more -> complete", () => {
    expect(nextPagingStep(asked.memory, page({ hasNextPage: false, total: 20 }))).toMatchObject({ status: "complete", memory: { pending: null } });
  });

  test("same count, other rows (a search) counts as an answer", () => {
    expect(nextPagingStep(asked.memory, page({ ids: range(100, 120) })).action).toBe("next");
    expect(nextPagingStep(asked.memory, page({ ids: [...range(0, 19), "x"] })).action).toBe("next");
  });

  test("loading with nothing pending changes nothing", () => {
    expect(nextPagingStep(INITIAL_PAGING, page({ loading: true }))).toEqual({ memory: { ...INITIAL_PAGING, sawLoading: true }, action: "none", status: "loading" });
  });

  test("a finished load with fewer distinct records than the total is partial", () => {
    const done = (ids: string[], total?: number) => nextPagingStep(INITIAL_PAGING, page({ hasNextPage: false, ids, total })).status;
    expect(done(["a", "b", "b"], 3)).toBe("partial");
    expect(done(["a", "b"], 2)).toBe("complete");
    expect(done(["a", "b"], -1)).toBe("complete");
    expect(done(["a", "b"], undefined)).toBe("complete");
  });

  test("an empty first page that has a next one is paged like any other", () => {
    const empty = nextPagingStep(INITIAL_PAGING, page({ ids: [] }));
    const next = nextPagingStep(empty.memory, page({ ids: [] }), true);
    expect(next.action).toBe("next");
    expect(nextPagingStep(next.memory, page({ ids: range(0, 60), hasNextPage: false })).status).toBe("complete");
  });
});

describe("the chart's height", () => {
  test("hostRowCount: the first partial page, else the configured size", () => {
    expect(hostRowCount(20, 5000, 500)).toBe(20);
    expect(hostRowCount(undefined, 50, 500)).toBe(50);
  });

  test("hostRowCount: neither known -> a list a subgrid could show is shown whole, a longer one scrolls", () => {
    expect(hostRowCount(undefined, undefined, 45)).toBeGreaterThanOrEqual(45);
    expect(hostRowCount(undefined, 5000, 250)).toBe(250);
    expect(hostRowCount(500, 5000, 500)).toBe(20);
    expect(hostRowCount(0, undefined, 500)).toBe(20);
  });

  test("chartHeight: the host's height wins; else scroll only past maxRows", () => {
    expect(chartHeight(700, 20, 500, 50)).toBe(700);
    expect(chartHeight(undefined, 20, 500, 50)).toBe(1000);
    expect(chartHeight(undefined, 20, 20, 50)).toBeUndefined();
    expect(chartHeight(-100, 20, 500, 50)).toBe(1000);
  });
});

// paging.ts — decides how the control loads ALL the view's records (ADR-011).
//
// Pure: given what the dataset looks like now and what was asked before, it
// says what to ask next. index.ts performs the action and owns the timer.
//
// The host gives one page first (a subgrid: its configured row count).
// setPageSize only applies to the NEXT refresh, so the fast route is "resize"
// (bigger page + refresh). Whatever is still missing comes from "next"
// (loadNextPage), which in model-driven apps adds to the loaded records.

/** The page size asked for (Dataverse's maximum), and the most rows we load. */
export const MAX_RECORDS = 5000;
/** The most rows a subgrid can be configured to show. */
const MAX_SUBGRID_ROWS = 250;
/** Rows to show when the host's own row count can't be known. */
const FALLBACK_ROWS = 20;

/** What the dataset looks like right now. */
export interface PageSnapshot {
  readonly loading: boolean;
  readonly hasNextPage: boolean;
  /** Stays false while loadNextPage ADDS rows; true once it replaced them. */
  readonly hasPreviousPage: boolean;
  readonly ids: readonly string[];
  /** paging.totalResultCount; -1 or undefined when the host doesn't know. */
  readonly total: number | undefined;
}

/**
 * none: nothing to ask. resize: setPageSize(MAX_RECORDS) + refresh.
 * next: loadNextPage. first: back to page 1 (the host replaced the rows).
 */
export type PagingAction = "none" | "resize" | "next" | "first";

/** partial: some records could not be loaded, or there are more than MAX_RECORDS. */
export type LoadStatus = "loading" | "complete" | "partial";

/** Enough of the row list to tell whether it is still the same one. */
interface RowsMark {
  readonly count: number;
  readonly firstId: string | undefined;
  readonly lastId: string | undefined;
}

export interface PagingMemory {
  /** The request sent and not answered yet, with the rows it started from. */
  readonly pending: { readonly kind: "resize" | "next"; readonly rows: RowsMark } | null;
  /** dataset.loading was seen since the last idle updateView. */
  readonly sawLoading: boolean;
  /** useless: this host ignores the page size, so never refresh for it again. */
  readonly resize: "untried" | "tried" | "useless";
  /** Answers in a row that brought nothing. */
  readonly failures: number;
  /** Times the rows changed under this load (search, view switch, a save's refresh). */
  readonly restarts: number;
  /** The rows loading gave up on; a change or a new refresh tries again. */
  readonly stoppedAt: RowsMark | null;
  /** Refreshes after which the same rows were tried again. */
  readonly retries: number;
  /** loadNextPage replaces the rows here (canvas apps): never page. */
  readonly replaces: boolean;
}

export const INITIAL_PAGING: PagingMemory = Object.freeze({
  pending: null,
  sawLoading: false,
  resize: "untried",
  failures: 0,
  restarts: 0,
  stoppedAt: null,
  retries: 0,
  replaces: false,
});

export interface PagingStep {
  readonly memory: PagingMemory;
  readonly action: PagingAction;
  /** "loading" only while the host loads or a request is pending, so it always ends. */
  readonly status: LoadStatus;
}

/** Answers in a row that brought nothing before giving up on a load. */
const MAX_FAILURES = 3;
/** Far more than a user causes in one load; a host that shuffles rows by itself must end. */
const MAX_RESTARTS = 20;
/** Retries of the same rows, so a misbehaving host can't keep us asking for ever. */
const MAX_RETRIES = 5;

const mark = (ids: readonly string[]): RowsMark => ({
  count: ids.length,
  firstId: ids[0],
  lastId: ids[ids.length - 1],
});

const sameRows = (a: RowsMark, b: RowsMark): boolean =>
  a.count === b.count && a.firstId === b.firstId && a.lastId === b.lastId;

/** Every record is here: forget this load, keep what was learned about the host. */
function finish(memory: PagingMemory, page: PageSnapshot): PagingStep {
  const unique = new Set(page.ids).size;
  return {
    memory: { ...INITIAL_PAGING, replaces: memory.replaces, resize: memory.resize === "useless" ? "useless" : "untried" },
    action: "none",
    status:
      (page.total !== undefined && page.total > unique) || (memory.replaces && page.hasPreviousPage)
        ? "partial"
        : "complete",
  };
}

function stop(memory: PagingMemory, page: PageSnapshot, action: PagingAction = "none"): PagingStep {
  return {
    memory: { ...memory, pending: null, sawLoading: false, failures: 0, restarts: 0, stoppedAt: mark(page.ids) },
    action,
    status: "partial",
  };
}

/** Nothing pending: finished, given up, or ask for more. */
function advance(memory: PagingMemory, page: PageSnapshot): PagingStep {
  if (!page.hasNextPage) {
    return finish(memory, page);
  }
  const gaveUp = memory.failures >= MAX_FAILURES || memory.restarts >= MAX_RESTARTS;
  if (page.ids.length >= MAX_RECORDS || memory.replaces || gaveUp) {
    return stop(memory, page);
  }
  const kind = memory.resize === "untried" ? "resize" : "next";
  return {
    memory: { ...memory, pending: { kind, rows: mark(page.ids) }, sawLoading: false, stoppedAt: null },
    action: kind,
    status: "loading",
  };
}

/**
 * The pending request got its answer. More rows than before, starting with
 * the same one, is progress. The same rows: it brought nothing. Other rows:
 * the USER changed them meanwhile (search, sort, another view, a save's
 * refresh). In every case go on from the rows there are now, within limits.
 */
function afterAnswer(memory: PagingMemory, pending: { kind: string; rows: RowsMark }, page: PageSnapshot): PagingStep {
  const before = pending.rows;
  const sameStart = before.firstId === undefined || page.ids.includes(before.firstId);
  if (pending.kind === "next" && page.hasPreviousPage && !sameStart) {
    return stop({ ...memory, replaces: true }, page, "first");
  }
  if (pending.kind === "resize") {
    const resize = sameRows(before, mark(page.ids)) ? "useless" : "tried";
    return advance({ ...memory, pending: null, resize }, page);
  }
  const next = { ...memory, pending: null };
  if (sameRows(before, mark(page.ids))) {
    return advance({ ...next, failures: memory.failures + 1 }, page);
  }
  const progress = sameStart && page.ids.length > before.count;
  return advance({ ...next, failures: 0, restarts: memory.restarts + (progress ? 0 : 1) }, page);
}

/** Idle with nothing pending. Rows given up on are tried again only after a refresh. */
function whenIdle(memory: PagingMemory, page: PageSnapshot): PagingStep {
  const { stoppedAt, sawLoading, retries } = memory;
  if (stoppedAt === null || !page.hasNextPage || !sameRows(stoppedAt, mark(page.ids))) {
    return advance({ ...memory, retries: 0 }, page);
  }
  if (!sawLoading || retries >= MAX_RETRIES) {
    return { memory, action: "none", status: "partial" };
  }
  return advance({ ...memory, retries: retries + 1 }, page);
}

/**
 * The next step for the dataset as it is now. Safe to call on every
 * updateView: while a request is pending it only waits, because the host does
 * not support parallel paging calls. `timedOut`: the pending request was never
 * answered.
 */
export function nextPagingStep(memory: PagingMemory, page: PageSnapshot, timedOut = false): PagingStep {
  const { pending } = memory;
  if (page.loading) {
    return { memory: { ...memory, sawLoading: true }, action: "none", status: "loading" };
  }
  if (pending === null) {
    return whenIdle(memory, page);
  }
  if (timedOut && pending.kind === "next") {
    return stop(memory, page);
  }
  if (timedOut || memory.sawLoading || !page.hasNextPage || !sameRows(pending.rows, mark(page.ids))) {
    return afterAnswer(memory, pending, page);
  }
  return { memory, action: "none", status: "loading" };
}

const isSubgridRowCount = (rows: number | undefined): rows is number =>
  rows !== undefined && rows >= 1 && rows <= MAX_SUBGRID_ROWS;

/**
 * How many rows the chart shows before it scrolls inside itself, so that
 * loading more never stretches the form: the size of the host's first, partial
 * page, else its configured page size (read before we change it). When neither
 * is known, a list a subgrid could show by itself is shown whole, as before.
 */
export function hostRowCount(
  firstPartialPage: number | undefined,
  pageSize: number | undefined,
  rowCount: number
): number {
  if (isSubgridRowCount(firstPartialPage)) {
    return firstPartialPage;
  }
  if (isSubgridRowCount(pageSize)) {
    return pageSize;
  }
  return rowCount <= MAX_SUBGRID_ROWS ? MAX_SUBGRID_ROWS : FALLBACK_ROWS;
}

/**
 * The chart's inner height. A height from the host wins; otherwise up to
 * `maxRows` rows are shown and the rest scrolls. undefined: everything fits,
 * so the chart is as tall as its rows.
 */
export function chartHeight(
  hostHeight: number | undefined,
  maxRows: number,
  rowCount: number,
  rowHeight: number
): number | undefined {
  if (hostHeight !== undefined && hostHeight > 0) {
    return hostHeight;
  }
  return rowCount > maxRows ? maxRows * rowHeight : undefined;
}

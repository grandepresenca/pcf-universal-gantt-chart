// column-widths.ts — pure logic for the list columns the user resizes.
//
// Only the widths the user changed are kept, per table and view, in the
// browser's localStorage: column names and pixels, never record data. The
// configured width applies to every other column.

import { EXTRA_COLUMN_LIMITS, ListColumn } from "./columns";
import { normalizeId } from "./hierarchy";

/** Column key -> width in px, only for the columns the user resized. */
export type ColumnWidths = ReadonlyMap<string, number>;

export const NO_COLUMN_WIDTHS: ColumnWidths = new Map();

/** A list column with the width it has on screen. */
export interface SizedColumn {
  readonly key: string;
  readonly item: ListColumn;
  readonly widthPx: number;
}

export interface WidthLimits {
  readonly minPx: number;
  readonly maxPx: number;
}

/** What identifies a drag from its start to its end. */
export interface WidthDrag extends WidthLimits {
  readonly startPx: number;
  readonly startX: number;
  /** Right-to-left pages grow a column towards the left. */
  readonly rtl: boolean;
}

const { minWidthPx: MIN_PX, maxWidthPx: MAX_PX } = EXTRA_COLUMN_LIMITS;
/** The title also holds the indentation and the expander. */
const MIN_TITLE_PX = 80;
/** Growing a column always leaves this much of the timeline on screen. */
const MIN_TIMELINE_PX = 150;
/** The list's first column, which has no header text and is not resizable. */
const CHECKBOX_PX = 36;
const KEY_STEP_PX = 10;
/** A press that moves less is a click (it may start a double-click). */
const MIN_DRAG_PX = 3;
/** What we accept from storage; wider than the limits, for configured widths beyond them. */
const STORED_PX = { min: 20, max: 2000 };
const STORAGE_PREFIX = "UniversalGantt.columnWidths.v1";

const TITLE_KEY = "#title";

/** A column's identity; "#" keeps the built-in ones apart from logical names. */
export function columnKey(item: ListColumn): string {
  return item.type === "extra" ? item.column.name : `#${item.type}`;
}

const clamp = (px: number, { minPx, maxPx }: WidthLimits): number =>
  Math.round(Math.min(maxPx, Math.max(minPx, px)));

/**
 * The columns with the user's width, or else the configured one. Widths chosen
 * on a wide screen would hide the timeline, and their own handles, in a narrow
 * control: there, what the user added shrinks, down to the configured widths.
 * controlPx is the whole control's width, 0 when unknown.
 */
export function sizeColumns(
  layout: readonly ListColumn[],
  defaultWidthPx: number,
  widths: ColumnWidths,
  controlPx: number
): readonly SizedColumn[] {
  const columns = layout.map((item) => {
    const key = columnKey(item);
    const configuredPx = item.type === "extra" ? item.column.widthPx : defaultWidthPx;
    const widthPx = widths.get(key) ?? configuredPx;
    return { key, item, widthPx, addedPx: Math.max(0, widthPx - configuredPx) };
  });
  const addedPx = columns.reduce((sum, column) => sum + column.addedPx, 0);
  const excessPx = controlPx > 0 ? totalWidthPx(columns) - (controlPx - CHECKBOX_PX - MIN_TIMELINE_PX) : 0;
  const cut = addedPx > 0 ? Math.min(1, Math.max(0, excessPx / addedPx)) : 0;
  return columns.map(({ key, item, widthPx, addedPx: added }) => ({
    key,
    item,
    widthPx: widthPx - Math.ceil(added * cut),
  }));
}

export function totalWidthPx(columns: readonly Pick<SizedColumn, "widthPx">[]): number {
  return columns.reduce((sum, column) => sum + column.widthPx, 0);
}

/**
 * How narrow and wide a column may get now; timelinePx is the timeline's
 * current width. A width configured beyond the limits is a limit itself, so
 * the column never jumps against the pointer.
 */
export function widthLimits(key: string, widthPx: number, timelinePx: number): WidthLimits {
  const room = Math.max(0, timelinePx - MIN_TIMELINE_PX);
  return {
    minPx: Math.min(widthPx, key === TITLE_KEY ? MIN_TITLE_PX : MIN_PX),
    maxPx: Math.max(widthPx, Math.min(MAX_PX, widthPx + room)),
  };
}

export function isDrag(drag: WidthDrag, x: number): boolean {
  return Math.abs(x - drag.startX) >= MIN_DRAG_PX;
}

/** The column's width with the pointer at x. */
export function dragWidth(drag: WidthDrag, x: number): number {
  return clamp(drag.startPx + (drag.rtl ? drag.startX - x : x - drag.startX), drag);
}

/** Where the column's edge, and so the guide line, is at that width. */
export function guideX(drag: WidthDrag, widthPx: number): number {
  return drag.startX + (drag.rtl ? drag.startPx - widthPx : widthPx - drag.startPx);
}

/** The width after a key press; null resets it, undefined: not a resizing key. */
export function keyWidth(
  key: string,
  widthPx: number,
  limits: WidthLimits,
  rtl: boolean
): number | null | undefined {
  if (key === "Enter") {
    return null;
  }
  if (key !== "ArrowLeft" && key !== "ArrowRight") {
    return undefined;
  }
  const grows = (key === "ArrowRight") !== rtl;
  return clamp(widthPx + (grows ? KEY_STEP_PX : -KEY_STEP_PX), limits);
}

/** A new map with the column at `px`, or back to its configured width (null). */
export function withWidth(widths: ColumnWidths, key: string, px: number | null): ColumnWidths {
  const next = new Map(widths);
  if (px === null) {
    next.delete(key);
  } else {
    next.set(key, px);
  }
  return next;
}

/** Where a view's widths are stored; null (not stored) when the view is unknown. */
export function widthsStorageKey(entity: unknown, viewId: unknown): string | null {
  if (typeof entity !== "string" || typeof viewId !== "string" || !entity || !viewId) {
    return null;
  }
  return `${STORAGE_PREFIX}:${entity}:${normalizeId(viewId)}`;
}

/** Stored text -> widths. Anything that is not one of our widths is left out. */
export function parseWidths(raw: string | null): ColumnWidths {
  if (raw === null) {
    return NO_COLUMN_WIDTHS;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    // Edited or damaged: the configured widths apply, and the next resize overwrites it.
    return NO_COLUMN_WIDTHS;
  }
  if (typeof value !== "object" || value === null) {
    return NO_COLUMN_WIDTHS;
  }
  const widths = new Map<string, number>();
  Object.entries(value).forEach(([key, px]: [string, unknown]) => {
    if (typeof px === "number" && px >= STORED_PX.min && px <= STORED_PX.max) {
      widths.set(key, px);
    }
  });
  return widths;
}

/** The browser's storage, read when needed: merely touching it may throw. */
export type StorageSource = () => Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The stored widths; none when the browser blocks storage. */
export function loadWidths(storage: StorageSource, key: string | null): ColumnWidths {
  if (key === null) {
    return NO_COLUMN_WIDTHS;
  }
  try {
    return parseWidths(storage().getItem(key));
  } catch {
    // Storage is blocked: resizing still works, until the page is closed.
    return NO_COLUMN_WIDTHS;
  }
}

/**
 * Stores one column's width, or removes it (null), on top of what is stored
 * now: another chart or tab may have saved its own since. False when the
 * browser blocks storage or it is full.
 */
export function storeWidth(
  storage: StorageSource,
  key: string | null,
  column: string,
  px: number | null
): boolean {
  if (key === null) {
    return false;
  }
  const widths = withWidth(loadWidths(storage, key), column, px);
  try {
    if (widths.size === 0) {
      storage().removeItem(key);
    } else {
      storage().setItem(key, JSON.stringify(Object.fromEntries(widths)));
    }
    return true;
  } catch {
    return false;
  }
}

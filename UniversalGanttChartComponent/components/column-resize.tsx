import * as React from "react";
import {
  ColumnWidths,
  SizedColumn,
  WidthDrag,
  dragWidth,
  guideX,
  keyWidth,
  loadWidths,
  isDrag,
  storeWidth,
  widthLimits,
  withWidth,
} from "../column-widths";

/** Resizing the list's columns, for the header's handles. */
export interface ColumnResizeContextValue {
  /** Sets a column's width in px; null goes back to the configured one. */
  readonly resize: (key: string, px: number | null) => void;
  /** Shows the guide line at a viewport position (under `header`), or hides it. */
  readonly showGuide: (at: { readonly x: number; readonly header: Element } | null) => void;
  /** The handle's tooltip. */
  readonly hint: string;
}

export const ColumnResizeContext = React.createContext<ColumnResizeContextValue | null>(null);
ColumnResizeContext.displayName = "ColumnResizeContext";

function useColumnResizeContext(): ColumnResizeContextValue {
  const value = React.useContext(ColumnResizeContext);
  if (value === null) {
    throw new Error("ColumnResizeContext is missing: TaskListHeader must render inside its provider (UniversalGantt).");
  }
  return value;
}

const NONE_CHANGED: ReadonlyMap<string | null, ColumnWidths> = new Map();
const browserStorage = (): Storage => window.localStorage;

/**
 * The widths the user chose for this view, remembered in the browser, or only
 * while the page is open where storage is blocked. Each view (storage key) has
 * its own.
 */
export function useColumnWidths(
  storageKey: string | null
): [ColumnWidths, ColumnResizeContextValue["resize"]] {
  const stored = React.useMemo(() => loadWidths(browserStorage, storageKey), [storageKey]);
  const [changed, setChanged] = React.useState<ReadonlyMap<string | null, ColumnWidths>>(NONE_CHANGED);
  const resize = React.useCallback(
    (key: string, px: number | null) => {
      storeWidth(browserStorage, storageKey, key, px);
      setChanged((current) =>
        new Map(current).set(storageKey, withWidth(current.get(storageKey) ?? stored, key, px))
      );
    },
    [stored, storageKey]
  );
  return [changed.get(storageKey) ?? stored, resize];
}

/**
 * The guide line shown while dragging. Moved directly in the DOM: a render per
 * pointer move would redraw the whole chart.
 */
export function useResizeGuide(): [
  React.RefObject<HTMLDivElement>,
  ColumnResizeContextValue["showGuide"]
] {
  const ref = React.useRef<HTMLDivElement>(null);
  const showGuide = React.useCallback<ColumnResizeContextValue["showGuide"]>((at) => {
    const guide = ref.current;
    if (!guide) {
      return;
    }
    const wrapper = guide.parentElement;
    if (at === null || !wrapper) {
      guide.style.display = "none";
      return;
    }
    const origin = wrapper.getBoundingClientRect();
    guide.style.display = "block";
    guide.style.left = `${at.x - origin.left}px`;
    guide.style.top = `${at.header.getBoundingClientRect().top - origin.top}px`;
  }, []);
  return [ref, showGuide];
}

const isRtl = (element: Element): boolean => getComputedStyle(element).direction === "rtl";

/** The column's limits with the timeline as wide as it is now. */
function limitsNow(handle: Element, column: SizedColumn) {
  const list = handle.closest(".Gantt-Table");
  const chart = handle.closest(".Gantt-Wrapper");
  const timelinePx = list && chart ? chart.clientWidth - list.clientWidth : 0;
  return widthLimits(column.key, column.widthPx, timelinePx);
}

/**
 * The right edge of a column's header: drag it, or use the arrow keys, to
 * resize; double-click or Enter goes back to the configured width. The width
 * applies on release, because it redraws every row.
 */
export function ResizeHandle({ column, label }: { column: SizedColumn; label: string }): React.ReactElement {
  const { resize, showGuide, hint } = useColumnResizeContext();
  // With the resize of the view the drag started in: the view may change meanwhile.
  const drag = React.useRef<(WidthDrag & Pick<ColumnResizeContextValue, "resize">) | null>(null);
  const range = widthLimits(column.key, column.widthPx, Infinity);
  React.useEffect(() => () => showGuide(null), [showGuide]);

  const stop = () => {
    drag.current = null;
    showGuide(null);
  };

  return (
    <div
      className="Gantt-Table_Resize-Handle"
      role="separator"
      aria-orientation="vertical"
      aria-label={`${label}: ${hint}`}
      aria-valuenow={column.widthPx}
      aria-valuemin={range.minPx}
      aria-valuemax={range.maxPx}
      tabIndex={0}
      title={hint}
      // No focus by mouse: the form's own shortcuts (Ctrl+S) must keep working.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) {
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          ...limitsNow(e.currentTarget, column),
          startPx: column.widthPx,
          startX: e.clientX,
          rtl: isRtl(e.currentTarget),
          resize,
        };
      }}
      onPointerMove={(e) => {
        if (drag.current) {
          showGuide({ x: guideX(drag.current, dragWidth(drag.current, e.clientX)), header: e.currentTarget });
        }
      }}
      onPointerUp={(e) => {
        const current = drag.current;
        stop();
        if (current && isDrag(current, e.clientX)) {
          current.resize(column.key, dragWidth(current, e.clientX));
        }
      }}
      onLostPointerCapture={stop}
      onDoubleClick={() => resize(column.key, null)}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) {
          return;
        }
        const px = keyWidth(e.key, column.widthPx, limitsNow(e.currentTarget, column), isRtl(e.currentTarget));
        if (px !== undefined) {
          e.preventDefault();
          // <Gantt> would also scroll.
          e.stopPropagation();
          resize(column.key, px);
        }
      }}
    />
  );
}

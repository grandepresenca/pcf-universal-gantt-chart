// column-widths.test.ts — the user's column widths: limits, dragging, keys and storage.

import { ExtraColumnDef, layoutColumns } from "./columns";
import {
  WidthDrag,
  dragWidth,
  guideX,
  keyWidth,
  loadWidths,
  parseWidths,
  isDrag,
  storeWidth,
  sizeColumns,
  totalWidthPx,
  widthLimits,
  widthsStorageKey,
  withWidth,
} from "./column-widths";

const pct: ExtraColumnDef = { name: "percentcomplete", label: "%", widthPx: 90, kind: "number", slot: 1 };
const LIMITS = { minPx: 40, maxPx: 600 };

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  return { data, source: () => storage };
}
const blocked = () => {
  throw new Error("SecurityError");
};

test("the user's width wins over the configured one, only for that column", () => {
  const columns = sizeColumns(layoutColumns([pct]), 155, new Map([["#title", 300], ["gone", 500]]), 0);
  expect(columns.map((c) => [c.key, c.widthPx])).toEqual([
    ["percentcomplete", 90], ["#title", 300], ["#start", 155], ["#end", 155],
  ]);
  expect(totalWidthPx(columns)).toBe(700);
});

test.each([
  ["#start", 155, 1000, 40, 600],
  ["#title", 155, 1000, 80, 600],
  ["percentcomplete", 90, 250, 40, 190], // leaves 150px of timeline
  ["percentcomplete", 90, 0, 40, 90], // no room: it can only shrink
  ["#title", 60, 1000, 60, 600], // configured beyond the limits: never jumps back
  ["#title", 700, 1000, 80, 700],
])("limits of %s at %s px with a %s px timeline: %s to %s", (key, width, timeline, minPx, maxPx) => {
  expect(widthLimits(key, width, timeline)).toEqual({ minPx, maxPx });
});

describe("a control narrower than the user's widths", () => {
  const sizes = (widths: [string, number][], controlPx: number): number[] =>
    sizeColumns(layoutColumns([pct]), 155, new Map(widths), controlPx).map((c) => c.widthPx);

  test("what the user added shrinks in proportion, so the timeline keeps its room", () => {
    // 36 + 90 + 355 + 155 + 255 + 150 = 1041
    const widths: [string, number][] = [["#title", 355], ["#end", 255]];
    expect(sizes(widths, 1041)).toEqual([90, 355, 155, 255]);
    expect(sizes(widths, 891)).toEqual([90, 255, 155, 205]);
  });

  test("never below the configured widths, nor below a column made narrower", () => {
    expect(sizes([["#title", 600], ["#start", 60]], 300)).toEqual([90, 155, 60, 155]);
    expect(sizes([], 300)).toEqual([90, 155, 155, 155]);
  });

  test("an unknown control width changes nothing", () => {
    expect(sizes([["#title", 600]], 0)).toEqual([90, 600, 155, 155]);
  });
});

describe("dragging", () => {
  const drag: WidthDrag = { ...LIMITS, startPx: 155, startX: 500, rtl: false };

  test.each([[545.4, 200, 545], [400, 55, 400], [0, 40, 385], [5000, 600, 945]])(
    "pointer at %s: %s px wide, guide at %s",
    (x, width, guide) => {
      expect(dragWidth(drag, x)).toBe(width);
      expect(guideX(drag, width)).toBe(guide);
    }
  );

  test("less than 3px is a click", () => {
    expect([498, 500, 502].map((x) => isDrag(drag, x))).toEqual([false, false, false]);
    expect([497, 503].map((x) => isDrag(drag, x))).toEqual([true, true]);
  });

  test("right-to-left: moving left grows the column", () => {
    const rtl = { ...drag, rtl: true };
    expect(dragWidth(rtl, 455)).toBe(200);
    expect(guideX(rtl, 200)).toBe(455);
  });
});

test.each([
  ["ArrowRight", false, 165],
  ["ArrowLeft", false, 145],
  ["ArrowRight", true, 145],
  ["ArrowLeft", true, 165],
  ["Enter", false, null],
  ["Tab", false, undefined],
])("key %s (rtl %s) -> %s", (key, rtl, expected) => {
  expect(keyWidth(key, 155, LIMITS, rtl)).toBe(expected);
});

test("keys stop at the limits", () => {
  expect(keyWidth("ArrowLeft", 45, LIMITS, false)).toBe(40);
  expect(keyWidth("ArrowRight", 595, LIMITS, false)).toBe(600);
});

test("withWidth never changes the map it is given", () => {
  const before = new Map([["a", 100]]);
  expect(Array.from(withWidth(before, "b", 60))).toEqual([["a", 100], ["b", 60]]);
  expect(withWidth(before, "a", null).size).toBe(0);
  expect(before.size).toBe(1);
});

describe("storage", () => {
  test("one key per table and view, the same for either form of the view id", () => {
    expect(widthsStorageKey("task", "{ABC-1}")).toBe("UniversalGantt.columnWidths.v1:task:abc-1");
    expect(widthsStorageKey("task", "abc-1")).toBe(widthsStorageKey("task", "{ABC-1}"));
  });

  test.each([[undefined, "v"], ["task", undefined], ["", "v"], ["task", ""]])("table %p, view %p: not stored", (entity, view) => {
    expect(widthsStorageKey(entity, view)).toBeNull();
  });

  test("what is saved comes back, next to what another chart saved; the last reset removes the entry", () => {
    const { data, source } = fakeStorage();
    expect(storeWidth(source, "k", "#title", 300)).toBe(true);
    expect(storeWidth(source, "k", "percentcomplete", 60)).toBe(true);
    expect(data.get("k")).toBe('{"#title":300,"percentcomplete":60}');
    expect(loadWidths(source, "k")).toEqual(new Map([["#title", 300], ["percentcomplete", 60]]));
    storeWidth(source, "k", "#title", null);
    storeWidth(source, "k", "percentcomplete", null);
    expect(data.size).toBe(0);
  });

  test("blocked storage or an unknown view: no widths, no crash", () => {
    const { source } = fakeStorage({ k: '{"#title":300}' });
    expect(loadWidths(blocked, "k").size).toBe(0);
    expect(storeWidth(blocked, "k", "a", 100)).toBe(false);
    expect(loadWidths(source, null).size).toBe(0);
    expect(storeWidth(source, null, "a", 100)).toBe(false);
  });

  test.each([null, "", "{", "null", "7", '"text"'])("unusable stored text %p: no widths", (raw) => {
    expect(parseWidths(raw).size).toBe(0);
  });

  test("only plausible widths are taken from storage", () => {
    const raw = '{"ok":120,"small":19,"big":2001,"huge":1e999,"text":"100","none":null}';
    expect(Array.from(parseWidths(raw))).toEqual([["ok", 120]]);
  });
});

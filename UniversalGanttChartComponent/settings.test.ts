import { readFileSync } from "fs";
import { join } from "path";
import { ViewMode } from "gantt-task-react";
import { IInputs } from "./generated/ManifestTypes";
import { Settings, readSettings } from "./settings";

const read = (raws: Record<string, unknown>): Settings =>
  readSettings(
    Object.fromEntries(Object.entries(raws).map(([name, raw]) => [name, { raw }])) as unknown as Partial<IInputs>
  );

/** Every property of the manifest, with its default the way the host sends it. */
const XML = readFileSync(join(__dirname, "ControlManifest.Input.xml"), "utf8");
const MANIFEST = Array.from(
  XML.matchAll(/<property\s[^>]*>/g),
  ([tag]) => {
    const attribute = (name: string) => new RegExp(` ${name}=(?:"([^"]*)"|'([^']*)')`).exec(tag);
    const value = attribute("default-value");
    const raw = value ? value[1] ?? value[2] : null;
    return {
      name: attribute("name")?.[1] ?? "",
      raw: attribute("of-type")?.[1] === "Whole.None" ? Number(raw) : raw,
    };
  }
);
const DEFAULTS = Object.fromEntries(MANIFEST.map(({ name, raw }) => [name, raw]));

describe("absent and empty properties", () => {
  test("have the manifest's defaults", () => {
    expect(MANIFEST).toHaveLength(XML.split("<property name=").length - 1);
    expect(MANIFEST.map(({ name }) => name)).toContain("initialPosition");
    const expected = { ...read(DEFAULTS), isSubgrid: true }; // see Settings.isSubgrid
    expect(readSettings({})).toEqual(expected);
    expect(read(Object.fromEntries(MANIFEST.map(({ name }) => [name, null])))).toEqual(expected);
  });

  test.each(MANIFEST.map(({ name }) => [name]))("%s absent", (name) => {
    const others = Object.fromEntries(Object.entries(DEFAULTS).filter(([other]) => other !== name));
    expect(read(others)).toEqual({ ...read(DEFAULTS), isSubgrid: name === "isSubgrid" });
  });
});

test("configured values are used", () => {
  expect(
    read({
      displayMode: "readonly", isSubgrid: "yes", viewMode: "Month", initialPosition: "start", displayDateFormat: "date",
      taskTypeMapping: '{"7":"milestone"}', timeStep: 1, fontSize: "12px", headerHeight: 40, rowHeight: 30, listCellWidth: 0,
      columnWidthMonth: 100, customHeaderDisplayName: "Task", customProgressColor: "red", extraColumns: "[]", rowStyles: "[{}]",
    })
  ).toMatchObject({
    readOnly: true, isSubgrid: true, viewMode: ViewMode.Month, initialPosition: "start", includeTime: false,
    taskTypes: { "7": "milestone" }, timeStep: 1, fontSize: "12px", headerHeight: 40, rowHeight: 30, listCellWidth: 0,
    columnWidthMonth: 100, recordName: "Task", progressColor: "red", extraColumns: "[]", rowStyles: "[{}]", messages: [],
  });
});

test("values that cannot work have the default: the library would hang or draw nothing", () => {
  expect(read({ viewMode: "Decade", rowHeight: 0, columnWidthDay: -5, timeStep: 0, listCellWidth: -1 })).toMatchObject({
    viewMode: ViewMode.Day, rowHeight: 50, columnWidthDay: 60, timeStep: 300000, listCellWidth: 0,
  });
});

test("numbers that arrive as text are numbers; anything else has the default", () => {
  expect(read({ rowHeight: "40", columnWidthDay: "wide", listCellWidth: "200" })).toMatchObject({
    rowHeight: 40, columnWidthDay: 60, listCellWidth: 200,
  });
  expect(read({ listCellWidth: "wide" }).listCellWidth).toBe(0);
});

test.each(["{", "null", "3"])("a Task Type Mapping of %s is reported, and the chart still works", (taskTypeMapping) => {
  const { taskTypes, messages } = read({ taskTypeMapping });
  expect(taskTypes).toEqual({});
  expect(messages).toEqual([expect.stringContaining("Task Type Mapping")]);
});

// settings.ts — the maker's configuration, read in ONE place.
// The generated IInputs says every property is there. It is not: a form saved
// before a property existed does not send it at all until someone opens and
// saves its configuration, so `parameters.x.raw` throws there. Nothing else may
// read context.parameters (a lint rule checks); a property that is absent
// or empty has its default, the same as in ControlManifest.Input.xml.

import { ViewMode } from "gantt-task-react";
import { TaskType } from "gantt-task-react/dist/types/public-types";
import { IInputs } from "./generated/ManifestTypes";

/**
 * What the host gives the control. Use it instead of ComponentFramework.Context:
 * here only the dataset is certain, so TypeScript rejects `parameters.x.raw`.
 */
export type HostContext = Omit<ComponentFramework.Context<IInputs>, "parameters"> & {
  readonly parameters: Partial<IInputs> & Pick<IInputs, "entityDataSet">;
};

export interface Settings {
  readonly readOnly: boolean;
  /**
   * The exception to the rule above: unless it is "no", the chart does not take
   * its height from the container, which may have none of its own.
   */
  readonly isSubgrid: boolean;
  readonly viewMode: ViewMode;
  /** Where the timeline opens. */
  readonly initialPosition: "today" | "start";
  /** Option value -> bar type. */
  readonly taskTypes: Readonly<Record<string, TaskType>>;
  readonly includeTime: boolean;
  readonly timeStep: number;
  readonly fontSize: string;
  readonly headerHeight: number;
  readonly rowHeight: number;
  /** 0 hides the list. */
  readonly listCellWidth: number;
  readonly columnWidthQuarter: number;
  readonly columnWidthHalf: number;
  readonly columnWidthDay: number;
  readonly columnWidthWeek: number;
  readonly columnWidthMonth: number;
  /** Header texts and colours; "" when not configured. */
  readonly recordName: string;
  readonly startName: string;
  readonly endName: string;
  readonly progressName: string;
  readonly backgroundColor: string;
  readonly backgroundSelectedColor: string;
  readonly progressColor: string;
  readonly progressSelectedColor: string;
  /** JSON, parsed by columns.ts and row-styles.ts. */
  readonly extraColumns: string | null;
  readonly rowStyles: string | null;
  /** Maker-facing configuration issues. */
  readonly messages: readonly string[];
}

type Property<T> = { readonly raw: T | null } | undefined;

const DEFAULT_TASK_TYPES = '{"1":"task","2":"milestone","3":"project"}';
const VIEW_MODES: readonly string[] = [
  ViewMode.QuarterDay,
  ViewMode.HalfDay,
  ViewMode.Day,
  ViewMode.Week,
  ViewMode.Month,
];

const text = (property: Property<string>, fallback = ""): string => property?.raw || fallback;

const positive = (property: Property<number>, fallback: number): number => {
  const value = Number(property?.raw);
  return value > 0 ? value : fallback;
};

const isViewMode = (value: string): value is ViewMode => VIEW_MODES.includes(value);

/** The mapping, or null when it is not a JSON object. */
function parseTaskTypes(json: string): Settings["taskTypes"] | null {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === "object" && value !== null ? (value as Settings["taskTypes"]) : null;
  } catch {
    return null;
  }
}

export function readSettings(parameters: Readonly<Partial<IInputs>>): Settings {
  const p = parameters;
  const viewMode = text(p.viewMode);
  const taskTypes = parseTaskTypes(text(p.taskTypeMapping, DEFAULT_TASK_TYPES));
  const listCellWidth = Number(p.listCellWidth?.raw ?? 155);
  return {
    readOnly: p.displayMode?.raw === "readonly",
    isSubgrid: p.isSubgrid?.raw !== "no",
    viewMode: isViewMode(viewMode) ? viewMode : ViewMode.Day,
    initialPosition: p.initialPosition?.raw === "start" ? "start" : "today",
    taskTypes: taskTypes ?? {},
    includeTime: p.displayDateFormat?.raw !== "date",
    timeStep: positive(p.timeStep, 300000),
    fontSize: text(p.fontSize, "14px"),
    headerHeight: positive(p.headerHeight, 50),
    rowHeight: positive(p.rowHeight, 50),
    listCellWidth: listCellWidth > 0 ? listCellWidth : 0,
    columnWidthQuarter: positive(p.columnWidthQuarter, 60),
    columnWidthHalf: positive(p.columnWidthHalf, 60),
    columnWidthDay: positive(p.columnWidthDay, 60),
    columnWidthWeek: positive(p.columnWidthWeek, 250),
    columnWidthMonth: positive(p.columnWidthMonth, 300),
    recordName: text(p.customHeaderDisplayName),
    startName: text(p.customHeaderStartName),
    endName: text(p.customHeaderEndName),
    progressName: text(p.customHeaderProgressName),
    backgroundColor: text(p.customBackgroundColor),
    backgroundSelectedColor: text(p.customBackgroundSelectedColor),
    progressColor: text(p.customProgressColor),
    progressSelectedColor: text(p.customProgressSelectedColor),
    extraColumns: p.extraColumns?.raw ?? null,
    rowStyles: p.rowStyles?.raw ?? null,
    messages: taskTypes ? [] : ["Task Type Mapping is not a valid JSON object; every bar is shown as a task."],
  };
}

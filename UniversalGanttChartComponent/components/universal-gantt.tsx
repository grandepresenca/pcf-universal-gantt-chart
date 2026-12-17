import * as React from "react";
import {
  Gantt,
  Task,
  EventOption,
  StylingOption,
  ViewMode,
  DisplayOption,
} from "gantt-task-react";
import { TaskListHeader } from "./task-list-header";
import { ViewSwitcher } from "./view-switcher";
import { HostContext } from "../settings";
import { TooltipContent } from "./gantt-tooltip";
import { TaskListTable } from "./task-list-table";
import {
  GanttDisplayContext,
  GanttDisplayContextValue,
} from "./gantt-display-context";
import {
  ExtraColumnsContext,
  ExtraColumnsContextValue,
} from "./extra-columns-context";
import { RowStylesContext } from "./row-styles-context";
import { ExtraColumnsNotice } from "./extra-columns-notice";
import {
  HierarchyContext,
  HierarchyContextValue,
  HierarchyRowInfo,
} from "./hierarchy-context";
import { getEntityName, isErrorDialogOptions } from "../helper";
import { ExtraColumnDef, layoutColumns } from "../columns";
import { SizedColumn, sizeColumns, totalWidthPx } from "../column-widths";
import { ColumnResizeContext, ColumnResizeContextValue, useColumnWidths, useResizeGuide } from "./column-resize";
import { InitialPosition, useTimelinePosition } from "./use-timeline-position";
import { buildTimeline } from "../timeline-position";
import { RowStyle } from "../row-styles";
import { HierarchyRow, toggleCollapsed } from "../hierarchy";
import { TaskNode, tasksWithBadDates, toPrintRows, visibleTasks } from "../task-mapping";
import { ChartErrorBoundary } from "./chart-error-boundary";
import { buildPrintHtml, exportFileName } from "../print-report";
import { longDate, tickLabel } from "../print-timeline";
import { PrintHost, printHtml } from "../print-delivery";
import { LoadStatus, chartHeight } from "../paging";

export type UniversalGanttProps = {
  context: HostContext;
  /** Tasks in display order with depth and hasChildren (fork customization #1). */
  rows: readonly HierarchyRow<TaskNode>[];
  locale: string;
  recordDisplayName: string;
  startDisplayName: string;
  endDisplayName: string;
  progressDisplayName: string;
  startFieldName: string;
  endFieldName: string;
  progressFieldName: string;
  includeTime: boolean;
  isProgressing: boolean;
  crmUserTimeOffset: number;
  fontSize: string;
  /** The height the host gives the chart; absent in subgrids. */
  ganttHeight?: number;
  /** Without a host height: rows shown before the chart scrolls inside itself. */
  maxVisibleRows: number;
  /** Whether every record of the view is here (ADR-011). */
  loadStatus: LoadStatus;
  /** Records loaded, including those without a name or dates, which have no row. */
  loadedCount: number;
  rowHeight: number;
  headerHeight: number;
  listCellWidth: string;
  columnWidthQuarter: number;
  columnWidthHalf: number;
  columnWidthDay: number;
  columnWidthWeek: number;
  columnWidthMonth: number;
  onViewChange: (viewMode: ViewMode) => void;
  /** The print report's heading, read on demand (project name or view title). */
  getReportTitle: () => string;
  /** Validated extra list columns (fork customization #2). */
  extraColumns: readonly ExtraColumnDef[];
  /** Record id -> extra column texts, in extraColumns order. */
  extraCellTexts: ReadonlyMap<string, readonly string[]>;
  /** Record id -> highlight, for the list and the print report. */
  rowStyles: ReadonlyMap<string, RowStyle>;
  /** Maker-facing configuration issues (extra columns, row styles); empty when fine. */
  configMessages: readonly string[];
  /** Where the timeline opens. */
  initialPosition: InitialPosition;
  /** Where this view's column widths are remembered; null: only while the page is open. */
  widthsKey: string | null;
  /** The control's width in px; 0 when unknown. */
  controlWidth: number;
  /** Remounts <Gantt> when the extra column set changes (list width). */
  extraColumnsKey: string;
} & EventOption &
  DisplayOption;

/**
 * The list's columns as wide as configured or as the user made them, with the
 * context values for the rows and for the header's resize handles.
 */
function useListColumns({
  extraColumns,
  extraCellTexts,
  listCellWidth,
  widthsKey,
  controlWidth,
  context,
}: Pick<
  UniversalGanttProps,
  "extraColumns" | "extraCellTexts" | "listCellWidth" | "widthsKey" | "controlWidth" | "context"
>): {
  listValue: ExtraColumnsContextValue;
  resizeValue: ColumnResizeContextValue;
  guideRef: React.RefObject<HTMLDivElement>;
} {
  const [widths, resize] = useColumnWidths(widthsKey);
  const [guideRef, showGuide] = useResizeGuide();
  const columns = React.useMemo<readonly SizedColumn[]>(
    () => sizeColumns(layoutColumns(extraColumns), parseFloat(listCellWidth) || 0, widths, controlWidth),
    [extraColumns, listCellWidth, widths, controlWidth]
  );
  const listValue = React.useMemo(() => ({ columns, cellTexts: extraCellTexts }), [columns, extraCellTexts]);
  const hint = context.resources.getString("Resize_Column");
  const resizeValue = React.useMemo(() => ({ resize, showGuide, hint }), [resize, showGuide, hint]);
  return { listValue, resizeValue, guideRef };
}

/** A column's width in px on each time scale. */
function columnWidthFor(props: UniversalGanttProps, view: ViewMode): number {
  switch (view) {
    case ViewMode.Month:
      return props.columnWidthMonth;
    case ViewMode.Week:
      return props.columnWidthWeek;
    case ViewMode.Day:
      return props.columnWidthDay;
    case ViewMode.HalfDay:
      return props.columnWidthHalf;
    default:
      return props.columnWidthQuarter;
  }
}

/** The initial state: nothing collapsed, everything expanded. */
const NONE_COLLAPSED: ReadonlySet<string> = new Set();

/**
 * The tree for this render (ADR-010): the collapsed set (client-side state,
 * so a toggle costs no server round-trip; it survives updateView and the
 * <Gantt key> remount and starts all-expanded), the tasks for <Gantt> with
 * collapsed subtrees left out, and the HierarchyContext value. <Gantt> gets
 * no onExpanderClick: the library's own collapse (project-only, recursive
 * getChildren) must never run.
 */
function useTree(rows: readonly HierarchyRow<TaskNode>[]): {
  tasks: Task[];
  hierarchyValue: HierarchyContextValue;
} {
  const [collapsed, setCollapsed] = React.useState<ReadonlySet<string>>(NONE_COLLAPSED);
  const toggle = React.useCallback(
    (taskId: string) => setCollapsed((current) => toggleCollapsed(current, taskId)),
    []
  );
  const rowInfo = React.useMemo(
    () =>
      new Map<string, HierarchyRowInfo>(
        rows.map((row) => [row.node.id, { depth: row.depth, hasChildren: row.hasChildren }])
      ),
    [rows]
  );
  const tasks = React.useMemo(() => visibleTasks(rows, collapsed), [rows, collapsed]);
  const hierarchyValue = React.useMemo<HierarchyContextValue>(
    () => ({ rows: rowInfo, collapsed, toggle }),
    [rowInfo, collapsed, toggle]
  );
  return { tasks, hierarchyValue };
}

/**
 * The height for <Gantt>, or undefined when every row fits. The library's
 * wheel handler keeps the content height it saw when it was last attached, and
 * a new task count alone does not re-attach it: after 20 -> 500 tasks the
 * wheel would not move. An invisible height change, made after the library
 * has taken the new tasks, forces the re-attach.
 */
function useChartHeight(props: UniversalGanttProps, tasks: readonly Task[]): number | undefined {
  const [nudge, setNudge] = React.useState(0);
  React.useEffect(() => setNudge((current) => 1 - current), [tasks]);
  const height = chartHeight(props.ganttHeight, props.maxVisibleRows, tasks.length, props.rowHeight);
  return height === undefined ? undefined : height - nudge * 0.01;
}

/** The end user's notice that the list is incomplete; also printed on the report. */
function partialNotice({
  loadStatus,
  context,
  loadedCount,
}: Pick<UniversalGanttProps, "loadStatus" | "context" | "loadedCount">): readonly string[] {
  return loadStatus === "partial"
    ? [context.resources.getString("Tasks_Incomplete").replace("{0}", String(loadedCount))]
    : [];
}

/** Tells which tasks have dates that cannot be drawn as they are. */
function badDatesNotice({ rows, context }: Pick<UniversalGanttProps, "rows" | "context">): readonly string[] {
  const tasks = tasksWithBadDates(rows);
  if (tasks.length === 0) {
    return [];
  }
  const text = context.resources.getString("Tasks_End_Before_Start");
  return [text.replace("{0}", String(tasks.length)).replace("{1}", () => tasks[0].name)];
}

/** Instead of <Gantt>, which crashes without tasks (it reads tasks[0]). */
export function EmptyChart({
  loading,
  context,
}: {
  loading: boolean;
  context: HostContext;
}): React.ReactElement {
  return <div className="Gantt-Empty">{loading ? "" : context.resources.getString("No_Records")}</div>;
}

/** The real browser, for print-delivery.ts (read at click time, not import time). */
const browserPrintHost = (): PrintHost => ({
  document,
  open: (url, target) => window.open(url, target),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
});

/**
 * The print button's handler. Read-only: builds the report from ALL rows,
 * expanded (not the on-screen collapse state), and opens the browser's print
 * dialog, where "Save as PDF" makes the file. If the dialog can't be opened,
 * the user gets an error dialog; the route used is logged for the deploy check.
 */
function usePrintReport(
  props: UniversalGanttProps,
  getReportTitle: () => string,
  formatDateShort: (value: Date, includeTime?: boolean) => string
): () => void {
  const { context, rows, rowStyles, recordDisplayName, startDisplayName, endDisplayName, includeTime, locale, loadStatus, loadedCount } = props;
  return React.useCallback(() => {
    const now = new Date();
    const title = getReportTitle();
    const html = buildPrintHtml({
      title,
      generatedText: [
        context.resources.getString("Print_Generated").replace("{0}", longDate(now)),
        ...partialNotice({ loadStatus, context, loadedCount }),
      ].join(" · "),
      fileName: exportFileName(title, now),
      columns: { task: recordDisplayName, start: startDisplayName, end: endDisplayName },
      rows: toPrintRows(rows, (date) => formatDateShort(date, includeTime), rowStyles),
      tickLabel: (date, unit) => tickLabel(date, unit, locale),
    });
    try {
      console.info(`Gantt print report opened via: ${printHtml(html, browserPrintHost())}`);
    } catch (e) {
      context.navigation.openErrorDialog({
        message: context.resources.getString("Print_Blocked"),
        details: e instanceof Error ? e.message : String(e),
      });
    }
  }, [loadStatus, loadedCount, context, rows, rowStyles, getReportTitle, recordDisplayName, startDisplayName, endDisplayName, includeTime, locale, formatDateShort]);
}

/** Builds the GanttDisplayContext value; recomputed only when an input changes. */
function useDisplayContextValue(
  props: UniversalGanttProps,
  formatDateShort: (value: Date, includeTime?: boolean) => string,
  onOpenRecord: (task: Task) => void
): GanttDisplayContextValue {
  const { recordDisplayName, startDisplayName, endDisplayName } = props;
  const { progressDisplayName, includeTime, context } = props;
  const durationDisplayName = context.resources.getString("Duration");
  const metricDisplayName = context.resources.getString("Duration_Metric");
  return React.useMemo<GanttDisplayContextValue>(
    () => ({
      recordDisplayName,
      startDisplayName,
      endDisplayName,
      progressDisplayName,
      durationDisplayName,
      metricDisplayName,
      includeTime,
      formatDateShort,
      onOpenRecord,
    }),
    [
      recordDisplayName,
      startDisplayName,
      endDisplayName,
      progressDisplayName,
      durationDisplayName,
      metricDisplayName,
      includeTime,
      formatDateShort,
      onOpenRecord,
    ]
  );
}

/** Saves a task and reloads the view. False, so that <Gantt> undoes it, when it failed. */
export async function saveTask(
  context: HostContext,
  taskId: string,
  values: ComponentFramework.WebApi.Entity
): Promise<boolean> {
  let resultState = true;
  try {
    const dataset = context.parameters.entityDataSet;
    const entityName = getEntityName(dataset.records[taskId], dataset);
    if (!entityName) {
      throw new Error(`Gantt: the table of record ${taskId} is unknown; nothing was saved.`);
    }
    await context.webAPI.updateRecord(entityName, taskId, values);
  } catch (e) {
    if (isErrorDialogOptions(e)) {
      context.navigation.openErrorDialog(e);
    } else {
      console.error(e);
    }
    resultState = false;
  }
  context.parameters.entityDataSet.refresh();
  return resultState;
}

/** <Gantt> cancels every key that reaches it, so Tab never left the chart. */
function letTabThrough(e: React.KeyboardEvent): void {
  if (e.key === "Tab") {
    e.stopPropagation();
  }
}

export const UniversalGantt: React.FunctionComponent<UniversalGanttProps> = (
  props
) => {
  // The rows and extra-columns props are for this component only; keep them
  // out of the spread into <Gantt>.
  const {
    rows,
    getReportTitle,
    rowStyles,
    configMessages,
    extraColumnsKey,
    loadStatus,
    extraColumns,
    extraCellTexts,
    widthsKey,
    controlWidth,
    initialPosition,
    ...ganttProps
  } = props;
  const [view, setView] = React.useState(props.viewMode ?? ViewMode.Day);
  const { context } = props;
  // Events
  const handleDateChange = (task: Task) =>
    saveTask(context, task.id, {
      [props.endFieldName]: new Date(
        task.end.getTime() - props.crmUserTimeOffset * 60000
      ),
      [props.startFieldName]: new Date(
        task.start.getTime() - props.crmUserTimeOffset * 60000
      ),
    });

  const handleProgressChange = (task: Task) =>
    saveTask(context, task.id, {
      [props.progressFieldName]: task.progress,
    });

  const handleOpenRecord = React.useCallback(
    async (task: Task) => {
      // While a load runs, a row on screen may have no record behind it yet.
      const record = context.parameters.entityDataSet.records[task.id];
      if (record) {
        context.parameters.entityDataSet.openDatasetItem(record.getNamedReference());
      }
    },
    [context]
  );

  const handleSelect = (task: Task, isSelected: boolean) => {
    if (isSelected) {
      context.parameters.entityDataSet.setSelectedRecordIds([task.id]);
    } else {
      context.parameters.entityDataSet.clearSelectedRecordIds();
    }
  };

  // Styling
  const formatDateShort = React.useCallback(
    (value: Date, includeTime?: boolean) => {
      return context.formatting.formatDateShort(value, includeTime);
    },
    [context]
  );

  const displayContext = useDisplayContextValue(
    props,
    formatDateShort,
    handleOpenRecord
  );
  const { listValue, resizeValue, guideRef } = useListColumns({
    extraColumns,
    extraCellTexts,
    widthsKey,
    controlWidth,
    listCellWidth: props.listCellWidth,
    context,
  });
  const { tasks, hierarchyValue } = useTree(rows);
  const ganttHeight = useChartHeight(props, tasks);
  const columnWidth = columnWidthFor(props, view);
  const timeline = React.useMemo(
    () => buildTimeline(tasks, view, columnWidth, !!props.rtl),
    [tasks, view, columnWidth, props.rtl]
  );
  const [wrapperRef, goToToday] = useTimelinePosition({
    timeline,
    initial: initialPosition,
    viewKey: widthsKey,
    remountKey: extraColumnsKey,
  });
  const badDates = React.useMemo(() => badDatesNotice({ rows, context }), [rows, context]);
  const handlePrint = usePrintReport(props, getReportTitle, formatDateShort);

  const options: StylingOption & EventOption = {
    fontSize: props.fontSize,
    fontFamily: "SegoeUI, Segoe UI",
    headerHeight: props.headerHeight,
    rowHeight: props.rowHeight,
    barCornerRadius: 0,
    // <Gantt> measures the list again only when this changes, so it gets the
    // total, not a cell's width. "" hides the list.
    listCellWidth: props.listCellWidth && `${totalWidthPx(listValue.columns)}px`,
    columnWidth,
    TaskListHeader: TaskListHeader,
    TooltipContent: TooltipContent,
    TaskListTable: TaskListTable,
  };

  if (props.isProgressing) {
    options.onProgressChange = handleProgressChange;
  }

  return (
    <div ref={wrapperRef} className="Gantt-Wrapper" onKeyDownCapture={letTabThrough}>
      <ViewSwitcher
        context={context}
        onViewChange={(viewMode) => {
          props.onViewChange(viewMode);
          setView(viewMode);
        }}
        onToday={goToToday}
        onPrint={handlePrint}
        loading={loadStatus === "loading"}
      />
      <ExtraColumnsNotice messages={partialNotice(props)} />
      <ExtraColumnsNotice messages={badDates} />
      <ExtraColumnsNotice messages={configMessages} />
      <GanttDisplayContext.Provider value={displayContext}>
        <ExtraColumnsContext.Provider value={listValue}>
          <HierarchyContext.Provider value={hierarchyValue}>
            <RowStylesContext.Provider value={rowStyles}>
              <ColumnResizeContext.Provider value={resizeValue}>
                {tasks.length === 0 ? (
                  <EmptyChart loading={loadStatus === "loading"} context={context} />
                ) : (
                  <ChartErrorBoundary message={context.resources.getString("Chart_Error")} resetKey={timeline}>
                    <Gantt
                      key={extraColumnsKey}
                      {...ganttProps}
                      {...options}
                      ganttHeight={ganttHeight}
                      tasks={tasks}
                      viewMode={view}
                      onDoubleClick={handleOpenRecord}
                      onDateChange={handleDateChange}
                      onSelect={handleSelect}
                    />
                  </ChartErrorBoundary>
                )}
              </ColumnResizeContext.Provider>
            </RowStylesContext.Provider>
          </HierarchyContext.Provider>
        </ExtraColumnsContext.Provider>
      </GanttDisplayContext.Provider>
      <div ref={guideRef} className="Gantt-Resize-Guide" />
    </div>
  );
};

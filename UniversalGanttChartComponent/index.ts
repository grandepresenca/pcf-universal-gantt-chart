import { IInputs, IOutputs } from "./generated/ManifestTypes";
import { Xrm } from "./xrm";
import * as ReactDOM from "react-dom";
import * as React from "react";
import { Task, ViewMode } from "gantt-task-react";
import { UniversalGantt, UniversalGanttProps } from "./components/universal-gantt";
import { generate } from "@ant-design/colors";
import { TaskType } from "gantt-task-react/dist/types/public-types";
import { getEntityName, withTimeout } from "./helper";
import { HostContext, Settings, readSettings } from "./settings";
import {
  ExtraColumnDef,
  buildCellTextMap,
  describeIssue,
  extraColumnsCacheKey,
  extraColumnsGanttKey,
  resolveExtraColumns,
} from "./columns";
import { widthsStorageKey } from "./column-widths";
import { HierarchyRow, indexRecordIds, resolveParentRecordId } from "./hierarchy";
import { TaskNode, buildHierarchy, cycleWarning, withDrawableEnd } from "./task-mapping";
import { ChartMessage } from "./components/chart-error-boundary";
import { reportTitle } from "./print-report";
import { RowStyle, RowStylesResult, buildRowStyleMap, resolveRowStyles } from "./row-styles";
import {
  INITIAL_PAGING,
  LoadStatus,
  MAX_RECORDS,
  PagingAction,
  PagingMemory,
  PagingStep,
  hostRowCount,
  nextPagingStep,
} from "./paging";

/** The smallest container height (minus our header) believed to come from the host. */
const MIN_MEASURED_HEIGHT = 100;
/** A colour lookup that hangs must not keep the chart from drawing. */
const METADATA_TIMEOUT_MS = 10000;

/** Month names are in English like every other text, whatever the user's language. */
const UI_LOCALE = "en";

/** How long a paging request may go unanswered before we move on. */
const PAGING_TIMEOUT_MS = 15000;

/** The task -> project lookup (ADR-001); used only for the print report's heading. */
const PROJECT_COLUMN = "klein_projectid";

type DataSet = ComponentFramework.PropertyTypes.DataSet;
type DataSetRecord = ComponentFramework.PropertyHelper.DataSetApi.EntityRecord;

/** The dataset's columns, without entries that name none. */
const columnsOf = (dataset: DataSet): DataSet["columns"] => (dataset.columns ?? []).filter((c) => !!c?.name);

const isDate = (value: string): boolean => !!value && !Number.isNaN(new Date(value).getTime());

/** A task without these has no row; a date that is not one would crash <Gantt>. */
const isComplete = ({ name, start, end }: TaskFields): boolean => !!name && isDate(start) && isDate(end);

/** A generated colour theme, cached per entity while building tasks. */
interface EntityColorTheme {
  entityLogicalName: string | undefined;
  backgroundColor: string;
  backgroundSelectedColor: string;
  progressColor: string;
  progressSelectedColor: string;
}

/** What generateTaskNodes reads from one record. */
interface TaskFields {
  readonly name: string;
  readonly start: string;
  readonly end: string;
  readonly progress: number;
  readonly taskType: TaskType;
  readonly parentValue: unknown;
  readonly colorText: string;
  readonly optionValue: string;
}

/** Validated extra columns, ready for UniversalGantt (fork customization #2). */
interface ResolvedExtraColumns {
  readonly columns: readonly ExtraColumnDef[];
  /** Maker-facing issue texts for the notice. */
  readonly messages: readonly string[];
  /** <Gantt> key; changes only when the column set changes. */
  readonly ganttKey: string;
}

const NO_EXTRA_COLUMNS: ResolvedExtraColumns = Object.freeze({
  columns: Object.freeze([]),
  messages: Object.freeze([]),
  ganttKey: "",
});
const NO_ROW_STYLE_RULES: RowStylesResult = Object.freeze({
  rules: Object.freeze([]),
  messages: Object.freeze([]),
});
const NO_ROW_STYLES: ReadonlyMap<string, RowStyle> = new Map();
const NO_CELL_TEXTS: ReadonlyMap<string, readonly string[]> = new Map();

export class UniversalGanttChartComponent
  implements ComponentFramework.StandardControl<IInputs, IOutputs>
{
  private _container: HTMLDivElement;
  private _displayNameStr = "title";
  private _scheduledStartStr = "startTime";
  private _scheduledEndStr = "endTime";
  private _progressStr = "progress";
  private _taskTypeOption = "taskTypeOption";
  private _parentRecordStr = "parentRecord";
  private _displayColorText = "displayColorText";
  private _displayColorOption = "displayColorOption";
  private _dataSetName = "entityDataSet";
  private _defaultEntityColor = "#2975B2";
  private _defaultTaskType: TaskType = "task";
  private _viewMode: ViewMode;
  private _crmUserTimeOffset: number;
  private _dataSet: DataSet;
  /** The parent-cycle warning is logged once per control instance. */
  private _cycleWarningShown = false;
  /** Last resolved extra columns and the inputs they came from. */
  private _extraColumns:
    | { readonly key: string; readonly result: ResolvedExtraColumns }
    | undefined;
  /** Last resolved row-style rules and the inputs they came from. */
  private _rowStyles: { readonly key: string; readonly result: RowStylesResult } | undefined;
  /** Progress of loading every page (ADR-011). */
  private _paging: PagingMemory = INITIAL_PAGING;
  private _pagingTimer: number | undefined;
  private _context: HostContext;
  /** The host's page size before we raised it, and its first partial page. */
  private _hostPageSize: number | undefined;
  private _firstPartialPage: number | undefined;
  /** Only the latest render may draw: rendering awaits metadata. */
  private _renderRun = 0;
  /** What is on screen; stays there while more pages load. */
  private _shownProps: UniversalGanttProps | undefined;
  /** The dataset's records behind _shownProps, with and without a row. */
  private _shownIds: ReadonlySet<string> = new Set();
  private _destroyed = false;
  /** Entity metadata for bar colours, asked once per entity and attribute. */
  private _metadata = new Map<string, Promise<ComponentFramework.PropertyHelper.EntityMetadata>>();
  /** A colour lookup failed: logged once, and asked again on the next updateView. */
  private _metadataFailed = false;

  constructor() {
    this.handleViewModeChange = this.handleViewModeChange.bind(this);
    this.generateColorTheme = this.generateColorTheme.bind(this);
    this.getReportTitle = this.getReportTitle.bind(this);
  }

  public init(
    context: HostContext,
    notifyOutputChanged: () => void,
    state: ComponentFramework.Dictionary,
    container: HTMLDivElement
  ) {
    // Need to track container resize so that control could get the available width. The available height won't be provided even this is true
    context.mode.trackContainerResize(true);
    this._container = container;
    this._viewMode = readSettings(context.parameters).viewMode;
    this._crmUserTimeOffset =
      context.userSettings.getTimeZoneOffsetMinutes(new Date()) +
      new Date().getTimezoneOffset();
    const { paging } = context.parameters.entityDataSet;
    this._hostPageSize = paging.pageSize;
    paging.setPageSize(MAX_RECORDS);
  }

  public updateView(context: HostContext): void {
    this._context = context;
    void this.loadAndRender(false);
  }

  /**
   * Draws this updateView and asks for the records still missing (ADR-011).
   * The first page is drawn at once; after that the chart keeps what it shows
   * until everything has arrived, so rows and the time scale move only once.
   */
  private async loadAndRender(timedOut: boolean): Promise<void> {
    try {
      await this.loadStep(timedOut);
    } catch (e) {
      console.error(e);
      this.showFailure();
    }
  }

  private async loadStep(timedOut: boolean): Promise<void> {
    const step = this.pagingStep(timedOut);
    if (step.status === "loading" && this.canKeepShownRows()) {
      this._renderRun++;
      this.drawShown("loading");
      this.perform(step);
    } else if (step.action === "none") {
      this._paging = step.memory;
      await this.updateViewAsync(this._context, step.status);
    } else if (await this.updateViewAsync(this._context, step.status)) {
      // Decided again: the dataset may have changed while the page was drawn.
      // If a newer updateView took over, that one asks instead.
      this.perform(this.pagingStep(timedOut));
    }
  }

  private pagingStep(timedOut: boolean): PagingStep {
    const { loading, paging, sortedRecordIds } = this._context.parameters.entityDataSet;
    if (!loading && paging.hasNextPage && this._firstPartialPage === undefined) {
      this._firstPartialPage = sortedRecordIds.length;
    }
    return nextPagingStep(
      this._paging,
      {
        loading,
        hasNextPage: paging.hasNextPage,
        hasPreviousPage: paging.hasPreviousPage,
        ids: sortedRecordIds,
        total: paging.totalResultCount,
      },
      timedOut
    );
  }

  /** Whether the rows on screen still stand for the dataset's (not another view's). */
  private canKeepShownRows(): boolean {
    const shown = this._shownProps;
    if (!shown || shown.rows.length === 0) {
      return false;
    }
    const { loading, sortedRecordIds: ids } = this._context.parameters.entityDataSet;
    return loading || ids.length === 0 || this._shownIds.has(ids[0]);
  }

  /** Remembers the step and performs its action, with nothing in between. */
  private perform(step: PagingStep): void {
    this._paging = step.memory;
    this.requestPage(step.action);
  }

  /** Performs a paging action; the host answers with another updateView. */
  private requestPage(action: PagingAction): void {
    if (this._destroyed || action === "none") {
      return;
    }
    window.clearTimeout(this._pagingTimer);
    this._pagingTimer = window.setTimeout(() => this.onPagingTimeout(), PAGING_TIMEOUT_MS);
    const dataset = this._context.parameters.entityDataSet;
    if (action === "resize") {
      dataset.paging.setPageSize(MAX_RECORDS);
      dataset.refresh();
    } else if (action === "next") {
      dataset.paging.loadNextPage();
    } else {
      dataset.paging.loadExactPage(1);
    }
  }

  /** No answer in time: move on, unless the host is still loading or already answered. */
  private onPagingTimeout(): void {
    if (this._destroyed || this._paging.pending === null) {
      return;
    }
    if (this._context.parameters.entityDataSet.loading) {
      this._pagingTimer = window.setTimeout(() => this.onPagingTimeout(), PAGING_TIMEOUT_MS);
      return;
    }
    void this.loadAndRender(true);
  }

  /** Draws the rows already on screen again, with another status. */
  private drawShown(loadStatus: LoadStatus): void {
    if (!this._shownProps || this._destroyed) {
      return;
    }
    try {
      this.draw({ ...this._shownProps, loadStatus });
    } catch (e) {
      console.error(e);
    }
  }

  /** The user must never be left with an empty space and no reason. */
  private showFailure(): void {
    if (this._shownProps) {
      // The rows on screen are not the full list, and nothing more is coming.
      this.drawShown("partial");
    } else {
      this.drawMessage(this._context.resources.getString("Chart_Error"));
    }
  }

  /** A text instead of the chart. */
  private drawMessage(text: string): void {
    if (!this._destroyed) {
      ReactDOM.render(React.createElement(ChartMessage, { text }), this._container);
      this._shownProps = undefined;
    }
  }

  private draw(props: UniversalGanttProps): void {
    ReactDOM.render(React.createElement(UniversalGantt, props), this._container);
    this._shownProps = props;
  }

  /**
   * Builds the rows and draws the chart. False when a newer updateView took
   * over meanwhile (or the control is gone), so this one must do nothing more.
   */
  private async updateViewAsync(
    context: HostContext,
    loadStatus: LoadStatus
  ): Promise<boolean> {
    const run = ++this._renderRun;
    this._dataSet = context.parameters.entityDataSet;
    //Columns retrieve
    const columns = columnsOf(this._dataSet);
    const nameField = columns.find((c) => c.alias === this._displayNameStr);
    const startField = columns.find((c) => c.alias === this._scheduledStartStr);
    const endField = columns.find((c) => c.alias === this._scheduledEndStr);
    const progressField = columns.find((c) => c.alias === this._progressStr);
    if (!nameField || !startField || !endField) {
      // While loading, the column list can be incomplete, or still empty.
      if (!this._dataSet.loading && columns.length > 0) {
        const missing = Object.entries({ Title: nameField, Start: startField, End: endField })
          .filter(([, field]) => !field)
          .map(([name]) => name);
        this.drawMessage(`Gantt: choose a column for ${missing.join(", ")} in the control's configuration, and check that the view has it.`);
      }
      return true;
    }

    try {
      const settings = readSettings(context.parameters);
      const rows = await this.generateRows(
        context,
        this._dataSet,
        !!progressField
      );

      // A newer updateView started while this one awaited: it draws instead.
      if (run !== this._renderRun || this._destroyed) {
        return false;
      }
      const listCellWidth = settings.listCellWidth > 0 ? `${settings.listCellWidth}px` : "";
      //header display names
      const recordDisplayName = settings.recordName || nameField.displayName;
      const startDisplayName = settings.startName || startField.displayName;
      const endDisplayName = settings.endName || endField.displayName;
      const progressFieldName = progressField ? progressField.name : "";
      const progressDisplayName =
        settings.progressName || (progressField ? progressField.displayName : "");

      //height setup
      let ganttHeight: number | undefined;
      if (context.mode.allocatedHeight !== -1) {
        ganttHeight = context.mode.allocatedHeight - 15;
      } else if (!settings.isSubgrid) {
        const measured = this._container.offsetHeight - 100;
        // Less is our own toolbar or empty message, not room the host gives.
        ganttHeight = measured >= MIN_MEASURED_HEIGHT ? measured : undefined;
      }

      const extra = this.getExtraColumns(context, this._dataSet);
      const styleRules = this.getRowStyleRules(context, this._dataSet);
      const ids = new Set(this._dataSet.sortedRecordIds);
      //create gantt
      this.draw({
        context,
        rows,
        ganttHeight,
        maxVisibleRows: hostRowCount(this._firstPartialPage, this._hostPageSize, rows.length),
        loadedCount: ids.size,
        loadStatus,
        recordDisplayName,
        startDisplayName,
        endDisplayName,
        progressDisplayName,
        startFieldName: startField.name,
        endFieldName: endField.name,
        progressFieldName: progressFieldName,
        listCellWidth: listCellWidth,
        timeStep: settings.timeStep,
        rowHeight: settings.rowHeight,
        headerHeight: settings.headerHeight,
        isProgressing: !!progressField,
        viewMode: this._viewMode,
        includeTime: settings.includeTime,
        locale: UI_LOCALE,
        rtl: context.userSettings.isRTL,
        crmUserTimeOffset: this._crmUserTimeOffset,
        fontSize: settings.fontSize,
        columnWidthQuarter: settings.columnWidthQuarter,
        columnWidthHalf: settings.columnWidthHalf,
        columnWidthDay: settings.columnWidthDay,
        columnWidthWeek: settings.columnWidthWeek,
        columnWidthMonth: settings.columnWidthMonth,
        onViewChange: this.handleViewModeChange,
        getReportTitle: this.getReportTitle,
        extraColumns: extra.columns,
        extraCellTexts: this.getExtraCellTexts(this._dataSet, extra.columns),
        rowStyles: this.getRowStyles(this._dataSet, styleRules),
        configMessages: settings.messages.concat(extra.messages, styleRules.messages),
        extraColumnsKey: extra.ganttKey,
        initialPosition: settings.initialPosition,
        widthsKey: this.getWidthsKey(this._dataSet),
        controlWidth: this._container.offsetWidth,
      });
      this._shownIds = ids;
    } catch (e) {
      console.error(e);
      if (run === this._renderRun && loadStatus !== "loading") {
        this.showFailure();
      }
    }
    return run === this._renderRun && !this._destroyed;
  }

  /**
   * The extra columns for this updateView. Re-validates only when the config,
   * the dataset's columns or listCellWidth change; otherwise returns the same
   * object, so resize and refresh stay cheap and the <Gantt> key is stable.
   * Issues are logged once per change, not on every updateView.
   */
  private getExtraColumns(
    context: HostContext,
    dataset: DataSet
  ): ResolvedExtraColumns {
    // While loading, the column list can be incomplete and would report false
    // "unknown column" issues, so keep the last result. This guard covers
    // extra-column validation only; the rest of updateView is unchanged.
    if (dataset.loading) {
      return this._extraColumns?.result ?? NO_EXTRA_COLUMNS;
    }
    const { extraColumns: raw, listCellWidth: defaultWidthPx } = readSettings(context.parameters);
    const available = columnsOf(dataset);
    const key = extraColumnsCacheKey(raw, available, defaultWidthPx);
    if (this._extraColumns?.key === key) {
      return this._extraColumns.result;
    }
    const { columns, issues } = resolveExtraColumns(raw, available, {
      defaultWidthPx,
    });
    const messages = issues.map(describeIssue);
    messages.forEach((message) => console.warn(message));
    const result: ResolvedExtraColumns =
      columns.length === 0 && messages.length === 0
        ? NO_EXTRA_COLUMNS
        : { columns, messages, ganttKey: extraColumnsGanttKey(columns) };
    this._extraColumns = { key, result };
    return result;
  }

  /**
   * Formatted texts of the extra columns per record id. Nothing is read when
   * there are no extra columns. A record whose getFormattedValue throws gets
   * empty cells instead of failing the whole chart.
   */
  private getExtraCellTexts(
    dataset: DataSet,
    columns: readonly ExtraColumnDef[]
  ): ReadonlyMap<string, readonly string[]> {
    if (columns.length === 0) {
      return NO_CELL_TEXTS;
    }
    const { cells, failedIds } = buildCellTextMap(
      dataset.sortedRecordIds,
      (id) => dataset.records[id],
      columns
    );
    if (failedIds.length > 0) {
      console.warn(
        `Extra columns: reading values failed for ${failedIds.length} record(s); their extra cells are empty.`,
        failedIds
      );
    }
    return cells;
  }

  /**
   * The row-style rules for this updateView; cached and guarded while loading
   * exactly like getExtraColumns, and logged once per change.
   */
  private getRowStyleRules(
    context: HostContext,
    dataset: DataSet
  ): RowStylesResult {
    if (dataset.loading) {
      return this._rowStyles?.result ?? NO_ROW_STYLE_RULES;
    }
    const raw = readSettings(context.parameters).rowStyles;
    const available = columnsOf(dataset);
    const key = extraColumnsCacheKey(raw, available, 0);
    if (this._rowStyles?.key !== key) {
      const result = resolveRowStyles(raw, available);
      result.messages.forEach((message) => console.warn(message));
      this._rowStyles = { key, result };
    }
    return this._rowStyles.result;
  }

  /** Highlights per record id. Nothing is read when there are no rules. */
  private getRowStyles(
    dataset: DataSet,
    { rules }: RowStylesResult
  ): ReadonlyMap<string, RowStyle> {
    if (rules.length === 0) {
      return NO_ROW_STYLES;
    }
    const { styles, failedIds } = buildRowStyleMap(
      dataset.sortedRecordIds,
      (id) => dataset.records[id],
      rules
    );
    if (failedIds.length > 0) {
      console.warn(
        `Row styles: reading values failed for ${failedIds.length} record(s); they are not highlighted.`,
        failedIds
      );
    }
    return styles;
  }

  /**
   * The view's tasks as tree rows (ADR-010): siblings by start, parents
   * before children, with depth and hasChildren. Tasks on a parent cycle are
   * still each shown once; the cycle is logged once per control instance.
   */
  private async generateRows(
    context: HostContext,
    dataset: ComponentFramework.PropertyTypes.DataSet,
    isProgressing: boolean
  ): Promise<readonly HierarchyRow<TaskNode>[]> {
    const nodes = await this.generateTaskNodes(context, dataset, isProgressing);
    const { rows, cycleIds } = buildHierarchy(nodes);
    const warning = cycleWarning(cycleIds);
    if (warning !== undefined && !this._cycleWarningShown) {
      this._cycleWarningShown = true;
      console.warn(warning);
    }
    return rows;
  }

  /**
   * One TaskNode per record that has a name, start and end, in view order.
   * Per record: read fields -> colour theme -> skip if incomplete -> build.
   * The theme is generated BEFORE the skip check, so a skipped record still
   * costs its metadata call (existing behaviour, pinned by
   * index.characterization.test.ts).
   */
  private async generateTaskNodes(
    context: HostContext,
    dataset: ComponentFramework.PropertyTypes.DataSet,
    isProgressing: boolean
  ): Promise<TaskNode[]> {
    const settings = readSettings(context.parameters);
    const themes: EntityColorTheme[] = [];
    if (this._metadataFailed) {
      this._metadataFailed = false;
      this._metadata.clear();
    }
    const optionColum = columnsOf(dataset).find(
      (c) => c.alias == this._displayColorOption
    );
    const optionLogicalName = optionColum ? optionColum.name : "";
    // Parents are matched among the records the view renders (sortedRecordIds),
    // not dataset.records: first wins in view order, and a record outside the
    // view is never linked as a parent.
    const recordIdsByNormalized = indexRecordIds(dataset.sortedRecordIds);
    const nodes: TaskNode[] = [];
    const failures: unknown[] = [];
    // A Set: pages that overlap must not show a task twice.
    for (const recordId of Array.from(new Set(dataset.sortedRecordIds))) {
      const record: DataSetRecord | undefined = dataset.records[recordId];
      // The host may list an id before its record has arrived.
      if (!record) continue;
      try {
        const fields = this.readTaskFields(settings, record, isProgressing);
        const entName = getEntityName(record, dataset);
        const theme = await this.colorThemeFor(context, settings, entName, fields, optionLogicalName, themes);
        if (!isComplete(fields)) continue;
        const parentId =
          resolveParentRecordId(fields.parentValue, recordIdsByNormalized) ?? null;
        const task = withDrawableEnd(this.buildTask(record, fields, theme, settings.readOnly));
        nodes.push({ id: task.id, parentId, task });
      } catch (e) {
        failures.push(e);
      }
    }
    this.reportFailures(failures, nodes.length);
    return nodes;
  }

  /** One bad record costs its row, not the chart; with no row left, it is a failure. */
  private reportFailures(failures: readonly unknown[], rowCount: number): void {
    if (failures.length === 0) {
      return;
    }
    if (rowCount === 0) {
      throw failures[0];
    }
    console.error(`Gantt: ${failures.length} record(s) could not be read and are not shown.`, failures[0]);
  }

  /** The values generateTaskNodes needs from one record. */
  private readTaskFields(
    settings: Settings,
    record: DataSetRecord,
    isProgressing: boolean
  ): TaskFields {
    return {
      name: <string>record.getValue(this._displayNameStr),
      start: <string>record.getValue(this._scheduledStartStr),
      end: <string>record.getValue(this._scheduledEndStr),
      progress: isProgressing ? Number(record.getValue(this._progressStr)) : 0,
      taskType: this.getTaskType(
        <string>record.getValue(this._taskTypeOption),
        settings.taskTypes
      ),
      parentValue: record.getValue(this._parentRecordStr),
      colorText: <string>record.getValue(this._displayColorText),
      optionValue: <string>record.getValue(this._displayColorOption),
    };
  }

  /**
   * The colour theme for a record's entity: cached per entity in `themes`,
   * except that a record with its own colour (text, or an option column bound)
   * always gets a freshly generated theme, which is appended to `themes`.
   */
  private async colorThemeFor(
    context: HostContext,
    settings: Settings,
    entName: string | undefined,
    fields: TaskFields,
    optionLogicalName: string,
    themes: EntityColorTheme[]
  ): Promise<EntityColorTheme> {
    let entityColorTheme = themes.find(
      (e) => e.entityLogicalName === entName
    );

    if (!entityColorTheme || fields.colorText || optionLogicalName) {
      entityColorTheme = await this.generateColorTheme(
        context,
        settings,
        entName,
        fields.colorText,
        fields.optionValue,
        optionLogicalName
      );
      themes.push(entityColorTheme);
    }
    return entityColorTheme;
  }

  /**
   * The Gantt task for one record. It carries no parent link: the tree is
   * built and rendered by us (ADR-010), so no project grouping (D2), no
   * hideChildren and no parent -> dependency arrows (D1).
   */
  private buildTask(
    record: DataSetRecord,
    fields: TaskFields,
    entityColorTheme: EntityColorTheme,
    isDisabled: boolean
  ): Task {
    const { name, start, end, progress, taskType } = fields;
    try {
      const taskId = record.getRecordId();
      const task: Task = {
        id: taskId,
        name,
        start: new Date(
          new Date(start).getTime() + this._crmUserTimeOffset * 60000
        ),
        end: new Date(
          new Date(end).getTime() + this._crmUserTimeOffset * 60000
        ),
        progress: progress,
        type: taskType,
        isDisabled: isDisabled,
        styles: { ...entityColorTheme },
      };
      return task;
    } catch (e) {
      throw new Error(
        `Create task error. Record id: ${record.getRecordId()}, name: ${name}, start time: ${start}, end time: ${end}, progress: ${progress}. Error text ${e}`
      );
    }
  }

  private async generateColorTheme(
    context: HostContext,
    settings: Settings,
    entName: string | undefined,
    colorText: string,
    optionValue: string,
    optionLogicalName: string
  ) {
    let entityColor = this._defaultEntityColor;
    //Model App
    if (context.mode.allocatedHeight === -1 && !colorText && entName) {
      entityColor = await this.metadataColor(context, entName, optionValue, optionLogicalName);
    } else if (colorText) {
      //Get by Text Color
      entityColor = colorText;
    }

    const colors = generate(entityColor);
    const backgroundColor = settings.backgroundColor || colors[2];
    const backgroundSelectedColor = settings.backgroundSelectedColor || colors[3];
    const progressColor = settings.progressColor || colors[4];
    const progressSelectedColor = settings.progressSelectedColor || colors[5];

    return {
      entityLogicalName: entName,
      backgroundColor: backgroundColor,
      backgroundSelectedColor: backgroundSelectedColor,
      progressColor: progressColor,
      progressSelectedColor: progressSelectedColor,
    };
  }

  /**
   * The colour of the record's option, or of its entity. A failed lookup costs
   * the colour, never the chart.
   */
  private async metadataColor(
    context: HostContext,
    entName: string,
    optionValue: string,
    optionLogicalName: string
  ): Promise<string> {
    try {
      if (!optionValue) {
        return (await this.entityMetadata(context, entName, "EntityColor"))["EntityColor"] || this._defaultEntityColor;
      }
      const result = await this.entityMetadata(context, entName, optionLogicalName);
      const attributes: Xrm.EntityMetadata.AttributesCollection = result["Attributes"];
      const options = attributes.getByName(optionLogicalName).attributeDescriptor.OptionSet;
      return options.find((o) => o.Value === +optionValue)?.Color || this._defaultEntityColor;
    } catch (e) {
      if (!this._metadataFailed) {
        this._metadataFailed = true;
        console.error("Gantt: reading bar colours failed; the default colour is used.", e);
      }
      return this._defaultEntityColor;
    }
  }

  private entityMetadata(
    context: HostContext,
    entName: string,
    attribute: string
  ): Promise<ComponentFramework.PropertyHelper.EntityMetadata> {
    const key = `${entName}|${attribute}`;
    let metadata = this._metadata.get(key);
    if (metadata === undefined) {
      metadata = withTimeout(context.utils.getEntityMetadata(entName, [attribute]), METADATA_TIMEOUT_MS);
      this._metadata.set(key, metadata);
    }
    return metadata;
  }

  private getTaskType(taskTypeOption: string, taskTypes: Settings["taskTypes"]): TaskType {
    return taskTypeOption ? taskTypes[taskTypeOption] : this._defaultTaskType;
  }

  /**
   * The print report's heading, read only when the user prints (never in
   * updateView): the project name when the view has the klein_projectid
   * column and every loaded row shares one project, else the view title
   * (e.g. the Active Projects view). Read-only.
   */
  private getReportTitle(): string {
    const dataset = this._dataSet;
    const hasProject = columnsOf(dataset).some((c) => c.name === PROJECT_COLUMN);
    const names = dataset.sortedRecordIds.map((id) =>
      hasProject ? dataset.records[id]?.getFormattedValue(PROJECT_COLUMN) || null : null
    );
    return reportTitle(names, dataset.getTitle());
  }

  /** The view whose column widths to remember; null where the host does not tell. */
  private getWidthsKey(dataset: DataSet): string | null {
    try {
      return widthsStorageKey(dataset.getTargetEntityType(), dataset.getViewId());
    } catch {
      // Not every host has both: widths then last while the page is open.
      return null;
    }
  }

  private handleViewModeChange(viewMode: ViewMode) {
    this._viewMode = viewMode;
  }

  /**
   * It is called by the framework prior to a control receiving new data.
   * @returns an object based on nomenclature defined in manifest, expecting object[s] for property marked as “bound” or “output”
   */
  public getOutputs(): IOutputs {
    return {};
  }

  /**
   * Called when the control is to be removed from the DOM tree. Controls should use this call for cleanup.
   * i.e. cancelling any pending remote calls, removing listeners, etc.
   */
  public destroy(): void {
    this._destroyed = true;
    window.clearTimeout(this._pagingTimer);
    ReactDOM.unmountComponentAtNode(this._container);
  }
}

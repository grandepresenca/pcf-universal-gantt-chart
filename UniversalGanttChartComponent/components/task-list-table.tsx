import * as React from "react";
import { Task } from "gantt-task-react";
import { useGanttDisplayContext } from "./gantt-display-context";
import { useExtraColumnsContext } from "./extra-columns-context";
import { HierarchyRowInfo, useHierarchyContext } from "./hierarchy-context";
import { ExtraColumnDef, isRightAlignedKind } from "../columns";
import { useRowStylesContext } from "./row-styles-context";
import { expanderSymbol, indentPx } from "../list-layout";
import { RowStyle } from "../row-styles";

/** Props gantt-task-react passes to a custom TaskListTable. */
export interface TaskListTableProps {
  rowHeight: number;
  rowWidth: string;
  fontFamily: string;
  fontSize: string;
  locale: string;
  tasks: Task[];
  selectedTaskId: string;
  setSelectedTask: (taskId: string) => void;
  /** Passed by the library; unused: the tree's expander state is ours (HierarchyContext). */
  onExpanderClick: (task: Task) => void;
}

/** A task missing from the tree (should not happen) renders as a childless root. */
const NOT_IN_TREE: HierarchyRowInfo = { depth: 0, hasChildren: false };

/**
 * The ▼/▶ toggle for rows with loaded children; an empty spacer otherwise.
 * Click, Enter or Space toggles without selecting the row (the row's own
 * click selects). Exported for tests: it takes plain props, no context.
 */
export function ExpanderToggle({
  hasChildren,
  collapsed,
  onToggle,
}: {
  hasChildren: boolean;
  collapsed: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const glyph = expanderSymbol(hasChildren, collapsed);
  if (!glyph) {
    return <div className="Gantt-Task-List_Cell__Empty-Expander"></div>;
  }
  return (
    <div
      className="Gantt-Task-List_Cell__Expander"
      role="button"
      tabIndex={0}
      aria-expanded={!collapsed}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onToggle();
        }
      }}
    >
      {glyph}
    </div>
  );
}

/** Indentation for the row's depth: a fixed-width spacer, not cell padding. */
function IndentSpacer({ width }: { width: number }): React.ReactElement | null {
  if (width === 0) {
    return null;
  }
  return (
    <span
      className="Gantt-Task-List_Indent"
      style={{ width, minWidth: width, flexShrink: 0 }}
      aria-hidden="true"
    />
  );
}

function NameCell({
  task,
  rowWidth,
}: {
  task: Task;
  rowWidth: string;
}): React.ReactElement {
  const { onOpenRecord } = useGanttDisplayContext();
  const { rows, collapsed, toggle } = useHierarchyContext();
  const row = rows.get(task.id) ?? NOT_IN_TREE;
  return (
    <div
      className="Gantt-Task-List_Cell"
      style={{
        minWidth: rowWidth,
        maxWidth: rowWidth,
      }}
      title={task.name}
    >
      <div className="Gantt-Task-List_Name-Container">
        <IndentSpacer width={indentPx(row.depth, rowWidth)} />
        <ExpanderToggle
          hasChildren={row.hasChildren}
          collapsed={collapsed.has(task.id)}
          onToggle={() => toggle(task.id)}
        />
        <div
          className="Gantt-Task-List_Cell__Link"
          onClick={() => onOpenRecord(task)}
        >
          {task.name}
        </div>
      </div>
    </div>
  );
}

function DateCell({
  rowWidth,
  text,
}: {
  rowWidth: string;
  text: string;
}): React.ReactElement {
  return (
    <div
      className="Gantt-Task-List_Cell"
      style={{
        minWidth: rowWidth,
        maxWidth: rowWidth,
      }}
      title={text}
    >
      &nbsp;{text}
    </div>
  );
}

function ExtraCell({
  column,
  text,
}: {
  column: ExtraColumnDef;
  text: string;
}): React.ReactElement {
  const width = `${column.widthPx}px`;
  const rightAligned = isRightAlignedKind(column.kind);
  // The non-breaking space pads the aligned edge without changing the width.
  return (
    <div
      className={
        rightAligned
          ? "Gantt-Task-List_Cell Gantt-Task-List_Cell__Right"
          : "Gantt-Task-List_Cell"
      }
      style={{ minWidth: width, maxWidth: width }}
      title={text}
    >
      {rightAligned ? <>{text}&nbsp;</> : <>&nbsp;{text}</>}
    </div>
  );
}

/** The row's cells in display order: Title, Start, End and the extra columns. */
function ListCells({ task, rowWidth }: { task: Task; rowWidth: string }): React.ReactElement {
  const { includeTime, formatDateShort } = useGanttDisplayContext();
  const { layout, cellTexts } = useExtraColumnsContext();
  const texts = cellTexts.get(task.id);
  return (
    <>
      {layout.map((item) => {
        switch (item.type) {
          case "title":
            return <NameCell key="#title" task={task} rowWidth={rowWidth} />;
          case "start":
            return <DateCell key="#start" rowWidth={rowWidth} text={formatDateShort(task.start, includeTime)} />;
          case "end":
            return <DateCell key="#end" rowWidth={rowWidth} text={formatDateShort(task.end, includeTime)} />;
          case "extra":
            return <ExtraCell key={item.column.name} column={item.column} text={texts?.[item.textIndex] ?? ""} />;
        }
      })}
    </>
  );
}

/** The row's inline style; a highlight's background wins over the zebra stripe. */
function rowCss(rowHeight: number, style: RowStyle | undefined): React.CSSProperties {
  return {
    height: rowHeight,
    fontWeight: style?.bold ? "bold" : undefined,
    backgroundColor: style?.background ?? undefined,
  };
}

function TaskListRow({
  task,
  rowHeight,
  rowWidth,
  isSelected,
  setSelectedTask,
}: {
  task: Task;
  rowHeight: number;
  rowWidth: string;
  isSelected: boolean;
  setSelectedTask: (taskId: string) => void;
}): React.ReactElement {
  const rowStyles = useRowStylesContext();
  return (
    <div
      className="Gantt-Task-List_Row"
      style={rowCss(rowHeight, rowStyles.get(task.id))}
      onClick={() => setSelectedTask(isSelected ? "" : task.id)}
    >
      <div className="Gantt-Task-List_Cell">
        <div
          className={
            isSelected
              ? "Gantt-Task-List-Checkbox__Checked"
              : "Gantt-Task-List-Checkbox"
          }
        ></div>
      </div>
      <ListCells task={task} rowWidth={rowWidth} />
    </div>
  );
}

/**
 * The library re-renders the list on every wheel step and passes new callbacks
 * each time; only these props change what the list shows. setSelectedTask may
 * be skipped: it depends on the tasks and the selection, which are compared.
 */
export function sameList(a: TaskListTableProps, b: TaskListTableProps): boolean {
  return (
    a.tasks === b.tasks &&
    a.selectedTaskId === b.selectedTaskId &&
    a.rowHeight === b.rowHeight &&
    a.rowWidth === b.rowWidth &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize
  );
}

const TaskRows = React.memo(function TaskRows({
  rowHeight,
  rowWidth,
  tasks,
  fontFamily,
  fontSize,
  selectedTaskId,
  setSelectedTask,
}: TaskListTableProps): React.ReactElement {
  return (
    <div
      className="Gantt-Task-List_Wrapper"
      style={{
        fontFamily: fontFamily,
        fontSize: fontSize,
      }}
    >
      {tasks.map((t) => (
        <TaskListRow
          key={`${t.id}row`}
          task={t}
          rowHeight={rowHeight}
          rowWidth={rowWidth}
          isSelected={selectedTaskId === t.id}
          setSelectedTask={setSelectedTask}
        />
      ))}
    </div>
  );
}, sameList);

/** A plain component, because <Gantt> calls for one; the memo is inside. */
export function TaskListTable(props: TaskListTableProps): React.ReactElement {
  return <TaskRows {...props} />;
}

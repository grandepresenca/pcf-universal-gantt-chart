import * as React from "react";
import { useGanttDisplayContext } from "./gantt-display-context";
import { useExtraColumnsContext } from "./extra-columns-context";
import { columnAlignment } from "../columns";
import { SizedColumn } from "../column-widths";
import { ResizeHandle } from "./column-resize";

/** Props gantt-task-react passes to a custom TaskListHeader. */
export interface TaskListHeaderProps {
  headerHeight: number;
  /** The list's total width (see UniversalGantt); each column has its own. */
  rowWidth: string;
  fontFamily: string;
  fontSize: string;
}

function HeaderSeparator({
  headerHeight,
  marginTopRatio,
}: {
  headerHeight: number;
  marginTopRatio: number;
}): React.ReactElement {
  return (
    <div
      className="Gantt-Table_Header-Separator"
      style={{
        height: headerHeight * 0.5,
        marginTop: headerHeight * marginTopRatio,
      }}
    />
  );
}

/** One column's header; a long label truncates instead of widening it. */
function HeaderCell({ column, label }: { column: SizedColumn; label: string }): React.ReactElement {
  const { item } = column;
  const width = `${column.widthPx}px`;
  const centered = item.type === "extra" && columnAlignment(item.column.kind) === "center";
  return (
    <div
      className="Gantt-Table_Header-Item Gantt-Table_Header-Item__Sized"
      style={{ minWidth: width, maxWidth: width, textAlign: centered ? "center" : undefined }}
      title={label}
    >
      {!centered && <>&nbsp;</>}
      {label}
      <ResizeHandle column={column} label={label} />
    </div>
  );
}

/** Every header cell in display order, each after its separator. */
function HeaderCells({ headerHeight }: { headerHeight: number }): React.ReactElement {
  const { recordDisplayName, startDisplayName, endDisplayName } = useGanttDisplayContext();
  const { columns } = useExtraColumnsContext();
  const labels = { title: recordDisplayName, start: startDisplayName, end: endDisplayName };
  return (
    <>
      {columns.map((column) => {
        const { item } = column;
        return (
          <React.Fragment key={column.key}>
            <HeaderSeparator
              headerHeight={headerHeight}
              marginTopRatio={item.type === "title" || item.type === "start" ? 0.2 : 0.25}
            />
            <HeaderCell column={column} label={item.type === "extra" ? item.column.label : labels[item.type]} />
          </React.Fragment>
        );
      })}
    </>
  );
}

export function TaskListHeader({
  headerHeight,
  fontFamily,
  fontSize,
}: TaskListHeaderProps): React.ReactElement {
  return (
    <div
      className="Gantt-Table"
      style={{
        fontFamily: fontFamily,
        fontSize: fontSize,
      }}
    >
      <div
        className="Gantt-Table_Header"
        style={{
          height: headerHeight - 2,
        }}
      >
        <div className="Gantt-Table_Header-Item Gantt-Header_Select__Icon" />
        <HeaderCells headerHeight={headerHeight} />
      </div>
    </div>
  );
}

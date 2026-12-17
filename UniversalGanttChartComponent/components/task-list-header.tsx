import * as React from "react";
import { useGanttDisplayContext } from "./gantt-display-context";
import { useExtraColumnsContext } from "./extra-columns-context";
import { ExtraColumnDef, columnAlignment } from "../columns";

/** Props gantt-task-react passes to a custom TaskListHeader. */
export interface TaskListHeaderProps {
  headerHeight: number;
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

function HeaderCell({
  rowWidth,
  label,
}: {
  rowWidth: string;
  label: string;
}): React.ReactElement {
  return (
    <div
      className="Gantt-Table_Header-Item"
      style={{
        minWidth: rowWidth,
      }}
    >
      &nbsp;{label}
    </div>
  );
}

/** An extra column's header; a long label truncates instead of widening it. */
function ExtraHeaderCell({ column }: { column: ExtraColumnDef }): React.ReactElement {
  const width = `${column.widthPx}px`;
  const centered = columnAlignment(column.kind) === "center";
  return (
    <div
      className="Gantt-Table_Header-Item Gantt-Table_Header-Item__Extra"
      style={{ minWidth: width, maxWidth: width, textAlign: centered ? "center" : undefined }}
      title={column.label}
    >
      {!centered && <>&nbsp;</>}
      {column.label}
    </div>
  );
}

/** Every header cell in display order, each after its separator. */
function HeaderCells({
  headerHeight,
  rowWidth,
}: {
  headerHeight: number;
  rowWidth: string;
}): React.ReactElement {
  const { recordDisplayName, startDisplayName, endDisplayName } = useGanttDisplayContext();
  const { layout } = useExtraColumnsContext();
  const labels = { title: recordDisplayName, start: startDisplayName, end: endDisplayName };
  return (
    <>
      {layout.map((item) => (
        <React.Fragment key={item.type === "extra" ? item.column.name : `#${item.type}`}>
          <HeaderSeparator
            headerHeight={headerHeight}
            marginTopRatio={item.type === "title" || item.type === "start" ? 0.2 : 0.25}
          />
          {item.type === "extra" ? (
            <ExtraHeaderCell column={item.column} />
          ) : (
            <HeaderCell rowWidth={rowWidth} label={labels[item.type]} />
          )}
        </React.Fragment>
      ))}
    </>
  );
}

export function TaskListHeader({
  headerHeight,
  fontFamily,
  fontSize,
  rowWidth,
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
        <HeaderCells headerHeight={headerHeight} rowWidth={rowWidth} />
      </div>
    </div>
  );
}

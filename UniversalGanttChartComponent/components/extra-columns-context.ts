import * as React from "react";
import { SizedColumn } from "../column-widths";

/**
 * The list's columns in display order and the extra columns' cell texts (fork customization
 * #2), for TaskListHeader and TaskListTable.
 *
 * Kept apart from GanttDisplayContext on purpose: cellTexts changes on every
 * data update, while the display context (read by the tooltip) is stable.
 */
export interface ExtraColumnsContextValue {
  /** Title, Start, End and the extra columns, in display order, with their widths. */
  readonly columns: readonly SizedColumn[];
  /** Record id -> formatted texts; a column's text is at its textIndex. */
  readonly cellTexts: ReadonlyMap<string, readonly string[]>;
}

export const ExtraColumnsContext =
  React.createContext<ExtraColumnsContextValue | null>(null);
ExtraColumnsContext.displayName = "ExtraColumnsContext";

/** Reads the extra-columns context; throws if rendered outside its provider. */
export function useExtraColumnsContext(): ExtraColumnsContextValue {
  const value = React.useContext(ExtraColumnsContext);
  if (value === null) {
    throw new Error(
      "ExtraColumnsContext is missing: TaskListHeader and TaskListTable must render inside ExtraColumnsContext.Provider (UniversalGantt)."
    );
  }
  return value;
}

import * as React from "react";
import { RowStyle } from "../row-styles";

/** Record id -> highlight, for TaskListTable. Rows without one are absent. */
export type RowStylesContextValue = ReadonlyMap<string, RowStyle>;

export const RowStylesContext =
  React.createContext<RowStylesContextValue | null>(null);
RowStylesContext.displayName = "RowStylesContext";

/** Reads the row styles; throws if rendered outside its provider. */
export function useRowStylesContext(): RowStylesContextValue {
  const value = React.useContext(RowStylesContext);
  if (value === null) {
    throw new Error(
      "RowStylesContext is missing: TaskListTable must render inside RowStylesContext.Provider (UniversalGantt)."
    );
  }
  return value;
}

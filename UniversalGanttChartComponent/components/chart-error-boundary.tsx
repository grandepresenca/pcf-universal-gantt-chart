import * as React from "react";

interface Props {
  /** Shown instead of the chart when drawing it failed. */
  readonly message: string;
  /** Another value (other data, another scale) draws the chart again. */
  readonly resetKey: unknown;
}

interface State {
  readonly failed: boolean;
  /** The resetKey of the last render. */
  readonly resetKey: unknown;
}

/** What the user sees when there is no chart to show. */
export function ChartMessage({ text }: { text: string }): React.ReactElement {
  return (
    <div className="Gantt-Empty" role="alert">
      {text}
    </div>
  );
}

/**
 * Without this, an error while drawing makes React remove the whole control:
 * the user sees an empty space and nobody knows why. React logs the error.
 */
export class ChartErrorBoundary extends React.Component<Props, State> {
  public state: State = { failed: false, resetKey: this.props.resetKey };

  public static getDerivedStateFromError(): Pick<State, "failed"> {
    return { failed: true };
  }

  /** In the same render, not after it: the timeline's position looks for the chart then. */
  public static getDerivedStateFromProps({ resetKey }: Props, state: State): State | null {
    return resetKey === state.resetKey ? null : { failed: false, resetKey };
  }

  public render(): React.ReactNode {
    return this.state.failed ? <ChartMessage text={this.props.message} /> : this.props.children;
  }
}

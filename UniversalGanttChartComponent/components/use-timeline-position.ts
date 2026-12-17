import * as React from "react";
import { GanttScroll, TimelineKeeper } from "../timeline-keeper";
import { Timeline } from "../timeline-position";

/** Where the timeline opens: today, or at its beginning. */
export type InitialPosition = "today" | "start";

/** <Gantt> has no ref or stable class names; its scrollbar follows its focusable box. */
function findGanttScroll(wrapper: HTMLElement | null): GanttScroll | null {
  const chart = wrapper?.querySelector("svg")?.parentElement;
  const bar = chart?.closest("[tabindex]")?.nextElementSibling;
  return chart && bar instanceof HTMLElement ? { bar, chart } : null;
}

/**
 * Opens the timeline at `initial` and keeps the date in sight through changes
 * of scale, tasks and size. Another `viewKey` opens anew. `remountKey` is
 * <Gantt>'s key. Returns the ref for the wrapper, and the "Today" action.
 */
export function useTimelinePosition({
  timeline,
  initial,
  viewKey,
  remountKey,
}: {
  timeline: Timeline | null;
  initial: InitialPosition;
  viewKey: string | null;
  remountKey: string;
}): [React.RefObject<HTMLDivElement>, () => void] {
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const [keeper] = React.useState(() => new TimelineKeeper());
  const goToToday = React.useCallback(() => keeper.goTo("today"), [keeper]);

  React.useEffect(() => keeper.goTo(initial), [keeper, initial, viewKey]);
  React.useEffect(
    () => keeper.update(findGanttScroll(wrapperRef.current), timeline),
    [keeper, timeline, remountKey]
  );
  React.useEffect(() => () => keeper.detach(), [keeper]);

  return [wrapperRef, goToToday];
}

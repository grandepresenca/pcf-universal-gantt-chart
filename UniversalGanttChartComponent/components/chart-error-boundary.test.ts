import { ChartErrorBoundary } from "./chart-error-boundary";

const render = (failed: boolean) => {
  const boundary = new ChartErrorBoundary({ message: "Sorry", resetKey: 1 });
  boundary.state = { ...boundary.state, failed };
  return boundary.render();
};

test("after an error the message takes the chart's place", () => {
  expect(ChartErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });
  expect(render(true)).toMatchObject({ props: { text: "Sorry" } });
  expect(render(false)).toBeUndefined(); // its children: none here
});

test("other data draws the chart again; the same data does not, or it would fail forever", () => {
  const next = (resetKey: unknown) =>
    ChartErrorBoundary.getDerivedStateFromProps({ message: "Sorry", resetKey }, { failed: true, resetKey: "old" });
  expect(next("old")).toBeNull();
  expect(next("new")).toEqual({ failed: false, resetKey: "new" });
});

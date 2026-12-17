// view-switcher.test.tsx — the toolbar's print button (static markup + handler).

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ViewMode } from "gantt-task-react";
import { PrintButton, ViewSwitcher } from "./view-switcher";

const context = {
  resources: { getString: (key: string) => `[${key}]` },
} as unknown as Parameters<typeof ViewSwitcher>[0]["context"];

describe("ViewSwitcher — print button", () => {
  test("renders after the view buttons, with its localized label", () => {
    const html = renderToStaticMarkup(<ViewSwitcher context={context} onViewChange={() => undefined} onToday={() => undefined} onPrint={() => undefined} loading={false} />);
    expect(html.indexOf("[Month_Name]")).toBeLessThan(html.indexOf("[Print_Report]"));
    expect(html).toContain('<button class="Gantt-Button Gantt-Button_Header">[Print_Report]</button>');
  });

  test("ViewSwitcher hands its onPrint to the PrintButton, the last button in the toolbar", () => {
    const onPrint = jest.fn();
    const root = ViewSwitcher({ context, onViewChange: jest.fn(), onToday: jest.fn(), onPrint, loading: true }) as React.ReactElement<{ children: React.ReactNode }>;
    const children = React.Children.toArray(root.props.children);
    const last = children[children.length - 2] as React.ReactElement<{ onPrint: () => void; label: string }>;
    expect(last.type).toBe(PrintButton);
    expect(last.props).toEqual({ onPrint, label: "[Print_Report]", disabled: true });
  });

  test("clicking the PrintButton calls onPrint", () => {
    const onPrint = jest.fn();
    const fragment = PrintButton({ label: "Print", onPrint, disabled: false }) as React.ReactElement<{ children: React.ReactElement[] }>;
    const button = React.Children.toArray(fragment.props.children).find(
      (c): c is React.ReactElement<{ onClick: () => void }> => React.isValidElement(c) && c.type === "button"
    );
    button?.props.onClick();
    expect(onPrint).toHaveBeenCalledTimes(1);
  });
});

describe("ViewSwitcher — while records load", () => {
  const html = (loading: boolean) =>
    renderToStaticMarkup(
      <ViewSwitcher context={context} onViewChange={() => undefined} onToday={() => undefined} onPrint={() => undefined} loading={loading} />
    );

  test("says so and disables printing only", () => {
    expect(html(true)).toContain("[Loading_Records]");
    expect(html(true).match(/disabled=""/g)).toHaveLength(1);
    expect(html(true)).toContain('disabled="">[Print_Report]');
  });

  test("nothing shown or disabled once loaded", () => {
    expect(html(false)).not.toContain("[Loading_Records]");
    expect(html(false)).not.toContain("disabled");
  });
});

describe("ViewSwitcher — view buttons", () => {
  test("each button sends its view mode, left to right, then comes Today", () => {
    const seen: (ViewMode | "today")[] = [];
    const root = ViewSwitcher({ context, onViewChange: (m) => seen.push(m), onToday: () => seen.push("today"), onPrint: jest.fn(), loading: false }) as React.ReactElement;
    const click = (node: React.ReactNode): void =>
      React.Children.forEach(node, (c) => {
        if (React.isValidElement(c)) {
          const el = c as React.ReactElement<{ onClick?: () => void; children?: React.ReactNode }>;
          if (el.type === "button" && el.props.onClick) {
            el.props.onClick();
          }
          click(el.props.children);
        }
      });
    click(root);
    expect(seen).toEqual([ViewMode.QuarterDay, ViewMode.HalfDay, ViewMode.Day, ViewMode.Week, ViewMode.Month, "today"]);
  });
});

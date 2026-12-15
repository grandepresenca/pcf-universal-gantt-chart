// row-styles.test.ts — the row highlight rules: hand-typed JSON that may be
// wrong, and matching by displayed text or by raw option value.

import { RowValueSource, buildRowStyleMap, resolveRowStyles } from "./row-styles";

const AVAILABLE = [
  { name: "statuscode", displayName: "Status", dataType: "OptionSet" },
  { name: "klein_approved", displayName: "Approved", dataType: "TwoOptions" },
];
const resolve = (value: unknown) => resolveRowStyles(JSON.stringify(value), AVAILABLE);
const RULE = { column: "statuscode", equals: "Approved", bold: true };

describe("resolveRowStyles", () => {
  test.each([null, undefined, "", "  ", "[]"])("no config (%p): no rules, no messages", (raw) => {
    expect(resolveRowStyles(raw, AVAILABLE)).toEqual({ rules: [], messages: [] });
  });

  test("a valid rule, with the column matched case-insensitively", () => {
    expect(resolve([{ column: " StatusCode ", equals: " Approved ", bold: true, background: " #FFF4CE " }])).toEqual({
      rules: [{ column: "statuscode", condition: { type: "equals", value: "approved" }, style: { bold: true, background: "#FFF4CE" } }],
      messages: [],
    });
  });

  test("bold alone, or background alone, is enough", () => {
    const { rules } = resolve([RULE, { column: "statuscode", equals: 5, background: "#abc" }]);
    expect(rules.map((r) => [r.condition, r.style])).toEqual([
      [{ type: "equals", value: "approved" }, { bold: true, background: null }],
      [{ type: "equals", value: "5" }, { bold: false, background: "#abc" }],
    ]);
  });

  test("invalid JSON and a non-array each give one message and no rules", () => {
    const broken = resolveRowStyles("[{", AVAILABLE);
    expect(broken.rules).toEqual([]);
    expect(broken.messages[0]).toContain("Row styles: the configuration is not valid JSON");
    const object = resolve(RULE);
    expect(object.rules).toEqual([]);
    expect(object.messages[0]).toContain("must be a JSON array");
  });

  test.each<[unknown, string]>([
    ["x", "must be an object"],
    [{ ...RULE, column: 1 }, '"column" must be'],
    [{ ...RULE, column: " " }, '"column" must be'],
    [{ ...RULE, equals: undefined }, '"equals" must be'],
    [{ ...RULE, equals: " " }, '"equals" must be'],
    [{ ...RULE, equals: true }, '"equals" must be'],
    [{ ...RULE, column: "klein_ghost" }, '"klein_ghost" is not a column of this dataset'],
    [{ ...RULE, like: "App%" }, 'either "equals" or "like", not both'],
    [{ ...RULE, equals: undefined, like: 5 }, '"like" must be a text'],
    [{ ...RULE, equals: undefined, like: " %% " }, '"like" must be a text'],
    [{ ...RULE, bold: "yes" }, '"bold" must be true or false'],
    [{ ...RULE, background: 5 }, '"background" must be a colour'],
    [{ ...RULE, background: "#FFF4C" }, '"#FFF4C" is not a supported colour'],
    [{ ...RULE, background: "url(x)" }, '"url(x)" is not a supported colour'],
    [{ ...RULE, bold: false }, 'needs "bold": true and/or a "background"'],
  ])("%j is skipped with a reason; the valid rule next to it survives", (bad, reason) => {
    const { rules, messages } = resolve([bad, RULE]);
    expect(rules).toHaveLength(1);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Row styles: rule 1 was skipped: ");
    expect(messages[0]).toContain(reason);
  });
});

describe("buildRowStyleMap", () => {
  const record = (text: string | null, value: unknown): RowValueSource => ({
    getFormattedValue: (c) => (c === "statuscode" ? text : null),
    getValue: (c) => (c === "statuscode" ? value : null),
  });
  const styleOf = (r: RowValueSource, config: unknown) =>
    buildRowStyleMap(["id"], () => r, resolve(config).rules).styles.get("id");

  test("matches the displayed text, ignoring case and outer spaces", () => {
    expect(styleOf(record(" APPROVED", 5), [RULE])).toEqual({ bold: true, background: null });
  });

  test.each([5, "5"])("matches the raw option value %p", (value) => {
    expect(styleOf(record("Aprovado", value), [{ ...RULE, equals: 5 }])).toBeDefined();
  });

  test.each<[string | null, unknown]>([
    ["Not Approved", 6],
    ["", null],
    [null, { id: "approved" }],
  ])("text %p / value %p does not match (whole value only)", (text, value) => {
    expect(styleOf(record(text, value), [RULE])).toBeUndefined();
  });

  test.each<[string, string, boolean]>([
    ["Approved%", "Approved by board", true],
    ["Approved%", "APPROVED", true],
    ["Approved%", "Not Approved", false],
    ["%Approved", "Not Approved", true],
    ["%Approved", "Approved by board", false],
    ["%Approved%", "Not Approved yet", true],
    ["%Approved%", "Draft", false],
    ["Approved", "Approved", true],
    ["Approved", "Approved by board", false],
    ["a%b%c", "a-b-c", true],
    ["a%b%c", "a-c-b", false],
    ["a%b%c", "a-c", false],
    ["ab%ba", "aba", false], // the two ends may not overlap
    ["%ab%b", "ab", false], // nor the middle and the end
    ["100.%", "1005", false], // "." is a literal dot
  ])("like %p on %p: %p", (like, text, expected) => {
    const rule = { column: "statuscode", like, bold: true };
    expect(styleOf(record(text, 5), [rule]) !== undefined).toBe(expected);
  });

  test("like looks at the displayed text only, never the raw value", () => {
    const rule = { column: "statuscode", like: "5%", bold: true };
    expect(styleOf(record("Approved", 5), [rule])).toBeUndefined();
    expect(styleOf(record(null, "5"), [rule])).toBeUndefined();
  });

  test("the first matching rule wins", () => {
    const rules = [{ ...RULE, equals: "Draft" }, { ...RULE, background: "#111111" }, { ...RULE, background: "#222222" }];
    expect(styleOf(record("Approved", 5), rules)?.background).toBe("#111111");
  });

  test("a record that can't be read is reported and the others still work", () => {
    const bad: RowValueSource = {
      getFormattedValue: () => {
        throw new Error("boom");
      },
      getValue: () => null,
    };
    const { styles, failedIds } = buildRowStyleMap(
      ["bad", "ok"],
      (id) => (id === "bad" ? bad : record("Approved", 5)),
      resolve([RULE]).rules
    );
    expect(failedIds).toEqual(["bad"]);
    expect(Array.from(styles.keys())).toEqual(["ok"]);
  });
});

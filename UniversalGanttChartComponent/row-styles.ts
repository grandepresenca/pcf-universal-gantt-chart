// row-styles.ts — pure logic for the configurable row highlights.
//
// Parses the maker's row-styles JSON (rules like "statuscode equals Approved
// -> bold, yellow background"), validates it against the dataset's columns and
// works out the style of each record. The first matching rule wins. Pure by
// design, like columns.ts. Read-only: it compares values, never converts or
// writes them.

import { AvailableColumn, isPlainObject, parseJson } from "./columns";
import { safeColor } from "./print-report";

/** How a highlighted row looks, in the list and in the print report. */
export interface RowStyle {
  readonly bold: boolean;
  /** A validated hex or rgb()/rgba() colour; null keeps the normal background. */
  readonly background: string | null;
}

/** What a rule looks for; values are normalized (trimmed, lower case). */
export type RowCondition =
  | { readonly type: "equals"; readonly value: string }
  /** The pattern split at each "%" wildcard. */
  | { readonly type: "like"; readonly parts: readonly string[] };

export interface RowStyleRule {
  /** Canonical dataset column name. */
  readonly column: string;
  readonly condition: RowCondition;
  readonly style: RowStyle;
}

export interface RowStylesResult {
  readonly rules: readonly RowStyleRule[];
  /** English, maker-facing texts for skipped rules. */
  readonly messages: readonly string[];
}

/** What a rule reads from a record (a PCF EntityRecord fits). */
export interface RowValueSource {
  getValue(columnName: string): unknown;
  getFormattedValue(columnName: string): string | null | undefined;
}

export interface RowStyleMap {
  /** Record id -> style; records without a matching rule are absent. */
  readonly styles: ReadonlyMap<string, RowStyle>;
  /** Records whose values could not be read; they are not highlighted. */
  readonly failedIds: readonly string[];
}

const normalize = (value: string | number): string => String(value).trim().toLowerCase();

const isComparable = (value: unknown): value is string | number =>
  typeof value === "string" || typeof value === "number";

/** The rule's style, or the reason it can't be used. */
function parseStyle(bold: unknown, background: unknown): RowStyle | string {
  if (bold !== undefined && typeof bold !== "boolean") {
    return '"bold" must be true or false';
  }
  if (background !== undefined && typeof background !== "string") {
    return '"background" must be a colour like "#FFF4CE"';
  }
  const color = safeColor(background);
  if (background !== undefined && color === null) {
    return `"${background}" is not a supported colour; use a hex colour like "#FFF4CE"`;
  }
  if (bold !== true && color === null) {
    return 'it needs "bold": true and/or a "background"';
  }
  return { bold: bold === true, background: color };
}

/** The rule's condition, or the reason it can't be used. */
function parseCondition(equals: unknown, like: unknown): RowCondition | string {
  if (equals !== undefined && like !== undefined) {
    return 'use either "equals" or "like", not both';
  }
  if (like !== undefined) {
    if (typeof like !== "string" || like.replace(/%/g, "").trim() === "") {
      return '"like" must be a text such as "Approved%" (% stands for any text)';
    }
    return { type: "like", parts: normalize(like).split("%") };
  }
  if (!isComparable(equals) || normalize(equals) === "") {
    return '"equals" must be a non-empty text or a number';
  }
  return { type: "equals", value: normalize(equals) };
}

/** A usable rule, or the reason it was skipped. */
function parseRule(item: unknown, byName: ReadonlyMap<string, string>): RowStyleRule | string {
  if (!isPlainObject(item)) {
    return 'it must be an object like {"column": "statuscode", "equals": "Approved", "bold": true}';
  }
  const { column, equals, like, bold, background } = item;
  if (typeof column !== "string" || column.trim() === "") {
    return '"column" must be a non-empty string';
  }
  const condition = parseCondition(equals, like);
  if (typeof condition === "string") {
    return condition;
  }
  const name = byName.get(normalize(column));
  if (name === undefined) {
    return `"${column.trim()}" is not a column of this dataset. Add it to the view (model-driven) or to Fields (canvas)`;
  }
  const style = parseStyle(bold, background);
  return typeof style === "string" ? style : { column: name, condition, style };
}

/**
 * Parse and validate the raw config. Empty config means "no highlights" and is
 * not an issue. Valid rules survive next to skipped ones, in config order.
 */
export function resolveRowStyles(
  raw: string | null | undefined,
  available: readonly AvailableColumn[]
): RowStylesResult {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return { rules: [], messages: [] };
  }
  const parsed = parseJson(raw);
  if (!parsed.ok) {
    return {
      rules: [],
      messages: [`Row styles: the configuration is not valid JSON (${parsed.message}). No rows are highlighted.`],
    };
  }
  if (!Array.isArray(parsed.value)) {
    return {
      rules: [],
      messages: [
        'Row styles: the configuration must be a JSON array, e.g. [{"column": "statuscode", "equals": "Approved", "bold": true}]. No rows are highlighted.',
      ],
    };
  }
  const items: readonly unknown[] = parsed.value;
  const byName = new Map(available.map((c): [string, string] => [normalize(c.name), c.name]));
  const rules: RowStyleRule[] = [];
  const messages: string[] = [];
  items.forEach((item, i) => {
    const rule = parseRule(item, byName);
    if (typeof rule === "string") {
      messages.push(`Row styles: rule ${i + 1} was skipped: ${rule}.`);
    } else {
      rules.push(rule);
    }
  });
  return { rules, messages };
}

/**
 * SQL-style LIKE on normalized text: the first part must start the text, the
 * last must end it, and the middle ones must appear in order in between. No
 * RegExp, so other characters are literal and matching can't backtrack.
 */
function isLike(text: string, parts: readonly string[]): boolean {
  const first = parts[0];
  if (parts.length === 1) {
    return text === first;
  }
  const last = parts[parts.length - 1];
  const end = text.length - last.length;
  if (text.slice(0, first.length) !== first || end < first.length || text.slice(end) !== last) {
    return false;
  }
  let from = first.length;
  return parts.slice(1, -1).every((part) => {
    const at = text.indexOf(part, from);
    from = at + part.length;
    return at >= 0 && from <= end;
  });
}

/**
 * "equals" compares the displayed text and the raw value (an option's
 * number); "like" compares the displayed text only.
 */
function matches(record: RowValueSource, rule: RowStyleRule): boolean {
  const text = record.getFormattedValue(rule.column);
  const { condition } = rule;
  if (condition.type === "like") {
    return isComparable(text) && isLike(normalize(text), condition.parts);
  }
  if (isComparable(text) && normalize(text) === condition.value) {
    return true;
  }
  const value = record.getValue(rule.column);
  return isComparable(value) && normalize(value) === condition.value;
}

/** Styles for every record with a matching rule; the first matching rule wins. */
export function buildRowStyleMap(
  recordIds: readonly string[],
  getRecord: (id: string) => RowValueSource,
  rules: readonly RowStyleRule[]
): RowStyleMap {
  const styles = new Map<string, RowStyle>();
  const failedIds: string[] = [];
  recordIds.forEach((id) => {
    try {
      const rule = rules.find((r) => matches(getRecord(id), r));
      if (rule !== undefined) {
        styles.set(id, rule.style);
      }
    } catch {
      // Not swallowed: the caller reports failedIds.
      failedIds.push(id);
    }
  });
  return { styles, failedIds };
}

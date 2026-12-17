// strings.test.ts — every user-facing text is in English, whatever the user's
// language (user decision 2026-12-16): all resx files carry the same values.

import { readFileSync, readdirSync } from "fs";
import { join } from "path";

const DIR = join(__dirname, "strings");
const files = readdirSync(DIR).filter((f) => f.endsWith(".resx"));
const texts = (file: string): string[] =>
  (readFileSync(join(DIR, file), "utf8").match(/<data name="\w+" xml:space="preserve">\s*<value>[^<]*/g) ?? []).map((m) => m.replace(/\s+/g, " ")).sort();

test("all 7 language files hold the English texts", () => {
  const english = texts("UniversalGanttChartComponent.1033.resx");
  expect(files).toHaveLength(7);
  expect(english).toHaveLength(19);
  files.forEach((file) => expect(texts(file)).toEqual(english));
});

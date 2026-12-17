// universal-gantt.test.ts — saving a task: what is sent, and what a failure does.

import { saveTask } from "./universal-gantt";

function setUp(options: { update?: () => Promise<unknown>; reference?: unknown; table?: string } = {}) {
  const updateRecord = jest.fn(options.update ?? (() => Promise.resolve()));
  const refresh = jest.fn();
  const openErrorDialog = jest.fn();
  const context = {
    parameters: {
      entityDataSet: {
        records: { a: { getNamedReference: () => ("reference" in options ? options.reference : { etn: "task" }) } },
        getTargetEntityType: () => options.table,
        refresh,
      },
    },
    webAPI: { updateRecord },
    navigation: { openErrorDialog },
  } as unknown as Parameters<typeof saveTask>[0];
  return { context, updateRecord, refresh, openErrorDialog };
}

let error: jest.SpyInstance;
beforeEach(() => {
  error = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => error.mockRestore());

test("sends the values to the record's table and reloads", async () => {
  const { context, updateRecord, refresh } = setUp();
  expect(await saveTask(context, "a", { progress: 40 })).toBe(true);
  expect(updateRecord.mock.calls).toEqual([["task", "a", { progress: 40 }]]);
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("a record that is gone, or has no reference, is saved to the view's table", async () => {
  const { context, updateRecord } = setUp({ reference: null, table: "task" });
  expect(await saveTask(context, "a", {})).toBe(true);
  expect(await saveTask(context, "gone", {})).toBe(true);
  expect(updateRecord.mock.calls.map((call) => call.slice(0, 2))).toEqual([["task", "a"], ["task", "gone"]]);
});

test("an unknown table saves nothing and undoes the change", async () => {
  const { context, updateRecord, refresh } = setUp({ reference: null });
  expect(await saveTask(context, "a", {})).toBe(false);
  expect(updateRecord).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledTimes(1);
});

test("a failed save shows the host's error, or logs any other", async () => {
  const host = { errorCode: 5, message: "No access" };
  const refused = setUp({ update: () => Promise.reject(host) });
  expect(await saveTask(refused.context, "a", {})).toBe(false);
  expect(refused.openErrorDialog).toHaveBeenCalledWith(host);
  const empty = setUp({ update: () => Promise.reject(undefined) });
  expect(await saveTask(empty.context, "a", {})).toBe(false);
  expect(empty.refresh).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledTimes(1);
});

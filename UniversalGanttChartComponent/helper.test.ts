import { getEntityName, isErrorDialogOptions } from "./helper";

type Source = Parameters<typeof getEntityName>[0];
const record = (reference: unknown) => ({ getNamedReference: () => reference }) as unknown as Source;
const view = { getTargetEntityType: () => "task" };

test("getEntityName: the reference's table under either name, else the view's, else undefined", () => {
  expect(getEntityName(record({ etn: "a", logicalName: "b" }), view)).toBe("a");
  expect(getEntityName(record({ logicalName: "b" }), view)).toBe("b");
  expect(getEntityName(record({}), view)).toBe("task");
  expect(getEntityName(record(null), view)).toBe("task");
  expect(getEntityName(undefined, view)).toBe("task");
  expect(getEntityName(record(null), {})).toBeUndefined();
  expect(getEntityName(record({}), { getTargetEntityType: () => "" })).toBeUndefined();
});

test("isErrorDialogOptions takes anything that can be thrown", () => {
  expect(isErrorDialogOptions({ errorCode: 5 })).toBe(true);
  [undefined, null, "text", new Error("x")].forEach((e) => expect(isErrorDialogOptions(e)).toBe(false));
});

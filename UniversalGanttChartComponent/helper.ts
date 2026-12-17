export const isErrorDialogOptions = (
  error: unknown
): error is ComponentFramework.NavigationApi.ErrorDialogOptions => {
  return (
    (error as ComponentFramework.NavigationApi.ErrorDialogOptions | null | undefined)?.errorCode !==
    undefined
  );
};

/**
 * The table a record belongs to. Hosts name it `etn` or `logicalName`; with
 * neither it is the view's own table. undefined when nothing tells.
 */
export function getEntityName(
  record: Pick<ComponentFramework.PropertyHelper.DataSetApi.EntityRecord, "getNamedReference"> | undefined,
  dataset: Partial<Pick<ComponentFramework.PropertyTypes.DataSet, "getTargetEntityType">>
): string | undefined {
  const reference = record?.getNamedReference() as
    | { readonly etn?: string; readonly logicalName?: string }
    | null
    | undefined;
  return reference?.etn || reference?.logicalName || dataset.getTargetEntityType?.() || undefined;
}

/** `promise`, or a rejection when it has not settled after `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No answer after ${ms} ms`)), ms);
    const settle = <V>(done: (value: V) => void) => (value: V) => {
      clearTimeout(timer);
      done(value);
    };
    promise.then(settle(resolve), settle(reject));
  });
}

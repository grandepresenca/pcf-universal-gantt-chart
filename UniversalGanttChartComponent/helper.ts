export const isErrorDialogOptions = (
  error: unknown
): error is ComponentFramework.NavigationApi.ErrorDialogOptions => {
  return (
    (error as ComponentFramework.NavigationApi.ErrorDialogOptions).errorCode !==
    undefined
  );
};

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

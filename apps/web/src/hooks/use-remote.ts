"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * One request's state. `data` is the last data that loaded: while a new
 * request is loading, and when it fails, the earlier data stays available so
 * the caller can keep showing it with a warning instead of blanking the view.
 */
export type RemoteState<T> = (
  | { status: "loading"; data: T | undefined }
  | { status: "success"; data: T }
  | { status: "empty"; data: T }
  | { status: "error"; data: T | undefined }
) & {
  /** Runs the request again. */
  retry: () => void;
};

type Settled<T> = {
  load: () => Promise<T>;
  attempt: number;
  failed: boolean;
  data: T | undefined;
};

/**
 * Loads on mount, and again whenever `load` changes or `retry` is called.
 * Pass a stable function: a module-level one, or one from `useCallback` whose
 * dependencies are the request's inputs.
 */
export function useRemote<T>(
  load: () => Promise<T>,
  options?: { isEmpty?: (data: T) => boolean },
): RemoteState<T> {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled<T>>();

  useEffect(() => {
    let active = true;
    load().then(
      (data) => {
        if (active) {
          setSettled({ load, attempt, failed: false, data });
        }
      },
      () => {
        if (active) {
          // Keep the last data that loaded.
          setSettled((prev) => ({ load, attempt, failed: true, data: prev?.data }));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [load, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const current = settled?.load === load && settled.attempt === attempt;
  if (!settled || !current) {
    return { status: "loading", data: settled?.data, retry };
  }
  if (settled.failed) {
    return { status: "error", data: settled.data, retry };
  }
  const data = settled.data as T;
  return options?.isEmpty?.(data)
    ? { status: "empty", data, retry }
    : { status: "success", data, retry };
}

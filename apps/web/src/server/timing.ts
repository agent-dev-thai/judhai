/**
 * Per-request stage durations for the chat log. Only stage names and whole milliseconds are kept:
 * never text, so the log line stays free of what the user asked.
 */
export type Timings = {
  /** `Date.now()` when the request started; `*_at_ms` stages are measured from here. */
  readonly started: number;
  readonly stages: Record<string, number>;
};

export function newTimings(started = Date.now()): Timings {
  return { started, stages: {} };
}

/** Records how long `run` took under `name`. */
export async function timed<T>(timings: Timings | undefined, name: string, run: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await run();
  } finally {
    if (timings) {
      timings.stages[name] = Date.now() - start;
    }
  }
}

/** Records, once, how long after the request started `name` happened. */
export function markOnce(timings: Timings | undefined, name: string) {
  if (timings && timings.stages[name] === undefined) {
    timings.stages[name] = Date.now() - timings.started;
  }
}

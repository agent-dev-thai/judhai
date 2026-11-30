import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useRemote } from "@/hooks/use-remote";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useRemote", () => {
  it("is loading first, then success with the data", async () => {
    const pending = deferred<number[]>();
    const load = () => pending.promise;
    const { result } = renderHook(() => useRemote(load));

    expect(result.current.status).toBe("loading");
    expect(result.current.data).toBeUndefined();

    await act(async () => pending.resolve([1, 2]));
    expect(result.current.status).toBe("success");
    expect(result.current.data).toEqual([1, 2]);
  });

  it("reports empty when the caller says the data is empty", async () => {
    const load = () => Promise.resolve([] as number[]);
    const { result } = renderHook(() =>
      useRemote(load, { isEmpty: (items) => items.length === 0 }),
    );
    await waitFor(() => expect(result.current.status).toBe("empty"));
    expect(result.current.data).toEqual([]);
  });

  it("reports an error and loads again on retry", async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce("ok");
    const { result } = renderHook(() => useRemote(load));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.data).toBeUndefined();

    act(() => result.current.retry());
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.data).toBe("ok");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps the last good data while a new request loads and when it fails", async () => {
    const second = deferred<string>();
    const first = () => Promise.resolve("first");
    const next = () => second.promise;
    const { result, rerender } = renderHook(({ load }) => useRemote(load), {
      initialProps: { load: first },
    });
    await waitFor(() => expect(result.current.status).toBe("success"));

    rerender({ load: next });
    expect(result.current.status).toBe("loading");
    expect(result.current.data).toBe("first");

    await act(async () => second.reject(new Error("down")));
    expect(result.current.status).toBe("error");
    // A failed refresh keeps the earlier data on screen.
    expect(result.current.data).toBe("first");
  });

  it("ignores a result that arrives after the request changed", async () => {
    const slow = deferred<string>();
    const { result, rerender } = renderHook(({ load }) => useRemote(load), {
      initialProps: { load: () => slow.promise },
    });
    const fast = () => Promise.resolve("fast");
    rerender({ load: fast });
    await waitFor(() => expect(result.current.data).toBe("fast"));
    await act(async () => slow.resolve("slow"));
    expect(result.current.data).toBe("fast");
    expect(result.current.status).toBe("success");
  });
});

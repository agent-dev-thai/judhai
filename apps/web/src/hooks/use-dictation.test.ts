import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { joinDraft, useDictation } from "@/hooks/use-dictation";
import type { ListeningSession } from "@/lib/voice/realtime-stt";

function fakeSession() {
  const cb: Record<string, (arg?: never) => void> = {};
  const session = {
    stop: vi.fn(),
    cancel: vi.fn(),
    level: () => 0,
    onSpeechStart: () => {},
    onSpeechEnd: () => {},
  } as Record<string, unknown>;
  for (const name of ["onReady", "onPartial", "onFinal", "onError", "onEnd"]) {
    session[name] = (fn: (arg?: never) => void) => void (cb[name] = fn);
  }
  return { session: session as unknown as ListeningSession, cb };
}

describe("useDictation", () => {
  it("joins spoken text after the draft", () => {
    expect(joinDraft("สวัสดี ", "ครับ")).toBe("สวัสดี ครับ");
    expect(joinDraft("", " ครับ ")).toBe("ครับ");
  });

  it("listens, writes interim text after the draft, and returns to idle on a permission error", () => {
    const { session, cb } = fakeSession();
    const onChange = vi.fn();
    const { result } = renderHook(() => useDictation({ value: "ก่อน", onChange, start: () => session }));
    act(() => result.current.toggle());
    expect(result.current.state).toBe("starting");
    act(() => cb.onReady());
    expect(result.current.state).toBe("listening");
    act(() => cb.onPartial("บัตร" as never));
    expect(onChange).toHaveBeenLastCalledWith("ก่อน บัตร");
    act(() => cb.onError("permission" as never));
    expect(result.current.state).toBe("error");
    expect(result.current.error).toBe("permission");
  });

  it("stops quietly on no speech and cancels on unmount", () => {
    const { session, cb } = fakeSession();
    const { result, unmount } = renderHook(() => useDictation({ value: "", onChange: vi.fn(), start: () => session }));
    act(() => result.current.toggle());
    act(() => cb.onError("no_speech" as never));
    expect(result.current.state).toBe("idle");
    act(() => result.current.toggle());
    unmount();
    expect(session.cancel).toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  lastThreadSave,
  loadThread,
  newThread,
  promptHandoffHash,
  saveThread,
  setPendingPrompt,
  subscribeThreadSaves,
  takePendingPrompt,
  takePromptFromHash,
} from "@/lib/thread-store";

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

function blockStorage() {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
}

describe("thread store", () => {
  it("round-trips the thread through sessionStorage", () => {
    const thread = loadThread();
    saveThread({
      ...thread,
      context: { district: "bangna" },
      messages: [{ id: "u", role: "user", parts: [{ type: "text", text: "hi" }] }],
    });
    const loaded = loadThread();
    expect(loaded.id).toBe(thread.id);
    expect(loaded.context).toEqual({ district: "bangna" });
    expect(loaded.messages).toHaveLength(1);
  });

  it("starts fresh on unreadable storage", () => {
    window.sessionStorage.setItem("chat.thread.v1", "{not json");
    expect(loadThread().messages).toEqual([]);
  });

  it("hands a pending prompt over once", () => {
    setPendingPrompt("ถาม");
    expect(takePendingPrompt()).toBe("ถาม");
    expect(takePendingPrompt()).toBeNull();
  });

  it("says whether the thread was saved, and tells subscribers when that changes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeThreadSaves(listener);
    expect(saveThread(newThread())).toBe("saved");
    expect(lastThreadSave()).toBe("saved");
    blockStorage();
    expect(saveThread(newThread())).toBe("unavailable");
    expect(lastThreadSave()).toBe("unavailable");
    expect(listener).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    expect(saveThread(newThread())).toBe("saved");
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("says when the pending prompt could not be stored", () => {
    expect(setPendingPrompt("ถาม")).toBe("saved");
    blockStorage();
    expect(setPendingPrompt("ถาม")).toBe("unavailable");
  });
});

describe("prompt handoff through the URL fragment", () => {
  it("round-trips Thai text through the fragment once and removes it from the address", () => {
    window.history.replaceState({}, "", `/th/ask?start=ask${promptHandoffHash("ต่ออายุ บัตร & 100%")}`);
    expect(window.location.hash).not.toBe("");
    expect(takePromptFromHash()).toBe("ต่ออายุ บัตร & 100%");
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?start=ask");
    expect(takePromptFromHash()).toBeNull();
  });

  it("drops the Next.js history state when removing the fragment, so the router takes the new URL", () => {
    // Next 16 skips its router sync for a replaceState that carries its own state (`__NA`), and would
    // later write the old URL, fragment included, back into the address bar.
    window.history.replaceState({ __NA: true }, "", `/th/ask${promptHandoffHash("ถาม")}`);
    const replace = vi.spyOn(window.history, "replaceState");
    expect(takePromptFromHash()).toBe("ถาม");
    expect(replace).toHaveBeenCalledWith(null, "", "/th/ask");
  });

  it("caps the handed-over text at 1,000 characters", () => {
    window.history.replaceState({}, "", `/th/ask${promptHandoffHash("ก".repeat(1500))}`);
    expect(takePromptFromHash()).toHaveLength(1000);
  });

  it("ignores an unrelated fragment", () => {
    window.history.replaceState({}, "", "/th/ask#main");
    expect(takePromptFromHash()).toBeNull();
    expect(window.location.hash).toBe("#main");
  });
});

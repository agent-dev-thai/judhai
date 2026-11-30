import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HomeScreen } from "@/components/site/home-ask";
import { takePromptFromHash } from "@/lib/thread-store";
import { renderWithIntl } from "@/test/render";

const push = vi.fn();
vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  useRouter: () => ({ push }),
}));

beforeEach(() => {
  window.sessionStorage.clear();
  push.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("HomeScreen", () => {
  it("hands the question to the chat through this tab's storage", async () => {
    renderWithIntl(<HomeScreen />);
    await userEvent.type(
      screen.getByRole("textbox", { name: "คำถามหรือปัญหาของคุณ" }),
      "ต่ออายุบัตร{Enter}",
    );

    expect(window.sessionStorage.getItem("chat.pending-prompt.v1")).toBe(
      "ต่ออายุบัตร",
    );
    expect(push).toHaveBeenCalledWith("/ask");
  });

  it("never drops the question when storage is blocked: it travels in the URL fragment", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    renderWithIntl(<HomeScreen />);
    await userEvent.type(
      screen.getByRole("textbox", { name: "คำถามหรือปัญหาของคุณ" }),
      "ต่ออายุบัตร{Enter}",
    );

    expect(push).toHaveBeenCalledTimes(1);
    const href = push.mock.calls[0][0] as string;
    // A fragment never reaches the server, so the question stays out of request logs.
    expect(href).toMatch(/^\/ask#/);
    expect(href).not.toContain("?");
    window.history.replaceState({}, "", `/th${href}`);
    expect(takePromptFromHash()).toBe("ต่ออายุบัตร");
  });
});

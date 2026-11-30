import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

const KEY = "notice.accepted.v1";
// One explicit wait for everything asynchronous in a test: well above the 1000 ms testing-library
// default (a cold render took about 1 s under load) and inside the 5 s test timeout.
const WAIT = { timeout: 4000 };
const dialogName = "ก่อนเริ่มใช้งาน";

type Notice = typeof import("@/components/site/welcome-notice");
let loaded: Notice;

beforeEach(async () => {
  window.localStorage.clear();
  vi.resetModules(); // the notice keeps "dismissed this page view" in module state
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  // The first import transforms the whole component graph (next-intl, base-ui, icons). Doing it
  // in a hook keeps that cold start, which grows with CPU contention, out of each test's 5 s budget.
  loaded = await import("@/components/site/welcome-notice");
  // Warm the first render too (portal, focus trap, intl), which took about 1 s under load. The tests'
  // own waits use WAIT (4 s); `reload()` below is still a cold render and relies on that margin.
  renderNotice();
  await screen.findByRole("dialog", { name: dialogName }, WAIT);
  cleanup();
});

function renderNotice() {
  renderWithIntl(<loaded.WelcomeNotice />);
}

/** A new page load: the module state is gone, localStorage stays. */
async function reload() {
  cleanup();
  vi.resetModules();
  loaded = await import("@/components/site/welcome-notice");
  renderNotice();
}

describe("WelcomeNotice", () => {
  it("shows once, and OK closes it and remembers the choice in this browser", async () => {
    renderNotice();
    expect(
      await screen.findByRole("dialog", { name: dialogName }, WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText(/ไม่ใช่บริการทางการของหน่วยงานรัฐ/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "ความเป็นส่วนตัว" }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "ตกลง" }));

    await waitFor(
      () => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      WAIT,
    );
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
  });

  it("says where the voice goes in voice mode and that it is not kept", async () => {
    renderNotice();
    await screen.findByRole("dialog", { name: dialogName }, WAIT);
    expect(
      screen.getByText(/ในโหมดคุยด้วยเสียง เสียงของคุณส่งไปที่ OpenAI หรือ Paxa Labs/),
    ).toBeInTheDocument();
  });

  it("opens with focus on OK, the one action that acknowledges, not on the Privacy link", async () => {
    renderNotice();
    const ok = await screen.findByRole("button", { name: "ตกลง" }, WAIT);
    await waitFor(() => expect(ok).toHaveFocus(), WAIT);
    expect(
      screen.getByRole("link", { name: "ความเป็นส่วนตัว" }),
    ).not.toHaveFocus();
  });

  it("stays closed on later visits after OK", async () => {
    renderNotice();
    await userEvent.click(
      await screen.findByRole("button", { name: "ตกลง" }, WAIT),
    );
    await waitFor(
      () => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      WAIT,
    );

    await reload();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("stays closed when the browser already holds an acknowledgement", () => {
    window.localStorage.setItem(KEY, "2026-11-25");
    renderNotice();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Escape closes it for this page view without remembering, and it returns on the next visit", async () => {
    renderNotice();
    await screen.findByRole("dialog", { name: dialogName }, WAIT);

    await userEvent.keyboard("{Escape}");

    await waitFor(
      () => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      WAIT,
    );
    expect(window.localStorage.getItem(KEY)).toBeNull();

    await reload();
    expect(
      await screen.findByRole("dialog", { name: dialogName }, WAIT),
    ).toBeInTheDocument();
  });

  it("an outside click closes it without remembering", async () => {
    renderNotice();
    await screen.findByRole("dialog", { name: dialogName }, WAIT);

    await userEvent.click(
      document.querySelector('[data-slot="dialog-overlay"]') as Element,
    );

    await waitFor(
      () => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      WAIT,
    );
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("the privacy link lets the reader through without remembering", async () => {
    renderNotice();
    await userEvent.click(
      await screen.findByRole("link", { name: "ความเป็นส่วนตัว" }, WAIT),
    );

    await waitFor(
      () => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      WAIT,
    );
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("is bounded to the viewport and scrolls inside, with the actions inside the scroller", async () => {
    renderNotice();
    const dialog = await screen.findByRole(
      "dialog",
      { name: dialogName },
      WAIT,
    );
    expect(dialog).toHaveClass(
      "max-h-[calc(100dvh-2rem)]",
      "overflow-y-auto",
      "max-w-[calc(100%-2rem)]",
    );
    expect(dialog).toContainElement(
      screen.getByRole("button", { name: "ตกลง" }),
    );
  });
});

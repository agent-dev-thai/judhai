import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Clarify } from "@/components/parts/clarify";
import { renderWithIntl } from "@/test/render";

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  // cmdk measures its list; jsdom has no layout.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView ??= () => {};
});

afterEach(() => vi.unstubAllGlobals());

const question = { kind: "district" as const, question: "ปัญหาอยู่ในเขตไหน" };

describe("District picker loading from the API", () => {
  it("says it is loading while the districts are on their way", async () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    renderWithIntl(<Clarify data={question} disabled={false} onSelect={() => {}} />);

    await userEvent.click(screen.getByRole("button", { name: /เลือกเขต/ }));
    expect(await screen.findByText("กำลังโหลดรายชื่อเขต…")).toBeInTheDocument();
  });

  it("shows the error with a retry, then the districts", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(json([{ slug: "bangna", name: "บางนา" }]));
    vi.stubGlobal("fetch", fetchMock);
    const onSelect = vi.fn();
    renderWithIntl(<Clarify data={question} disabled={false} onSelect={onSelect} />);

    await userEvent.click(screen.getByRole("button", { name: /เลือกเขต/ }));
    expect(await screen.findByText("โหลดรายชื่อเขตไม่สำเร็จ")).toBeInTheDocument();
    expect(screen.queryByText("boom")).not.toBeInTheDocument();

    const retry = screen.getByRole("button", { name: "ลองอีกครั้ง" });
    expect(retry.className).toMatch(/min-h-11/);
    await userEvent.click(retry);

    await userEvent.click(await screen.findByRole("option", { name: "บางนา" }));
    expect(onSelect).toHaveBeenCalledWith({ text: "บางนา", district: "bangna" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

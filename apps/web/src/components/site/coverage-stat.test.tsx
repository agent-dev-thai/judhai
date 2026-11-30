import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CoverageStat } from "@/components/site/coverage-stat";
import { LastCrawl } from "@/components/site/last-crawl";
import { renderWithIntl } from "@/test/render";

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

const coverage = {
  domains: 120,
  domains_with_pages: 80,
  pages: 4500,
  chunks: 9000,
  by_level: {},
  by_tier: {},
  last_crawl_at: "2026-11-20T03:00:00Z",
};

afterEach(() => vi.unstubAllGlobals());

describe("CoverageStat on the home page", () => {
  it("reserves its space while loading and never shows a placeholder number", () => {
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    const { container } = renderWithIntl(<CoverageStat />);
    const block = container.querySelector("[data-slot='coverage-stat']");
    expect(block).not.toBeNull();
    expect(block).toHaveAttribute("aria-busy", "true");
    expect(block?.textContent).toBe("");
  });

  it("shows the numbers once loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(coverage)));
    renderWithIntl(<CoverageStat />);
    expect(
      await screen.findByRole("heading", {
        name: "รวม 120 เว็บไซต์ราชการไว้ที่เดียว",
      }),
    ).toBeInTheDocument();
  });

  it("is hidden when the API is unreachable", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("boom", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderWithIntl(<CoverageStat />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(container.querySelector("[data-slot='coverage-stat']")).toBeNull(),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("CoverageStat on the sources page", () => {
  it("says the numbers could not be loaded and loads them again on retry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(json(coverage));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<CoverageStat showLink={false} whenUnavailable="retry" />);

    expect(
      await screen.findByText("โหลดจำนวนเว็บไซต์ไม่สำเร็จ"),
    ).toBeInTheDocument();
    expect(screen.queryByText("boom")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(
      await screen.findByRole("heading", {
        name: "รวม 120 เว็บไซต์ราชการไว้ที่เดียว",
      }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("LastCrawl", () => {
  it("offers a retry where asked when the date cannot be loaded, then shows it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 503 }))
      .mockResolvedValueOnce(
        json({
          status: "ok",
          provider: "fake",
          last_crawl_at: "2026-11-20T03:00:00Z",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<LastCrawl whenUnavailable="retry" />);

    expect(
      await screen.findByText("โหลดวันที่เก็บข้อมูลล่าสุดไม่สำเร็จ"),
    ).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "ลองอีกครั้ง" });
    expect(retry.className).toMatch(/min-h-11/);
    await userEvent.click(retry);
    const line = await screen.findByText(/เก็บข้อมูลจากเว็บไซต์ล่าสุดเมื่อ/);
    expect(line).toHaveTextContent("เก็บข้อมูลจากเว็บไซต์ล่าสุดเมื่อ 20 พฤศจิกายน 2569");
    expect(line.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-11-20T03:00:00.000Z",
    );
  });
});

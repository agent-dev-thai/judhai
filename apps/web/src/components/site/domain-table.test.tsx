import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DomainTable } from "@/components/site/domain-table";
import { renderWithIntl } from "@/test/render";

const page = (items: unknown[], total = items.length) =>
  new Response(JSON.stringify({ total, offset: 0, items }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const gov = {
  domain: "bangkok.go.th",
  name: "กรุงเทพมหานคร",
  scope: "bangkok",
  status: "active",
  pages_indexed: 1234,
  last_crawled_at: null,
  trust: { kind: "gov_suffix", evidence: [] },
};
const evidenced = {
  domain: "mwa.co.th",
  name: null,
  scope: "bangkok",
  status: "flagged",
  pages_indexed: 0,
  last_crawled_at: null,
  trust: {
    kind: "evidence",
    evidence: [
      {
        url: "https://bangkok.go.th/links",
        quote: "การประปานครหลวง mwa.co.th",
      },
    ],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe("DomainTable", () => {
  it("lists sites with page counts and the reason each is trusted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(page([gov, evidenced], 60)),
    );
    renderWithIntl(<DomainTable />);

    expect(
      await screen.findByRole("link", { name: /กรุงเทพมหานคร/ }),
    ).toHaveAttribute("href", "https://bangkok.go.th/");
    expect(screen.getByText("1,234")).toBeInTheDocument();
    expect(screen.getByText(/โดเมน \.go\.th/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /มีหลักฐานจากเว็บไซต์ \.go\.th/ }),
    ).toHaveAttribute("href", "https://bangkok.go.th/links");
    expect(screen.getByText("ไม่ใช้: พบเนื้อหาผิดปกติ")).toBeInTheDocument();
    expect(screen.getByText("แสดง 2 จาก 60 เว็บไซต์")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ดูเพิ่ม" })).toBeInTheDocument();
  });

  it("gives every link in the table a 44px target", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(page([gov, evidenced], 2)),
    );
    renderWithIntl(<DomainTable />);
    await screen.findByRole("link", { name: /กรุงเทพมหานคร/ });

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link.className).toMatch(/\bmin-h-11\b/);
      expect(link.className).toMatch(/\binline-flex\b/);
    }
  });

  it("scrolls a wide table sideways in one named region that the keyboard can reach", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(page([gov])));
    const { container } = renderWithIntl(<DomainTable />);
    await screen.findByRole("link", { name: /กรุงเทพมหานคร/ });

    const region = screen.getByRole("region", { name: "ตารางเว็บไซต์ราชการ" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toContainElement(screen.getByRole("table"));
    // One horizontal scroller, not a scroller inside another.
    expect(container.querySelectorAll(".overflow-x-auto")).toHaveLength(1);
  });

  it("searches as the user types and says when nothing matches", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string) =>
        Promise.resolve(url.includes("q=zzz") ? page([]) : page([gov])),
      );
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<DomainTable />);
    await screen.findByRole("link", { name: /กรุงเทพมหานคร/ });

    await userEvent.type(screen.getByRole("searchbox"), "zzz");

    expect(await screen.findByText("ไม่พบเว็บไซต์ที่ตรงกับคำค้น")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /กรุงเทพมหานคร/ }),
    ).not.toBeInTheDocument();
  });

  it("shows a generic error when the list cannot be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("boom", { status: 500 })),
    );
    renderWithIntl(<DomainTable />);
    expect(
      await screen.findByText("โหลดรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"),
    ).toBeInTheDocument();
    expect(screen.queryByText("boom")).not.toBeInTheDocument();
  });

  it("loads the list again on retry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(page([gov]));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<DomainTable />);

    await screen.findByText("โหลดรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    await userEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));

    expect(
      await screen.findByRole("link", { name: /กรุงเทพมหานคร/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("โหลดรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"),
    ).not.toBeInTheDocument();
  });

  it("keeps the earlier rows with a warning when a search fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation((url: string) =>
          Promise.resolve(
            url.includes("q=zzz")
              ? new Response("boom", { status: 500 })
              : page([gov]),
          ),
        ),
    );
    renderWithIntl(<DomainTable />);
    await screen.findByRole("link", { name: /กรุงเทพมหานคร/ });

    await userEvent.type(screen.getByRole("searchbox"), "zzz");

    expect(
      await screen.findByText("ค้นหาไม่สำเร็จ รายการด้านล่างเป็นผลก่อนหน้า"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /กรุงเทพมหานคร/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ลองอีกครั้ง" }),
    ).toBeInTheDocument();
  });

  it("announces the result count once per settled search, not per keystroke", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string) =>
        Promise.resolve(
          url.includes("q=bang") ? page([gov], 1) : page([gov, evidenced], 60),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<DomainTable />);
    await screen.findByRole("link", { name: /กรุงเทพมหานคร/ });

    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    // The first load is not a search, so nothing is announced.
    expect(region).toHaveTextContent("");

    const changes: string[] = [];
    const observer = new MutationObserver(() =>
      changes.push(region.textContent ?? ""),
    );
    observer.observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    await userEvent.type(screen.getByRole("searchbox"), "bang");
    await waitFor(() => expect(region).toHaveTextContent("พบ 1 เว็บไซต์"));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    observer.disconnect();

    expect(changes.filter(Boolean)).toEqual(["พบ 1 เว็บไซต์"]);
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes("q=b")),
    ).toHaveLength(1);
  });

  it("pages with the query the shown rows belong to after a search fails", async () => {
    const third = { ...gov, domain: "bma.go.th", name: "สำนักงาน กทม." };
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const params = new URL(url, "http://x").searchParams;
      if (params.get("q") === "bang") {
        return Promise.resolve(new Response("boom", { status: 500 }));
      }
      return Promise.resolve(
        params.get("offset") === "0"
          ? page([gov, evidenced], 3)
          : page([third], 3),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<DomainTable />);
    await screen.findByRole("link", { name: /กรุงเทพมหานคร/ });

    await userEvent.type(screen.getByRole("searchbox"), "bang");
    await screen.findByText("ค้นหาไม่สำเร็จ รายการด้านล่างเป็นผลก่อนหน้า");
    await userEvent.click(screen.getByRole("button", { name: "ดูเพิ่ม" }));

    expect(
      await screen.findByRole("link", { name: /สำนักงาน กทม\./ }),
    ).toBeInTheDocument();
    const more = new URL(fetchMock.mock.calls.at(-1)![0], "http://x")
      .searchParams;
    expect(more.get("q")).toBe("");
    expect(more.get("offset")).toBe("2");
    expect(screen.getByText("แสดง 3 จาก 3 เว็บไซต์")).toBeInTheDocument();
  });

  it("does not offer Show more while a new search is loading", async () => {
    let release: (response: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation((url: string) =>
          url.includes("q=bang")
            ? new Promise<Response>((resolve) => (release = resolve))
            : Promise.resolve(page([gov, evidenced], 60)),
        ),
    );
    renderWithIntl(<DomainTable />);
    await screen.findByRole("button", { name: "ดูเพิ่ม" });

    await userEvent.type(screen.getByRole("searchbox"), "bang");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "ดูเพิ่ม" }),
      ).not.toBeInTheDocument(),
    );

    await act(async () => release(page([gov], 1)));
    expect(await screen.findByText("แสดง 1 จาก 1 เว็บไซต์")).toBeInTheDocument();
  });
});

import { act, screen } from "@testing-library/react";
import { Suspense, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import HowItWorksPage from "@/app/[locale]/how-it-works/page";
import NotFound from "@/app/[locale]/not-found";
import { renderWithIntl } from "@/test/render";

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
});

const params = (locale: string) => Promise.resolve({ locale }) as never;
const searchParams = Promise.resolve({});

/** Pages read `params` with `use()`, which suspends once; awaiting `act` lets it settle. */
async function renderPage(page: ReactElement, locale: "th" | "en" = "th") {
  await act(async () => {
    renderWithIntl(<Suspense fallback="loading">{page}</Suspense>, locale);
  });
}

describe("how it works page", () => {
  it("has an h1 and each block is a named section with an h2 title", async () => {
    await renderPage(<HowItWorksPage params={params("th")} searchParams={searchParams} />);
    expect(await screen.findByRole("heading", { level: 1, name: "วิธีการทำงาน" })).toBeInTheDocument();
    for (const title of [
      "คำตอบมาจากไหน",
      "“ข้อมูล ณ วันที่” หมายถึงอะไร",
      "อะไรเป็นข้อมูลจำลอง",
      "สิ่งที่บริการนี้ไม่ทำ",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: title })).toBeInTheDocument();
      expect(screen.getByRole("region", { name: title })).toBeInTheDocument();
    }
  });
});

describe("not-found page", () => {
  it("explains and offers Ask, Sources and Home", () => {
    renderWithIntl(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "ไม่พบหน้านี้" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ถามคำถาม" })).toHaveAttribute("href", "/th/ask");
    expect(screen.getByRole("link", { name: "ดูแหล่งข้อมูล" })).toHaveAttribute("href", "/th/sources");
    expect(screen.getByRole("link", { name: "กลับหน้าแรก" })).toHaveAttribute("href", "/th");
  });
});

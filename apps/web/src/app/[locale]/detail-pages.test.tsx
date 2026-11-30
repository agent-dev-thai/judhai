import { act, screen, within } from "@testing-library/react";
import { Suspense, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CasePage from "@/app/[locale]/case/[id]/page";
import DistrictPage from "@/app/[locale]/districts/[slug]/page";
import ReportPage from "@/app/[locale]/report/[id]/page";
import { SAMPLE_CASE_IDS, draftDemoReport, getDemoCase, submitDemoReport } from "@/lib/demo-cases";
import { renderWithIntl } from "@/test/render";

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
});

async function renderPage(page: ReactElement, locale: "th" | "en" = "th") {
  await act(async () => {
    renderWithIntl(<Suspense fallback="loading">{page}</Suspense>, locale);
  });
}

const idParams = (locale: string, id: string) => Promise.resolve({ locale, id }) as never;
const slugParams = (locale: string, slug: string) => Promise.resolve({ locale, slug }) as never;
const searchParams = Promise.resolve({});
const LAMP = "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ ทางเท้าข้างเสาก็ทรุด";

function submittedId(): { report: string; cases: string[] } {
  const draft = draftDemoReport({ text: LAMP, district: "bangna", locale: "th" });
  const result = submitDemoReport(draft.report_id, undefined, "th");
  if (!("report" in result)) throw new Error(result.error);
  return { report: result.report.report_id, cases: result.report.cases.map((item) => item.case_id) };
}

describe("report page", () => {
  it("renders the submitted report with its cases, date, sample label and a way back to chat", async () => {
    const { report, cases } = submittedId();
    await renderPage(<ReportPage params={idParams("th", report)} searchParams={searchParams} />);
    expect(await screen.findByRole("heading", { level: 1, name: "รายละเอียดการแจ้ง" })).toBeInTheDocument();
    expect(screen.getByText(report)).toBeInTheDocument();
    expect(screen.getAllByText("MOCK · ข้อมูลจำลอง").length).toBeGreaterThan(0);
    expect(screen.getByText(/ไม่มีหน่วยงานใดได้รับเรื่องนี้/)).toBeInTheDocument();
    expect(document.querySelector("time[datetime]")).not.toBeNull();
    for (const id of cases) {
      expect(screen.getByRole("link", { name: id })).toHaveAttribute("href", `/th/case/${id}`);
    }
    expect(screen.getByRole("link", { name: "ติดตามเรื่องนี้ในแชต" })).toHaveAttribute("href", "/th/ask?start=status");
    expect(screen.getByRole("link", { name: "ดูสำนักงานเขตบางนา" })).toHaveAttribute("href", "/th/districts/bangna");
    expect(screen.queryByRole("button", { name: "ส่งเรื่อง (จำลอง)" })).not.toBeInTheDocument();
  });

  it("renders a sample report in English", async () => {
    await renderPage(<ReportPage params={idParams("en", "R-BANGNA26")} searchParams={searchParams} />, "en");
    expect(await screen.findByRole("heading", { level: 1, name: "Report" })).toBeInTheDocument();
    expect(screen.getByText("Bang Na")).toBeInTheDocument();
  });

  it("says a draft was never submitted", async () => {
    const draft = draftDemoReport({ text: LAMP, district: "bangna", locale: "th" });
    await renderPage(<ReportPage params={idParams("th", draft.report_id)} searchParams={searchParams} />);
    expect(await screen.findByText(/ยังไม่ได้ส่ง/)).toBeInTheDocument();
  });

  it("explains an unknown number and offers sample reports and the chat", async () => {
    await renderPage(<ReportPage params={idParams("th", "R-AAAAAAAA")} searchParams={searchParams} />);
    expect(await screen.findByRole("heading", { level: 1, name: "ไม่พบเรื่องหมายเลขนี้" })).toBeInTheDocument();
    expect(screen.getByText(/R-AAAAAAAA/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /R-BANGNA26/ })).toHaveAttribute("href", "/th/report/R-BANGNA26");
    expect(screen.getByRole("link", { name: "ติดตามเรื่องในแชต" })).toHaveAttribute("href", "/th/ask?start=status");
  });

  it("does not crash on a malformed, encoded number", async () => {
    await renderPage(<ReportPage params={idParams("th", "%E0%A4%A")} searchParams={searchParams} />);
    expect(await screen.findByRole("heading", { level: 1, name: "ไม่พบเรื่องหมายเลขนี้" })).toBeInTheDocument();
  });
});

describe("case page", () => {
  it("renders the case with timeline, expected finish, its report and a way back to chat", async () => {
    const id = SAMPLE_CASE_IDS[0];
    const item = getDemoCase(id, "th");
    await renderPage(<CasePage params={idParams("th", id)} searchParams={searchParams} />);
    expect(await screen.findByRole("heading", { level: 1, name: "สถานะเรื่อง" })).toBeInTheDocument();
    const card = screen.getByRole("article", { name: item?.issue_label });
    expect(within(card).getByRole("list", { name: "ลำดับขั้นตอน" })).toBeInTheDocument();
    expect(within(card).getByText(/คาดว่าจะเสร็จ/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: `ดูรายละเอียดการแจ้ง ${item?.report_id}` })).toHaveAttribute(
      "href",
      `/th/report/${item?.report_id}`,
    );
    expect(screen.queryByRole("link", { name: /ดูรายละเอียดเรื่อง/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ติดตามเรื่องนี้ในแชต" })).toHaveAttribute("href", "/th/ask?start=status");
  });

  it("renders a case of a submitted report", async () => {
    const { cases } = submittedId();
    await renderPage(<CasePage params={idParams("en", cases[0])} searchParams={searchParams} />, "en");
    expect(await screen.findByRole("heading", { level: 1, name: "Case status" })).toBeInTheDocument();
    expect(screen.getByText("Metropolitan Electricity Authority")).toBeInTheDocument();
  });

  it("explains an unknown number and offers sample cases", async () => {
    await renderPage(<CasePage params={idParams("en", "C-AAAAAAAA")} searchParams={searchParams} />, "en");
    expect(await screen.findByRole("heading", { level: 1, name: "No case found with this number" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(SAMPLE_CASE_IDS[0]) })).toHaveAttribute(
      "href",
      `/en/case/${SAMPLE_CASE_IDS[0]}`,
    );
  });
});

describe("district page", () => {
  it("names the office, marks unchecked details and opens the chat for this district", async () => {
    await renderPage(<DistrictPage params={slugParams("th", "bangna")} searchParams={searchParams} />);
    expect(await screen.findByRole("heading", { level: 1, name: "สำนักงานเขตบางนา" })).toBeInTheDocument();
    expect(screen.getAllByText("ยังไม่ได้ตรวจสอบ").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "ถามเกี่ยวกับเขตนี้" })).toHaveAttribute("href", "/th/ask?start=ask&district=bangna");
    expect(screen.getByRole("link", { name: "แจ้งปัญหาในเขตนี้" })).toHaveAttribute("href", "/th/ask?start=report&district=bangna");
    expect(screen.getByRole("link", { name: /ค้นหาบนแผนที่/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/^https:\/\/www\.google\.com\/maps\/search\//),
    );
  });

  it("renders in English", async () => {
    await renderPage(<DistrictPage params={slugParams("en", "bangna")} searchParams={searchParams} />, "en");
    expect(await screen.findByRole("heading", { level: 1, name: "Bang Na District Office" })).toBeInTheDocument();
  });

  it("explains an unknown district and links to the chat", async () => {
    await renderPage(<DistrictPage params={slugParams("th", "atlantis")} searchParams={searchParams} />);
    expect(await screen.findByRole("heading", { level: 1, name: "ไม่พบเขตนี้" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ถามคำถาม" })).toHaveAttribute("href", "/th/ask");
  });
});

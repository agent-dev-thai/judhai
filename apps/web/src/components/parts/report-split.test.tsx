import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReportSplit } from "@/components/parts/report-split";
import { draftDemoReport, submitDemoReport } from "@/lib/demo-cases";
import type { Report } from "@/lib/chat-types";
import { renderWithIntl } from "@/test/render";

const LAMP = "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ ทางเท้าข้างเสาก็ทรุด";
const NOW = Date.UTC(2026, 10, 25, 3);

function draft(locale: "th" | "en" = "th"): Report {
  return draftDemoReport({ text: LAMP, district: "bangna", locale, now: NOW });
}

function submitted(report: Report, keep?: string[]): Report {
  const result = submitDemoReport(report.report_id, keep, "th", NOW);
  if (!("report" in result)) throw new Error(result.error);
  return result.report;
}

function respondWith(report: Report) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(report), { status: 200, headers: { "content-type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("ReportSplit layout", () => {
  it("gives the card title the full width, with its badges on a row below", () => {
    renderWithIntl(<ReportSplit report={draft()} />);
    const card = screen.getByRole("region", { name: "แยกเรื่องตามหน่วยงานที่รับผิดชอบ" });
    expect(card.querySelector("[data-slot='card-action']")).toBeNull();
    const title = within(card).getByRole("heading", { level: 2 });
    const status = within(card).getByText("ร่าง", { selector: "[data-slot=badge]" });
    expect(title.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts each case's agency under its title, not in a narrow column beside it", () => {
    const report = draft();
    renderWithIntl(<ReportSplit report={report} />);
    for (const item of report.cases) {
      const agency = screen.getAllByText(item.agency.name, { selector: "span" })[0];
      expect(agency.closest("[data-slot='item-actions']")).toBeNull();
      expect(agency.closest("[data-slot='item-content']")).not.toBeNull();
    }
  });
});

describe("ReportSplit draft", () => {
  it("explains before submission that one report becomes several cases and nothing is sent", () => {
    renderWithIntl(<ReportSplit report={draft()} />);
    const card = screen.getByRole("region", { name: "แยกเรื่องตามหน่วยงานที่รับผิดชอบ" });
    expect(within(card).getByText(/แยกเป็น 2 เรื่อง/)).toBeInTheDocument();
    expect(within(card).getByText(/ไม่มีข้อมูลใดถูกส่งไปยังหน่วยงานจริง/)).toBeInTheDocument();
    expect(within(card).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows agency, reason, ETA, channel and sample status on each case", () => {
    renderWithIntl(<ReportSplit report={draft()} />);
    const [pole] = screen.getAllByRole("listitem");
    expect(within(pole).getByText("การไฟฟ้านครหลวง")).toBeInTheDocument();
    expect(within(pole).getByText(/การไฟฟ้านครหลวง \(กฎตัวอย่าง\)/)).toBeInTheDocument();
    expect(within(pole).getByText("ใช้เวลาประมาณ 7 วัน")).toBeInTheDocument();
    expect(within(pole).getByText(/MEA Call Center 1130/)).toBeInTheDocument();
    expect(within(pole).getByText("MOCK · ข้อมูลจำลอง")).toBeInTheDocument();
  });

  it("removes a case, moves focus to its Restore button, and restores it with focus back on Remove", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ReportSplit report={draft()} />);
    await user.click(screen.getByRole("button", { name: "แก้ไข" }));
    await user.click(screen.getByRole("button", { name: "นำ “เสาไฟฟ้าเอียง / สายไฟห้อยต่ำ” ออก" }));

    const restore = screen.getByRole("button", { name: "นำ “เสาไฟฟ้าเอียง / สายไฟห้อยต่ำ” กลับมา" });
    expect(restore).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("นำ “เสาไฟฟ้าเอียง / สายไฟห้อยต่ำ” ออกแล้ว");
    expect(screen.getByText(/แยกเป็น 1 เรื่อง/)).toBeInTheDocument();
    // The last remaining case cannot be removed.
    expect(screen.getByRole("button", { name: "นำ “ทางเท้าชำรุด / ทรุด” ออก" })).toBeDisabled();

    await user.click(restore);
    expect(screen.getByRole("button", { name: "นำ “เสาไฟฟ้าเอียง / สายไฟห้อยต่ำ” ออก" })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("นำ “เสาไฟฟ้าเอียง / สายไฟห้อยต่ำ” กลับมาแล้ว");
    expect(screen.getByText(/แยกเป็น 2 เรื่อง/)).toBeInTheDocument();
  });

  it("keeps removed cases restorable after Done, until submission", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ReportSplit report={draft()} />);
    await user.click(screen.getByRole("button", { name: "แก้ไข" }));
    await user.click(screen.getByRole("button", { name: /นำ “เสาไฟฟ้าเอียง/ }));
    await user.click(screen.getByRole("button", { name: "เสร็จสิ้น" }));
    expect(screen.getByRole("button", { name: /กลับมา$/ })).toBeInTheDocument();
  });

  it("works with the keyboard only", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ReportSplit report={draft()} />);
    screen.getByRole("button", { name: "แก้ไข" }).focus();
    await user.keyboard("{Enter}");
    screen.getByRole("button", { name: /นำ “ทางเท้า/ }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: /นำ “ทางเท้าชำรุด \/ ทรุด” กลับมา/ })).toHaveFocus();
    await user.keyboard(" ");
    expect(screen.getByRole("button", { name: /นำ “ทางเท้าชำรุด \/ ทรุด” ออก/ })).toHaveFocus();
  });

  it("submits only the kept cases with the page language", async () => {
    const user = userEvent.setup();
    const report = draft();
    const fetchMock = respondWith(submitted(report, [report.cases[1].case_id]));
    const onSubmitted = vi.fn();
    renderWithIntl(<ReportSplit report={report} onSubmitted={onSubmitted} />);
    await user.click(screen.getByRole("button", { name: "แก้ไข" }));
    await user.click(screen.getByRole("button", { name: /นำ “เสาไฟ/ }));
    await user.click(screen.getByRole("button", { name: "ส่งเรื่อง (จำลอง)" }));

    await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/reports/${report.report_id}/submit`);
    expect(JSON.parse(init.body)).toEqual({ case_ids: [report.cases[1].case_id], locale: "th" });
  });
});

describe("ReportSplit submitted", () => {
  it("confirms that nothing reached an agency, and moves focus to that confirmation", async () => {
    const user = userEvent.setup();
    const report = draft();
    const done = submitted(report);
    respondWith(done);
    const { rerender } = renderWithIntl(<ReportSplit report={report} onSubmitted={() => {}} />);
    await user.click(screen.getByRole("button", { name: "ส่งเรื่อง (จำลอง)" }));
    // The chat swaps the draft for the submitted report in the same place.
    await waitFor(() => expect(screen.queryByRole("button", { name: "กำลังส่ง…" })).not.toBeInTheDocument());
    rerender(<ReportSplit report={done} onSubmitted={() => {}} />);

    const confirmation = await screen.findByRole("heading", { name: "ส่งเรื่องแล้ว (จำลอง)" });
    await waitFor(() => expect(confirmation).toHaveFocus());
    expect(screen.getByText(/ไม่มีหน่วยงานใดได้รับเรื่องนี้/)).toBeInTheDocument();
    expect(screen.getByText(/2 เรื่อง แยกตามหน่วยงาน/)).toBeInTheDocument();
  });

  it("gives copyable report and case numbers and links to their pages", async () => {
    const user = userEvent.setup();
    const done = submitted(draft());
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithIntl(<ReportSplit report={done} />);

    expect(screen.getByRole("link", { name: "ดูรายละเอียดการแจ้ง" })).toHaveAttribute("href", `/th/report/${done.report_id}`);
    for (const item of done.cases) {
      expect(screen.getByRole("link", { name: item.case_id })).toHaveAttribute("href", `/th/case/${item.case_id}`);
    }
    await user.click(screen.getByRole("button", { name: `คัดลอกหมายเลขการแจ้ง ${done.report_id}` }));
    expect(writeText).toHaveBeenCalledWith(done.report_id);
    expect(await screen.findByRole("status")).toHaveTextContent("คัดลอกแล้ว");
    await user.click(screen.getByRole("button", { name: `คัดลอกหมายเลขเรื่อง ${done.cases[0].case_id}` }));
    expect(writeText).toHaveBeenLastCalledWith(done.cases[0].case_id);
    expect(screen.queryByRole("button", { name: "แก้ไข" })).not.toBeInTheDocument();
  });

  it("shows a read-only draft on a page without submit or edit", () => {
    renderWithIntl(<ReportSplit report={draft()} readOnly />);
    expect(screen.queryByRole("button", { name: "ส่งเรื่อง (จำลอง)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "แก้ไข" })).not.toBeInTheDocument();
  });

  it("speaks English under the English locale", () => {
    renderWithIntl(<ReportSplit report={draft("en")} />, "en");
    expect(screen.getByText(/split into 2 cases/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is sent to a real agency/)).toBeInTheDocument();
  });
});

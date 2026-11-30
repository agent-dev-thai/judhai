import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CaseStatusList } from "@/components/parts/case-status";
import { SAMPLE_CASE_IDS, getDemoCase } from "@/lib/demo-cases";
import type { CaseStatus } from "@/lib/chat-types";
import { renderWithIntl } from "@/test/render";

const NOW = Date.UTC(2026, 10, 25, 3);
const samples = SAMPLE_CASE_IDS.map((id) => getDemoCase(id, "th", NOW)).filter((item): item is CaseStatus => item !== null);
const find = (step: string) => samples.find((item) => item.status === step) as CaseStatus;

describe("CaseStatusList", () => {
  it("shows agency, current status, expected finish as a date and the timeline", () => {
    const item = find("in_progress");
    renderWithIntl(<CaseStatusList cases={[item]} />);
    const card = screen.getByRole("article", { name: item.issue_label });
    expect(within(card).getByText(item.agency.name)).toBeInTheDocument();
    const expected = within(card).getByText(/คาดว่าจะเสร็จ/);
    const time = expected.querySelector("time");
    expect(time).toHaveAttribute("datetime", item.expected_done);
    expect(time?.textContent).toMatch(/2569/);
    const timeline = within(card).getByRole("list", { name: "ลำดับขั้นตอน" });
    const steps = within(timeline).getAllByRole("listitem");
    expect(steps).toHaveLength(item.timeline.length);
    expect(steps.at(-1)).toHaveAttribute("aria-current", "step");
    expect(steps[0].querySelector("time")).toHaveAttribute("datetime", item.timeline[0].date);
  });

  it("gives the title the full card width: badges and the agency sit on their own row below it", () => {
    const item = find("in_progress");
    renderWithIntl(<CaseStatusList cases={[item]} />);
    const card = screen.getByRole("article", { name: item.issue_label });
    expect(card.querySelector("[data-slot='card-action']")).toBeNull();
    const title = within(card).getByRole("heading", { name: item.issue_label });
    const agency = within(card).getByText(item.agency.name);
    const badge = within(card).getAllByText(/./, { selector: "[data-slot=badge]" })[0];
    for (const below of [agency, badge]) {
      expect(title.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("says in text when a case is overdue or needs information", () => {
    renderWithIntl(<CaseStatusList cases={samples} />);
    expect(screen.getAllByText("เกินกำหนด")).toHaveLength(1);
    const needs = screen.getByRole("article", { name: find("needs_info").issue_label });
    expect(within(needs).getByText("ต้องการข้อมูลเพิ่ม", { selector: "[data-slot=badge]" })).toBeInTheDocument();
    expect(within(needs).getByText(/รูปถ่าย/)).toBeInTheDocument();
  });

  it("links to the case and its report", () => {
    const item = find("received");
    renderWithIntl(<CaseStatusList cases={[item]} />);
    expect(screen.getByRole("link", { name: `ดูรายละเอียดเรื่อง ${item.case_id}` })).toHaveAttribute("href", `/th/case/${item.case_id}`);
    expect(screen.getByRole("link", { name: `ดูรายละเอียดการแจ้ง ${item.report_id}` })).toHaveAttribute("href", `/th/report/${item.report_id}`);
  });

  it("can leave out its own link on the case page", () => {
    const item = find("received");
    renderWithIntl(<CaseStatusList cases={[item]} linkToCase={false} />);
    expect(screen.queryByRole("link", { name: /ดูรายละเอียดเรื่อง/ })).not.toBeInTheDocument();
  });

  it("formats dates in English under the English locale", () => {
    const item = getDemoCase(SAMPLE_CASE_IDS[0], "en", NOW) as CaseStatus;
    renderWithIntl(<CaseStatusList cases={[item]} />, "en");
    expect(screen.getByText(/Expected to finish/).querySelector("time")?.textContent).toMatch(/2026/);
  });
});

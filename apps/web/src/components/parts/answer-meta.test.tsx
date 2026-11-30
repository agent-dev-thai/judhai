import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AnswerMeta, CheckWithAgency, GeneralGuidance } from "@/components/parts/answer-meta";
import type { AnswerData } from "@/lib/chat-types";
import { renderWithIntl } from "@/test/render";

const notFound: AnswerData = {
  answer_id: "A-1",
  not_found: true,
  refused: false,
  as_of: null,
  translated: false,
  citations: [],
};

describe("AnswerMeta, not found", () => {
  it("lists the closest pages as places to look, not as an answer", () => {
    renderWithIntl(
      <AnswerMeta
        data={{
          ...notFound,
          related: [{ url: "https://www.bora.dopa.go.th/services", title: "งานบริการ", domain: "bora.dopa.go.th" }],
        }}
      />,
    );
    expect(screen.getByText("ไม่พบข้อมูล")).toBeInTheDocument();
    expect(screen.getByText("หน้าที่ใกล้เคียงที่สุดในระบบ (อาจไม่ตรงคำถาม)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "งานบริการ" })).toHaveAttribute("href", "https://www.bora.dopa.go.th/services");
  });

  it("shows no list when nothing close was found", () => {
    renderWithIntl(<AnswerMeta data={notFound} />);
    expect(screen.queryByText(/หน้าที่ใกล้เคียง/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูเว็บไซต์ที่อยู่ในระบบ" })).toBeInTheDocument();
  });
});

describe("AnswerMeta, no general flag", () => {
  it("renders nothing for an answer with no date, stale source or translation", () => {
    const { container } = renderWithIntl(<AnswerMeta data={{ ...notFound, not_found: false }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("AnswerMeta, provenance text size", () => {
  it("never puts the as-of date or the translation notice in the smallest text role", () => {
    const { container } = renderWithIntl(
      <AnswerMeta data={{ ...notFound, not_found: false, as_of: "2026-11-20", translated: true }} />,
      "en",
    );
    const meta = container.firstElementChild as HTMLElement;
    expect(meta).toHaveTextContent(/as of/i);
    expect(meta).toHaveClass("text-sm");
    expect(meta).not.toHaveClass("text-xs");
    expect(container.querySelector(".text-xs")).toBeNull();
  });
});

describe("GeneralGuidance", () => {
  it("is a labelled region that says it is not confirmed by an official page", () => {
    renderWithIntl(<GeneralGuidance text="ติดต่อสำนักงานเขต" />);
    const region = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    expect(region).toHaveTextContent("ติดต่อสำนักงานเขต");
    expect(region).toHaveTextContent("ยังไม่มีหน้าเว็บราชการยืนยัน");
  });

  it("tags itself with a small warning tint, and leaves the text itself as ordinary body text", () => {
    renderWithIntl(<GeneralGuidance text="ติดต่อสำนักงานเขต" />);
    const tag = screen.getByText("ยังไม่มีหน้าเว็บราชการยืนยัน").parentElement as HTMLElement;
    expect(tag).toHaveClass("bg-warning-soft", "text-warning", "w-fit");
    expect(screen.getByText("ติดต่อสำนักงานเขต").closest(".text-warning")).toBeNull();
  });

  it("puts the tag first on its own, and last when cited text follows", () => {
    const { unmount } = renderWithIntl(<GeneralGuidance text="ติดต่อสำนักงานเขต" />);
    let region = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    expect(region.firstElementChild).toHaveTextContent("คำแนะนำทั่วไปจาก AI");
    unmount();
    renderWithIntl(<GeneralGuidance text="ติดต่อสำนักงานเขต" labelFirst={false} />);
    region = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    expect(region.lastElementChild).toHaveTextContent("คำแนะนำทั่วไปจาก AI");
  });

  it("is worded in English too", () => {
    renderWithIntl(<GeneralGuidance text="Contact the district office" />, "en");
    const region = screen.getByRole("region", { name: "General guidance from AI" });
    expect(region).toHaveTextContent("No official page confirms this yet");
  });

  it("never turns text into links", () => {
    renderWithIntl(<GeneralGuidance text="ดู [ที่นี่](https://evil.example.com) หรือ [1]" />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("CheckWithAgency", () => {
  it("keeps the caveat out of the smallest text role", () => {
    renderWithIntl(<CheckWithAgency />);
    const caveat = screen.getByText("ตรวจสอบกับหน่วยงานก่อนดำเนินการ");
    expect(caveat).toHaveClass("text-sm", "text-muted-foreground");
    expect(caveat).not.toHaveClass("text-xs");
  });
});

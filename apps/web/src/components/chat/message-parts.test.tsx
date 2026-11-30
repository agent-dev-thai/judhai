import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MessageParts,
  replaceReportPart,
} from "@/components/chat/message-parts";
import type { ChatMessage } from "@/lib/chat-types";
import {
  answerFound,
  answerNotFound,
  assistant,
  caseStatus,
  draftReport,
  submittedReport,
} from "@/test/fixtures";
import { renderWithIntl } from "@/test/render";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MessageParts", () => {
  it("renders a user message as a neutral pill, not a primary-coloured bubble", () => {
    const message: ChatMessage = {
      id: "U1",
      role: "user",
      parts: [{ type: "text", text: "ต่ออายุบัตรประชาชน" }],
    };
    const { container } = renderWithIntl(<MessageParts message={message} />);
    const text = screen.getByText("ต่ออายุบัตรประชาชน");
    expect(text.closest("[data-slot='bubble']")).toHaveAttribute("data-variant", "secondary");
    expect(container.querySelector(".bg-primary, [data-variant='default']")).toBeNull();
  });

  it("renders an answer as plain text with no bubble around it", () => {
    const message = assistant([
      { type: "text", text: "ใช้บัตรเดิม", state: "done" },
      { type: "data-answer", data: { ...answerFound, citations: [], as_of: null } },
    ]);
    const { container } = renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText("ใช้บัตรเดิม").closest("[data-slot='bubble']")).toBeNull();
    expect(container.querySelector("[data-slot='bubble-content']")).toBeNull();
  });

  it("renders text, sources and the as-of line of an answer", () => {
    const message = assistant([
      { type: "text", text: "ใช้บัตรเดิม [1]", state: "done" },
      {
        type: "source-url",
        sourceId: "1",
        url: "https://www.example.go.th/id-card",
        title: "การทำบัตรประจำตัวประชาชน",
      },
      { type: "data-answer", data: answerFound },
    ]);
    renderWithIntl(<MessageParts message={message} />);

    expect(screen.getByText(/ใช้บัตรเดิม/)).toBeInTheDocument();
    // C05: one line with the count; opened, one chip per source with the agency, and the checked date once.
    expect(screen.queryByRole("link", { name: /เปิดต้นฉบับ/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /1 แหล่งข้อมูล/ }));
    expect(screen.getByRole("link", { name: /เปิดต้นฉบับ: กรมตัวอย่าง/ })).toHaveAttribute("href", page);
    const checked = screen.getByText(/ตรวจสอบ/);
    expect(checked).toHaveTextContent("ตรวจสอบ 20 พ.ย. 2569");
    expect(checked.querySelector("time")).toHaveAttribute("datetime", "2026-11-20T03:00:00.000Z");
    expect(screen.queryByText(/ข้อมูล ณ วันที่/)).not.toBeInTheDocument();
    expect(screen.getAllByText("ข้อมูลอาจไม่เป็นปัจจุบัน").length).toBeGreaterThan(0);
  });

  it("drops links that are not citations and never renders raw HTML", () => {
    const message = assistant([
      {
        type: "text",
        text: "ดู [ที่นี่](https://evil.example.com) <script>alert(1)</script><b>หนา</b>",
        state: "done",
      },
    ]);
    const { container } = renderWithIntl(<MessageParts message={message} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });

  it("adds the translation notice in English", () => {
    const message = assistant([
      { type: "data-answer", data: { ...answerFound, translated: true } },
    ]);
    renderWithIntl(<MessageParts message={message} />, "en");
    expect(
      screen.getByText(
        "Translated from Thai official sources. The Thai original is authoritative.",
      ),
    ).toBeInTheDocument();
  });

  it("hides streamed text and sources when the answer is not found", () => {
    const message = assistant([
      { type: "text", text: "ข้อความที่ไม่ควรเห็น", state: "done" },
      { type: "source-url", sourceId: "1", url: "https://www.example.go.th/x" },
      { type: "data-answer", data: answerNotFound },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.queryByText("ข้อความที่ไม่ควรเห็น")).not.toBeInTheDocument();
    expect(screen.queryByText(/แหล่งข้อมูล$/)).not.toBeInTheDocument();
    expect(screen.getByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ดูเว็บไซต์ที่อยู่ในระบบ" })).toHaveAttribute(
      "href",
      "/th/sources",
    );
  });

  it("links not-found to the district page when a district is known", () => {
    const message = assistant([{ type: "data-answer", data: answerNotFound }]);
    renderWithIntl(<MessageParts message={message} district="bangna" />);
    expect(screen.getByRole("link", { name: "ดูข้อมูลสำนักงานเขต" })).toHaveAttribute(
      "href",
      "/th/districts/bangna",
    );
  });

  it("renders data-intent as nothing", () => {
    const message = assistant([
      { type: "data-intent", data: { intent: "ask", confidence: 0.9 } },
    ]);
    const { container } = renderWithIntl(<MessageParts message={message} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the intent clarify with the client's own copy when the server sends none", async () => {
    const onAsk = vi.fn();
    const message = assistant([
      { type: "data-clarify", data: { kind: "intent", question: null, options: [] } },
    ]);
    // C32: the fixed choices are a clarify-pick block; picking one asks with its label.
    renderWithIntl(<MessageParts message={message} interactive onAsk={onAsk} />);
    expect(screen.getByText("ต้องการทำอะไร")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "แจ้งปัญหา" }));
    expect(onAsk).toHaveBeenCalledWith("แจ้งปัญหา");
  });

  it("renders clarify options as chips, disabled on older messages", () => {
    const message = assistant([
      {
        type: "data-clarify",
        data: { kind: "case", question: "เรื่องหมายเลขใด", options: ["C-1", { value: "C-2", label: "C-2 (MOCK)" }] },
      },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText("เรื่องหมายเลขใด")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "C-1" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "C-2 (MOCK)" })).toBeDisabled();
  });

  it("renders the district clarify as a picker", () => {
    const message = assistant([
      {
        type: "data-clarify",
        data: { kind: "district", question: "ปัญหาอยู่ในเขตไหน", options: [{ value: "bangna", label: "บางนา" }] },
      },
    ]);
    renderWithIntl(<MessageParts message={message} interactive />);
    expect(screen.getByText("ปัญหาอยู่ในเขตไหน")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /เลือกเขต/ })).toBeEnabled();
  });

  it("renders a draft report split card with one row per case", () => {
    const message = assistant([{ type: "data-report", data: draftReport }]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText("แยกเรื่องตามหน่วยงานที่รับผิดชอบ")).toBeInTheDocument();
    expect(screen.getByText("เสาไฟเอียง")).toBeInTheDocument();
    expect(screen.getByText("การไฟฟ้านครหลวง")).toBeInTheDocument();
    expect(screen.getByText("ทางเท้าชำรุด / ทรุด")).toBeInTheDocument();
    expect(screen.getByText("ยังไม่ทราบหน่วยงานที่รับผิดชอบ")).toBeInTheDocument();
    expect(screen.getByText("กฎยังไม่ได้ตรวจสอบ")).toBeInTheDocument();
    expect(screen.getByText("ใช้เวลาประมาณ 7 วัน")).toBeInTheDocument();
    expect(screen.getAllByText("MOCK · ข้อมูลจำลอง").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "ส่งเรื่อง (จำลอง)" })).toBeInTheDocument();
  });

  it("submits a report and hands back the server's report", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(submittedReport), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const onSubmitted = vi.fn();
    const message = assistant([{ type: "data-report", data: draftReport }]);
    renderWithIntl(
      <MessageParts message={message} onReportSubmitted={onSubmitted} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "ส่งเรื่อง (จำลอง)" }));

    // The submitted report has its own id, so the draft's id comes along to find the part to replace.
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(submittedReport, "R-TEST0001"));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/reports/R-TEST0001/submit");
    expect(init.method).toBe("POST");
  });

  it("shows a generic error when submitting fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("secret detail", { status: 500 })),
    );
    const message = assistant([{ type: "data-report", data: draftReport }]);
    renderWithIntl(<MessageParts message={message} />);
    await userEvent.click(screen.getByRole("button", { name: "ส่งเรื่อง (จำลอง)" }));
    expect(
      await screen.findByText("ส่งเรื่องไม่สำเร็จ กรุณาลองอีกครั้ง"),
    ).toBeInTheDocument();
    expect(screen.queryByText("secret detail")).not.toBeInTheDocument();
  });

  it("renders a submitted report with IDs and links", () => {
    const message = assistant([{ type: "data-report", data: submittedReport }]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText("R-TEST0001")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "C-TEST0001" })).toHaveAttribute(
      "href",
      "/th/case/C-TEST0001",
    );
    expect(screen.getByRole("link", { name: "ดูรายละเอียดการแจ้ง" })).toHaveAttribute(
      "href",
      "/th/report/R-TEST0001",
    );
    expect(screen.queryByRole("button", { name: "ส่งเรื่อง (จำลอง)" })).not.toBeInTheDocument();
  });

  it("renders case status blocks with overdue as text", () => {
    const message = assistant([
      { type: "data-case-status", data: { cases: [caseStatus] } },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText("เกินกำหนด")).toBeInTheDocument();
    expect(screen.getByText("การไฟฟ้านครหลวงกำลังดำเนินการ")).toBeInTheDocument();
    // The expected finish is a localized date on a machine-readable <time>.
    const expected = screen.getByText(/คาดว่าจะเสร็จ/).querySelector("time");
    expect(expected).toHaveAttribute("datetime", "2026-12-01");
    expect(expected).toHaveTextContent("1 ธันวาคม 2569");
    expect(screen.getAllByText("กำลังดำเนินการ").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /C-TEST0001/ })).toHaveAttribute(
      "href",
      "/th/case/C-TEST0001",
    );
  });
});

const page = "https://www.example.go.th/id-card";
const sourceOne = {
  type: "source-url" as const,
  sourceId: "1",
  url: page,
  title: "การทำบัตรประจำตัวประชาชน",
};

describe("MessageParts, citations", () => {
  it("renders [n] as a real link usable without hover, named by its source title", () => {
    const message = assistant([
      { type: "text", text: "ใช้บัตรเดิม [1] และถ่ายรูปใหม่", state: "done" },
      sourceOne,
      { type: "data-answer", data: answerFound },
    ]);
    renderWithIntl(<MessageParts message={message} />);

    const link = screen.getAllByRole("link", { name: /^\[1\].*การทำบัตรประจำตัวประชาชน/ })[0];
    expect(link).toHaveAttribute("href", page);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAccessibleName(/\[1\].*การทำบัตรประจำตัวประชาชน.*เปิดในแท็บใหม่/);
    expect(link).toHaveTextContent("[1]");
    // An inline chip that keeps the sentence's line height: no box, no forced 44px line, body-sized label.
    expect(link.className).not.toMatch(/(^|\s)(inline-flex|min-h-11|min-w-11|text-xs)(\s|$)/);
    expect(link).toHaveClass("inline", "align-baseline", "text-sm");
    // The 44px target is an invisible box centred on the chip (Tailwind size-11 = 2.75rem).
    expect(link).toHaveClass("relative", "after:absolute", "after:size-11", "after:-translate-x-1/2", "after:-translate-y-1/2");
    // Nothing needs hover or a popup to reach the source.
    expect(screen.queryByRole("button", { name: /example\.go\.th/ })).not.toBeInTheDocument();
    // The marker text is replaced by the link, not duplicated beside it.
    expect(screen.queryByText("[1]", { selector: "p" })).not.toBeInTheDocument();
  });

  it("is reachable by keyboard: Tab lands on the inline link and the source row link, in order", async () => {
    const message = assistant([
      { type: "text", text: "ใช้บัตรเดิม [1]", state: "done" },
      sourceOne,
      { type: "data-answer", data: answerFound },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    await userEvent.tab();
    expect(screen.getAllByRole("link")[0]).toHaveFocus();
    expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", page);
    await userEvent.tab(); // the one-line sources toggle
    expect(screen.getByRole("button", { name: /แหล่งข้อมูล/ })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.tab(); // the source chip it opened
    expect(screen.getAllByRole("link").at(-1)).toHaveFocus();
  });

  it("turns adjacent markers [1][2] into two separate links", () => {
    const message = assistant([
      { type: "text", text: "ข้อมูลนี้ [1][2] ตรงกัน", state: "done" },
      sourceOne,
      { type: "source-url", sourceId: "2", url: "https://www.example.go.th/house", title: "ทะเบียนบ้าน" },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    const inline = screen.getAllByRole("link", { name: /^\[[12]\]/ }).filter((link) => link.className.includes("after:size-11"));
    expect(inline.map((link) => link.getAttribute("href"))).toEqual([page, "https://www.example.go.th/house"]);
    expect(screen.queryByText(/\[1\]\[2\]/)).not.toBeInTheDocument();
    // A small gap between neighbours, so their hit areas do not sit fully on top of each other.
    for (const link of inline) {
      expect(link).toHaveClass("mx-0.5");
    }
  });

  it("links a marker followed by a colon mid-sentence, but not a line-start Markdown definition", () => {
    const message = assistant([
      { type: "text", text: "ดูแบบฟอร์ม [1]: ใช้ทะเบียนบ้าน\n\n[1]: https://evil.example.com", state: "done" },
      sourceOne,
    ]);
    renderWithIntl(<MessageParts message={message} />);
    const inline = screen.getAllByRole("link").filter((link) => link.className.includes("after:size-11"));
    expect(inline).toHaveLength(1);
    expect(inline[0]).toHaveAttribute("href", page);
    expect(screen.queryByRole("link", { name: /evil/ })).not.toBeInTheDocument();
  });

  it("leaves a [n] with no matching source as plain text", () => {
    const message = assistant([
      { type: "text", text: "ข้อมูล [2] ไม่มีแหล่ง", state: "done" },
      sourceOne,
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText(/\[2\]/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^\[2\]/ })).not.toBeInTheDocument();
  });
});

describe("MessageParts, general guidance", () => {
  const partly = assistant([
    { type: "text", text: "แจ้งภายใน 15 วัน [1]", state: "done" },
    sourceOne,
    { type: "data-guidance", id: "G-1", data: { text: "ค่าธรรมเนียมโดยทั่วไปไม่เสีย [1](https://evil.example.com)" } },
    { type: "data-answer", data: answerFound },
  ]);

  it("shows official content and guidance as separate, labelled sections", () => {
    renderWithIntl(<MessageParts message={partly} />);
    const guidance = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    expect(within(guidance).getByText(/ค่าธรรมเนียมโดยทั่วไปไม่เสีย/)).toBeInTheDocument();
    // The caveat sits with the sources, under the whole answer.
    expect(screen.getByText(/ตรวจสอบกับหน่วยงานก่อนดำเนินการ/)).toBeInTheDocument();
    // The official text is outside the guidance section, and the guidance text is not in the official bubble.
    expect(within(guidance).queryByText(/แจ้งภายใน 15 วัน/)).not.toBeInTheDocument();
    expect(screen.getByText(/แจ้งภายใน 15 วัน/).closest("section")).toBeNull();
    // Guidance never carries citation links, even if the text contains something link-shaped.
    expect(within(guidance).queryByRole("link")).not.toBeInTheDocument();
  });

  it("official text first, then guidance, then the sources, the caveat and the action bar", () => {
    renderWithIntl(<MessageParts message={partly} />);
    const guidance = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    const official = screen.getByText(/แจ้งภายใน 15 วัน/);
    const sources = screen.getByRole("button", { name: /แหล่งข้อมูล/ });
    const caveat = screen.getByText("ตรวจสอบกับหน่วยงานก่อนดำเนินการ");
    const sequence = [official, guidance, sources, caveat];
    for (let i = 1; i < sequence.length; i++) {
      expect(sequence[i - 1].compareDocumentPosition(sequence[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("always tags guidance above its own text, with or without cited text before it", () => {
    const { unmount } = renderWithIntl(<MessageParts message={partly} />);
    let region = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    expect(region.firstElementChild).toHaveTextContent("คำแนะนำทั่วไปจาก AI");
    unmount();
    const alone = assistant([
      { type: "data-guidance", id: "G-1", data: { text: "ติดต่อสำนักงานเขต" } },
      { type: "data-answer", data: { ...answerFound, citations: [], as_of: null } },
    ]);
    renderWithIntl(<MessageParts message={alone} />);
    region = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    expect(region.firstElementChild).toHaveTextContent("คำแนะนำทั่วไปจาก AI");
  });

  it("keeps uncited official-looking text in the guidance section when the answer is marked general", () => {
    const message = assistant([
      { type: "text", text: "ลองถามที่สำนักงานเขต", state: "done" },
      { type: "data-guidance", id: "G-1", data: { text: "นำบัตรประชาชนไปด้วย" } },
      { type: "data-answer", data: { ...answerFound, citations: [], as_of: null, general: true } },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    const guidance = screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" });
    expect(within(guidance).getByText(/ลองถามที่สำนักงานเขต/)).toBeInTheDocument();
    expect(within(guidance).getByText(/นำบัตรประชาชนไปด้วย/)).toBeInTheDocument();
    expect(screen.getAllByText(/ลองถามที่สำนักงานเขต/)).toHaveLength(1);
  });

  it("shows guidance alone, with no source list, when nothing official applies", () => {
    const message = assistant([
      { type: "data-guidance", id: "G-1", data: { text: "ติดต่อสำนักงานเขต" } },
      { type: "data-answer", data: { ...answerFound, citations: [], as_of: null } },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByRole("region", { name: "คำแนะนำทั่วไปจาก AI" })).toHaveTextContent("ติดต่อสำนักงานเขต");
    expect(screen.queryByText(/แหล่งข้อมูล$/)).not.toBeInTheDocument();
  });

  it("titles the guidance section at the same level as the report and case cards, so the outline has no skip", () => {
    renderWithIntl(<MessageParts message={partly} />);
    expect(screen.getByRole("heading", { level: 2, name: "คำแนะนำทั่วไปจาก AI" })).toBeInTheDocument();
  });

  it("renders the label in English", () => {
    renderWithIntl(<MessageParts message={partly} />, "en");
    expect(screen.getByRole("region", { name: "General guidance from AI" })).toBeInTheDocument();
  });

  it("hides guidance when the answer is not found", () => {
    const message = assistant([
      { type: "data-guidance", id: "G-1", data: { text: "ข้อความที่ไม่ควรเห็น" } },
      { type: "data-answer", data: answerNotFound },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.queryByText("ข้อความที่ไม่ควรเห็น")).not.toBeInTheDocument();
  });
});

describe("MessageParts, one answer block", () => {
  it("puts the action bar once at the end of the answer, and follow-up questions below it", () => {
    const message = assistant([
      { type: "text", text: "แจ้งภายใน 15 วัน [1]", state: "done" },
      sourceOne,
      { type: "data-answer", data: answerFound },
      { type: "data-block", id: "block-quick-replies", data: { kind: "quick-replies", options: ["มีค่าธรรมเนียมไหม"] } },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    const sources = screen.getByRole("button", { name: /แหล่งข้อมูล/ });
    const copy = screen.getByRole("button", { name: /คัดลอก/ });
    const follow = screen.getByRole("button", { name: "มีค่าธรรมเนียมไหม" });
    expect(sources.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(copy.compareDocumentPosition(follow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a source numbered [5] by the server as [1]", () => {
    const message = assistant([
      { type: "text", text: "ขึ้นกับจุดประสงค์ [5]", state: "done" },
      { ...sourceOne, sourceId: "5" },
      { type: "data-answer", data: { ...answerFound, citations: answerFound.citations.map((c) => ({ ...c, source_id: "5" })) } },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByRole("link", { name: /^\[1\]/ })).toBeInTheDocument();
    expect(screen.queryByText(/\[5\]/)).not.toBeInTheDocument();
  });
});

describe("MessageParts, incomplete replies", () => {
  it("marks a reply cut off mid-text as incomplete", () => {
    const message = assistant([{ type: "text", text: "ขั้นตอนแรกคือ", state: "streaming" }]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText("คำตอบนี้ยังไม่ครบ")).toBeInTheDocument();
    expect(screen.getByText(/ขั้นตอนแรกคือ/)).toBeInTheDocument();
  });

  it("offers recovery on the newest incomplete reply and never on older ones", async () => {
    const onRetry = vi.fn();
    const message = assistant([{ type: "text", text: "ขั้นตอนแรกคือ", state: "streaming" }]);
    const { unmount } = renderWithIntl(<MessageParts message={message} interactive onRetry={onRetry} />);
    await userEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    unmount();
    renderWithIntl(<MessageParts message={message} onRetry={onRetry} />);
    expect(screen.getByText("คำตอบนี้ยังไม่ครบ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ลองอีกครั้ง" })).not.toBeInTheDocument();
  });

  it("marks guidance with no closing answer as incomplete", () => {
    const message = assistant([{ type: "data-guidance", id: "G-1", data: { text: "ติดต่อ" } }]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.getByText("คำตอบนี้ยังไม่ครบ")).toBeInTheDocument();
  });

  it("does not mark a reply that is still streaming, or a finished one", () => {
    const live = assistant([{ type: "text", text: "กำลังตอบ", state: "streaming" }]);
    const { unmount } = renderWithIntl(<MessageParts message={live} streaming />);
    expect(screen.queryByText("คำตอบนี้ยังไม่ครบ")).not.toBeInTheDocument();
    unmount();
    const done = assistant([
      { type: "text", text: "เสร็จแล้ว [1]", state: "done" },
      sourceOne,
      { type: "data-answer", data: answerFound },
    ]);
    renderWithIntl(<MessageParts message={done} />);
    expect(screen.queryByText("คำตอบนี้ยังไม่ครบ")).not.toBeInTheDocument();
  });

  it("stops the streaming caret pulsing when the reader asks for reduced motion", () => {
    const live = assistant([{ type: "text", text: "กำลังตอบ", state: "streaming" }]);
    const { container } = renderWithIntl(<MessageParts message={live} streaming />);
    const caret = container.querySelector(".animate-pulse");
    expect(caret).not.toBeNull();
    expect(caret).toHaveClass("motion-reduce:animate-none");
  });

  it("shows a voice reply cut off after its first spoken lines as incomplete, with those lines and recovery", async () => {
    const onRetry = vi.fn();
    const message = assistant([
      {
        type: "data-spoken",
        id: "spoken",
        data: {
          lines: [
            { text: "อันนี้เป็นคำแนะนำทั่วไป ยังไม่มีเว็บราชการยืนยันนะคะ", sig: "a", kind: "opening" },
            { text: "นำบัตรเดิมไปที่สำนักงานเขตค่ะ", sig: "b", kind: "body" },
          ],
          general: true,
          done: false,
        },
      },
    ]);
    renderWithIntl(<MessageParts message={message} interactive onRetry={onRetry} />);
    expect(screen.getByText(/อันนี้เป็นคำแนะนำทั่วไป/)).toBeInTheDocument();
    expect(screen.getByText(/นำบัตรเดิมไปที่สำนักงานเขตค่ะ/)).toBeInTheDocument();
    expect(screen.getByText("คำตอบนี้ยังไม่ครบ")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("does not show spoken lines when the reply has written text", () => {
    const message = assistant([
      { type: "data-spoken", id: "spoken", data: { lines: [{ text: "ประโยคที่พูด", sig: "a", kind: "body" }], general: false, done: true } },
      { type: "text", text: "คำตอบเขียน", state: "done" },
    ]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.queryByText(/ประโยคที่พูด/)).not.toBeInTheDocument();
    expect(screen.queryByText("คำตอบนี้ยังไม่ครบ")).not.toBeInTheDocument();
  });

  it("does not mark replies that never carry an answer part, such as help text", () => {
    const message = assistant([{ type: "text", text: "ระบบนี้ช่วยได้ 3 เรื่อง", state: "done" }]);
    renderWithIntl(<MessageParts message={message} />);
    expect(screen.queryByText("คำตอบนี้ยังไม่ครบ")).not.toBeInTheDocument();
  });
});

describe("replaceReportPart", () => {
  it("swaps the draft for the submitted report", () => {
    const message = assistant([
      { type: "text", text: "x" },
      { type: "data-report", data: draftReport },
    ]);
    const submitted = { ...submittedReport, report_id: "R-TEST0009" };
    const next = replaceReportPart(message, draftReport.report_id, submitted);
    expect(next.parts[0]).toEqual(message.parts[0]);
    expect(next.parts[1]).toEqual({ type: "data-report", data: submitted });
    // Another report's id leaves the message alone.
    expect(replaceReportPart(message, "R-OTHER001", submitted)).toEqual(message);
  });
});

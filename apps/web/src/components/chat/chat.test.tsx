import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Chat } from "@/components/chat/chat";
import { resetReaderForTest } from "@/lib/reader";
import { promptHandoffHash, setPendingPrompt } from "@/lib/thread-store";
import type { ChatMessage } from "@/lib/chat-types";
import { renderWithIntl } from "@/test/render";

// The voice entry asks /api/voice/session whether voice can run; these tests count chat requests only.
// The entry has its own tests in components/voice.
vi.mock("@/lib/voice/availability", () => ({ useVoiceAvailability: () => undefined }));
vi.mock("@/components/chat/composer-voice", () => ({ ComposerVoice: () => null }));

function sse(chunks: unknown[]): Response {
  const body =
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
    "data: [DONE]\n\n";
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
  });
}

const AGE_KEY = "reader.age-band.v1";

const notFoundStream = () =>
  sse([
    { type: "start", messageId: "M-1" },
    { type: "data-intent", data: { intent: "ask", confidence: 0.9 }, transient: true },
    { type: "text-start", id: "T-1" },
    { type: "text-delta", id: "T-1", delta: "ร่างคำตอบที่ต้องซ่อน" },
    { type: "text-end", id: "T-1" },
    {
      type: "data-answer",
      data: { answer_id: "A-1", not_found: true, refused: false, as_of: null, translated: false, citations: [] },
    },
    { type: "finish" },
  ]);

beforeEach(() => {
  window.sessionStorage.clear();
  // The reader has already answered the age question ("prefer not to say"), so a first message is sent
  // at once. The "age question" tests below clear this.
  window.localStorage.setItem(AGE_KEY, "skip");
  resetReaderForTest();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function ask(text: string) {
  const box = await screen.findByRole("textbox", { name: "ข้อความ" });
  await userEvent.type(box, `${text}{Enter}`);
}

describe("Chat", () => {
  it("shows the greeting and example prompts on an empty thread", async () => {
    renderWithIntl(<Chat />);
    expect(await screen.findByRole("heading", { name: "สวัสดีค่ะ", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "เรื่องที่แจ้งไว้ถึงไหนแล้ว" })).toBeInTheDocument();
  });

  it("posts the spec body and shows not-found instead of streamed text", async () => {
    const fetchMock = vi.fn().mockResolvedValue(notFoundStream());
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(screen.queryByText("ร่างคำตอบที่ต้องซ่อน")).not.toBeInTheDocument();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/chat");
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      messages: [{ role: "user", text: "ต่ออายุบัตรประชาชน" }],
      locale: "th",
      thread_id: expect.any(String),
      context: {},
    });

    // The thread is kept in sessionStorage.
    await waitFor(() => {
      const stored = JSON.parse(window.sessionStorage.getItem("chat.thread.v1") ?? "{}");
      expect(stored.messages).toHaveLength(2);
      expect(stored.id).toBe(body.thread_id);
    });
  });

  it("shows the spinner and Stop while waiting", async () => {
    let release: (response: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn().mockReturnValue(new Promise<Response>((resolve) => (release = resolve))),
    );
    renderWithIntl(<Chat />);

    await ask("สวัสดี");

    expect(await screen.findByRole("status")).toHaveTextContent("กำลังคิด…");
    expect(screen.getByRole("button", { name: "หยุด" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ส่ง" })).not.toBeInTheDocument();
    expect(screen.getByRole("log")).toHaveAttribute("aria-busy", "true");
    // One localized status: the spinner inside it is decorative, with no English label of its own.
    expect(screen.getAllByRole("status")).toHaveLength(1);
    const spinner = screen.getByRole("status").querySelector('[data-slot="spinner"]');
    expect(spinner).toHaveAttribute("aria-hidden", "true");
    expect(spinner).not.toHaveAttribute("role");
    expect(spinner).not.toHaveAttribute("aria-label");

    release(notFoundStream());
    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ส่ง" })).toBeInTheDocument();
  });

  it("names who said each message once, without a live label that changes as text streams", async () => {
    window.sessionStorage.setItem(
      "chat.thread.v1",
      JSON.stringify({
        id: "T-senders",
        context: {},
        messages: [
          { id: "U-1", role: "user", parts: [{ type: "text", text: "สวัสดี" }] },
          { id: "A-1", role: "assistant", parts: [{ type: "text", text: "สวัสดีครับ", state: "done" }] },
        ],
      }),
    );
    renderWithIntl(<Chat />);

    const mine = await screen.findByRole("article", { name: "คุณ" });
    expect(mine).toHaveTextContent("สวัสดี");
    const reply = screen.getByRole("article", { name: "ผู้ช่วย" });
    expect(reply).toHaveTextContent("สวัสดีครับ");
    for (const article of [mine, reply]) {
      expect(article).not.toHaveAttribute("aria-live");
      expect(article.querySelector("[aria-live]")).toBeNull();
    }
  });

  it("shows a generic error with Retry and never the server text", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        sse([
          { type: "start", messageId: "M-1" },
          { type: "error", errorText: "internal: database down" },
        ]),
      )
      .mockResolvedValueOnce(notFoundStream());
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByRole("alert")).toHaveTextContent("ยังตอบไม่ได้ในขณะนี้ กรุณาลองอีกครั้ง");
    expect(screen.queryByText(/database down/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages).toEqual([
      { role: "user", text: "ต่ออายุบัตรประชาชน" },
    ]);
  });

  it("shows the error when the request itself fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    renderWithIntl(<Chat />);
    await ask("ทดสอบ");
    expect(await screen.findByRole("alert")).toHaveTextContent("ยังตอบไม่ได้ในขณะนี้ กรุณาลองอีกครั้ง");
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
  });
});

/** A response whose stream stays open until the test pushes more chunks. */
function openStream() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  return {
    response: new Response(body, {
      status: 200,
      headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
    }),
    push(chunk: unknown) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
    },
    fail() {
      controller.error(new TypeError("network error"));
    },
  };
}

const partial = [
  { type: "start", messageId: "M-1" },
  { type: "text-start", id: "T-1" },
  { type: "text-delta", id: "T-1", delta: "ขั้นตอนแรกคือยื่นคำร้อง" },
];

const completeStream = () =>
  sse([
    { type: "start", messageId: "M-2" },
    { type: "text-start", id: "T-2" },
    { type: "text-delta", id: "T-2", delta: "ครบถ้วนแล้ว" },
    { type: "text-end", id: "T-2" },
    {
      type: "data-answer",
      data: { answer_id: "A-2", not_found: false, refused: false, as_of: null, translated: false, citations: [] },
    },
    { type: "finish" },
  ]);

describe("Interrupted replies", () => {
  it("keeps the partial text, marks it incomplete after Stop, and offers to try again", async () => {
    const stream = openStream();
    const fetchMock = vi.fn().mockResolvedValueOnce(stream.response).mockResolvedValueOnce(completeStream());
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ยื่นคำร้อง");
    for (const chunk of partial) {
      stream.push(chunk);
    }
    expect(await screen.findByText(/ขั้นตอนแรกคือยื่นคำร้อง/)).toBeInTheDocument();
    expect(screen.queryByText("คำตอบนี้ยังไม่ครบ")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "หยุด" }));

    expect(await screen.findByText("คำตอบนี้ยังไม่ครบ")).toBeInTheDocument();
    expect(screen.getByText(/ขั้นตอนแรกคือยื่นคำร้อง/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(await screen.findByText("ครบถ้วนแล้ว")).toBeInTheDocument();
    expect(screen.queryByText("คำตอบนี้ยังไม่ครบ")).not.toBeInTheDocument();
    expect(screen.queryByText(/ขั้นตอนแรกคือยื่นคำร้อง/)).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("still shows the incomplete reply after the thread is restored from the tab", async () => {
    const stream = openStream();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(stream.response));
    const { unmount } = renderWithIntl(<Chat />);
    await ask("ยื่นคำร้อง");
    for (const chunk of partial) {
      stream.push(chunk);
    }
    await screen.findByText(/ขั้นตอนแรกคือยื่นคำร้อง/);
    await userEvent.click(screen.getByRole("button", { name: "หยุด" }));
    await screen.findByText("คำตอบนี้ยังไม่ครบ");
    unmount();

    renderWithIntl(<Chat />);
    expect(await screen.findByText("คำตอบนี้ยังไม่ครบ")).toBeInTheDocument();
  });

  it("marks a reply that fails mid-stream as incomplete and never shows the server error text", async () => {
    const stream = openStream();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(stream.response));
    renderWithIntl(<Chat />);

    await ask("ยื่นคำร้อง");
    for (const chunk of partial) {
      stream.push(chunk);
    }
    stream.push({ type: "error", errorText: "internal: database down" });

    expect(await screen.findByRole("alert")).toHaveTextContent("ยังตอบไม่ได้ในขณะนี้ กรุณาลองอีกครั้ง");
    expect(screen.getByText("คำตอบนี้ยังไม่ครบ")).toBeInTheDocument();
    expect(screen.getByText(/ขั้นตอนแรกคือยื่นคำร้อง/)).toBeInTheDocument();
    expect(screen.queryByText(/database down/)).not.toBeInTheDocument();
    // One way to recover: the error alert already has Retry.
    expect(screen.getAllByRole("button", { name: "ลองอีกครั้ง" })).toHaveLength(1);
  });
});

describe("Failed sends", () => {
  const failing = (status: number, body = { error: { code: "x", message: "Too many requests" } }) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("puts the text back in the box and says the service is busy on 429", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(failing(429)).mockResolvedValueOnce(notFoundStream());
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByText(/ส่งคำถามถี่เกินไป/)).toBeInTheDocument();
    expect(screen.getByText("ข้อความของคุณยังอยู่ในช่องพิมพ์")).toBeInTheDocument();
    expect(screen.queryByText(/Too many requests/)).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveValue("ต่ออายุบัตรประชาชน");

    // Retry sends the same turn once and empties the box.
    await userEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveValue("");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages).toEqual([
      { role: "user", text: "ต่ออายุบัตรประชาชน" },
    ]);
  });

  it("sending the restored text again replaces the failed turn instead of repeating it", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(failing(429)).mockResolvedValueOnce(notFoundStream());
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตร");
    await screen.findByText(/ส่งคำถามถี่เกินไป/);
    await userEvent.type(screen.getByRole("textbox", { name: "ข้อความ" }), "{Enter}");

    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages).toEqual([
      { role: "user", text: "ต่ออายุบัตร" },
    ]);
    expect(screen.getAllByText("ต่ออายุบัตร", { exact: true })).toHaveLength(1);
  });

  it("keeps the failed turn when something other than the restored text is sent", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(failing(429)).mockResolvedValueOnce(notFoundStream());
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตร");
    await screen.findByText(/ส่งคำถามถี่เกินไป/);
    await userEvent.type(screen.getByRole("textbox", { name: "ข้อความ" }), "ประชาชน{Enter}");

    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages).toEqual([
      { role: "user", text: "ต่ออายุบัตร" },
      { role: "user", text: "ต่ออายุบัตรประชาชน" },
    ]);
  });

  it("never overwrites text typed while the failed send was on its way, and keeps the failed turn", async () => {
    let fail: (response: Response) => void = () => {};
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(new Promise<Response>((resolve) => (fail = resolve)))
      .mockResolvedValueOnce(notFoundStream());
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("คำถามแรก");
    const box = screen.getByRole("textbox", { name: "ข้อความ" });
    await userEvent.type(box, "คำถามที่สอง");
    fail(failing(429));

    expect(await screen.findByText(/ส่งคำถามถี่เกินไป/)).toBeInTheDocument();
    expect(box).toHaveValue("คำถามที่สอง");
    expect(screen.queryByText("ข้อความของคุณยังอยู่ในช่องพิมพ์")).not.toBeInTheDocument();

    await userEvent.type(box, "{Enter}");
    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    // The first question was not put back in the box, so it stays in the thread rather than vanishing.
    expect(screen.getByText("คำถามแรก")).toBeInTheDocument();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages).toEqual([
      { role: "user", text: "คำถามแรก" },
      { role: "user", text: "คำถามที่สอง" },
    ]);
  });

  it("asks the user to edit the message when the request is rejected as invalid, without a retry", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(failing(422)));
    renderWithIntl(<Chat />);
    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByText(/ส่งข้อความนี้ไม่ได้/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ลองอีกครั้ง" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveValue("ต่ออายุบัตรประชาชน");
  });

  it("says the device is offline when the request cannot be made and the device reports no network", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")));
    renderWithIntl(<Chat />);
    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByText(/ไม่ได้เชื่อมต่ออินเทอร์เน็ต/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ลองอีกครั้ง" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveValue("ต่ออายุบัตรประชาชน");
  });

  it("does not blame the connection when the request cannot be made but the device is online", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")));
    renderWithIntl(<Chat />);
    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByText("ยังตอบไม่ได้ในขณะนี้ กรุณาลองอีกครั้ง")).toBeInTheDocument();
    expect(screen.queryByText(/ไม่ได้เชื่อมต่ออินเทอร์เน็ต/)).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveValue("ต่ออายุบัตรประชาชน");
  });

  it("keeps the generic message for other server failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(failing(500)));
    renderWithIntl(<Chat />);
    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByText("ยังตอบไม่ได้ในขณะนี้ กรุณาลองอีกครั้ง")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveValue("ต่ออายุบัตรประชาชน");
  });
});

describe("Chat look", () => {
  it("puts the thread straight on the page, with no bordered card around it", async () => {
    window.sessionStorage.setItem(
      "chat.thread.v1",
      JSON.stringify({ id: "T-look", messages: [{ id: "M-1", role: "user", parts: [{ type: "text", text: "สวัสดี" }] }], context: {} }),
    );
    const { container } = renderWithIntl(<Chat />);
    await screen.findByRole("textbox", { name: "ข้อความ" });
    const scroller = container.querySelector("[data-slot='message-scroller']") as HTMLElement;
    expect(scroller.className).not.toMatch(/(^|\s)(border|rounded-xl|bg-card)(\s|$)/);
  });


  it("shows a failed send as a neutral card above the composer, with one sentence and a text-link Retry", async () => {
    const failing = new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(failing));
    renderWithIntl(<Chat />);
    await ask("ต่ออายุบัตรประชาชน");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("ยังตอบไม่ได้ในขณะนี้ กรุณาลองอีกครั้ง");
    // Neutral: not the destructive variant, no red text.
    expect(alert.className).not.toMatch(/text-destructive/);
    expect(alert.querySelector(".text-destructive")).toBeNull();
    // Outside the message list, right above the composer.
    expect(alert.closest("[data-slot='message-scroller-viewport']")).toBeNull();
    const form = screen.getByRole("textbox", { name: "ข้อความ" }).closest("form") as HTMLElement;
    expect(alert.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Retry reads as a link, and keeps a 44px target.
    const retry = within(alert).getByRole("button", { name: "ลองอีกครั้ง" });
    expect(retry.className).toMatch(/(^|\s)underline(\s|$)/);
    expect(retry).toHaveClass("min-h-11");
  });
});

describe("When this tab cannot store the chat", () => {
  function blockStorage() {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
  }

  it("keeps chatting in memory and warns that a reload loses the chat", async () => {
    blockStorage();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(notFoundStream()));
    renderWithIntl(<Chat />);

    expect(await screen.findByText("บันทึกแชตในแท็บนี้ไม่ได้ ถ้าโหลดหน้าใหม่ แชตจะหายไป")).toBeInTheDocument();
    await ask("ต่ออายุบัตรประชาชน");
    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
  });

  it("does not warn when storage works", async () => {
    renderWithIntl(<Chat />);
    await screen.findByRole("textbox", { name: "ข้อความ" });
    expect(screen.queryByText(/บันทึกแชตในแท็บนี้ไม่ได้/)).not.toBeInTheDocument();
  });

  it("sends a question handed over in the URL fragment once and removes it from the address", async () => {
    const fetchMock = vi.fn().mockResolvedValue(notFoundStream());
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState({}, "", `/th/ask${promptHandoffHash("ศาลาว่าการอยู่ที่ไหน")}`);
    try {
      renderWithIntl(<Chat />);
      expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages).toEqual([
        { role: "user", text: "ศาลาว่าการอยู่ที่ไหน" },
      ]);
      expect(window.location.hash).toBe("");
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });
});

describe("Chat opened from the home page", () => {
  const answerStream = () =>
    sse([
      { type: "start", messageId: "M-2" },
      { type: "text-start", id: "T-2" },
      { type: "text-delta", id: "T-2", delta: "ศาลาว่าการอยู่ที่ถนนดินสอ [1]" },
      { type: "text-end", id: "T-2" },
      { type: "source-url", sourceId: "1", url: "https://www.bangkok.go.th/contact", title: "ติดต่อหน่วยงาน" },
      {
        type: "data-answer",
        data: { answer_id: "A-2", not_found: false, refused: false, as_of: "2026-11-24", translated: false, citations: [] },
      },
      { type: "finish" },
    ]);

  /** A fetch that, like the real one, rejects when the request is aborted. */
  function abortableFetch() {
    return vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => resolve(answerStream()), 5);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
  }

  it("sends the handed-over question once and shows the answer, also under React Strict Mode", async () => {
    const fetchMock = abortableFetch();
    vi.stubGlobal("fetch", fetchMock);
    setPendingPrompt("ศาลาว่าการกรุงเทพมหานครอยู่ที่ไหน");

    // Next.js dev runs effects twice (Strict Mode); useChat stops its request when an effect is torn down.
    renderWithIntl(
      <StrictMode>
        <Chat />
      </StrictMode>,
    );

    expect(await screen.findByText(/ศาลาว่าการอยู่ที่ถนนดินสอ/)).toBeInTheDocument();
    expect(screen.getAllByText("ศาลาว่าการกรุงเทพมหานครอยู่ที่ไหน")).toHaveLength(1);
    const completed = fetchMock.mock.calls.filter(([, init]) => !(init?.signal as AbortSignal | undefined)?.aborted);
    expect(completed).toHaveLength(1);
    expect(window.sessionStorage.getItem("chat.pending-prompt.v1")).toBeNull();
  });
});

describe("Context window note", () => {
  const NOTE = /ใช้เฉพาะ 6 ข้อความล่าสุด/;

  function seed(count: number) {
    const messages: ChatMessage[] = Array.from({ length: count }, (_, i) => ({
      id: `M-${i}`,
      role: i % 2 === 0 ? "user" : "assistant",
      parts: [{ type: "text", text: `ข้อความที่ ${i}`, ...(i % 2 ? { state: "done" as const } : {}) }],
    }));
    window.sessionStorage.setItem("chat.thread.v1", JSON.stringify({ id: "T-window", messages, context: {} }));
  }

  it("marks the oldest message the next answer still uses (five on screen plus the new question), once, without announcing it", async () => {
    seed(8);
    renderWithIntl(<Chat />);
    const note = await screen.findByText(NOTE);
    expect(screen.getAllByText(NOTE)).toHaveLength(1);
    // Right before the oldest message in the window (M-3), after the older ones.
    const older = screen.getByText("ข้อความที่ 2");
    const oldestUsed = screen.getByText("ข้อความที่ 3");
    expect(older.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(note.compareDocumentPosition(oldestUsed) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Muted and quiet: no live region, no status, not inside a message article.
    expect(note.closest("[aria-live],[role='status'],[role='alert']")).toBeNull();
    expect(note.closest("[role='article']")).toBeNull();
    // Part of an existing item: the scroller still has one item per message.
    const viewport = screen.getByLabelText("ข้อความในการสนทนา");
    expect(viewport.querySelectorAll("[data-slot='message-scroller-item']")).toHaveLength(8);
  });

  it("is not shown while every message is still in the window", async () => {
    // Five messages and the next question make six turns: nothing is left out yet.
    seed(5);
    renderWithIntl(<Chat />);
    await screen.findByText("ข้อความที่ 4");
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("is worded in English too", async () => {
    seed(7);
    renderWithIntl(<Chat />, "en");
    expect(await screen.findByText(/only the last 6 messages/i)).toBeInTheDocument();
  });
});

describe("Chat viewport", () => {
  function seedLongThread(count = 40) {
    const messages: ChatMessage[] = Array.from({ length: count }, (_, i) => ({
      id: `M-${i}`,
      role: i % 2 === 0 ? "user" : "assistant",
      parts: [{ type: "text", text: `ข้อความที่ ${i} `.repeat(30) }],
    }));
    window.sessionStorage.setItem(
      "chat.thread.v1",
      JSON.stringify({ id: "T-long", messages, context: {} }),
    );
  }

  it("restores a long thread inside the message viewport", async () => {
    seedLongThread();
    renderWithIntl(<Chat />);
    const viewport = await screen.findByLabelText("ข้อความในการสนทนา");
    expect(viewport).toHaveAttribute("data-slot", "message-scroller-viewport");
    expect(viewport.querySelectorAll("[data-slot='message-scroller-item']")).toHaveLength(40);
  });

  it("lets only the message viewport and the composer scroll vertically", async () => {
    seedLongThread();
    const { container } = renderWithIntl(<Chat />);
    await screen.findByLabelText("ข้อความในการสนทนา");
    const owners = Array.from(container.querySelectorAll("*")).filter((el) =>
      /(^|\s)overflow-(y-)?(auto|scroll)(\s|$)/.test(el.getAttribute("class") ?? ""),
    );
    expect(owners.map((el) => el.getAttribute("data-slot"))).toEqual(["message-scroller-viewport"]);
  });

  it("does not force a minimum height on the chat frame", async () => {
    const { container } = renderWithIntl(<Chat />);
    await screen.findByRole("textbox", { name: "ข้อความ" });
    expect(container.querySelector(".min-h-96")).toBeNull();
  });


  it("offers a 44px, localized latest-message button", async () => {
    seedLongThread();
    renderWithIntl(<Chat />);
    const button = await screen.findByRole("button", { name: "เลื่อนไปข้อความล่าสุด" });
    expect(button).toHaveAttribute("data-slot", "message-scroller-button");
    // One size mechanism: size-11 (44px) is the only size-N utility left after class merging.
    const sizes = button.className.split(/\s+/).filter((c) => /^size-\d/.test(c));
    expect(sizes).toEqual(["size-11"]);
    expect(screen.getAllByText("เลื่อนไปข้อความล่าสุด")).toHaveLength(1);
    expect(screen.queryByText("Scroll to end")).not.toBeInTheDocument();
  });

  describe("starter intent from the home page", () => {
    afterEach(() => {
      window.history.replaceState({}, "", "/");
    });

    it("keeps the plain greeting without a starter", async () => {
      renderWithIntl(<Chat />);
      expect(await screen.findByRole("heading", { name: "สวัสดีค่ะ", level: 1 })).toBeInTheDocument();
    });

    it("opens the report starter and says submission is simulated", async () => {
      window.history.replaceState({}, "", "/th/ask?start=report");
      renderWithIntl(<Chat />);
      expect(await screen.findByRole("heading", { name: "แจ้งปัญหา" })).toBeInTheDocument();
      expect(screen.getByText(/ไม่ได้ส่งถึงหน่วยงานจริง/)).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveAttribute(
        "placeholder",
        "เล่าปัญหาและบอกเขตที่เกิดเหตุ",
      );
    });

    it("opens the status starter and says the status is sample data", async () => {
      window.history.replaceState({}, "", "/th/ask?start=status");
      renderWithIntl(<Chat />);
      expect(await screen.findByRole("heading", { name: "ติดตามเรื่อง" })).toBeInTheDocument();
      expect(screen.getByText(/ข้อมูลตัวอย่าง/)).toBeInTheDocument();
    });

    it("hides the example chips for the report and status starters but keeps them for the plain chat", async () => {
      renderWithIntl(<Chat />);
      expect(await screen.findByRole("button", { name: "เรื่องที่แจ้งไว้ถึงไหนแล้ว" })).toBeInTheDocument();
      cleanup();

      for (const start of ["report", "status"]) {
        window.history.replaceState({}, "", `/th/ask?start=${start}`);
        renderWithIntl(<Chat />);
        await screen.findByRole("textbox", { name: "ข้อความ" });
        expect(screen.queryByRole("list", { name: "ตัวอย่างคำถาม" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "เรื่องที่แจ้งไว้ถึงไหนแล้ว" })).not.toBeInTheDocument();
        cleanup();
      }
    });

    it("focuses the composer for report and status starters only", async () => {
      window.history.replaceState({}, "", "/th/ask?start=report");
      renderWithIntl(<Chat />);
      await waitFor(() => expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveFocus());
      cleanup();

      window.history.replaceState({}, "", "/th/ask?start=status");
      renderWithIntl(<Chat />);
      await waitFor(() => expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveFocus());
      cleanup();

      window.history.replaceState({}, "", "/th/ask?start=ask");
      renderWithIntl(<Chat />);
      const box = await screen.findByRole("textbox", { name: "ข้อความ" });
      expect(box).not.toHaveFocus();
    });

    it("lets a restored thread win over the starter", async () => {
      window.sessionStorage.setItem(
        "chat.thread.v1",
        JSON.stringify({
          id: "T-restored",
          messages: [
            { id: "M-1", role: "user", parts: [{ type: "text", text: "คำถามเดิมในแชต" }] },
          ],
          context: {},
        }),
      );
      window.history.replaceState({}, "", "/th/ask?start=report");
      renderWithIntl(<Chat />);

      expect(await screen.findByText("คำถามเดิมในแชต")).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "แจ้งปัญหา" })).not.toBeInTheDocument();
      expect(screen.queryByText(/ไม่ได้ส่งถึงหน่วยงานจริง/)).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveAttribute(
        "placeholder",
        "ถามต่อได้เลย",
      );
      expect(screen.getByRole("textbox", { name: "ข้อความ" })).not.toHaveFocus();
    });

    it("ignores an unknown starter", async () => {
      window.history.replaceState({}, "", "/th/ask?start=whatever");
      renderWithIntl(<Chat />);
      expect(await screen.findByRole("heading", { name: "สวัสดีค่ะ", level: 1 })).toBeInTheDocument();
    });

    it("takes the district from a district page link, so a report does not ask for it again", async () => {
      const fetchMock = vi.fn().mockResolvedValue(notFoundStream());
      vi.stubGlobal("fetch", fetchMock);
      window.history.replaceState({}, "", "/th/ask?start=report&district=bangna");
      renderWithIntl(<Chat />);
      await ask("ทางเท้าทรุด");
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).context).toEqual({ district: "bangna" });
    });


    it("ignores an unknown district, and a district link does not override a restored thread", async () => {
      const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
      vi.stubGlobal("fetch", fetchMock);
      window.history.replaceState({}, "", "/th/ask?start=report&district=atlantis");
      renderWithIntl(<Chat />);
      await ask("ทางเท้าทรุด");
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).context).toEqual({});
      cleanup();

      window.history.replaceState({}, "", "/th/ask?start=report&district=bangna");
      renderWithIntl(<Chat />);
      await ask("อีกเรื่อง");
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(JSON.parse(fetchMock.mock.calls[1][1].body).context).toEqual({});
    });
  });
});

describe("age question", () => {
  const AGE_QUESTION = /คุณอายุช่วงไหน/;

  beforeEach(() => {
    window.localStorage.removeItem(AGE_KEY);
  });

  function sentBody(fetchMock: ReturnType<typeof vi.fn>, call = 0) {
    return JSON.parse(fetchMock.mock.calls[call][1].body);
  }

  it("holds the first question, asks the age band once, and sends the question with the chosen band", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");

    expect(await screen.findByText(AGE_QUESTION)).toBeInTheDocument();
    for (const label of ["ต่ำกว่า 20 ปี", "20–39 ปี", "40–59 ปี", "60 ปีขึ้นไป", "ไม่ระบุ"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "60 ปีขึ้นไป" }));

    expect(await screen.findByText(/^ไม่พบข้อมูล/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentBody(fetchMock)).toMatchObject({
      messages: [{ role: "user", text: "ต่ออายุบัตรประชาชน" }],
      context: { age_band: "60_plus" },
    });
    expect(screen.queryByText(AGE_QUESTION)).not.toBeInTheDocument();
    expect(window.localStorage.getItem(AGE_KEY)).toBe("60_plus");

    // Asked once: the next question goes straight out, with the band.
    await ask("ค่าธรรมเนียมเท่าไร");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sentBody(fetchMock, 1).context).toEqual({ age_band: "60_plus" });
    expect(screen.queryByText(AGE_QUESTION)).not.toBeInTheDocument();
  });

  it("sends no band after 'prefer not to say', and remembers not to ask again", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");
    await userEvent.click(await screen.findByRole("button", { name: "ไม่ระบุ" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // The chip is an answer to the app, not a message: only the held question is sent.
    expect(sentBody(fetchMock)).toMatchObject({ messages: [{ role: "user", text: "ต่ออายุบัตรประชาชน" }], context: {} });
    expect(window.localStorage.getItem(AGE_KEY)).toBe("skip");
  });

  it("takes a typed message instead of a chip as 'prefer not to say' and answers with both questions", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");
    expect(await screen.findByText(AGE_QUESTION)).toBeInTheDocument();
    await ask("ที่เขตบางนา");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sentBody(fetchMock)).toMatchObject({
      messages: [
        { role: "user", text: "ต่ออายุบัตรประชาชน" },
        { role: "user", text: "ที่เขตบางนา" },
      ],
      context: {},
    });
    expect(screen.queryByText(AGE_QUESTION)).not.toBeInTheDocument();
    expect(window.localStorage.getItem(AGE_KEY)).toBe("skip");
  });

  it("takes a typed age as the answer: the band is kept, the number is not sent or stored", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");
    expect(await screen.findByText(AGE_QUESTION)).toBeInTheDocument();
    await ask("65 ปี");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sentBody(fetchMock)).toMatchObject({
      messages: [{ role: "user", text: "ต่ออายุบัตรประชาชน" }],
      context: { age_band: "60_plus" },
    });
    expect(window.localStorage.getItem(AGE_KEY)).toBe("60_plus");
    // The typed age is in no message of the stored thread (ids are random, so only text is checked).
    const stored = JSON.parse(window.sessionStorage.getItem("chat.thread.v1") ?? "{}") as { messages: ChatMessage[] };
    const texts = stored.messages.flatMap((message) => message.parts.map((part) => (part.type === "text" ? part.text : "")));
    expect(texts.join(" ")).not.toContain("65");
    expect(screen.getByRole("textbox", { name: "ข้อความ" })).toHaveValue("");
  });

  it("takes a politely typed age, or a typed decline, as the answer without sending it", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");
    expect(await screen.findByText(AGE_QUESTION)).toBeInTheDocument();
    await ask("ไม่บอกค่ะ");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sentBody(fetchMock)).toMatchObject({ messages: [{ role: "user", text: "ต่ออายุบัตรประชาชน" }], context: {} });
    expect(window.localStorage.getItem(AGE_KEY)).toBe("skip");
  });

  it("still answers the held question from a thread restored after a reload", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    const first = renderWithIntl(<Chat />);
    await ask("ต่ออายุบัตรประชาชน");
    expect(await screen.findByText(AGE_QUESTION)).toBeInTheDocument();
    await waitFor(() => expect(window.sessionStorage.getItem("chat.thread.v1")).toContain("data-clarify"));
    first.unmount();

    renderWithIntl(<Chat />);
    await userEvent.click(await screen.findByRole("button", { name: "40–59 ปี" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sentBody(fetchMock)).toMatchObject({
      messages: [{ role: "user", text: "ต่ออายุบัตรประชาชน" }],
      context: { age_band: "40_59" },
    });
  });

  it("does not replace a band chosen in another tab with 'prefer not to say'", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ต่ออายุบัตรประชาชน");
    expect(await screen.findByText(AGE_QUESTION)).toBeInTheDocument();
    window.localStorage.setItem(AGE_KEY, "60_plus");
    await ask("ที่เขตบางนา");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(window.localStorage.getItem(AGE_KEY)).toBe("60_plus");
    expect(sentBody(fetchMock).context).toEqual({ age_band: "60_plus" });
  });

  it("never holds a message that describes an emergency", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ช่วยด้วย พ่อหมดสติ");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(AGE_QUESTION)).not.toBeInTheDocument();
    // Not answered, so it is asked at the next first question instead.
    expect(window.localStorage.getItem(AGE_KEY)).toBeNull();
  });

  it("does not ask when the chat was opened to report a problem", async () => {
    window.history.replaceState(null, "", "/th/ask?start=report");
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(notFoundStream()));
    vi.stubGlobal("fetch", fetchMock);
    renderWithIntl(<Chat />);

    await ask("ทางเท้าพัง");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(AGE_QUESTION)).not.toBeInTheDocument();
    window.history.replaceState(null, "", "/th/ask");
  });
});

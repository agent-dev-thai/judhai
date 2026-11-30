import { act, cleanup as cleanupDom, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage, Report, SpokenLine } from "@/lib/chat-types";
import { resetVoiceAvailability } from "@/lib/voice/availability";
import type { PcmPlayer } from "@/lib/voice/pcm-player";
import type { ListenErrorKind, ListenOptions, Listener, ListeningSession } from "@/lib/voice/realtime-stt";
import th from "@/messages/th.json";
import { draftReport } from "@/test/fixtures";
import { renderWithIntl } from "@/test/render";

import { VoiceEntry } from "./voice-entry";
import { INTRO_KEY, SPEED_KEY, VoiceMode, type VoiceDeps } from "./voice-mode";

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/voice",
  Link: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={`/th${href}`} {...props}>
      {children}
    </a>
  ),
}));

const t = th.voice;
/** The draft as the submit route returns it: submitted, under its own id. */
const SENT: Report = {
  ...draftReport,
  report_id: "R-SENT0001",
  status: "submitted",
  cases: draftReport.cases.map((item, index) => ({ ...item, case_id: `C-SENT000${index + 1}` })),
};

/** A listening turn the test drives by hand. */
function fakeSession(options: ListenOptions = {}) {
  const cbs: Record<string, ((...args: never[]) => void)[]> = {};
  const add = (name: string) => (cb: (...args: never[]) => void) => void (cbs[name] ??= []).push(cb);
  const fire = (name: string, ...args: unknown[]) => act(() => cbs[name]?.forEach((cb) => (cb as (...a: unknown[]) => void)(...args)));
  const session = {
    stop: vi.fn(),
    cancel: vi.fn(),
    onReady: add("ready"),
    onSpeechStart: add("speechStart"),
    onSpeechEnd: add("speechEnd"),
    onPartial: add("partial"),
    onFinal: add("final"),
    onError: add("error"),
    onEnd: add("end"),
    level: () => 0.4,
  } satisfies ListeningSession;
  return {
    session,
    /** The connection is up: the cue plays (mic still off), then the mic opens and ready fires. */
    ready: async (warm = true) => {
      await act(async () => {
        await options.beforeOpen?.({ ms: 5, warm });
      });
      fire("ready", { ms: 5, warm });
    },
    final: (text: string) => {
      fire("final", text);
      fire("end");
    },
    error: (kind: ListenErrorKind) => {
      fire("error", kind);
      fire("end");
    },
  };
}

type Harness = ReturnType<typeof setup>;

function setup() {
  const sessions: ReturnType<typeof fakeSession>[] = [];
  const order: string[] = [];
  const listener: Listener = {
    prewarm: vi.fn(() => {
      order.push("prewarm");
      return Promise.resolve();
    }),
    listen: vi.fn((options?: ListenOptions) => {
      order.push("listen");
      const next = fakeSession(options);
      sessions.push(next);
      return next.session;
    }),
    close: vi.fn(),
    warm: () => true,
  };
  const players: (PcmPlayer & { lines: SpokenLine[]; start(index: number): void; idle(): void })[] = [];
  const createPlayer = vi.fn(() => {
    const cbs = { start: [] as ((line: SpokenLine, info: { voice: "openai" | "paxa" }) => void)[], idle: [] as (() => void)[] };
    const player = {
      lines: [] as SpokenLine[],
      enqueue: vi.fn((line: SpokenLine) => void player.lines.push(line)),
      stop: vi.fn(),
      onIdle: (cb: () => void) => void cbs.idle.push(cb),
      onLineStart: (cb: (line: SpokenLine, info: { voice: "openai" | "paxa" }) => void) => void cbs.start.push(cb),
      onError: vi.fn(),
      start: (index: number) => act(() => cbs.start.forEach((cb) => cb(player.lines[index], { voice: "openai" }))),
      idle: () => act(() => cbs.idle.forEach((cb) => cb())),
    };
    players.push(player);
    return player;
  });
  const deps: VoiceDeps = {
    createListener: () => listener,
    createPlayer,
    unlockAudio: vi.fn(() => {
      order.push("unlock");
      return Promise.resolve({} as AudioContext);
    }),
    playPhrase: vi.fn(() => ({ done: Promise.resolve(false), stop: vi.fn() })),
    preloadPhrases: vi.fn(),
    submitReport: vi.fn<(draftId: string) => Promise<Report>>(async () => SENT),
  };
  return { sessions, order, listener, players, createPlayer, deps };
}

const encoder = new TextEncoder();
const LINES: SpokenLine[] = [
  { text: "ใช้บัตรประชาชนใบเดิมค่ะ", sig: "s1", kind: "body" },
  { text: "ข้อมูลจากกรมการปกครอง ณ วันที่ 25 พฤศจิกายน 2569 ค่ะ", sig: "s2", kind: "closing" },
];

/** An SSE chat reply in voice mode: the spoken part first, then the written answer. */
function chatReply({
  lines = LINES,
  hold,
  stall,
  report,
}: { lines?: SpokenLine[]; hold?: Promise<void>; stall?: number; report?: Report } = {}) {
  const written = report
    ? [{ type: "data-report", data: report }]
    : [
        { type: "text-start", id: "T1" },
        { type: "text-delta", id: "T1", delta: "คำตอบแบบเขียนเต็ม" },
        { type: "text-end", id: "T1" },
      ];
  const chunks = [
    { type: "start", messageId: "M-voice" },
    { type: "data-spoken", id: "spoken", data: { lines: [], general: false, done: false } },
    { type: "data-spoken", id: "spoken", data: { lines, general: false, done: true } },
    ...written,
    { type: "finish" },
  ];
  return (signal?: AbortSignal | null) =>
    new Response(
      new ReadableStream({
        async start(controller) {
          signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
          if (hold) await hold;
          for (const [index, chunk] of chunks.entries()) {
            // `stall`: stop after this many chunks and never finish (until aborted).
            if (stall !== undefined && index >= stall) return;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      }),
      { headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" } },
    );
}

type Calls = { url: string; init?: RequestInit }[];

function stubFetch({ available = true, reply = chatReply(), concurrency = 2 } = {}) {
  const calls: Calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/api/voice/session")) return Response.json({ available, concurrency });
      if (url.endsWith("/api/chat")) return reply(init?.signal);
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
  return calls;
}

function storedThread(): { messages: ChatMessage[] } | null {
  const raw = sessionStorage.getItem("chat.thread.v1");
  return raw ? JSON.parse(raw) : null;
}

beforeEach(() => {
  resetVoiceAvailability();
  localStorage.clear();
  sessionStorage.clear();
  router.replace.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderVoice(h: Harness, { intro = false } = {}) {
  if (!intro) localStorage.setItem(INTRO_KEY, "1");
  const view = renderWithIntl(<VoiceMode deps={h.deps} />);
  await screen.findByRole("button", { name: intro ? t.intro.start : t.mic.start });
  return view;
}

const status = () => screen.getByTestId("voice-status");
const mic = () => screen.getByTestId("voice-mic");

describe("availability", () => {
  it("sends the visitor to the chat when voice is unavailable (fake provider)", async () => {
    stubFetch({ available: false });
    renderWithIntl(<VoiceMode deps={setup().deps} />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/ask"));
    expect(screen.queryByTestId("voice-mic")).toBeNull();
  });

  it("is never shown on /en", async () => {
    stubFetch();
    renderWithIntl(<VoiceMode deps={setup().deps} />, "en");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/ask"));
    expect(screen.queryByTestId("voice-mic")).toBeNull();
  });

  it("the entry button shows only in Thai when voice is available", async () => {
    stubFetch();
    const { unmount } = renderWithIntl(<VoiceEntry />);
    const link = await screen.findByRole("link", { name: t.entry });
    expect(link).toHaveAttribute("href", "/th/voice");
    expect(link.className).toMatch(/size-16/);
    unmount();
    renderWithIntl(<VoiceEntry />, "en");
    await act(() => Promise.resolve());
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("the entry button is hidden when voice is unavailable", async () => {
    stubFetch({ available: false });
    renderWithIntl(<VoiceEntry />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("intro", () => {
  it("first use explains voice mode; เริ่ม unlocks audio before warming, then listens", async () => {
    stubFetch();
    const h = setup();
    await renderVoice(h, { intro: true });
    expect(screen.getByText(t.intro.listen)).toBeInTheDocument();
    expect(screen.getByText(t.intro.read)).toBeInTheDocument();
    expect(screen.getByText(t.intro.aiVoice)).toBeInTheDocument();
    const start = screen.getByRole("button", { name: t.intro.start });
    expect(start.className).toMatch(/min-h-14/);
    await userEvent.click(start);
    expect(h.order.slice(0, 2)).toEqual(["unlock", "prewarm"]);
    expect(localStorage.getItem(INTRO_KEY)).toBe("1");
    await waitFor(() => expect(h.listener.listen).toHaveBeenCalled());
    expect(status()).toHaveTextContent(t.status.connecting);
    await h.sessions[0].ready();
    expect(status()).toHaveTextContent(t.status.listening);
  });

  it("is skipped once dismissed", async () => {
    stubFetch();
    await renderVoice(setup());
    expect(status()).toHaveTextContent(t.status.idle);
    expect(screen.getByText(t.aiVoice)).toBeInTheDocument();
  });
});

describe("screen", () => {
  it("has one polite live region, and it holds the state, not the answer", async () => {
    stubFetch();
    const { container } = await renderVoice(setup());
    const regions = container.querySelectorAll("[aria-live]");
    expect(regions).toHaveLength(1);
    expect(regions[0]).toBe(status());
    expect(regions[0]).toHaveAttribute("aria-live", "polite");
  });

  it("uses a 112 px mic and 44 px secondary targets with large text", async () => {
    stubFetch();
    const { container } = await renderVoice(setup());
    expect(mic().className).toMatch(/size-28/);
    for (const name of [t.replay, t.full, t.close]) {
      const target = screen.getByRole(name === t.full || name === t.close ? "link" : "button", { name });
      expect(target.className).toMatch(/min-h-11/);
    }
    expect((container.firstElementChild as HTMLElement).className).toMatch(/text-xl/);
    expect((container.firstElementChild as HTMLElement).className).toMatch(/leading-\[1\.6\]/);
  });

  it("keeps the speed in the more menu: between 0.7 and 1.3, default 1", async () => {
    stubFetch();
    await renderVoice(setup());
    await userEvent.click(screen.getByRole("button", { name: th.header.more }));
    expect(screen.getByText("1×")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t.slower }));
    expect(localStorage.getItem(SPEED_KEY)).toBe("0.9");
    for (let i = 0; i < 2; i++) await userEvent.click(screen.getByRole("button", { name: t.slower }));
    expect(localStorage.getItem(SPEED_KEY)).toBe("0.7");
    expect(screen.getByRole("button", { name: t.slower })).toBeDisabled();
    for (let i = 0; i < 6; i++) fireEvent.click(screen.getByRole("button", { name: t.faster }));
    expect(localStorage.getItem(SPEED_KEY)).toBe("1.3");
    expect(screen.getByRole("button", { name: t.faster })).toBeDisabled();
  });
});

describe("keyboard", () => {
  it("Space or Enter toggles the mic and Escape stops", async () => {
    stubFetch();
    const h = await (async () => {
      const harness = setup();
      await renderVoice(harness);
      return harness;
    })();
    const inside = screen.getByText(t.aiVoice);
    fireEvent.keyDown(inside, { key: " " });
    expect(h.listener.listen).toHaveBeenCalledTimes(1);
    await h.sessions[0].ready();
    fireEvent.keyDown(inside, { key: "Enter" });
    expect(h.sessions[0].session.stop).toHaveBeenCalled();
    fireEvent.keyDown(mic(), { key: "Escape" });
    expect(h.sessions[0].session.cancel).toHaveBeenCalled();
    expect(status()).toHaveTextContent(t.status.idle);
  });

  it("leaves keys alone outside the voice screen or when another layer handled them", async () => {
    stubFetch();
    const h = setup();
    await renderVoice(h);
    const outside = document.createElement("button");
    document.body.append(outside);
    fireEvent.keyDown(outside, { key: " " });
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(h.listener.listen).not.toHaveBeenCalled();
    await userEvent.click(mic());
    await h.sessions[0].ready();
    // A dialog or menu that closes on Escape marks the event handled.
    const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    handled.preventDefault();
    mic().dispatchEvent(handled);
    fireEvent.keyDown(outside, { key: "Escape" });
    expect(h.sessions[0].session.cancel).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent(t.status.listening);
    outside.remove();
  });

  it("puts focus on the mic only when the intro is dismissed, not on arrival", async () => {
    stubFetch();
    await renderVoice(setup());
    expect(mic()).not.toHaveFocus();
    cleanupDom();
    localStorage.removeItem(INTRO_KEY);
    const h = setup();
    await renderVoice(h, { intro: true });
    await userEvent.click(screen.getByRole("button", { name: t.intro.start }));
    await waitFor(() => expect(mic()).toHaveFocus());
  });
});

describe("a voice turn", () => {
  it("hears, counts down while the answer is fetched, speaks line by line and saves to the shared thread", async () => {
    let release!: () => void;
    const calls = stubFetch({ reply: chatReply({ hold: new Promise((resolve) => (release = resolve)) }) });
    const h = setup();
    await renderVoice(h);
    await userEvent.click(mic());
    await h.sessions[0].ready();
    h.sessions[0].final("ต่อบัตรประชาชนใช้อะไร");
    expect(screen.getByText("ต่อบัตรประชาชนใช้อะไร")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.redo }).className).toMatch(/min-h-11/);
    // The request is already out during the countdown.
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/api/chat"))).toBe(true));
    const body = JSON.parse(String(calls.find((call) => call.url.endsWith("/api/chat"))!.init!.body));
    expect(body.voice).toBe(true);
    expect(body.locale).toBe("th");
    expect(storedThread()).toBeNull();
    // After the countdown the lines go to the player, in order.
    release();
    await waitFor(() => expect(h.players[0]?.lines).toEqual(LINES), { timeout: 3000 });
    expect(h.createPlayer).toHaveBeenCalledWith(expect.anything(), { maxInFlight: 2 });
    expect(h.players[0].enqueue).toHaveBeenCalledWith(LINES[0], 1);
    h.players[0].start(0);
    expect(status()).toHaveTextContent(t.status.speaking);
    const captions = screen.getByTestId("voice-captions");
    expect(within(captions).getByText(LINES[0].text)).toHaveAttribute("aria-current", "true");
    expect(within(captions).queryByText(LINES[1].text)).toBeNull();
    h.players[0].start(1);
    expect(within(captions).getByText(LINES[1].text)).toHaveAttribute("aria-current", "true");
    h.players[0].idle();
    await waitFor(() => expect(status()).toHaveTextContent(t.status.idle));
    expect(screen.getByRole("link", { name: t.full })).toBeInTheDocument();
    const saved = storedThread()!.messages;
    expect(saved.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(saved[1].id).toBe("M-voice");
  });

  it("พูดใหม่ aborts the request: nothing is spoken or saved", async () => {
    let release!: () => void;
    const calls = stubFetch({ reply: chatReply({ hold: new Promise((resolve) => (release = resolve)) }) });
    const h = setup();
    await renderVoice(h);
    await userEvent.click(mic());
    await h.sessions[0].ready();
    h.sessions[0].final("ผิดคำถาม");
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/api/chat"))).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: t.redo }));
    const signal = calls.find((call) => call.url.endsWith("/api/chat"))!.init!.signal!;
    expect(signal.aborted).toBe(true);
    expect(h.listener.listen).toHaveBeenCalledTimes(2);
    release();
    await new Promise((resolve) => setTimeout(resolve, 1800));
    expect(h.players.every((player) => player.lines.length === 0)).toBe(true);
    expect(storedThread()).toBeNull();
  });

  it("barge-in stops playback and listens again", async () => {
    stubFetch();
    const h = setup();
    await renderVoice(h);
    await userEvent.click(mic());
    await h.sessions[0].ready();
    h.sessions[0].final("คำถาม");
    await waitFor(() => expect(h.players[0]?.lines.length).toBeGreaterThan(0), { timeout: 3000 });
    h.players[0].start(0);
    expect(mic()).toHaveAccessibleName(t.mic.interrupt);
    await userEvent.click(mic());
    expect(h.players[0].stop).toHaveBeenCalled();
    expect(h.listener.listen).toHaveBeenCalledTimes(2);
    expect(status()).toHaveTextContent(t.status.connecting);
  });

  it("a reply interrupted before it said anything is not saved as an empty message", async () => {
    // start + the empty "answer is coming" part, then nothing.
    stubFetch({ reply: chatReply({ stall: 2 }), concurrency: 1 });
    const h = setup();
    await renderVoice(h);
    await userEvent.click(mic());
    await h.sessions[0].ready();
    h.sessions[0].final("คำถาม");
    await waitFor(() => expect(status()).toHaveTextContent(t.status.thinking), { timeout: 3000 });
    await userEvent.click(mic());
    expect(storedThread()!.messages.map((message) => message.role)).toEqual(["user"]);
  });

  it("permission denied is shown with where to allow it, and said", async () => {
    stubFetch();
    const h = setup();
    await renderVoice(h);
    await userEvent.click(mic());
    h.sessions[0].error("permission");
    expect(status()).toHaveTextContent(t.errors.permission);
    expect(screen.getByText(t.errors.permissionHelp)).toBeInTheDocument();
    expect(h.deps.playPhrase).toHaveBeenCalledWith("permission");
    expect(screen.getByRole("button", { name: t.errors.retry }).className).toMatch(/min-h-11/);
  });
});

describe("cues", () => {
  it("the first turn's พูดได้เลยค่ะ plays before the mic opens; ready (and the tone) only after it", async () => {
    stubFetch();
    const h = setup();
    let cueDone!: (played: boolean) => void;
    vi.mocked(h.deps.playPhrase).mockImplementation((name) => ({
      done: name === "speak_now" ? new Promise<boolean>((resolve) => (cueDone = resolve)) : Promise.resolve(true),
      stop: vi.fn(),
    }));
    await renderVoice(h);
    await userEvent.click(mic());
    expect(h.deps.preloadPhrases).toHaveBeenCalledWith(["start", "speak_now", "listening", "wait"]);
    const opening = h.sessions[0].ready();
    await waitFor(() => expect(h.deps.playPhrase).toHaveBeenCalledWith("speak_now"));
    // The cue is playing: the mic is not open yet and the screen does not say "speak now".
    expect(status()).toHaveTextContent(t.status.connecting);
    act(() => cueDone(true));
    await opening;
    expect(status()).toHaveTextContent(t.status.listening);
    // A spoken cue replaces the tone.
    expect(vi.mocked(h.deps.playPhrase).mock.calls.map(([name]) => name)).toEqual(["speak_now"]);

    // A later warm turn: the tone, once the mic is open.
    h.sessions[0].error("no_speech");
    await userEvent.click(mic());
    await h.sessions[1].ready();
    expect(h.deps.playPhrase).toHaveBeenLastCalledWith("start");
    // A later turn that had to reconnect says กำลังฟังค่ะ first.
    h.sessions[1].error("no_speech");
    await userEvent.click(mic());
    await h.sessions[2].ready(false);
    const names = vi.mocked(h.deps.playPhrase).mock.calls.map(([name]) => name);
    expect(names.slice(-1)).toEqual(["listening"]);
    expect(h.deps.preloadPhrases).toHaveBeenCalledTimes(1);
  });

  it("a missing cue clip opens the mic at once and plays the tone instead", async () => {
    stubFetch();
    const h = setup();
    await renderVoice(h);
    await userEvent.click(mic());
    await h.sessions[0].ready();
    expect(vi.mocked(h.deps.playPhrase).mock.calls.map(([name]) => name)).toEqual(["speak_now", "start"]);
    expect(status()).toHaveTextContent(t.status.listening);
  });

  it("a tap during the cue stops it and cancels the turn: the mic never opens", async () => {
    stubFetch();
    const h = setup();
    const stop = vi.fn();
    let cueDone!: (played: boolean) => void;
    vi.mocked(h.deps.playPhrase).mockImplementation(() => ({
      done: new Promise<boolean>((resolve) => (cueDone = resolve)),
      stop: vi.fn(() => {
        stop();
        cueDone(false);
      }),
    }));
    await renderVoice(h);
    await userEvent.click(mic());
    const opening = h.sessions[0].ready();
    await waitFor(() => expect(h.deps.playPhrase).toHaveBeenCalledWith("speak_now"));
    await userEvent.click(mic());
    expect(stop).toHaveBeenCalled();
    expect(h.sessions[0].session.cancel).toHaveBeenCalled();
    await opening;
    expect(status()).toHaveTextContent(t.status.idle);
  });

  it("permission denied shows a drawn picture of where the browser asks, with its words", async () => {
    stubFetch();
    const h = setup();
    await renderVoice(h);
    await userEvent.click(mic());
    h.sessions[0].error("permission");
    const picture = screen.getByRole("img", { name: t.errors.permissionPicture });
    expect(picture.tagName.toLowerCase()).toBe("svg");
    expect(picture).toHaveTextContent(t.errors.permissionAllow);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("report by voice", () => {
  const REPORT_LINES: SpokenLine[] = [
    { text: "ร่างเรื่องแจ้งปัญหาในเขตบางนาให้แล้วค่ะ", sig: "r1", kind: "body" },
    { text: "นี่เป็นการจำลอง ยังไม่ส่งถึงหน่วยงานจริง ตรวจดูแล้วกดส่งบนหน้าจอได้เลยค่ะ", sig: "r2", kind: "body" },
  ];

  /** A spoken report draft, said to the end. */
  async function drafted(h: Harness, { stub = true } = {}) {
    if (stub) stubFetch({ reply: chatReply({ lines: REPORT_LINES, report: draftReport }) });
    await renderVoice(h);
    await userEvent.click(mic());
    await h.sessions[0].ready();
    h.sessions[0].final("เสาไฟเอียงที่บางนา");
    await waitFor(() => expect(h.players[0]?.lines).toEqual(REPORT_LINES), { timeout: 3000 });
    h.players[0].start(0);
    h.players[0].start(1);
    h.players[0].idle();
    await screen.findByRole("heading", { name: t.submit.confirm });
  }

  it("asks ส่งเรื่องเลยไหมคะ in words and speech, shows the draft, and sends nothing until ส่ง is tapped", async () => {
    const h = setup();
    await drafted(h);
    expect(h.deps.playPhrase).toHaveBeenLastCalledWith("report_confirm");
    expect(status()).toHaveTextContent(t.status.confirm);
    const confirm = screen.getByTestId("voice-report-confirm");
    expect(within(confirm).getByText("การไฟฟ้านครหลวง")).toBeInTheDocument();
    const send = within(confirm).getByRole("button", { name: t.submit.send });
    const notYet = within(confirm).getByRole("button", { name: t.submit.notYet });
    for (const button of [send, notYet]) expect(button.className).toMatch(/min-h-16/);
    expect(h.deps.submitReport).not.toHaveBeenCalled();
    // The old "review in the chat" link is not offered next to the question.
    expect(screen.queryByRole("link", { name: t.report })).toBeNull();
  });

  it("ส่ง sends it, says so, shows copyable numbers and the report page, and the typed chat gets the submitted report", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const h = setup();
    await drafted(h);
    await userEvent.click(screen.getByRole("button", { name: t.submit.send }));
    expect(h.deps.submitReport).toHaveBeenCalledWith(draftReport.report_id);
    const sent = await screen.findByTestId("voice-report-sent");
    expect(h.deps.playPhrase).toHaveBeenLastCalledWith("report_sent");
    expect(within(sent).getByRole("heading", { name: t.submit.sent })).toHaveFocus();
    expect(status()).toHaveTextContent(t.status.sent);
    expect(within(sent).getByText("R-SENT0001")).toBeInTheDocument();
    expect(within(sent).getByText("C-SENT0001")).toBeInTheDocument();
    expect(within(sent).getByRole("link", { name: t.submit.view })).toHaveAttribute("href", "/th/report/R-SENT0001");
    await userEvent.click(within(sent).getByRole("button", { name: t.submit.copyReportId.replace("{id}", "R-SENT0001") }));
    expect(writeText).toHaveBeenCalledWith("R-SENT0001");
    const saved = storedThread()!.messages;
    const report = saved[1].parts.find((part) => part.type === "data-report");
    expect(report?.type === "data-report" && report.data).toMatchObject({ report_id: "R-SENT0001", status: "submitted" });
    expect(screen.queryByRole("button", { name: t.submit.send })).toBeNull();
  });

  it("a failed send says so and ส่ง tries again; focus stays on ส่ง while sending and comes back to it", async () => {
    const h = setup();
    let fail!: (error: Error) => void;
    vi.mocked(h.deps.submitReport).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    await drafted(h);
    const send = screen.getByRole("button", { name: t.submit.send });
    await userEvent.click(send);
    const sending = screen.getByRole("button", { name: t.submit.sending });
    expect(sending).toHaveAttribute("aria-disabled", "true");
    expect(sending).toHaveFocus();
    await act(async () => fail(new Error("503")));
    await waitFor(() => expect(status()).toHaveTextContent(t.submit.failed));
    expect(screen.getByRole("button", { name: t.submit.send })).toHaveFocus();
    expect(h.deps.playPhrase).toHaveBeenLastCalledWith("report_failed");
    expect(storedThread()!.messages[1].parts.some((part) => part.type === "data-report" && part.data.status === "draft")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: t.submit.send }));
    await screen.findByTestId("voice-report-sent");
    expect(h.deps.submitReport).toHaveBeenCalledTimes(2);
  });

  it("ยังก่อน keeps the draft unsent and points to the chat", async () => {
    const h = setup();
    await drafted(h);
    await userEvent.click(screen.getByRole("button", { name: t.submit.notYet }));
    expect(h.deps.submitReport).not.toHaveBeenCalled();
    expect(mic()).toHaveFocus();
    expect(screen.getByText(t.submit.kept)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t.report })).toHaveAttribute("href", "/th/ask");
    expect(screen.queryByRole("button", { name: t.submit.send })).toBeNull();
  });

  it("a send still in flight while the next question is asked: the shared thread keeps the report sent", async () => {
    const h = setup();
    let finishSend!: (report: Report) => void;
    vi.mocked(h.deps.submitReport).mockImplementationOnce(() => new Promise((resolve) => (finishSend = resolve)));
    let release!: () => void;
    const replies = [
      chatReply({ lines: REPORT_LINES, report: draftReport }),
      chatReply({ hold: new Promise((resolve) => (release = resolve)) }),
    ];
    let count = 0;
    stubFetch({ reply: (signal) => replies[Math.min(count++, 1)](signal) });
    await drafted(h, { stub: false });
    await userEvent.click(screen.getByRole("button", { name: t.submit.send }));
    // The next question, while the send is still out.
    await userEvent.click(mic());
    await h.sessions[1].ready();
    h.sessions[1].final("อีกคำถาม");
    await waitFor(() => expect(storedThread()!.messages).toHaveLength(3), { timeout: 3000 });
    await act(async () => finishSend(SENT));
    release();
    await waitFor(() => expect(storedThread()!.messages).toHaveLength(4), { timeout: 3000 });
    const report = storedThread()!.messages[1].parts.find((part) => part.type === "data-report");
    expect(report?.type === "data-report" && report.data).toMatchObject({ report_id: "R-SENT0001", status: "submitted" });
  });
});

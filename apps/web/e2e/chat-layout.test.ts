/**
 * Real-browser layout checks for the ask route: the message viewport is the only
 * vertical scroll owner and the composer stays on screen. Drives the system
 * Chrome over the DevTools protocol (no extra dependency) against the running
 * app (`APP_URL`, default http://localhost:3000). Set `CHROME_PATH` when Chrome
 * is not at the macOS default. The chat API is stubbed in the page, so no
 * provider or index is needed.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, inject } from "vitest";

const APP_URL = process.env.APP_URL ?? inject("fakeAppUrl");
const CHROME_PATH =
  process.env.CHROME_PATH ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

type Cdp = {
  send<T = unknown>(method: string, params?: object): Promise<T>;
  close(): void;
};

let chrome: ChildProcess;
let profileDir: string;
let debugPort: number;

beforeAll(async () => {
  if (!existsSync(CHROME_PATH)) {
    throw new Error(`Chrome not found at ${CHROME_PATH}; set CHROME_PATH.`);
  }
  profileDir = mkdtempSync(join(tmpdir(), "bkk-e2e-chrome-"));
  chrome = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  debugPort = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome did not start")), 15_000);
    chrome.stderr?.on("data", (chunk: Buffer) => {
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(
        chunk.toString(),
      );
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    chrome.on("exit", () => reject(new Error("Chrome exited early")));
  });
});

afterAll(async () => {
  if (chrome && chrome.exitCode === null) {
    const exited = new Promise<void>((resolve) => chrome.once("exit", () => resolve()));
    chrome.kill();
    await exited;
  }
  if (profileDir) {
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

async function openPage(): Promise<Cdp> {
  const target = (await (
    await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, {
      method: "PUT",
    })
  ).json()) as { webSocketDebuggerUrl: string };
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("CDP connect failed")));
  });
  let id = 0;
  const pending = new Map<
    number,
    { resolve: (value: never) => void; reject: (error: Error) => void }
  >();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      result?: never;
      error?: { message: string };
    };
    if (message.id === undefined) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result as never);
  });
  return {
    send(method, params = {}) {
      const callId = ++id;
      return new Promise((resolve, reject) => {
        pending.set(callId, { resolve: resolve as never, reject });
        socket.send(JSON.stringify({ id: callId, method, params }));
      });
    },
    close() {
      socket.close();
    },
  };
}

/** Runs before any page script: accepts the welcome notice, seeds a thread, stubs the chat API. */
function bootScript(messageCount: number, deltaDelayMs = 60) {
  return `(() => {
    try { localStorage.setItem("notice.accepted.v1", "2026-11-25"); localStorage.setItem("reader.age-band.v1", "skip"); } catch {}
    const count = ${messageCount};
    if (count > 0) {
      const messages = Array.from({ length: count }, (_, i) => ({
        id: "M-" + i,
        role: i % 2 === 0 ? "user" : "assistant",
        parts: [{ type: "text", text: ("ข้อความที่ " + i + " ").repeat(30) }],
      }));
      sessionStorage.setItem("chat.thread.v1", JSON.stringify({ id: "T-long", messages, context: {} }));
    }
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      if (!url.includes("/api/chat")) return realFetch(input, init);
      const encoder = new TextEncoder();
      const send = (controller, chunk) =>
        controller.enqueue(encoder.encode("data: " + JSON.stringify(chunk) + "\\n\\n"));
      const stream = new ReadableStream({
        async start(controller) {
          send(controller, { type: "start", messageId: "M-stub" });
          send(controller, { type: "text-start", id: "T-stub" });
          for (let i = 0; i < 12; i++) {
            send(controller, { type: "text-delta", id: "T-stub", delta: "บรรทัดที่ " + i + " ของคำตอบที่ยาวพอจะต้องเลื่อน\\n\\n" });
            await new Promise((r) => setTimeout(r, ${deltaDelayMs}));
          }
          send(controller, { type: "text-end", id: "T-stub" });
          send(controller, { type: "finish" });
          controller.enqueue(encoder.encode("data: [DONE]\\n\\n"));
          controller.close();
        },
      });
      return Promise.resolve(new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
      }));
    };
  })();`;
}

async function evaluate<T>(page: Cdp, expression: string): Promise<T> {
  const response = await page.send<{
    result: { value: T };
    exceptionDetails?: { text: string; exception?: { description?: string } };
  }>("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.exceptionDetails) {
    throw new Error(
      response.exceptionDetails.exception?.description ??
        response.exceptionDetails.text,
    );
  }
  return response.result.value;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(
  read: () => Promise<T>,
  ok: (value: T) => boolean,
  what: string,
): Promise<T> {
  const deadline = Date.now() + 10_000;
  let value = await read();
  while (!ok(value)) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}; last value ${JSON.stringify(value)}`);
    }
    await sleep(100);
    value = await read();
  }
  return value;
}

async function load(
  viewport: { width: number; height: number; mobile?: boolean },
  messageCount: number,
): Promise<Cdp> {
  const page = await openPage();
  await page.send("Page.enable");
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: viewport.mobile ?? false,
  });
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: bootScript(messageCount),
  });
  await page.send("Page.navigate", { url: `${APP_URL}/th/ask` });
  await waitFor(
    () =>
      evaluate<boolean>(
        page,
        `!!document.querySelector('[data-slot="message-scroller-viewport"]') && !!document.querySelector('textarea')`,
      ),
    Boolean,
    "the chat to render",
  );
  // Let the restored thread settle at the bottom.
  await sleep(500);
  return page;
}

type Metrics = {
  innerHeight: number;
  docScrollHeight: number;
  docOverflowsBy: number;
  viewportScrollable: boolean;
  viewportOverflowY: string;
  fromBottom: number;
  scrollTop: number;
  composerBottom: number;
  composerTop: number;
  textareaHeight: number;
  textareaScrollable: boolean;
  headerBottom: number;
  buttonActive: string | null;
  buttonSize: { width: number; height: number } | null;
};

function metrics(page: Cdp) {
  return evaluate<Metrics>(
    page,
    `(() => {
      const v = document.querySelector('[data-slot="message-scroller-viewport"]');
      const form = document.querySelector('form');
      const ta = document.querySelector('textarea');
      const b = document.querySelector('[data-slot="message-scroller-button"]');
      const doc = document.scrollingElement;
      // Layout size: unaffected by the button's scale-in transition.
      return {
        innerHeight: window.innerHeight,
        docScrollHeight: doc.scrollHeight,
        docOverflowsBy: doc.scrollHeight - window.innerHeight,
        viewportScrollable: v.scrollHeight > v.clientHeight,
        viewportOverflowY: getComputedStyle(v).overflowY,
        fromBottom: v.scrollHeight - v.clientHeight - v.scrollTop,
        scrollTop: v.scrollTop,
        composerBottom: form.getBoundingClientRect().bottom,
        composerTop: form.getBoundingClientRect().top,
        textareaHeight: ta.getBoundingClientRect().height,
        textareaScrollable: ta.scrollHeight > ta.clientHeight,
        headerBottom: document.querySelector('header').getBoundingClientRect().bottom,
        buttonActive: b ? b.getAttribute('data-active') : null,
        buttonSize: b ? { width: b.offsetWidth, height: b.offsetHeight } : null,
      };
    })()`,
  );
}

const SIZES = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844, mobile: true },
  { name: "short height", width: 844, height: 390, mobile: true },
] as const;

describe.each(SIZES)("Ask route at $name ($width x $height)", (size) => {
  it("keeps a long restored thread inside the viewport and the composer visible", async () => {
    const page = await load(size, 40);
    try {
      const m = await metrics(page);
      expect(m.docOverflowsBy, "document must not grow with the thread").toBeLessThanOrEqual(1);
      expect(m.viewportScrollable, "the message viewport owns the overflow").toBe(true);
      expect(["auto", "scroll"]).toContain(m.viewportOverflowY);
      expect(m.composerBottom, "composer inside the visual viewport").toBeLessThanOrEqual(m.innerHeight + 1);
      expect(m.composerTop).toBeGreaterThan(m.headerBottom);
      expect(m.fromBottom, "restored thread opens at the latest message").toBeLessThanOrEqual(4);
    } finally {
      page.close();
    }
  });

  it("bounds a long draft inside the textarea", async () => {
    const page = await load(size, 40);
    try {
      await evaluate(page, `document.querySelector('textarea').focus()`);
      await page.send("Input.insertText", {
        text: Array.from({ length: 60 }, (_, i) => `บรรทัดฉบับร่างที่ ${i}`).join("\n"),
      });
      await sleep(200);
      const m = await metrics(page);
      expect(m.textareaScrollable, "draft scrolls inside the textarea").toBe(true);
      expect(m.textareaHeight).toBeLessThanOrEqual(size.height / 2);
      expect(m.docOverflowsBy).toBeLessThanOrEqual(1);
      expect(m.composerBottom).toBeLessThanOrEqual(m.innerHeight + 1);
      expect(m.composerTop).toBeGreaterThan(m.headerBottom);
    } finally {
      page.close();
    }
  });
});

describe("Ask route scrolling behavior", () => {
  const size = { width: 390, height: 844, mobile: true };

  it("shows a 44px latest-message button after the reader scrolls up, and it returns to the end", async () => {
    const page = await load(size, 40);
    try {
      const before = await metrics(page);
      expect(before.buttonActive).not.toBe("true");

      await page.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: size.width / 2,
        // Mid-screen lands on the message list whatever sits above it in the chat header.
        y: size.height / 2,
        deltaX: 0,
        deltaY: -4000,
      });
      const up = await waitFor(
        () => metrics(page),
        (m) => m.buttonActive === "true",
        "the latest-message button",
      );
      expect(up.fromBottom).toBeGreaterThan(100);
      expect(up.buttonSize?.width).toBeGreaterThanOrEqual(44);
      expect(up.buttonSize?.height).toBeGreaterThanOrEqual(44);
      expect(up.docOverflowsBy).toBeLessThanOrEqual(1);

      // The reader stays where they scrolled.
      await sleep(400);
      expect((await metrics(page)).scrollTop).toBeLessThanOrEqual(up.scrollTop + 2);

      await evaluate(page, `document.querySelector('[data-slot="message-scroller-button"]').click()`);
      const end = await waitFor(
        () => metrics(page),
        (m) => m.fromBottom <= 4,
        "the viewport to reach the latest message",
      );
      expect(end.docOverflowsBy).toBeLessThanOrEqual(1);
    } finally {
      page.close();
    }
  });

  it("follows a streaming reply at the bottom and leaves a scrolled-up reader alone", async () => {
    const page = await load(size, 40);
    try {
      await evaluate(page, `document.querySelector('textarea').focus()`);
      await page.send("Input.insertText", { text: "ทดสอบ" });
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await waitFor(
        () => evaluate<boolean>(page, `document.body.innerText.includes("บรรทัดที่ 11")`),
        Boolean,
        "the stubbed reply to finish",
      );
      await sleep(300);
      const followed = await metrics(page);
      expect(followed.docOverflowsBy).toBeLessThanOrEqual(1);
      expect(followed.composerBottom).toBeLessThanOrEqual(followed.innerHeight + 1);
      expect(followed.fromBottom, "bottom-follow keeps the latest text in view").toBeLessThanOrEqual(80);
    } finally {
      page.close();
    }
  });
});

describe("Ask route reader control while streaming", () => {
  it("keeps the reader's scroll position while new text arrives", async () => {
    const size = { width: 390, height: 844, mobile: true };
    const page = await openPage();
    try {
      await page.send("Page.enable");
      await page.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: true });
      // Slower deltas so the wheel input lands well inside the stream.
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: bootScript(40, 150) });
      await page.send("Page.navigate", { url: `${APP_URL}/th/ask` });
      await waitFor(
        () => evaluate<boolean>(page, `!!document.querySelector('textarea')`),
        Boolean,
        "the chat to render",
      );
      await sleep(500);

      await evaluate(page, `document.querySelector('textarea').focus()`);
      await page.send("Input.insertText", { text: "ทดสอบ" });
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await waitFor(
        () => evaluate<boolean>(page, `document.body.innerText.includes("บรรทัดที่ 2 ")`),
        Boolean,
        "the reply to start streaming",
      );

      // The reader scrolls up in the middle of the stream.
      await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: size.width / 2, y: size.height / 2, deltaX: 0, deltaY: -600 });
      await waitFor(
        () => metrics(page),
        (m) => m.buttonActive === "true",
        "the latest-message button after scrolling up",
      );
      // The wheel scroll is animated: measure the held position once it has come to rest, not mid-animation.
      let rest = (await metrics(page)).scrollTop;
      let held = await metrics(page);
      for (let i = 0; i < 20 && held.scrollTop !== rest; i += 1) {
        rest = held.scrollTop;
        await sleep(150);
        held = await metrics(page);
      }
      expect(held.fromBottom).toBeGreaterThan(100);
      const heightWhileHeld = await evaluate<number>(
        page,
        `document.querySelector('[data-slot="message-scroller-viewport"]').scrollHeight`,
      );

      // New text keeps arriving; the viewport must not move.
      await waitFor(
        () => evaluate<boolean>(page, `document.body.innerText.includes("บรรทัดที่ 11 ")`),
        Boolean,
        "the rest of the reply",
      );
      await sleep(300);
      const after = await metrics(page);
      const heightAfter = await evaluate<number>(
        page,
        `document.querySelector('[data-slot="message-scroller-viewport"]').scrollHeight`,
      );
      expect(heightAfter, "new text really arrived while scrolled up").toBeGreaterThan(heightWhileHeld);
      expect(Math.abs(after.scrollTop - held.scrollTop), `scrollTop stays put (held ${held.scrollTop}, after ${after.scrollTop}, fromBottom ${held.fromBottom}->${after.fromBottom})`).toBeLessThanOrEqual(2);
      expect(after.buttonActive).toBe("true");
      expect(after.docOverflowsBy).toBeLessThanOrEqual(1);
    } finally {
      page.close();
    }
  });
});

describe("Ask route when the shell cannot fit (200% text, 400% zoom)", () => {
  it.each([
    { name: "200% text on a phone", width: 390, height: 844, font: "200%" },
    { name: "400% zoom", width: 320, height: 256, font: "100%" },
  ])("keeps a readable message list and lets the document scroll to the composer at $name", async ({ width, height, font }) => {
    const page = await openPage();
    try {
      await page.send("Page.enable");
      await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
      await page.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `${bootScript(10)}; document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "${font}"; });`,
      });
      await page.send("Page.navigate", { url: `${APP_URL}/th/ask` });
      await waitFor(
        () => evaluate<boolean>(page, `!!document.querySelector('textarea')`),
        Boolean,
        "the chat to render",
      );
      await sleep(500);
      const m = await evaluate<{ list: number; rem: number; composerBottom: number; docHeight: number; innerHeight: number }>(
        page,
        `(() => {
          const v = document.querySelector('[data-slot="message-scroller-viewport"]');
          document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight;
          return {
            list: v.getBoundingClientRect().height,
            rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
            composerBottom: document.querySelector('form').getBoundingClientRect().bottom,
            docHeight: document.scrollingElement.scrollHeight,
            innerHeight: window.innerHeight,
          };
        })()`,
      );
      expect(m.list, "the message list keeps about 5rem").toBeGreaterThanOrEqual(5 * m.rem - 4);
      // Text-only scaling: the rebuilt shell may fit even at 200%; what matters is that nothing is clipped.
      expect(m.docHeight, "the document never clips below the viewport").toBeGreaterThanOrEqual(m.innerHeight);
      expect(m.composerBottom, "scrolled to the end, the composer is on screen").toBeLessThanOrEqual(m.innerHeight + 1);
    } finally {
      page.close();
    }
  });
});

describe("Answer choices at 320px", () => {
  it("wrap inside the message instead of running past it", async () => {
    const page = await openPage();
    try {
      await page.send("Page.enable");
      await page.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: true });
      const label = "C-BANGNA2B · Damaged or sunken footpath (Bang Na) and a long tail of words";
      const thread = {
        id: "T-choices",
        context: {},
        messages: [
          { id: "M-0", role: "user", parts: [{ type: "text", text: "track my report" }] },
          {
            id: "M-1",
            role: "assistant",
            parts: [{ type: "data-clarify", data: { kind: "case", question: "Which case?", options: [{ value: "C-BANGNA2B", label }] } }],
          },
        ],
      };
      await page.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `${bootScript(0)}; sessionStorage.setItem("chat.thread.v1", ${JSON.stringify(JSON.stringify(thread))});`,
      });
      await page.send("Page.navigate", { url: `${APP_URL}/en/ask` });
      const edges = await waitFor(
        () =>
          evaluate<{ button: number; bubble: number } | null>(
            page,
            `(() => {
              const b = [...document.querySelectorAll('[role="article"] button')].find((e) => e.textContent.includes("C-BANGNA2B"));
              if (!b) return null;
              return { button: b.getBoundingClientRect().right, bubble: b.closest('[role="article"]').getBoundingClientRect().right };
            })()`,
          ),
        (value) => value !== null,
        "the choice button",
      );
      expect(edges!.button).toBeLessThanOrEqual(edges!.bubble + 1);
    } finally {
      page.close();
    }
  });
});

describe("Pages other than the chat", () => {
  it("still scroll the document", async () => {
    const page = await openPage();
    try {
      await page.send("Page.enable");
      await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 500, deviceScaleFactor: 1, mobile: true });
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: bootScript(0) });
      await page.send("Page.navigate", { url: `${APP_URL}/th/how-it-works` });
      await waitFor(
        () => evaluate<boolean>(page, `!!document.querySelector('main h1')`),
        Boolean,
        "the page to render",
      );
      const scrolls = await evaluate<boolean>(
        page,
        `document.scrollingElement.scrollHeight > window.innerHeight`,
      );
      expect(scrolls).toBe(true);
    } finally {
      page.close();
    }
  });
});

describe("Welcome notice at 400% zoom (1280 x 1024 shown at 320 x 256)", () => {
  async function openNotice(): Promise<Cdp> {
    const page = await openPage();
    await page.send("Page.enable");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 256, deviceScaleFactor: 1, mobile: true });
    // A first visit: no acknowledgement in this browser.
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.removeItem("notice.accepted.v1"); } catch {}`,
    });
    await page.send("Page.navigate", { url: `${APP_URL}/th/ask` });
    await waitFor(
      () => evaluate<boolean>(page, `!!document.querySelector('[data-slot="dialog-content"][data-open]')`),
      Boolean,
      "the welcome notice to open",
    );
    await waitFor(
      () => evaluate<number>(page, `['dialog-content', 'dialog-overlay'].reduce((n, slot) => n + document.querySelector('[data-slot="' + slot + '"]').getAnimations().length, 0)`),
      (n) => n === 0,
      "the notice animations to finish",
    );
    return page;
  }

  it("keeps the notice inside the viewport and scrolls it so OK can be reached; only OK is remembered", async () => {
    const page = await openNotice();
    try {
      const box = await evaluate<{ top: number; bottom: number; innerHeight: number; overflowY: string; scrolls: boolean }>(
        page,
        `(() => {
          const d = document.querySelector('[data-slot="dialog-content"]');
          const r = d.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, innerHeight: window.innerHeight, overflowY: getComputedStyle(d).overflowY, scrolls: d.scrollHeight > d.clientHeight };
        })()`,
      );
      expect(box.top, "notice top on screen").toBeGreaterThanOrEqual(0);
      expect(box.bottom, "notice bottom on screen").toBeLessThanOrEqual(box.innerHeight);
      expect(["auto", "scroll"]).toContain(box.overflowY);
      expect(box.scrolls, "the content is taller than the viewport here").toBe(true);

      const ok = await evaluate<{ top: number; bottom: number; innerHeight: number }>(
        page,
        `(() => {
          const d = document.querySelector('[data-slot="dialog-content"]');
          d.scrollTop = d.scrollHeight;
          const b = [...d.querySelectorAll('[data-slot="dialog-footer"] button')].pop();
          const r = b.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, innerHeight: window.innerHeight };
        })()`,
      );
      expect(ok.top, "OK top").toBeGreaterThanOrEqual(0);
      expect(ok.bottom, "OK bottom").toBeLessThanOrEqual(ok.innerHeight);

      // Escape closes it without remembering anything.
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await waitFor(
        () => evaluate<boolean>(page, `!document.querySelector('[data-slot="dialog-content"]')`),
        Boolean,
        "the notice to close on Escape",
      );
      expect(await evaluate<string | null>(page, `localStorage.getItem("notice.accepted.v1")`)).toBeNull();
    } finally {
      page.close();
    }
  });
});

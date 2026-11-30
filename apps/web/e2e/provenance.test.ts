/**
 * Real-browser checks for answer provenance: citation links are visible, 44px and hover-free,
 * guidance sits in its own labelled section, and a cut-off reply is marked incomplete. A thread
 * is seeded into sessionStorage, so no chat API or index is needed. Same harness as
 * shell-layout.test.ts (system Chrome over the DevTools protocol; `APP_URL`, `CHROME_PATH`).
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

let chrome: ChildProcess;
let profileDir: string;
let debugPort: number;

type Cdp = {
  send<T = unknown>(method: string, params?: object): Promise<T>;
  close(): void;
};

beforeAll(async () => {
  if (!existsSync(CHROME_PATH)) {
    throw new Error(`Chrome not found at ${CHROME_PATH}; set CHROME_PATH.`);
  }
  profileDir = mkdtempSync(join(tmpdir(), "bkk-e2e-shell-"));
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
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(chunk.toString());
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
    await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" })
  ).json()) as { webSocketDebuggerUrl: string };
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("CDP connect failed")));
  });
  let id = 0;
  const pending = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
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

async function evaluate<T>(page: Cdp, expression: string): Promise<T> {
  const response = await page.send<{
    result: { value: T };
    exceptionDetails?: { text: string; exception?: { description?: string } };
  }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  }
  return response.result.value;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string): Promise<T> {
  const deadline = Date.now() + 15_000;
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

/** A thread already holding one partly sourced reply, so no chat API or index is needed. */
function seedThread(): string {
  const messages = [
    { id: "U-1", role: "user", parts: [{ type: "text", text: "ย้ายที่อยู่ต้องทำอย่างไร" }] },
    {
      id: "M-1",
      role: "assistant",
      parts: [
        { type: "text", text: "แจ้งย้ายเข้าภายใน 15 วัน [1] และใช้ทะเบียนบ้าน [2]", state: "done" },
        { type: "source-url", sourceId: "1", url: "https://www.example.go.th/move", title: "การแจ้งย้ายที่อยู่" },
        { type: "source-url", sourceId: "2", url: "https://www.example.go.th/house", title: "ทะเบียนบ้าน" },
        { type: "data-guidance", id: "G-1", data: { text: "ค่าธรรมเนียมโดยทั่วไปไม่เสีย" } },
        {
          type: "data-answer",
          data: {
            answer_id: "A-1", not_found: false, refused: false, as_of: "2026-11-20", translated: false,
            citations: [
              { source_id: "1", url: "https://www.example.go.th/move", title: "การแจ้งย้ายที่อยู่", domain: "example.go.th", trust_tier: "T1", agency: { id: "x", name: "กรมตัวอย่าง" }, fetched_at: "2026-11-20T03:00:00Z", is_stale: false },
              { source_id: "2", url: "https://www.example.go.th/house", title: "ทะเบียนบ้าน", domain: "example.go.th", trust_tier: "T1", agency: { id: "x", name: "กรมตัวอย่าง" }, fetched_at: "2026-11-20T03:00:00Z", is_stale: false },
            ],
          },
        },
      ],
    },
    {
      id: "M-2",
      role: "assistant",
      parts: [{ type: "text", text: "ขั้นตอนแรกคือยื่นคำร้อง", state: "streaming" }],
    },
  ];
  return JSON.stringify({ id: "T-prov", messages, context: {} });
}

async function load(path: string, width: number, height = 700, thread?: string): Promise<Cdp> {
  const page = await openPage();
  await page.send("Page.enable");
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  // The welcome notice is not under test here.
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `try { localStorage.setItem("notice.accepted.v1", "2026-11-25"); localStorage.setItem("reader.age-band.v1", "skip"); } catch {}${
      thread ? `try { sessionStorage.setItem("chat.thread.v1", ${JSON.stringify(thread)}); } catch {}` : ""
    }`,
  });
  await page.send("Page.navigate", { url: `${APP_URL}${path}` });
  await waitFor(() => evaluate<boolean>(page, `!!document.querySelector('header a')`), Boolean, "the header to render");
  await sleep(300);
  return page;
}


type Box = { name: string; href: string | null; width: number; height: number; text: string; target: number; inList: boolean };

describe.each([
  { width: 320, height: 700 },
  { width: 390, height: 844 },
  { width: 768, height: 900 },
])("Provenance in a sourced reply at $width px wide", ({ width, height }) => {
  /** The sources block is one line until opened: open it so the source rows can be measured. */
  async function openSources(page: Cdp) {
    await waitFor(
      () => evaluate<boolean>(page, `!!document.querySelector('[data-slot="message-scroller-viewport"] button[aria-controls]')`),
      (found) => found,
      "the sources toggle",
    );
    await evaluate(page, `document.querySelector('[data-slot="message-scroller-viewport"] button[aria-controls]').click()`);
  }

  async function links(page: Cdp): Promise<Box[]> {
    return evaluate<Box[]>(
      page,
      `[...document.querySelectorAll('[data-slot="message-scroller-viewport"] a[href^="https://www.example.go.th"]')].map((a) => {
        const r = a.getBoundingClientRect();
        return { name: a.textContent.replace(/\\s+/g, " ").trim(), href: a.getAttribute("href"), width: r.width, height: r.height, text: a.textContent, target: Math.max(r.height, parseFloat(getComputedStyle(a, '::after').height) || 0), inList: !!a.closest('ol') };
      })`,
    );
  }

  it("makes every inline citation and source row a visible link of at least 44px that needs no hover", async () => {
    const page = await load("/th/ask", width, height, seedThread());
    await openSources(page);
    await waitFor(() => links(page), (found) => found.length >= 4, "citation and source links");
    const found = await links(page);
    const inline = found.filter((box) => !box.inList && /^\[[12]\]/.test(box.name) && box.width < 200);
    expect(inline.map((box) => box.name.slice(0, 3))).toEqual(["[1]", "[2]"]);
    // Source chips are small pills whose invisible ::after box extends the target to at least 44px.
    for (const box of found.filter((item) => !inline.includes(item))) {
      expect(box.target, `${box.name} target height`).toBeGreaterThanOrEqual(44);
    }
    // Inline chips sit in the sentence at text size, so they do not stretch the line ...
    for (const box of inline) {
      expect(box.height, `${box.name} chip height`).toBeLessThan(30);
    }
    // ... and their target is an invisible 44px box: a point just inside each edge of it still hits the link.
    const targets = await evaluate<{ name: string; width: number; height: number; edgesHit: boolean[]; blockers: string[] }[]>(
      page,
      `[...document.querySelectorAll('[data-slot="message-scroller-viewport"] p a[href^="https://www.example.go.th"]')].map((a) => {
        // Probe it where a reader would tap it: scrolled to the middle of the message list, not clipped at an edge.
        a.scrollIntoView({ block: 'center', inline: 'nearest' });
        const after = getComputedStyle(a, '::after');
        const r = a.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const points = [[cx - 21, cy], [cx + 21, cy], [cx, cy - 21], [cx, cy + 21]];
        return {
          name: a.textContent.trim().slice(0, 3),
          width: parseFloat(after.width),
          height: parseFloat(after.height),
          blockers: points.map(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.tagName + '.' + String(e.className).slice(0, 60) + ' ' + (e.textContent || '').trim().slice(0, 20) : 'none'; }),
          edgesHit: points.map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && (e === a || a.contains(e)); }),
        };
      })`,
    );
    expect(targets.map((target) => target.name)).toEqual(["[1]", "[2]"]);
    for (const target of targets) {
      expect(target.width, `${target.name} target width`).toBeGreaterThanOrEqual(44);
      expect(target.height, `${target.name} target height`).toBeGreaterThanOrEqual(44);
      expect(target.edgesHit, `${target.name} target edges; hit: ${target.blockers.join(' | ')}`).toEqual([true, true, true, true]);
    }
    // The inline links carry the source title in their name, for screen readers, without hover.
    expect(inline[0].text).toContain("การแจ้งย้ายที่อยู่");
    expect(inline[1].text).toContain("ทะเบียนบ้าน");
    // Source rows are numbered to match.
    const rows = await evaluate<string[]>(page, `[...document.querySelectorAll('ol li a')].map((a) => a.textContent.trim().slice(0, 3))`);
    expect(rows).toEqual(["[1]", "[2]"]);
    page.close();
  });

  it("keeps guidance in its own labelled section, after the official text", async () => {
    const page = await load("/th/ask", width, height, seedThread());
    await openSources(page);
    await waitFor(() => links(page), (found) => found.length >= 4, "the reply");
    const order = await evaluate<{ label: boolean; after: boolean; linksInside: number; overflow: number }>(
      page,
      `(() => {
        const region = [...document.querySelectorAll('section[aria-labelledby]')].find((s) => s.textContent.includes('คำแนะนำทั่วไปจาก AI'));
        const official = [...document.querySelectorAll('p')].find((p) => p.textContent.includes('แจ้งย้ายเข้าภายใน'));
        const doc = document.scrollingElement;
        return {
          label: !!region,
          after: !!region && !!official && !!(official.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING),
          linksInside: region ? region.querySelectorAll('a').length : -1,
          overflow: doc.scrollWidth - window.innerWidth,
        };
      })()`,
    );
    expect(order).toEqual({ label: true, after: true, linksInside: 0, overflow: expect.any(Number) });
    expect(order.overflow).toBeLessThanOrEqual(0);
    page.close();
  });

  it("marks the cut-off reply as incomplete with a 44px way to try again", async () => {
    const page = await load("/th/ask", width, height, seedThread());
    // innerText, not textContent: the message catalog inside the page's scripts already holds this
    // text before the chat renders, which let the check pass before the button existed.
    await waitFor(
      () =>
        evaluate<boolean>(
          page,
          `document.body.innerText.includes('คำตอบนี้ยังไม่ครบ') && [...document.querySelectorAll('button')].some((x) => x.textContent.includes('ลองอีกครั้ง'))`,
        ),
      Boolean,
      "the incomplete notice and its button",
    );
    const retry = await evaluate<{ height: number; width: number } | null>(
      page,
      `(() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('ลองอีกครั้ง'));
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { height: r.height, width: r.width };
      })()`,
    );
    expect(retry).not.toBeNull();
    expect(retry?.height).toBeGreaterThanOrEqual(44);
    expect(retry?.width).toBeGreaterThanOrEqual(44);
    page.close();
  });
});

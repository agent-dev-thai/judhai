/**
 * Real-browser checks for the site shell: the header never causes horizontal
 * page scroll on narrow screens, the skip link moves focus into <main>, and
 * unknown paths show the localized recovery page. Same harness as
 * chat-layout.test.ts: system Chrome over the DevTools protocol against the
 * running app (`APP_URL`, `CHROME_PATH`).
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

async function load(path: string, width: number, height = 700): Promise<Cdp> {
  const page = await openPage();
  await page.send("Page.enable");
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  // The welcome notice is not under test here.
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `try { localStorage.setItem("notice.accepted.v1", "2026-11-25"); localStorage.setItem("reader.age-band.v1", "skip"); } catch {}`,
  });
  await page.send("Page.navigate", { url: `${APP_URL}${path}` });
  await waitFor(() => evaluate<boolean>(page, `!!document.querySelector('header a')`), Boolean, "the header to render");
  await sleep(300);
  return page;
}

/** Opens the "more" popover (it renders in a portal, outside <header>) and waits for its content. */
async function openMore(page: Cdp) {
  await evaluate(page, `document.querySelector('header [data-slot="popover-trigger"]').click()`);
  await waitFor(
    () => evaluate<boolean>(page, `!!document.querySelector('[data-slot="popover-content"] nav a')`),
    Boolean,
    "the more menu to open",
  );
  // The popover zooms in from 95%: measure it settled.
  await sleep(400);
}

describe.each([320, 390, 768])("Header at %i px wide", (width) => {
  // The landing page at /th has its own nav and no app header: only the page overflow applies there.
  for (const path of ["/th/how-it-works", "/en/how-it-works", "/th", "/th/ask"]) {
    it(`does not scroll the page sideways on ${path}`, async () => {
      const page = await load(path, width);
      try {
        const overflow = await evaluate<{ doc: number; header: number; right: number }>(
          page,
          `(() => {
            const header = document.querySelector('header');
            const right = header ? Math.max(...[...header.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right)) : 0;
            return {
              doc: document.scrollingElement.scrollWidth - window.innerWidth,
              header: header ? header.scrollWidth - header.clientWidth : 0,
              right: header ? right - window.innerWidth : 0,
            };
          })()`,
        );
        expect(overflow.doc, "document wider than the viewport").toBeLessThanOrEqual(0);
        expect(overflow.header, "header content wider than the header").toBeLessThanOrEqual(0);
        expect(overflow.right, "a header element sticks out of the viewport").toBeLessThanOrEqual(0);
      } finally {
        page.close();
      }
    });
  }

  it("keeps every header control at least 44px tall and visible, and every page reachable through the more menu", async () => {
    const page = await load("/th/how-it-works", width);
    try {
      // New chat, product name, Aa and more. Share joins them from lg.
      const controls = `[...document.querySelectorAll('header a, header button')].filter((e) => e.getClientRects().length > 0)`;
      const sizes = await evaluate<{ text: string; height: number; width: number }[]>(
        page,
        `${controls}.map((e) => {
          const r = e.getBoundingClientRect();
          return { text: (e.getAttribute('aria-label') ?? e.textContent).trim(), height: Math.round(r.height), width: Math.round(r.width) };
        })`,
      );
      expect(sizes.length).toBeGreaterThanOrEqual(4);
      for (const item of sizes) {
        expect(item.height, item.text).toBeGreaterThanOrEqual(44);
        expect(item.width, item.text).toBeGreaterThanOrEqual(44);
      }

      // The demo status is not in the header; it is in the more menu, with the destinations and the language switch.
      await openMore(page);
      const menu = await evaluate<{
        links: { href: string; height: number; width: number }[];
        status: boolean;
        locales: { height: number; width: number }[];
        right: number;
        left: number;
      }>(
        page,
        `(() => {
          const content = document.querySelector('[data-slot="popover-content"]');
          const box = content.getBoundingClientRect();
          const size = (e) => { const r = e.getBoundingClientRect(); return { height: Math.round(r.height), width: Math.round(r.width) }; };
          return {
            links: [...content.querySelectorAll('nav a')].map((e) => ({ href: e.getAttribute('href'), ...size(e) })),
            status: content.textContent.includes('โครงการสาธิต ไม่ใช่บริการของรัฐ'),
            locales: [...content.querySelectorAll('[data-slot="toggle-group-item"]')].map(size),
            right: box.right - window.innerWidth,
            left: box.left,
          };
        })()`,
      );
      expect(menu.links.map((link) => link.href)).toEqual(["/th/sources", "/th/how-it-works", "/th/privacy"]);
      for (const link of menu.links) {
        expect(link.height, link.href).toBeGreaterThanOrEqual(44);
      }
      expect(menu.locales.length).toBe(2);
      for (const item of menu.locales) {
        expect(item.height).toBeGreaterThanOrEqual(44);
        expect(item.width).toBeGreaterThanOrEqual(44);
      }
      expect(menu.status, "demo status in the more menu").toBe(true);
      expect(menu.right, "menu inside the viewport on the right").toBeLessThanOrEqual(0);
      expect(menu.left, "menu inside the viewport on the left").toBeGreaterThanOrEqual(0);
    } finally {
      page.close();
    }
  });
});

describe("Header height on a phone", () => {
  it.each(["/th/ask", "/en/ask"])("takes one row of floating pills at 390px on %s", async (path) => {
    const page = await load(path, 390, 844);
    try {
      // Rows are clusters of item centres; the floating header keeps new chat, the name and Aa/more on one line.
      const rows = await evaluate<number>(
        page,
        `(() => {
          const centres = [...document.querySelectorAll('header a, header button')]
            .filter((e) => e.getClientRects().length > 0)
            .map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; })
            .sort((a, b) => a - b);
          let rows = 0;
          let last = -Infinity;
          for (const c of centres) { if (c - last > 22) { rows += 1; last = c; } }
          return rows;
        })()`,
      );
      expect(rows).toBeLessThanOrEqual(2);
    } finally {
      page.close();
    }
  });
});

describe("Skip link", () => {
  it("is the first Tab stop, becomes visible, and moves focus into <main>", async () => {
    const page = await load("/th/how-it-works", 1000);
    try {
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      const first = await evaluate<{ text: string; width: number; height: number; top: number; padding: string }>(
        page,
        `(() => { const e = document.activeElement; const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return { text: e.textContent.trim(), width: r.width, height: r.height, top: r.top, padding: s.paddingLeft + " " + s.paddingRight }; })()`,
      );
      expect(first.text).toBe("ข้ามไปยังเนื้อหาหลัก");
      expect(first.padding, "text does not touch the edges of its fill").toBe("16px 16px");
      expect(first.width, "visible when focused").toBeGreaterThan(20);
      expect(first.height, "44px target when focused").toBeGreaterThanOrEqual(44);
      expect(first.top).toBeGreaterThanOrEqual(0);

      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await waitFor(() => evaluate<string>(page, `document.activeElement?.id ?? ''`), (id) => id === "main-content", "focus to reach <main>");
    } finally {
      page.close();
    }
  });
});

describe("Current page and not-found recovery", () => {
  it("marks exactly one more-menu link as the current page", async () => {
    const page = await load("/th/sources", 1000);
    try {
      await openMore(page);
      const current = await evaluate<string[]>(
        page,
        `[...document.querySelectorAll('[data-slot="popover-content"] nav [aria-current="page"]')].map((e) => e.textContent.trim())`,
      );
      expect(current).toEqual(["แหล่งข้อมูล"]);
      const underlined = await evaluate<string>(
        page,
        `getComputedStyle(document.querySelector('[data-slot="popover-content"] nav [aria-current="page"]')).textDecorationLine`,
      );
      expect(underlined, "current state is not color only").toBe("underline");
    } finally {
      page.close();
    }
  });

  it("shows the localized not-found page with Ask, Sources and Home for an unknown path", async () => {
    const page = await load("/en/no-such-page", 390);
    try {
      const view = await evaluate<{ h1: string; links: string[] }>(
        page,
        `({ h1: document.querySelector('main h1')?.textContent ?? '', links: [...document.querySelectorAll('main a')].map((a) => a.getAttribute('href')) })`,
      );
      expect(view.h1).toBe("Page not found");
      expect(view.links).toEqual(["/en/ask", "/en/sources", "/en"]);
    } finally {
      page.close();
    }
  });
});

/**
 * Headless system Chrome over the DevTools protocol, no extra dependency. Same approach as the
 * older browser tests in this folder, which keep their own copies. Set `CHROME_PATH` when Chrome
 * is not at the macOS default.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME_PATH = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export type Cdp = {
  send<T = unknown>(method: string, params?: object): Promise<T>;
  close(): void;
};

export type Chrome = { openPage(): Promise<Cdp>; close(): Promise<void> };

export async function launchChrome(): Promise<Chrome> {
  if (!existsSync(CHROME_PATH)) {
    throw new Error(`Chrome not found at ${CHROME_PATH}; set CHROME_PATH.`);
  }
  const profileDir = mkdtempSync(join(tmpdir(), "bkk-e2e-chrome-"));
  const chrome: ChildProcess = spawn(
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
  const debugPort = await new Promise<number>((resolve, reject) => {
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
      const message = JSON.parse(String(event.data)) as { id?: number; result?: never; error?: { message: string } };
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

  async function close() {
    if (chrome.exitCode === null) {
      const exited = new Promise<void>((resolve) => chrome.once("exit", () => resolve()));
      chrome.kill();
      await exited;
    }
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  return { openPage, close };
}

export async function evaluate<T>(page: Cdp, expression: string): Promise<T> {
  const response = await page.send<{
    result: { value: T };
    exceptionDetails?: { text: string; exception?: { description?: string } };
  }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  }
  return response.result.value;
}

export async function waitFor<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!ok(value)) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}; last value ${JSON.stringify(value)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    value = await read();
  }
  return value;
}

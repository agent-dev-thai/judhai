/**
 * Real-browser checks for voice mode at 390×844 and 1440×900 against this checkout's fake-provider app
 * (global setup). The fake app has no voice, so every voice dependency is stubbed in the page before
 * any script runs: the availability probe and session route, the OpenAI SDP exchange, the mic
 * (an oscillator stream), RTCPeerConnection and its data channel (the test "speaks" by emitting the
 * transcription events), /api/chat (a scripted voice reply) and /api/voice/speak (streamed PCM).
 * Web Audio itself is real, so lines are scheduled and played by the real PCM player.
 */
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import { draftDemoReport } from "@/lib/demo-cases";
import th from "@/messages/th.json";

import { type Cdp, type Chrome, evaluate, launchChrome, waitFor } from "./chrome";

const APP_URL = inject("fakeAppUrl");
const t = th.voice;

let chrome: Chrome;

beforeAll(async () => {
  chrome = await launchChrome();
});

afterAll(async () => {
  await chrome?.close();
});

type StubOptions = {
  available?: boolean;
  intro?: boolean;
  /** ms from the request to the empty "answer is coming" signal, to the first line, and between lines. */
  signalMs?: number;
  firstLineMs?: number;
  lineGapMs?: number;
  /** Seconds of audio per spoken line, and ms between its streamed chunks (0.2 s of audio each). */
  lineSeconds?: number;
  chunkMs?: number;
  denyMic?: boolean;
  /**
   * Replies in order, one per chat request; the default is one spoken answer for every request. A report
   * reply is a district question, or a draft (a real one, so the real submit route accepts it).
   */
  replies?: ({ kind: "district" } | { kind: "draft"; report: unknown })[];
};

/**
 * The reply is captioned as one paragraph of `.voice-line` spans for the body plus a chip (`p > span.inline-flex`)
 * for the opening and closing lines, not a list item per line (design rebuild 2026-11-27).
 */
const CAPTION_LINE = `[data-testid="voice-captions"] .voice-line, [data-testid="voice-captions"] p > span.inline-flex`;
const CAPTION_LINES = `[...document.querySelectorAll('${CAPTION_LINE}')].map((el) => el.textContent.trim())`;
const CAPTION_COUNT = `document.querySelectorAll('${CAPTION_LINE}').length`;

const LINES = [
  { text: "ต่ออายุบัตรประชาชนใช้บัตรเดิมค่ะ", sig: "s1", kind: "body" },
  { text: "ไปที่สำนักงานเขตใดก็ได้ค่ะ", sig: "s2", kind: "body" },
  { text: "ข้อมูลจากกรมการปกครอง ณ วันที่ 25 พฤศจิกายน 2569 ค่ะ", sig: "s3", kind: "closing" },
];

function bootScript(options: StubOptions) {
  const config = {
    available: true,
    intro: false,
    signalMs: 100,
    firstLineMs: 300,
    lineGapMs: 100,
    lineSeconds: 0.6,
    chunkMs: 20,
    denyMic: false,
    ...options,
    lines: LINES,
  };
  return `(() => {
    const C = ${JSON.stringify(config)};
    try {
      localStorage.setItem("notice.accepted.v1", "2026-11-25"); localStorage.setItem("reader.age-band.v1", "skip");
      if (C.intro) localStorage.removeItem("voice.intro.v1");
      else localStorage.setItem("voice.intro.v1", "1");
    } catch {}
    const S = (window.__voice = { log: [], chatBodies: [], chatAborts: 0, speakAborts: 0, sourcesStopped: 0, channel: null, items: 0, t0: performance.now() });
    const realStop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (...args) { S.sourcesStopped++; return realStop.apply(this, args); };
    const mark = (what) => S.log.push({ what, at: Math.round(performance.now() - S.t0) });
    // Every sound that starts, with whether the mic track was live at that moment.
    const realStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const track = S.stream && S.stream.getAudioTracks()[0];
      mark("sound mic=" + (track ? track.enabled : "none") + " samples=" + (this.buffer ? this.buffer.length : 0));
      return realStart.apply(this, args);
    };
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const encoder = new TextEncoder();

    navigator.mediaDevices.getUserMedia = async () => {
      mark("mic");
      if (C.denyMic) throw new DOMException("denied", "NotAllowedError");
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const dest = ctx.createMediaStreamDestination();
      osc.connect(dest);
      osc.start();
      S.stream = dest.stream;
      return dest.stream;
    };

    class FakeChannel {
      constructor() { this.readyState = "connecting"; this.onopen = null; this.onmessage = null; this.onclose = null; S.channel = this; }
      send() {}
      close() { this.readyState = "closed"; }
      emit(event) { this.onmessage && this.onmessage({ data: JSON.stringify(event) }); }
    }
    class FakePeer {
      constructor() { this.connectionState = "new"; this.onconnectionstatechange = null; }
      addTrack() {}
      createDataChannel() { this.channel = new FakeChannel(); return this.channel; }
      async createOffer() { return { type: "offer", sdp: "v=0" }; }
      async setLocalDescription() {}
      async setRemoteDescription() {
        this.connectionState = "connected";
        setTimeout(() => { this.channel.readyState = "open"; this.channel.onopen && this.channel.onopen(); this.channel.emit({ type: "session.created" }); }, 150);
      }
      close() { this.connectionState = "closed"; }
    }
    window.RTCPeerConnection = FakePeer;

    /** The user says something: VAD start, stop, then the transcript. */
    S.say = (text) => {
      const id = "item_" + ++S.items;
      S.channel.emit({ type: "input_audio_buffer.speech_started", item_id: id });
      setTimeout(() => {
        mark("speech_end");
        S.channel.emit({ type: "input_audio_buffer.speech_stopped", item_id: id });
        S.channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript: text });
      }, 200);
    };

    function pcm(seconds) {
      const samples = Math.round(24000 * seconds);
      const bytes = new Uint8Array(samples * 2);
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < samples; i++) view.setInt16(i * 2, Math.round(Math.sin(i / 10) * 3000), true);
      return bytes;
    }

    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init.method || "GET").toUpperCase();
      const signal = init.signal;
      if (url.includes("/api/voice/session")) {
        mark("session " + method);
        if (method === "GET") return Response.json({ available: C.available, concurrency: 1 });
        return Response.json({ secret: "ek_test", expires_at: 0, model: "gpt-transcribe" });
      }
      if (url.startsWith("https://api.openai.com/")) {
        return new Response("v=0\\r\\n", { status: 201, headers: { "content-type": "application/sdp" } });
      }
      if (url.includes("/api/voice/speak")) {
        const body = JSON.parse(init.body);
        mark("speak " + body.text);
        const bytes = pcm(C.lineSeconds);
        const stream = new ReadableStream({
          async start(controller) {
            let aborted = false;
            signal && signal.addEventListener("abort", () => { aborted = true; S.speakAborts++; try { controller.error(new DOMException("aborted", "AbortError")); } catch {} });
            await sleep(80);
            for (let i = 0; i < bytes.length && !aborted; i += 9600) {
              controller.enqueue(bytes.slice(i, i + 9600));
              await sleep(C.chunkMs);
            }
            if (!aborted) controller.close();
          },
        });
        return new Response(stream, { headers: { "content-type": "audio/pcm;rate=24000", "x-voice": "openai" } });
      }
      if (url.includes("/api/chat")) {
        S.chatBodies.push(JSON.parse(init.body));
        mark("chat");
        const n = S.chatBodies.length;
        const stream = new ReadableStream({
          async start(controller) {
            let aborted = false;
            signal && signal.addEventListener("abort", () => { aborted = true; S.chatAborts++; mark("chat_abort"); try { controller.error(new DOMException("aborted", "AbortError")); } catch {} });
            const send = (chunk) => { if (!aborted) controller.enqueue(encoder.encode("data: " + JSON.stringify(chunk) + "\\n\\n")); };
            const spoken = (lines, done) => send({ type: "data-spoken", id: "spoken", data: { lines, general: false, done } });
            send({ type: "start", messageId: "M-voice-" + n });
            await sleep(C.signalMs);
            spoken([], false);
            await sleep(C.firstLineMs);
            const scripted = C.replies && C.replies[n - 1];
            if (scripted) {
              if (scripted.kind === "district") {
                spoken([{ text: "ปัญหาอยู่ในเขตไหนคะ", sig: "d1", kind: "body" }], true);
                send({ type: "data-clarify", data: { kind: "district", question: "ปัญหาอยู่ในเขตไหน", options: [{ value: "bangna", label: "บางนา" }] } });
              } else {
                spoken([
                  { text: "ร่างเรื่องแจ้งปัญหาในเขตบางนาให้แล้วค่ะ", sig: "r1", kind: "body" },
                  { text: "นี่เป็นการจำลอง ยังไม่ส่งถึงหน่วยงานจริง ตรวจดูแล้วกดส่งบนหน้าจอได้เลยค่ะ", sig: "r2", kind: "body" },
                ], true);
                send({ type: "data-report", data: scripted.report });
              }
              send({ type: "finish" });
              controller.enqueue(encoder.encode("data: [DONE]\\n\\n"));
              controller.close();
              return;
            }
            for (let i = 1; i <= C.lines.length; i++) {
              if (aborted) return;
              spoken(C.lines.slice(0, i), i === C.lines.length);
              await sleep(C.lineGapMs);
            }
            mark("chat_spoken_done");
            send({ type: "text-start", id: "T1" });
            send({ type: "text-delta", id: "T1", delta: "คำตอบแบบเขียนเต็ม ต่ออายุบัตรประชาชนที่สำนักงานเขต" });
            send({ type: "text-end", id: "T1" });
            send({ type: "finish" });
            if (aborted) return;
            controller.enqueue(encoder.encode("data: [DONE]\\n\\n"));
            controller.close();
          },
        });
        return new Response(stream, { headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" } });
      }
      return realFetch(input, init);
    };
  })();`;
}

const VIEWPORTS = [
  { name: "390×844", width: 390, height: 844, mobile: true },
  { name: "1440×900", width: 1440, height: 900, mobile: false },
] as const;

type Viewport = (typeof VIEWPORTS)[number];

async function open(viewport: Viewport, path: string, options: StubOptions = {}, reducedMotion = false): Promise<Cdp> {
  const page = await chrome.openPage();
  await page.send("Page.enable");
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: viewport.mobile,
  });
  if (reducedMotion) {
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  }
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: bootScript(options) });
  await page.send("Page.navigate", { url: `${APP_URL}${path}` });
  return page;
}

/** A real (trusted) tap at the element's centre, so audio may start inside it. */
async function tap(page: Cdp, selector: string) {
  const point = await waitFor(
    () =>
      evaluate<{ x: number; y: number } | null>(
        page,
        `(() => { const el = ${selector}; if (!el || el.disabled) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
      ),
    (value) => value !== null,
    `tappable ${selector}`,
  );
  for (const type of ["mousePressed", "mouseReleased"] as const) {
    await page.send("Input.dispatchMouseEvent", { type, x: point!.x, y: point!.y, button: "left", clickCount: 1 });
  }
}

/**
 * Taps until the screen reacts. The dev server can reload a page once while it compiles a chunk on
 * first use, which swallows a tap; the screen's own reaction to a tap is synchronous, so no change
 * within 2 s means the tap was lost, not that it is slow.
 */
async function tapUntil(page: Cdp, selector: string, reacted: () => Promise<boolean>, what: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await tap(page, selector);
    try {
      await waitFor(reacted, Boolean, what, 2000);
      return;
    } catch {
      // Lost tap: try again.
    }
  }
  throw new Error(`no reaction to tapping for ${what}`);
}

const byText = (text: string, tag = "button") =>
  `[...document.querySelectorAll(${JSON.stringify(tag)})].find((el) => el.textContent.trim() === ${JSON.stringify(text)})`;
const MIC = `document.querySelector('[data-testid="voice-mic"]')`;

const status = (page: Cdp) => evaluate<string>(page, `document.querySelector('[data-testid="voice-status"]')?.textContent ?? ""`);

async function waitStatus(page: Cdp, text: string, timeoutMs = 10_000) {
  try {
    await waitFor(() => status(page), (value) => value === text, `status "${text}"`, timeoutMs);
  } catch (error) {
    const trail = await evaluate<unknown>(page, `window.__voice?.log`).catch(() => null);
    throw new Error(`${(error as Error).message}\nstub log: ${JSON.stringify(trail)}`);
  }
}

/** Leaves the page so its mic stub, timers and audio stop, then drops the connection. */
async function close(page: Cdp) {
  await page.send("Page.navigate", { url: "about:blank" }).catch(() => {});
  page.close();
}

type Log = { what: string; at: number }[];
const log = (page: Cdp) => evaluate<Log>(page, `window.__voice.log`);

/** No horizontal scroll and nothing wider than the viewport. */
async function overflow(page: Cdp) {
  return evaluate<{ x: number }>(
    page,
    `({ x: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth })`,
  );
}

async function listenReady(page: Cdp) {
  await waitStatus(page, t.status.idle);
  await tapUntil(page, MIC, async () => (await status(page)) !== t.status.idle, "the mic");
  await waitStatus(page, t.status.listening);
}

// The dev server compiles a route on its first visit and may reload the page once when it is done,
// which would swallow a tap. Visit every route used here once before the tests.
beforeAll(async () => {
  const page = await open(VIEWPORTS[1], "/th/voice");
  try {
    await waitFor(() => evaluate<boolean>(page, `!!${MIC}`), Boolean, "voice mode to compile", 60_000);
    for (const path of ["/th/ask"]) {
      await page.send("Page.navigate", { url: `${APP_URL}${path}` });
      await waitFor(() => evaluate<boolean>(page, `!!(${byText(t.entry, "a")})`), Boolean, `${path} to compile`, 60_000);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } finally {
    await close(page);
  }
}, 120_000);

describe.each(VIEWPORTS)("voice mode at $name", (viewport) => {
  it("full turn: intro → start → listen → heard → thinking → speaking line by line → idle, saved to the shared thread", async () => {
    const page = await open(viewport, "/th/voice", { intro: true });
    try {
      await tapUntil(page, byText(t.intro.start), async () => (await status(page)) !== "", "เริ่ม");
      await waitStatus(page, t.status.listening);
      // The first turn's "พูดได้เลยค่ะ" (the bundled clip, about 1.85 s) played with the mic off.
      // (The 1-sample buffer that unlocks audio in the tap is not a sound.)
      const sounds = (await log(page)).filter((entry) => entry.what.startsWith("sound ") && !entry.what.endsWith(" samples=1"));
      expect(sounds.length).toBeGreaterThanOrEqual(1);
      expect(sounds[0].what).toMatch(/^sound mic=false samples=(\d+)$/);
      expect(Number(sounds[0].what.split("samples=")[1])).toBeGreaterThan(24_000);
      // The large controls.
      const sizes = await evaluate<{ mic: number[]; secondary: number[]; text: number }>(
        page,
        `(() => {
          const micEl = document.querySelector('[data-testid="voice-mic"]');
          // Layout size: the orb breathes and the level scales it, which changes its bounding box.
          const mic = { width: micEl.offsetWidth, height: micEl.offsetHeight };
          const secondary = [...micEl.closest('div.shrink-0').querySelectorAll('a, button')].filter((el) => el.dataset.testid !== "voice-mic").map((el) => el.getBoundingClientRect().height);
          return { mic: [mic.width, mic.height], secondary, text: parseFloat(getComputedStyle(document.querySelector('[data-testid="voice-status"]').parentElement).fontSize) };
        })()`,
      );
      expect(sizes.mic[0]).toBeGreaterThanOrEqual(96);
      expect(sizes.mic[1]).toBe(sizes.mic[0]);
      expect(sizes.secondary.length, JSON.stringify(sizes.secondary)).toBeGreaterThanOrEqual(3);
      expect(Math.min(...sizes.secondary)).toBeGreaterThanOrEqual(56);
      expect(sizes.text).toBeGreaterThanOrEqual(20);

      await evaluate(page, `window.__voice.say("ต่ออายุบัตรประชาชนต้องไปที่ไหน")`);
      await waitStatus(page, t.status.heard);
      expect(await evaluate<boolean>(page, `document.body.innerText.includes("ต่ออายุบัตรประชาชนต้องไปที่ไหน")`)).toBe(true);
      // The request starts during the countdown and asks for speech.
      await waitFor(() => evaluate<number>(page, `window.__voice.chatBodies.length`), (n) => n === 1, "the chat request");
      expect(await evaluate<boolean>(page, `window.__voice.chatBodies[0].voice === true`)).toBe(true);
      expect(await status(page)).toBe(t.status.heard);
      expect(await evaluate<string | null>(page, `sessionStorage.getItem("chat.thread.v1")`)).toBeNull();

      await waitStatus(page, t.status.speaking);
      const firstCaptions = await evaluate<string[]>(page, CAPTION_LINES);
      expect(firstCaptions[0]).toBe(LINES[0].text);
      expect(await evaluate<string | null>(page, `document.querySelector('[data-testid="voice-captions"] [aria-current="true"]')?.textContent.trim() ?? null`)).toBe(
        firstCaptions.at(-1),
      );
      expect(firstCaptions.length).toBeLessThan(LINES.length);

      await waitStatus(page, t.status.idle, 15_000);
      const captions = await evaluate<string[]>(page, CAPTION_LINES);
      expect(captions).toEqual(LINES.map((line) => line.text));
      const speaks = (await log(page)).filter((entry) => entry.what.startsWith("speak ")).map((entry) => entry.what.slice(6));
      expect(speaks).toEqual(LINES.map((line) => line.text));

      const thread = JSON.parse((await evaluate<string>(page, `sessionStorage.getItem("chat.thread.v1")`))!) as { messages: { role: string }[] };
      expect(thread.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
      expect((await overflow(page)).x).toBe(0);

      // "ดูคำตอบเต็ม" opens the typed chat with this answer.
      await tap(page, byText(t.full, "a"));
      await waitFor(
        () => evaluate<boolean>(page, `location.pathname === "/th/ask" && document.body.innerText.includes("คำตอบแบบเขียนเต็ม")`),
        Boolean,
        "the answer in the chat",
      );
    } finally {
      await close(page);
    }
  });

  it("barge-in: tapping the mic while speaking stops audio and pending speech, and listens", async () => {
    // Each line's audio streams over 1.5 s, so the line playing at the tap is still being fetched.
    const page = await open(viewport, "/th/voice", { lineSeconds: 3, lineGapMs: 1500, chunkMs: 100 });
    try {
      await listenReady(page);
      await evaluate(page, `window.__voice.say("คำถามยาว")`);
      await waitStatus(page, t.status.speaking, 10_000);
      await tap(page, MIC);
      const tappedAt = await evaluate<number>(page, `Math.round(performance.now() - window.__voice.t0)`);
      await waitStatus(page, t.status.listening);
      expect(await evaluate<number>(page, `window.__voice.chatAborts`)).toBe(1);
      expect(await evaluate<number>(page, `window.__voice.speakAborts`)).toBeGreaterThanOrEqual(1);
      // The audio already scheduled is silenced at once.
      expect(await evaluate<number>(page, `window.__voice.sourcesStopped`)).toBeGreaterThanOrEqual(1);
      // Nothing more is requested for the old answer.
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const late = (await log(page)).filter((entry) => entry.what.startsWith("speak ") && entry.at > tappedAt);
      expect(late).toEqual([]);
      expect(await status(page)).toBe(t.status.listening);
    } finally {
      await close(page);
    }
  });

  it("พูดใหม่ during the countdown aborts the request; nothing is spoken or saved", async () => {
    const page = await open(viewport, "/th/voice", { firstLineMs: 200 });
    try {
      await listenReady(page);
      await evaluate(page, `window.__voice.say("ผิดคำถาม")`);
      await waitStatus(page, t.status.heard);
      await waitFor(() => evaluate<number>(page, `window.__voice.chatBodies.length`), (n) => n === 1, "the speculative request");
      await tap(page, byText(t.redo));
      await waitStatus(page, t.status.listening);
      expect(await evaluate<number>(page, `window.__voice.chatAborts`)).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      expect((await log(page)).some((entry) => entry.what.startsWith("speak "))).toBe(false);
      expect(await evaluate<string | null>(page, `sessionStorage.getItem("chat.thread.v1")`)).toBeNull();
      expect(await evaluate<number>(page, CAPTION_COUNT)).toBe(0);
    } finally {
      await close(page);
    }
  });

  it("พูดใหม่ after the reply's spoken lines already arrived: none of them is captioned, spoken or saved", async () => {
    const page = await open(viewport, "/th/voice", { signalMs: 20, firstLineMs: 50, lineGapMs: 20 });
    try {
      await listenReady(page);
      await evaluate(page, `window.__voice.say("คำถามที่จะยกเลิก")`);
      await waitStatus(page, t.status.heard);
      // Every spoken line is delivered while the countdown still runs.
      await waitFor(() => log(page), (entries) => entries.some((entry) => entry.what === "chat_spoken_done"), "the spoken lines");
      expect(await status(page)).toBe(t.status.heard);
      await tap(page, byText(t.redo));
      await waitStatus(page, t.status.listening);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      expect((await log(page)).some((entry) => entry.what.startsWith("speak "))).toBe(false);
      expect(await evaluate<number>(page, CAPTION_COUNT)).toBe(0);
      expect(await evaluate<boolean>(page, `document.body.innerText.includes("คำถามที่จะยกเลิก")`)).toBe(false);
      expect(await evaluate<string | null>(page, `sessionStorage.getItem("chat.thread.v1")`)).toBeNull();
    } finally {
      await close(page);
    }
  });

  it("reduced motion: no pulsing ring and no moving countdown bar", async () => {
    const page = await open(viewport, "/th/voice", { firstLineMs: 3000 }, true);
    try {
      await listenReady(page);
      expect(await evaluate<string>(page, `getComputedStyle(document.querySelector('[data-testid="voice-mic"]')).animationName`)).toBe("none");
      await evaluate(page, `window.__voice.say("คำถาม")`);
      await waitStatus(page, t.status.heard);
      expect(await evaluate<string>(page, `getComputedStyle(document.querySelector('[data-testid="voice-countdown"]').parentElement).display`)).toBe("none");
      expect((await overflow(page)).x).toBe(0);
    } finally {
      await close(page);
    }
  });

  it("the ring pulses without reduced motion", async () => {
    const page = await open(viewport, "/th/voice");
    try {
      await listenReady(page);
      expect(await evaluate<string>(page, `getComputedStyle(document.querySelector('[data-testid="voice-mic"]')).animationName`)).not.toBe("none");
    } finally {
      await close(page);
    }
  });

  it("permission denied is shown with where to allow it", async () => {
    const page = await open(viewport, "/th/voice", { denyMic: true });
    try {
      await waitStatus(page, t.status.idle);
      await tapUntil(page, MIC, async () => (await status(page)) !== t.status.idle, "the mic");
      await waitStatus(page, t.errors.permission);
      expect(await evaluate<boolean>(page, `document.body.innerText.includes(${JSON.stringify(t.errors.permissionHelp)})`)).toBe(true);
      const picture = await evaluate<{ width: number; label: string | null }>(
        page,
        `(() => { const svg = document.querySelector('[data-testid="voice-permission-picture"]'); const r = svg.getBoundingClientRect(); return { width: r.width, label: svg.getAttribute("aria-label") }; })()`,
      );
      expect(picture.label).toBe(t.errors.permissionPicture);
      expect(picture.width).toBeGreaterThan(200);
      expect((await overflow(page)).x).toBe(0);
    } finally {
      await close(page);
    }
  });

  it("report by voice: the district is answered by voice, ส่งเรื่องเลยไหมคะ waits for the ส่ง tap, and the chat shows it sent", async () => {
    const report = draftDemoReport({ text: "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ", district: "bangna", locale: "th" });
    const page = await open(viewport, "/th/voice", { replies: [{ kind: "district" }, { kind: "draft", report }] });
    try {
      await listenReady(page);
      await evaluate(page, `window.__voice.say("เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ")`);
      await waitFor(() => log(page), (entries) => entries.some((entry) => entry.what === "speak ปัญหาอยู่ในเขตไหนคะ"), "the district question spoken");
      await waitStatus(page, t.status.idle, 15_000);
      // Answered by voice, not from fifty buttons.
      await tapUntil(page, MIC, async () => (await status(page)) !== t.status.idle, "the mic");
      await waitStatus(page, t.status.listening);
      await evaluate(page, `window.__voice.say("เขตบางนาค่ะ")`);
      await waitFor(() => evaluate<number>(page, `window.__voice.chatBodies.length`), (n) => n === 2, "the district answer");
      const second = await evaluate<{ messages: { role: string; text: string }[] }>(page, `window.__voice.chatBodies[1]`);
      expect(second.messages.map((message) => message.text)).toEqual([
        "เสาไฟหน้าปากซอยเอียง สายไฟห้อยต่ำ",
        "ปัญหาอยู่ในเขตไหน",
        "เขตบางนาค่ะ",
      ]);

      // The draft's template is spoken, then the question; nothing is sent yet.
      await waitStatus(page, t.status.confirm, 20_000);
      const confirm = `document.querySelector('[data-testid="voice-report-confirm"]')`;
      const buttons = await evaluate<number[]>(page, `[...${confirm}.querySelectorAll("button")].map((b) => b.getBoundingClientRect().height)`);
      expect(buttons).toHaveLength(2);
      expect(Math.min(...buttons)).toBeGreaterThanOrEqual(56);
      // In view without scrolling, above the mic bar.
      await waitFor(
        () =>
          evaluate<boolean>(
            page,
            `(() => { const b = (${byText(t.submit.send)}).getBoundingClientRect(); const bar = document.querySelector('[data-testid="voice-mic"]').closest('div.shrink-0').getBoundingClientRect(); return b.top >= 0 && b.bottom <= bar.top; })()`,
          ),
        Boolean,
        "ส่ง in view",
      );
      expect((await overflow(page)).x).toBe(0);
      const reportPage = await evaluate<boolean>(page, `performance.getEntriesByType("resource").some((entry) => entry.name.includes("/api/reports/"))`);
      expect(reportPage).toBe(false);

      await tap(page, byText(t.submit.send));
      const sent = `document.querySelector('[data-testid="voice-report-sent"]')`;
      await waitFor(() => evaluate<boolean>(page, `!!${sent}`), Boolean, "the sent confirmation");
      await waitStatus(page, t.status.sent);
      const ids = await evaluate<string>(page, `${sent}.innerText`);
      expect(ids).toMatch(/R-[A-Z0-9]{8}/);
      expect(ids).not.toContain(report.report_id);
      expect(ids).toMatch(/C-[A-Z0-9]{8}/);
      expect((await overflow(page)).x).toBe(0);
      const href = await evaluate<string>(page, `${sent}.querySelector("a").getAttribute("href")`);
      expect(href).toMatch(/^\/th\/report\/R-[A-Z0-9]{8}$/);

      // The typed chat shows the same report as sent.
      await tap(page, byText(t.full, "a"));
      await waitFor(
        () => evaluate<boolean>(page, `location.pathname === "/th/ask" && document.body.innerText.includes(${JSON.stringify(th.report.submittedTitle)})`),
        Boolean,
        "the submitted report in the chat",
      );
      expect(await evaluate<boolean>(page, `document.body.innerText.includes(${JSON.stringify(href.split("/").at(-1))})`)).toBe(true);
    } finally {
      await close(page);
    }
  });

  it("the composer's voice button on the app home and in the chat opens voice mode", async () => {
    const page = await open(viewport, "/th/ask");
    try {
      // The landing page at /th has its own mic links; the app's entry is the green button in the composer.
      const height = await waitFor(
        () => evaluate<number | null>(page, `(${byText(t.entry, "a")})?.getBoundingClientRect().height ?? null`),
        (value) => value !== null,
        "the app home entry",
      );
      expect(height).toBeGreaterThanOrEqual(44);
      expect((await overflow(page)).x).toBe(0);
      await tap(page, byText(t.entry, "a"));
      await waitFor(() => evaluate<string>(page, `location.pathname`), (path) => path === "/th/voice", "voice mode");
    } finally {
      await close(page);
    }
  });
});

describe("voice mode is hidden", () => {
  it("sends the visitor to the chat when voice is unavailable (the fake provider, unstubbed)", async () => {
    const page = await chrome.openPage();
    try {
      await page.send("Page.enable");
      await page.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `try { localStorage.setItem("notice.accepted.v1", "2026-11-25"); localStorage.setItem("reader.age-band.v1", "skip"); } catch {}`,
      });
      await page.send("Page.navigate", { url: `${APP_URL}/th/voice` });
      await waitFor(() => evaluate<string>(page, `location.pathname`), (path) => path === "/th/ask", "the redirect to the chat");
      await waitFor(() => evaluate<boolean>(page, `!!document.querySelector("textarea")`), Boolean, "the chat");
      expect(await evaluate<number>(page, `[...document.querySelectorAll("a")].filter((a) => a.getAttribute("href")?.endsWith("/voice")).length`)).toBe(0);
    } finally {
      await close(page);
    }
  });

  it("is not found on /en", async () => {
    const response = await fetch(`${APP_URL}/en/voice`);
    expect(response.status).toBe(404);
  });
});

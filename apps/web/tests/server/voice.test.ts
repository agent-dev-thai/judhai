/**
 * Voice routes with only the providers' HTTP endpoints stubbed: the spoken-text signature, the
 * Paxa → OpenAI speech fallback, and the transcription client secret. Nothing a user said or an
 * answer spoke may reach any console output.
 */
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as voiceAvailability, POST as session } from "@/app/api/voice/session/route";
import { POST as speak } from "@/app/api/voice/speak/route";
import { POST as transcribe } from "@/app/api/voice/transcribe/route";
import { query } from "@/server/db";
import { SigningUnavailable, checkSpoken, keyFingerprint, signSpoken, signingAvailable, verifySpoken } from "@/server/speech/sign";
import { SESSIONS_PER_DAY, TRANSCRIPTION_MODEL } from "@/server/speech/stt-session";
import { OPENAI_VOICE, PAXA_FIRST_BYTE_MS } from "@/server/speech/tts";
import { takeDailySlot, takeVoiceSlot } from "@/server/usage";

const SPOKEN = "ทำบัตรประชาชนใหม่ใช้บัตรเดิมค่ะ โทร 0812345678";
const PAXA_URL = "https://api.paxalabs.com/v1/tts";
const OPENAI_BASE = "http://provider.test/v1";

const saved = { ...process.env };
let client = 0;

beforeEach(() => {
  process.env.LLM_PROVIDER = "openai";
  process.env.OPENAI_API_KEY = "sk-test";
  process.env.OPENAI_BASE_URL = OPENAI_BASE;
  process.env.PAXA_API_KEY = "pxa-test";
  process.env.PAXA_PUBLIC_OUTPUT = "on";
  process.env.TTS_VOICE = "baitoey";
  process.env.VOICE_SIGNING_SECRET = "test-signing-secret";
});

afterEach(() => {
  vi.useRealTimers();
  process.env = { ...saved };
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function deep(value: unknown): string {
  return inspect(value, { depth: null, showHidden: true, maxStringLength: null, maxArrayLength: null });
}

function spyConsole() {
  const lines: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((arg) => (typeof arg === "string" ? arg : deep(arg))).join(" "));
    });
  }
  return lines;
}

const PAXA_CHUNKS = [new Uint8Array([1, 0, 2, 0]), new Uint8Array([3, 0, 4, 0]), new Uint8Array([5, 0])];
const OPENAI_PCM = new Uint8Array([9, 0, 8, 0, 7, 0]);

function chunked(parts: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
}

type Call = { url: string; init: RequestInit; body: Record<string, unknown> };

/** Stubs fetch by URL. `paxa` and `openai` decide each provider's response. */
function stubProviders(
  options: {
    paxa?: (init: RequestInit) => Response | Promise<Response>;
    openai?: () => Response;
    secret?: () => Response;
  } = {},
) {
  const calls: Call[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ url, init, body });
    if (url === PAXA_URL) {
      return (await options.paxa?.(init)) ?? new Response(chunked(PAXA_CHUNKS), { status: 200, headers: { "content-type": "audio/pcm;rate=24000;channels=1" } });
    }
    if (url === `${OPENAI_BASE}/audio/speech`) {
      return options.openai?.() ?? new Response(OPENAI_PCM, { status: 200, headers: { "content-type": "audio/pcm" } });
    }
    if (url === `${OPENAI_BASE}/realtime/client_secrets`) {
      return (
        options.secret?.() ??
        Response.json({ value: "ek_test_secret", expires_at: 1_900_000_000, session: { type: "transcription" } })
      );
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal("fetch", fetchStub);
  return calls;
}

function problem(status: number, title: string) {
  return () => new Response(JSON.stringify({ title, status }), { status, headers: { "content-type": "application/problem+json" } });
}

function speakRequest(body: unknown, ip = `10.0.0.${++client}`, signal?: AbortSignal) {
  return speak(
    new Request("http://test/api/voice/speak", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
      signal,
    }),
  );
}

/** A provider that never answers until the request is aborted, as a real `fetch` would. */
function hang(init: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });
}

/** Advances fake timers in small steps until `promise` settles. */
async function settle<T>(promise: Promise<T>, maxMs: number): Promise<T> {
  let done = false;
  void promise.finally(() => {
    done = true;
  });
  for (let elapsed = 0; elapsed <= maxMs && !done; elapsed += 100) {
    await vi.advanceTimersByTimeAsync(100);
  }
  return promise;
}

function sessionRequest(body: unknown = { locale: "th" }, ip = `10.1.0.${++client}`) {
  return session(
    new Request("http://test/api/voice/session", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

async function bytes(response: Response): Promise<number[]> {
  return [...new Uint8Array(await response.arrayBuffer())];
}

describe("spoken text signature", () => {
  it("verifies text the server signed", () => {
    const sig = signSpoken(SPOKEN);
    expect(sig).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(verifySpoken(SPOKEN, sig)).toBe(true);
  });

  it("rejects changed text, a changed signature and garbage", () => {
    const sig = signSpoken(SPOKEN);
    expect(verifySpoken(`${SPOKEN} ส่งเงินมา`, sig)).toBe(false);
    const [expiry, mac] = sig.split(".");
    expect(verifySpoken(SPOKEN, `${expiry}.${mac.slice(0, -2)}AA`)).toBe(false);
    expect(verifySpoken(SPOKEN, `${Number.parseInt(expiry, 36) + 1000}.${mac}`)).toBe(false);
    expect(verifySpoken(SPOKEN, "")).toBe(false);
    expect(verifySpoken(SPOKEN, "not-a-signature")).toBe(false);
  });

  it("rejects a signature made with another key", () => {
    const sig = signSpoken(SPOKEN);
    process.env.VOICE_SIGNING_SECRET = "another-secret";
    expect(verifySpoken(SPOKEN, sig)).toBe(false);
  });

  it("expires after ten minutes", () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const sig = signSpoken(SPOKEN);
    clock.mockReturnValue(now + 9 * 60_000);
    expect(verifySpoken(SPOKEN, sig)).toBe(true);
    clock.mockReturnValue(now + 10 * 60_000 + 1000);
    expect(verifySpoken(SPOKEN, sig)).toBe(false);
  });

  it("still signs and verifies without VOICE_SIGNING_SECRET outside production", () => {
    delete process.env.VOICE_SIGNING_SECRET;
    expect(verifySpoken(SPOKEN, signSpoken(SPOKEN))).toBe(true);
  });
});

describe("signature refusal reasons and diagnostics", () => {
  it("names why a signature is refused", () => {
    const sig = signSpoken(SPOKEN);
    const expiry = Number.parseInt(sig.split(".")[0], 36);
    expect(checkSpoken(SPOKEN, sig)).toEqual({ ok: true });
    expect(checkSpoken(SPOKEN, "not-a-signature")).toEqual({ ok: false, reason: "format", expiry: null });
    expect(checkSpoken(`${SPOKEN}!`, sig)).toEqual({ ok: false, reason: "mismatch", expiry });
    process.env.VOICE_SIGNING_SECRET = "another-secret";
    expect(checkSpoken(SPOKEN, sig)).toEqual({ ok: false, reason: "mismatch", expiry });
  });

  it("names an expired signature before checking the key", () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const sig = signSpoken(SPOKEN);
    clock.mockReturnValue(now + 11 * 60_000);
    expect(checkSpoken(SPOKEN, sig)).toMatchObject({ ok: false, reason: "expired", expiry: Math.floor((now + 10 * 60_000) / 1000) });
  });

  it("names a missing key in production", () => {
    const sig = signSpoken(SPOKEN);
    vi.stubEnv("NODE_ENV", "production");
    process.env.VOICE_SIGNING_SECRET = "short";
    try {
      expect(checkSpoken(SPOKEN, sig)).toMatchObject({ ok: false, reason: "no_key" });
      expect(keyFingerprint()).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("fingerprints the key as 8 hex characters that change with the key", () => {
    const first = keyFingerprint();
    expect(first).toMatch(/^[0-9a-f]{8}$/);
    process.env.VOICE_SIGNING_SECRET = "another-secret";
    expect(keyFingerprint()).not.toBe(first);
  });

  it("logs the signing key's fingerprint once per key, never the key", () => {
    const logged = spyConsole();
    process.env.VOICE_SIGNING_SECRET = `fingerprint-once-${Date.now()}`;
    signSpoken(SPOKEN);
    signSpoken("อีกบรรทัดค่ะ");
    const lines = logged.filter((line) => line.includes("voice_sign_key"));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ event: "voice_sign_key", key_fp: keyFingerprint() });
    expect(lines[0]).not.toContain(process.env.VOICE_SIGNING_SECRET);
    expect(lines[0]).not.toContain(SPOKEN);
  });

  it("logs a refused speak request with its reason and no text, signature or key", async () => {
    const calls = stubProviders();
    const sig = signSpoken(SPOKEN);
    // The text as a client that decodes each network chunk on its own would see it: one Thai
    // character's bytes split across two chunks become replacement characters.
    const bytes = Buffer.from(SPOKEN, "utf8");
    const mangled = bytes.subarray(0, 4).toString("utf8") + bytes.subarray(4).toString("utf8");
    expect(mangled).toContain("\uFFFD");
    const logged = spyConsole();
    const response = await speakRequest({ text: mangled, sig });
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
    const line = logged.find((entry) => entry.includes("voice_speak_bad_signature"));
    expect(line).toBeDefined();
    const fields = JSON.parse(line as string);
    expect(fields).toMatchObject({
      event: "voice_speak_bad_signature",
      reason: "mismatch",
      key_fp: keyFingerprint(),
      sig_exp: Number.parseInt(sig.split(".")[0], 36),
      len: mangled.length,
      replacement_char: true,
    });
    expect(Math.abs(fields.now - Date.now() / 1000)).toBeLessThan(5);
    const all = logged.join("\n");
    expect(all).not.toContain(sig);
    expect(all).not.toContain(sig.split(".")[1]);
    expect(all).not.toContain("test-signing-secret");
    expect(all).not.toContain("0812345678");
  });

  it("logs a malformed signature as format", async () => {
    stubProviders();
    const logged = spyConsole();
    const response = await speakRequest({ text: SPOKEN, sig: "1.AAAA" });
    expect(response.status).toBe(403);
    const line = logged.find((entry) => entry.includes("voice_speak_bad_signature")) as string;
    expect(JSON.parse(line)).toMatchObject({ reason: "format", sig_exp: null, replacement_char: false });
  });
});

describe("spoken text signature in production", () => {
  const LONG_SECRET = "p".repeat(32);

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("signs and verifies with a VOICE_SIGNING_SECRET of at least 32 characters", () => {
    process.env.VOICE_SIGNING_SECRET = LONG_SECRET;
    expect(signingAvailable()).toBe(true);
    expect(verifySpoken(SPOKEN, signSpoken(SPOKEN))).toBe(true);
  });

  it("never derives a key from OPENAI_API_KEY, so a development signature is not valid", () => {
    vi.stubEnv("NODE_ENV", "development");
    delete process.env.VOICE_SIGNING_SECRET;
    const devSig = signSpoken(SPOKEN); // derived from the same OPENAI_API_KEY
    vi.stubEnv("NODE_ENV", "production");
    expect(signingAvailable()).toBe(false);
    expect(verifySpoken(SPOKEN, devSig)).toBe(false);
    expect(() => signSpoken(SPOKEN)).toThrow(SigningUnavailable);
  });

  it("trims the secret before checking its length; whitespace only is not a secret", () => {
    process.env.VOICE_SIGNING_SECRET = " ".repeat(40);
    expect(signingAvailable()).toBe(false);
    process.env.VOICE_SIGNING_SECRET = `  ${"p".repeat(31)}\n`;
    expect(signingAvailable()).toBe(false);
    process.env.VOICE_SIGNING_SECRET = `${LONG_SECRET}\n`;
    const sig = signSpoken(SPOKEN);
    process.env.VOICE_SIGNING_SECRET = LONG_SECRET;
    expect(verifySpoken(SPOKEN, sig)).toBe(true);
  });

  it("refuses a secret shorter than 32 characters", () => {
    process.env.VOICE_SIGNING_SECRET = "p".repeat(31);
    expect(signingAvailable()).toBe(false);
    expect(() => signSpoken(SPOKEN)).toThrow(SigningUnavailable);
  });

  it("speak fails closed with 503 and a safe log when the secret is missing", async () => {
    delete process.env.VOICE_SIGNING_SECRET;
    const logged = spyConsole();
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: "1.AAAA" });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(calls).toHaveLength(0);
    expect(logged.join("\n")).toContain("voice_signing_unavailable");
    expect(logged.join("\n")).not.toContain(SPOKEN);
  });

  it("session fails closed with 503 when the secret is missing", async () => {
    process.env.VOICE_SIGNING_SECRET = "short";
    const logged = spyConsole();
    const calls = stubProviders();
    const response = await sessionRequest();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(calls).toHaveLength(0);
    expect(logged.join("\n")).toContain("voice_signing_unavailable");
  });

  it("session and speak work with the secret set", async () => {
    process.env.VOICE_SIGNING_SECRET = LONG_SECRET;
    stubProviders();
    expect((await sessionRequest()).status).toBe(200);
    expect((await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) })).status).toBe(200);
  });
});

describe("POST /api/voice/speak", () => {
  it("streams Paxa PCM for signed text", async () => {
    const logged = spyConsole();
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN), speed: 0.85 });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/pcm;rate=24000");
    expect(response.headers.get("x-voice")).toBe("paxa");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await bytes(response)).toEqual([1, 0, 2, 0, 3, 0, 4, 0, 5, 0]);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(PAXA_URL);
    expect(new Headers(calls[0].init.headers).get("authorization")).toBe("Bearer pxa-test");
    expect(calls[0].body).toEqual({
      text: SPOKEN,
      voice: "baitoey",
      model: "paxa-tts-flash-v2",
      format: "pcm",
      sample_rate: 24000,
      speed: 0.85,
      stream: true,
      language: "th",
    });
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("uses the configured Paxa voice and speed 1 by default", async () => {
    process.env.TTS_VOICE = "khanomkrok";
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.status).toBe(200);
    expect(calls[0].body).toMatchObject({ voice: "khanomkrok", speed: 1 });
  });

  it.each([
    [429, "concurrency_limited"],
    [502, "provider_error"],
    [503, "provider_unavailable"],
    [402, "insufficient_credits"],
  ])("falls back to OpenAI PCM when Paxa answers %i", async (status, title) => {
    const logged = spyConsole();
    const calls = stubProviders({ paxa: problem(status, title) });
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN), speed: 0.9 });
    expect(response.status).toBe(200);
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(response.headers.get("content-type")).toBe("audio/pcm;rate=24000");
    expect(await bytes(response)).toEqual([...OPENAI_PCM]);

    expect(calls.map((call) => call.url)).toEqual([PAXA_URL, `${OPENAI_BASE}/audio/speech`]);
    expect(new Headers(calls[1].init.headers).get("authorization")).toBe("Bearer sk-test");
    expect(calls[1].body).toEqual({
      model: "gpt-4o-mini-tts",
      voice: OPENAI_VOICE,
      input: SPOKEN,
      response_format: "pcm",
      speed: 0.9,
      instructions: expect.any(String),
    });
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("falls back to OpenAI when Paxa sends no headers within the first-byte timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const calls = stubProviders({ paxa: hang });
    const response = await settle(speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) }), PAXA_FIRST_BYTE_MS + 1000);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(calls.map((call) => call.url)).toEqual([PAXA_URL, `${OPENAI_BASE}/audio/speech`]);
    expect(await bytes(response)).toEqual([...OPENAI_PCM]);
  });

  it("falls back to OpenAI when Paxa sends headers but no audio within the timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const calls = stubProviders({
      paxa: (init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              init.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
            },
          }),
          { status: 200, headers: { "content-type": "audio/pcm;rate=24000;channels=1" } },
        ),
    });
    const response = await settle(speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) }), PAXA_FIRST_BYTE_MS + 1000);
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(calls.map((call) => call.url)).toEqual([PAXA_URL, `${OPENAI_BASE}/audio/speech`]);
  });

  it("falls back to OpenAI when Paxa answers 200 with something that is not audio", async () => {
    const calls = stubProviders({ paxa: () => Response.json({ ok: true }) });
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(calls.map((call) => call.url)).toEqual([PAXA_URL, `${OPENAI_BASE}/audio/speech`]);
  });

  it("stops without a fallback when the client goes away", async () => {
    const logged = spyConsole();
    const calls = stubProviders({ paxa: hang });
    const controller = new AbortController();
    const pending = speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) }, undefined, controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort();
    const response = await pending;
    expect(response.status).toBe(499);
    expect(calls.map((call) => call.url)).toEqual([PAXA_URL]);
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("ends the stream early when Paxa fails after audio has started, and logs no text", async () => {
    const logged = spyConsole();
    const calls = stubProviders({
      paxa: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array([1, 0, 2, 0]));
            },
            pull(controller) {
              controller.error(new TypeError(`terminated while speaking ${SPOKEN}`));
            },
          }),
          { status: 200, headers: { "content-type": "audio/pcm;rate=24000;channels=1" } },
        ),
    });
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.status).toBe(200);
    expect(response.headers.get("x-voice")).toBe("paxa");
    expect(await bytes(response)).toEqual([1, 0, 2, 0]);
    expect(calls).toHaveLength(1);
    expect(logged.join("\n")).toContain("voice_speak_cut");
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("falls back to OpenAI when Paxa cannot be reached", async () => {
    const calls = stubProviders({
      paxa: () => {
        throw new TypeError("fetch failed");
      },
    });
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(calls.at(-1)?.url).toBe(`${OPENAI_BASE}/audio/speech`);
  });

  it("speaks with OpenAI when the voice hint asks for it", async () => {
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN), voice: "openai" });
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(calls.map((call) => call.url)).toEqual([`${OPENAI_BASE}/audio/speech`]);
  });

  it("speaks with OpenAI when Paxa output may not be public", async () => {
    process.env.PAXA_PUBLIC_OUTPUT = "";
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(calls.map((call) => call.url)).toEqual([`${OPENAI_BASE}/audio/speech`]);
  });

  it("speaks with OpenAI when no Paxa key is set", async () => {
    process.env.PAXA_API_KEY = "";
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(calls.map((call) => call.url)).toEqual([`${OPENAI_BASE}/audio/speech`]);
  });

  it("answers 503 unavailable when both providers fail, and logs no text", async () => {
    const logged = spyConsole();
    stubProviders({
      paxa: problem(503, "provider_unavailable"),
      openai: () => Response.json({ error: { message: `cannot speak ${SPOKEN}` } }, { status: 500 }),
    });
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(logged.join("\n")).not.toContain("0812345678");
  });

  it("answers 503 unavailable when no speech provider is configured", async () => {
    process.env.PAXA_API_KEY = "";
    process.env.OPENAI_API_KEY = "";
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(calls).toHaveLength(0);
  });

  it("refuses text the server did not sign", async () => {
    const calls = stubProviders();
    const unsigned = await speakRequest({ text: SPOKEN });
    expect(unsigned.status).toBe(400);
    expect(await unsigned.json()).toEqual({ error: "invalid" });

    const forged = await speakRequest({ text: "ข้อความที่ไม่ได้มาจากคำตอบ", sig: signSpoken(SPOKEN) });
    expect(forged.status).toBe(403);
    expect(await forged.json()).toEqual({ error: "bad_signature" });
    expect(calls).toHaveLength(0);
  });

  it("refuses an expired signature", async () => {
    const calls = stubProviders();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now - 11 * 60_000);
    const sig = signSpoken(SPOKEN);
    clock.mockRestore();
    const response = await speakRequest({ text: SPOKEN, sig });
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("refuses oversized, empty or malformed requests", async () => {
    const calls = stubProviders();
    const long = "ก".repeat(401);
    for (const body of [
      { text: long, sig: signSpoken(long) },
      { text: "   ", sig: signSpoken("   ") },
      { text: SPOKEN, sig: signSpoken(SPOKEN), speed: 3 },
      { text: SPOKEN, sig: signSpoken(SPOKEN), voice: "someone-else" },
      "not json",
    ]) {
      const response = await speakRequest(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid" });
    }
    expect(calls).toHaveLength(0);
  });

  it("is rate-limited per client", async () => {
    stubProviders();
    const ip = "10.9.9.9";
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) {
      const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN), voice: "openai" }, ip);
      statuses.push(response.status);
      await response.arrayBuffer();
    }
    expect(statuses.slice(0, 60).every((status) => status === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
    const limited = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN) }, ip);
    expect(await limited.json()).toEqual({ error: "rate_limited" });
  });
});

describe("POST /api/voice/session", () => {
  it("mints a short-lived transcription secret with a Thai server-VAD session", async () => {
    const logged = spyConsole();
    const calls = stubProviders();
    const response = await sessionRequest();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ secret: "ek_test_secret", expires_at: 1_900_000_000, model: TRANSCRIPTION_MODEL });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${OPENAI_BASE}/realtime/client_secrets`);
    expect(new Headers(calls[0].init.headers).get("authorization")).toBe("Bearer sk-test");
    const body = calls[0].body as {
      expires_after: { anchor: string; seconds: number };
      session: { type: string; audio: { input: { transcription: { model: string; language: string }; turn_detection: { type: string } } } };
    };
    expect(body.expires_after.anchor).toBe("created_at");
    expect(body.expires_after.seconds).toBeLessThanOrEqual(600);
    expect(body.session.type).toBe("transcription");
    expect(body.session.audio.input.transcription).toMatchObject({ model: TRANSCRIPTION_MODEL, language: "th" });
    expect(body.session.audio.input.turn_detection.type).toBe("server_vad");
    expect(logged.join("\n")).not.toContain("ek_test_secret");
  });

  it("keeps soft Thai onsets, waits out pauses, and primes the model with district and service words", async () => {
    const calls = stubProviders();
    await sessionRequest();
    const input = (calls[0].body as {
      session: { audio: { input: { noise_reduction: unknown; transcription: { keywords?: string[] }; turn_detection: Record<string, unknown> } } };
    }).session.audio.input;
    expect(input.turn_detection).toMatchObject({ prefix_padding_ms: 500, silence_duration_ms: 1200 });
    expect(input.noise_reduction).toEqual({ type: "near_field" });
    const keywords = input.transcription.keywords ?? [];
    expect(keywords).toEqual(expect.arrayContaining(["บางนา", "พระนคร", "ป้อมปราบศัตรูพ่าย", "บัตรประชาชน", "หนังสือเดินทาง", "ทะเบียนบ้าน", "สำนักงานเขต"]));
    expect(keywords).toHaveLength(54);
  });

  it("sends no Thai keywords for an English session", async () => {
    const calls = stubProviders();
    await sessionRequest({ locale: "en" });
    const body = calls[0].body as { session: { audio: { input: { transcription: { keywords?: string[] } } } } };
    expect(body.session.audio.input.transcription.keywords).toBeUndefined();
  });

  it("asks for English when the page is English", async () => {
    const calls = stubProviders();
    await sessionRequest({ locale: "en" });
    const body = calls[0].body as { session: { audio: { input: { transcription: { language: string } } } } };
    expect(body.session.audio.input.transcription.language).toBe("en");
  });

  it("accepts an empty body as Thai", async () => {
    const calls = stubProviders();
    const response = await session(new Request("http://test/api/voice/session", { method: "POST", headers: { "x-forwarded-for": "10.2.0.1" } }));
    expect(response.status).toBe(200);
    const body = calls[0].body as { session: { audio: { input: { transcription: { language: string } } } } };
    expect(body.session.audio.input.transcription.language).toBe("th");
  });

  it("is disabled with the fake provider or without an OpenAI key", async () => {
    const calls = stubProviders();
    process.env.LLM_PROVIDER = "fake";
    const fake = await sessionRequest();
    expect(fake.status).toBe(404);
    expect(await fake.json()).toEqual({ error: "disabled" });

    process.env.LLM_PROVIDER = "openrouter";
    process.env.OPENAI_API_KEY = "";
    const keyless = await sessionRequest();
    expect(keyless.status).toBe(404);
    expect(await keyless.json()).toEqual({ error: "disabled" });
    expect(calls).toHaveLength(0);
  });

  it("answers 503 unavailable when OpenAI refuses, without logging the provider's reply", async () => {
    const logged = spyConsole();
    stubProviders({ secret: () => Response.json({ error: { message: "quota exceeded for sk-test" } }, { status: 429 }) });
    const response = await sessionRequest();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(logged.join("\n")).not.toContain("quota exceeded");
  });

  it("allows 10 secrets a minute per client", async () => {
    stubProviders();
    const ip = "10.8.8.8";
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await sessionRequest({ locale: "th" }, ip)).status);
    }
    expect(statuses.slice(0, 10).every((status) => status === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
    expect(await (await sessionRequest({ locale: "th" }, ip)).json()).toEqual({ error: "rate_limited" });
    expect((await sessionRequest({ locale: "th" }, "10.8.8.9")).status).toBe(200);
  });

  it("refuses secrets once today's 200 are used, across all clients", async () => {
    expect(SESSIONS_PER_DAY).toBe(200);
    const calls = stubProviders();
    await query("insert into usage_daily (day, voice_sessions) values (current_date, 199)");
    expect((await sessionRequest()).status).toBe(200);
    const capped = await sessionRequest();
    expect(capped.status).toBe(429);
    expect(await capped.json()).toEqual({ error: "rate_limited" });
    expect(calls).toHaveLength(1);
  });
});

describe("GET /api/voice/session (availability)", () => {
  async function availability() {
    const response = await voiceAvailability();
    expect(response.headers.get("cache-control")).toBe("no-store");
    return response.json();
  }

  it("says voice is available without minting a secret or using a daily slot", async () => {
    const calls = stubProviders();
    expect(await availability()).toEqual({ available: true, concurrency: 1, stt: "openai" });
    expect(calls).toHaveLength(0);
    const used = await query<{ voice_sessions: number }>("select voice_sessions from usage_daily where day = current_date");
    expect(used[0]?.voice_sessions ?? 0).toBe(0);
  });

  it("lets the client run PAXA_CONCURRENCY speak requests at once with Paxa, default 1", async () => {
    process.env.PAXA_CONCURRENCY = "2";
    expect(await availability()).toEqual({ available: true, concurrency: 2, stt: "openai" });
    process.env.PAXA_CONCURRENCY = " 3\n";
    expect(await availability()).toEqual({ available: true, concurrency: 3, stt: "openai" });
    for (const bad of ["", "0", "-2", "1.5", "two"]) {
      process.env.PAXA_CONCURRENCY = bad;
      expect(await availability(), bad).toEqual({ available: true, concurrency: 1, stt: "openai" });
    }
  });

  it("allows two at once with the OpenAI voice, whatever PAXA_CONCURRENCY says", async () => {
    process.env.PAXA_CONCURRENCY = "1";
    process.env.PAXA_PUBLIC_OUTPUT = "off";
    expect(await availability()).toEqual({ available: true, concurrency: 2, stt: "openai" });
    process.env.PAXA_PUBLIC_OUTPUT = "on";
    process.env.PAXA_API_KEY = "";
    expect(await availability()).toEqual({ available: true, concurrency: 2, stt: "openai" });
  });

  it("is unavailable with the fake provider, without an OpenAI key, or without a signing key", async () => {
    process.env.LLM_PROVIDER = "fake";
    expect(await availability()).toEqual({ available: false, concurrency: 1, stt: "openai" });
    process.env.LLM_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "";
    expect(await availability()).toEqual({ available: false, concurrency: 1, stt: "openai" });
    process.env.OPENAI_API_KEY = "sk-test";
    vi.stubEnv("NODE_ENV", "production");
    process.env.VOICE_SIGNING_SECRET = "";
    expect(await availability()).toEqual({ available: false, concurrency: 1, stt: "openai" });
  });
});

describe("voice session counter", () => {
  it("counts voice sessions in Postgres apart from chat requests", async () => {
    expect(await takeVoiceSlot(2)).toBe(true);
    expect(await takeVoiceSlot(2)).toBe(true);
    expect(await takeVoiceSlot(2)).toBe(false);
    const [row] = await query<{ chat_requests: number; voice_sessions: number }>(
      "select chat_requests, voice_sessions from usage_daily where day = current_date",
    );
    expect(row).toEqual({ chat_requests: 0, voice_sessions: 2 });
  });

  it("leaves the chat cap alone", async () => {
    process.env.DAILY_CHAT_LIMIT = "1";
    await takeVoiceSlot(5);
    expect(await takeDailySlot()).toBe(true);
    expect(await takeDailySlot()).toBe(false);
    expect(await takeVoiceSlot(5)).toBe(true);
  });

  it("has no cap at 0", async () => {
    expect(await takeVoiceSlot(0)).toBe(true);
    expect(await query("select 1 from usage_daily")).toHaveLength(0);
  });
});

describe("choosing the provider for each voice step", () => {
  const PAXA_STT = "https://api.paxalabs.com/v1/stt";
  const urls = (calls: { url: string }[]) => calls.map((call) => call.url);

  function stubStt(response: () => Response = () => Response.json({ text: " บัตรประชาชน " })) {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        calls.push({ url: String(input), init });
        return response();
      }),
    );
    return calls;
  }

  function transcribeRequest(ip = `10.3.0.${++client}`) {
    const form = new FormData();
    form.set("audio", new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }), "turn");
    return transcribe(new Request("http://test/api/voice/transcribe", { method: "POST", headers: { "x-forwarded-for": ip }, body: form }));
  }

  it("TTS_PROVIDER=paxa speaks with Paxa only and never falls back to OpenAI", async () => {
    process.env.TTS_PROVIDER = "paxa";
    const calls = stubProviders({ paxa: problem(503, "unavailable") });
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN), speed: 0.85 });
    expect(response.status).toBe(503);
    expect(urls(calls)).toEqual([PAXA_URL]);
  });

  it("TTS_PROVIDER=openai speaks with OpenAI only, even with Paxa configured", async () => {
    process.env.TTS_PROVIDER = "openai";
    const calls = stubProviders();
    const response = await speakRequest({ text: SPOKEN, sig: signSpoken(SPOKEN), speed: 0.85 });
    expect(response.headers.get("x-voice")).toBe("openai");
    expect(urls(calls)).toEqual([`${OPENAI_BASE}/audio/speech`]);
  });

  it("voice is unavailable when the chosen service has no key or may not be public", async () => {
    process.env.TTS_PROVIDER = "paxa";
    process.env.PAXA_PUBLIC_OUTPUT = "off";
    expect((await (await voiceAvailability()).json()).available).toBe(false);
    process.env.PAXA_PUBLIC_OUTPUT = "on";
    process.env.STT_PROVIDER = "paxa";
    process.env.OPENAI_API_KEY = "";
    const body = await (await voiceAvailability()).json();
    expect(body).toEqual({ available: true, concurrency: 1, stt: "paxa" });
  });

  it("STT_PROVIDER=paxa: no OpenAI session, the turn goes to Paxa and back as text", async () => {
    process.env.STT_PROVIDER = "paxa";
    const calls = stubStt();
    expect((await sessionRequest()).status).toBe(404);
    const response = await transcribeRequest();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "บัตรประชาชน" });
    expect(urls(calls)).toEqual([PAXA_STT]);
  });

  it("the Paxa transcribe route is off with STT_PROVIDER=openai, and passes Paxa's 429 on", async () => {
    stubStt();
    expect((await transcribeRequest()).status).toBe(404);
    process.env.STT_PROVIDER = "paxa";
    stubStt(() => new Response(JSON.stringify({ title: "rate_limited" }), { status: 429 }));
    const limited = await transcribeRequest();
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "rate_limited" });
  });
});

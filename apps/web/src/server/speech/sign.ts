/**
 * Signatures for spoken lines. The chat route signs each line it writes; /api/voice/speak speaks a
 * line only with a valid, unexpired signature, so it is never an open text-to-speech proxy.
 *
 * Format: `<expiry in epoch seconds, base 36>.<base64url HMAC-SHA256 over expiry and text>`.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { config } from "@/server/config";

const LIFETIME_MS = 10 * 60_000;
/** Production needs its own secret at least this long (`openssl rand -base64 32` gives 44). */
export const MIN_SECRET_CHARS = 32;

/** Production has no usable VOICE_SIGNING_SECRET: nothing is signed or spoken. */
export class SigningUnavailable extends Error {
  constructor() {
    super("voice signing unavailable: VOICE_SIGNING_SECRET missing or too short");
    this.name = "SigningUnavailable";
  }
}

// Used only when neither VOICE_SIGNING_SECRET nor OPENAI_API_KEY is set: signatures then hold
// for this process only, which is enough for tests and a keyless local run.
const processKey = randomBytes(32);

/**
 * In production only VOICE_SIGNING_SECRET (≥ 32 characters) signs: a key derived from a shared
 * OPENAI_API_KEY would let a signature made by a local `next dev` pass on the public site.
 * Elsewhere it falls back to a key derived from OPENAI_API_KEY (which reveals nothing about it),
 * then to a per-process key.
 */
function key(): Buffer | null {
  const settings = config();
  if (process.env.NODE_ENV === "production") {
    return settings.voiceSigningSecret.length >= MIN_SECRET_CHARS ? Buffer.from(settings.voiceSigningSecret, "utf8") : null;
  }
  if (settings.voiceSigningSecret) {
    return Buffer.from(settings.voiceSigningSecret, "utf8");
  }
  if (settings.openaiApiKey) {
    return createHash("sha256").update(`bkk-aio voice signing\0${settings.openaiApiKey}`, "utf8").digest();
  }
  return processKey;
}

function mac(secret: Buffer, expiry: string, text: string): Buffer {
  return createHmac("sha256", secret).update(`${expiry}\n${text}`, "utf8").digest();
}

/** False in production without a usable VOICE_SIGNING_SECRET; voice routes then answer 503. */
export function signingAvailable(): boolean {
  return key() !== null;
}

let announced: Buffer | null = null;

/** Logs the key's fingerprint the first time this instance signs with it (diagnostics; never the key). */
function announceKey(secret: Buffer) {
  if (announced?.equals(secret)) return;
  announced = secret;
  console.log(JSON.stringify({ event: "voice_sign_key", key_fp: keyFingerprint(), instance: INSTANCE_ID, deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null }));
}

/** Throws `SigningUnavailable` when `signingAvailable()` is false. */
export function signSpoken(text: string): string {
  const secret = key();
  if (!secret) throw new SigningUnavailable();
  announceKey(secret);
  const expiry = Math.floor((Date.now() + LIFETIME_MS) / 1000).toString(36);
  return `${expiry}.${mac(secret, expiry, text).toString("base64url")}`;
}

/** Why a signature was refused: malformed, past its expiry, no key on this server, or the MAC differs. */
export type SpokenRefusal = "format" | "expired" | "no_key" | "mismatch";

export type SpokenCheck =
  | { ok: true }
  /** `expiry` is the signature's expiry in epoch seconds, when it could be read. */
  | { ok: false; reason: SpokenRefusal; expiry: number | null };

export function checkSpoken(text: string, sig: string): SpokenCheck {
  const match = /^([0-9a-z]{1,12})\.([A-Za-z0-9_-]{43})$/.exec(sig);
  if (!match) {
    return { ok: false, reason: "format", expiry: null };
  }
  const [, encoded, given] = match;
  const expiry = Number.parseInt(encoded, 36);
  if (expiry * 1000 < Date.now()) {
    return { ok: false, reason: "expired", expiry };
  }
  const secret = key();
  if (!secret) {
    return { ok: false, reason: "no_key", expiry };
  }
  const expected = mac(secret, encoded, text);
  const actual = Buffer.from(given, "base64url");
  return actual.length === expected.length && timingSafeEqual(actual, expected)
    ? { ok: true }
    : { ok: false, reason: "mismatch", expiry };
}

export function verifySpoken(text: string, sig: string): boolean {
  return checkSpoken(text, sig).ok;
}

/**
 * Diagnostics only: the first 8 hex characters of SHA-256 over the signing key, so logs can show
 * whether two requests used the same key without revealing it. Null when there is no key.
 */
export function keyFingerprint(): string | null {
  const secret = key();
  return secret ? createHash("sha256").update(secret).digest("hex").slice(0, 8) : null;
}

/** Diagnostics only: a random id for this server instance, to tell instances apart in logs. */
export const INSTANCE_ID = randomBytes(4).toString("hex");

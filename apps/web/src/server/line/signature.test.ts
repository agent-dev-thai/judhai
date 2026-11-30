import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyLineSignature } from "./signature";

const secret = "channel-secret";
const body = JSON.stringify({ events: [{ type: "follow" }] });
const sign = (b: string, s: string) => createHmac("sha256", s).update(b).digest("base64");

describe("verifyLineSignature", () => {
  it("accepts a valid signature", () => {
    expect(verifyLineSignature(body, sign(body, secret), secret)).toBe(true);
  });

  it("rejects a changed body", () => {
    expect(verifyLineSignature(`${body} `, sign(body, secret), secret)).toBe(false);
  });

  it("rejects a wrong secret", () => {
    expect(verifyLineSignature(body, sign(body, "other"), secret)).toBe(false);
  });

  it("rejects a null header", () => {
    expect(verifyLineSignature(body, null, secret)).toBe(false);
  });

  it("rejects headers of different length or malformed value without throwing", () => {
    expect(verifyLineSignature(body, "abc", secret)).toBe(false);
    expect(verifyLineSignature(body, "", secret)).toBe(false);
    expect(verifyLineSignature(body, "!".repeat(44), secret)).toBe(false);
  });
});

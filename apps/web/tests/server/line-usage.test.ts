import { afterEach, describe, expect, it, vi } from "vitest";

import { lineConfigured } from "@/server/config";
import { takeDailySlot, takeLineSlot } from "@/server/usage";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("takeLineSlot", () => {
  it("allows requests up to DAILY_LINE_LIMIT then refuses", async () => {
    vi.stubEnv("DAILY_LINE_LIMIT", "2");
    expect(await takeLineSlot()).toBe(true);
    expect(await takeLineSlot()).toBe(true);
    expect(await takeLineSlot()).toBe(false);
  });

  it("has no cap when DAILY_LINE_LIMIT is 0 or unset", async () => {
    vi.stubEnv("DAILY_LINE_LIMIT", "0");
    for (let i = 0; i < 5; i++) expect(await takeLineSlot()).toBe(true);
    vi.stubEnv("DAILY_LINE_LIMIT", "");
    expect(await takeLineSlot()).toBe(true);
  });

  it("is independent of the web chat cap", async () => {
    vi.stubEnv("DAILY_LINE_LIMIT", "1");
    vi.stubEnv("DAILY_CHAT_LIMIT", "5");
    expect(await takeLineSlot()).toBe(true);
    expect(await takeLineSlot()).toBe(false);
    expect(await takeDailySlot()).toBe(true);

    vi.stubEnv("DAILY_CHAT_LIMIT", "1");
    vi.stubEnv("DAILY_LINE_LIMIT", "5");
    expect(await takeDailySlot()).toBe(false);
    expect(await takeLineSlot()).toBe(true);
  });
});

describe("lineConfigured", () => {
  it("is false until both the secret and the access token are set", () => {
    vi.stubEnv("LINE_CHANNEL_SECRET", "");
    vi.stubEnv("LINE_CHANNEL_ACCESS_TOKEN", "");
    expect(lineConfigured()).toBe(false);
    vi.stubEnv("LINE_CHANNEL_SECRET", "s");
    expect(lineConfigured()).toBe(false);
    vi.stubEnv("LINE_CHANNEL_ACCESS_TOKEN", "t");
    expect(lineConfigured()).toBe(true);
  });
});

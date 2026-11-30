import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as chat } from "@/app/api/chat/route";
import { clearLiveCache } from "@/server/live-data";

type Chunk = { type: string; [key: string]: unknown };

/** Three days of hourly times from today in Bangkok, as Open-Meteo returns them with timezone=Asia/Bangkok. */
function hours(days: number, from = 0): string[] {
  const start = new Date(Date.now() + 7 * 3_600_000 + from * 86_400_000).toISOString().slice(0, 10);
  return Array.from({ length: days * 24 }, (_, i) => {
    const date = new Date(`${start}T00:00:00Z`);
    date.setUTCHours(i);
    return date.toISOString().slice(0, 16);
  });
}

const bangkokNow = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");

function fakeFetch(url: string): Response {
  if (url.startsWith("https://api.open-meteo.com/")) {
    const time = hours(3);
    return Response.json({
      hourly: { time, temperature_2m: time.map(() => 31), precipitation_probability: time.map(() => 80), weather_code: time.map(() => 95) },
    });
  }
  if (url.startsWith("https://air-quality-api.open-meteo.com/")) {
    const time = hours(7, -3);
    return Response.json({ hourly: { time, pm2_5: time.map(() => 52) } });
  }
  if (url.startsWith("https://data.tmd.go.th/")) {
    return Response.json({
      Warning: {
        AnnounceDate: bangkokNow(),
        EffectEndDate: null,
        TitleThai: "พายุฝนฟ้าคะนองบริเวณกรุงเทพมหานครและปริมณฑล ฉบับที่ 1",
        HeadlineThai: "ขอให้ประชาชนระวังอันตรายจากฝนตกหนัก",
      },
    });
  }
  throw new Error(`unexpected fetch ${url}`);
}

async function ask(text: string) {
  const response = await chat(
    new Request("http://test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", text }], locale: "th", context: { district: "bangna" } }),
    }),
  );
  const lines = (await response.text()).split("\n").filter((line) => line.startsWith("data: ") && line !== "data: [DONE]");
  return lines.map((line) => JSON.parse(line.slice(6)) as Chunk);
}

describe("live weather, dust and warnings", () => {
  const fetchMock = vi.fn(async (input: string | URL | Request) => fakeFetch(String(input)));

  beforeEach(() => {
    process.env.LIVE_DATA = "on";
    clearLiveCache();
    fetchMock.mockImplementation(async (input) => fakeFetch(String(input)));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    delete process.env.LIVE_DATA;
    vi.unstubAllGlobals();
    fetchMock.mockClear();
  });

  it("answers a dust question from the data, with the alert first and no intent menu", async () => {
    const chunks = await ask("วันนี้ฝุ่นเยอะไหม");
    const blocks = chunks.filter((chunk) => chunk.type === "data-block").map((chunk) => chunk.data as { kind: string });
    expect(blocks.map((block) => block.kind)).toEqual(["city-alert", "air-quality"]);
    expect(blocks[1]).toMatchObject({ pm25: 52, source: "Open-Meteo (CAMS)", summary: "เฉลี่ยวันนี้ เขตบางนา" });
    expect(blocks[1]).not.toHaveProperty("mock");
    expect(chunks.some((chunk) => chunk.type === "data-clarify")).toBe(false);
    const text = chunks.filter((chunk) => chunk.type === "text-delta").map((chunk) => chunk.delta).join("");
    expect(text).toContain("52 µg/m³");
    const types = chunks.map((chunk) => chunk.type);
    expect(types.indexOf("data-block")).toBeLessThan(types.indexOf("text-start"));
    // Only the district office's coordinates go out: never the question.
    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes("latitude=13.") && url.includes("longitude=100."))).toBe(true);
    expect(urls.every((url) => !url.includes(encodeURIComponent("ฝุ่น")))).toBe(true);
  });

  it("shows no live block and no error when the fetch fails", async () => {
    fetchMock.mockImplementation(async () => {
      throw new Error("offline");
    });
    const chunks = await ask("พรุ่งนี้ฝนตกไหม");
    expect(chunks.some((chunk) => chunk.type === "data-block" || chunk.type === "error")).toBe(false);
    expect(chunks.filter((chunk) => chunk.type === "text-delta").map((chunk) => chunk.delta).join("")).toContain("tmd.go.th");
  });
});

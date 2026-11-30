// @vitest-environment node
import { describe, expect, it } from "vitest";

import { browse } from "@/server/browse";
import { getLlm } from "@/server/llm";

const live = process.env.BROWSE_LIVE === "on";

describe.skipIf(!live)("browse (live)", () => {
  it.each([
    ["ต่ออายุใบอนุญาตขับขี่ต้องใช้เอกสารอะไรบ้าง", "ต่ออายุใบขับขี่ เอกสาร"],
    ["ขอคืนภาษีเงินได้บุคคลธรรมดาออนไลน์ทำยังไง", "ขอคืนภาษีเงินได้บุคคลธรรมดา ออนไลน์"],
  ])("%s", async (question, queryTh) => {
    const started = Date.now();
    const hits = await browse({ llm: getLlm(), question, queryTh });
    console.log(Date.now() - started, "ms", hits.map((hit) => `${hit.url} | ${hit.title} | ${hit.text.slice(0, 120).replace(/\n/g, " ")}`));
    expect(hits.length).toBeGreaterThan(0);
  }, 90_000);
});

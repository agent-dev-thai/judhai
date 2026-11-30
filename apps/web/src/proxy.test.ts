import { describe, expect, it } from "vitest";

import { decodesCleanly } from "@/proxy";

describe("decodesCleanly", () => {
  it.each([
    "/th",
    "/th/report/R-BANGNA26",
    "/th/report/R%2DBANGNA26",
    `/th/report/${encodeURIComponent("ร-ทดสอบ")}`,
    "/en/sources%20list",
    "/th/%25",
  ])("accepts %s", (path) => {
    expect(decodesCleanly(path)).toBe(true);
  });

  it.each([
    "/th/report/%E0%A4%A", // truncated escape
    "/th/districts/%ZZ", // not hex
    "/%", // bare percent
    "/th/%E0%B8", // incomplete UTF-8 sequence
    "/th/%C0%AF", // overlong encoding, invalid UTF-8
  ])("rejects %s", (path) => {
    expect(decodesCleanly(path)).toBe(false);
  });
});

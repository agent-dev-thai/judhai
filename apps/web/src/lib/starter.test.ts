import { describe, expect, it } from "vitest";

import { parseStarter } from "@/lib/starter";

describe("parseStarter", () => {
  it("accepts the three task intents", () => {
    expect(parseStarter("ask")).toBe("ask");
    expect(parseStarter("report")).toBe("report");
    expect(parseStarter("status")).toBe("status");
  });

  it("ignores anything else, including repeated and missing values", () => {
    expect(parseStarter(undefined)).toBeUndefined();
    expect(parseStarter("")).toBeUndefined();
    expect(parseStarter("track")).toBeUndefined();
    expect(parseStarter(["report", "status"])).toBeUndefined();
  });
});

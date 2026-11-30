import { describe, expect, it } from "vitest";

import { homeUrl } from "@/server/coverage";

describe("homeUrl", () => {
  it("opens a site at the address the crawler reached, which may be www.", () => {
    expect(homeUrl("dlt.go.th", "https://www.dlt.go.th/th/driving-license/81/")).toBe("https://www.dlt.go.th/");
    expect(homeUrl("bangkok.go.th", "https://webportal.bangkok.go.th/x")).toBe("https://webportal.bangkok.go.th/");
  });

  it("falls back to the registry name when nothing was reached or the URL is broken", () => {
    expect(homeUrl("example.go.th", null)).toBe("https://example.go.th/");
    expect(homeUrl("example.go.th", "not a url")).toBe("https://example.go.th/");
  });
});

import { describe, expect, it } from "vitest";

import { nearestDistrict } from "./district-geo";

describe("nearestDistrict", () => {
  it("finds Chatuchak, Bang Na, and null outside Bangkok", () => {
    expect(nearestDistrict(13.8283, 100.5543)?.slug).toBe("chatuchak");
    expect(nearestDistrict(13.668, 100.64)?.slug).toBe("bangna");
    expect(nearestDistrict(18.7883, 98.9853)).toBeNull();
  });
});

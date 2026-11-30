import { readFileSync } from "node:fs";
import { join } from "node:path";

import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MAIN_CONTENT_ID, SkipLink } from "@/components/site/skip-link";
import { renderWithIntl } from "@/test/render";

describe("SkipLink", () => {
  it("points at the main content id and is hidden until focused", () => {
    renderWithIntl(<SkipLink />);
    const link = screen.getByRole("link", { name: "ข้ามไปยังเนื้อหาหลัก" });
    expect(link).toHaveAttribute("href", `#${MAIN_CONTENT_ID}`);
    expect(link).toHaveClass("sr-only", "focus:not-sr-only");
  });

  it("keeps a 44px touch target when it is focused", () => {
    renderWithIntl(<SkipLink />);
    const link = screen.getByRole("link", { name: "ข้ามไปยังเนื้อหาหลัก" });
    expect(link).toHaveClass(
      "focus:inline-flex",
      "focus:min-h-11",
      "focus:items-center",
    );
  });

  it("keeps its horizontal padding when focused, which focus:not-sr-only would reset to 0", () => {
    renderWithIntl(<SkipLink />);
    const link = screen.getByRole("link", { name: "ข้ามไปยังเนื้อหาหลัก" });
    expect(link).toHaveClass("focus:px-4");
  });
});

describe("locale layout contract", () => {
  const layout = readFileSync(
    join(process.cwd(), "src/app/[locale]/layout.tsx"),
    "utf8",
  );

  it("gives <main> the skip target id and lets it take programmatic focus", () => {
    expect(layout).toMatch(/<main[^>]*id=\{MAIN_CONTENT_ID\}/);
    expect(layout).toMatch(/<main[^>]*tabIndex=\{-1\}/);
  });

  it("keeps the chat shell height contract from the ask route", () => {
    expect(layout).toContain("has-[[data-chat-shell]]:h-dvh");
    // Clipping the body hid the composer when the shell could not fit (200% text, 400% zoom).
    expect(layout).not.toContain("has-[[data-chat-shell]]:overflow-hidden");
  });
});

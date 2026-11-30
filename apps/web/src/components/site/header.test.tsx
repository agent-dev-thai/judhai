import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Header } from "@/components/site/header";
import { renderWithIntl } from "@/test/render";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Header", () => {
  it("starts with a localized skip link to the main content", async () => {
    renderWithIntl(<Header />);
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: "ข้ามไปยังเนื้อหาหลัก" });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", "#main-content");
  });
  it("localizes the skip link in English", () => {
    renderWithIntl(<Header />, "en");
    expect(
      screen.getByRole("link", { name: "Skip to main content" }),
    ).toBeInTheDocument();
  });
  it("does not tag the product name with a Thai language", () => {
    renderWithIntl(<Header />, "en");
    const brand = screen.getByRole("link", { name: /BKK AIO/ });
    expect(brand).not.toHaveAttribute("lang");
    expect(brand).toHaveAttribute("href", "/en");
  });
});

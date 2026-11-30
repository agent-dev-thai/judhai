import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NavLink } from "@/components/site/nav-link";
import { navState } from "@/test/nav-state";
import { renderWithIntl } from "@/test/render";

function renderLink() {
  renderWithIntl(<NavLink href="/sources">แหล่งข้อมูล</NavLink>);
  return screen.getByRole("link", { name: "แหล่งข้อมูล" });
}

describe("NavLink", () => {
  it("marks the link for the current route with aria-current and a non-color style", () => {
    navState.pathname = "/th/sources";
    const link = renderLink();
    expect(link).toHaveAttribute("aria-current", "page");
    expect(link).toHaveClass("aria-[current=page]:underline");
  });

  it("stays current on a nested route", () => {
    navState.pathname = "/th/sources/bangkok";
    expect(renderLink()).toHaveAttribute("aria-current", "page");
  });

  it("is not current on another route or on a route that only shares the prefix", () => {
    navState.pathname = "/th/sourcesx";
    expect(renderLink()).not.toHaveAttribute("aria-current");
  });

  it("does not depend on the locale prefix", () => {
    navState.pathname = "/en/sources";
    renderWithIntl(<NavLink href="/sources">Sources</NavLink>, "en");
    expect(screen.getByRole("link", { name: "Sources" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});

import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LocalDate } from "@/components/site/local-date";
import { renderWithIntl } from "@/test/render";

function timeOf(container: HTMLElement) {
  const time = container.querySelector("time");
  if (!time) throw new Error("no <time>");
  return time;
}

describe("LocalDate", () => {
  it("shows a bare day in Thai with the Buddhist year on a machine-readable <time>", () => {
    const { container } = renderWithIntl(<LocalDate value="2026-12-01" />);
    const time = timeOf(container);
    expect(time).toHaveAttribute("datetime", "2026-12-01");
    expect(time).toHaveTextContent("1 ธันวาคม 2569");
  });

  it("shows the same day in English", () => {
    const { container } = renderWithIntl(
      <LocalDate value="2026-12-01" />,
      "en",
    );
    expect(timeOf(container)).toHaveTextContent("December 1, 2026");
  });

  it("shows a timestamp as its day in Bangkok and keeps the instant in datetime", () => {
    // 20:00 UTC is already the next day in Bangkok (UTC+7).
    const { container } = renderWithIntl(
      <LocalDate value="2026-11-24T20:00:00Z" />,
    );
    const time = timeOf(container);
    expect(time).toHaveAttribute("datetime", "2026-11-24T20:00:00.000Z");
    expect(time).toHaveTextContent("25 พฤศจิกายน 2569");
  });

  it("takes a shorter date style", () => {
    const { container } = renderWithIntl(
      <LocalDate value="2026-12-01" dateStyle="medium" />,
      "en",
    );
    expect(timeOf(container)).toHaveTextContent("Dec 1, 2026");
  });

  it("shows an unreadable value as it is, without a datetime", () => {
    renderWithIntl(<LocalDate value="soon" />);
    expect(screen.getByText("soon").tagName).toBe("SPAN");
  });
});

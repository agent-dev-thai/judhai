/**
 * Accessibility contracts of the shared primitives: dialogs stay inside the viewport and scroll
 * inside, labels are localized, spinners are decorative next to a labelled status, motion stops
 * under `prefers-reduced-motion`, and a wide table is one named, focusable scroll region.
 */
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from "@/components/ui/trace";
import { renderWithIntl } from "@/test/render";

function openDialog(locale: "th" | "en" = "th") {
  renderWithIntl(
    <Dialog open>
      <DialogContent>
        <DialogTitle>Title</DialogTitle>
        <DialogDescription>Body</DialogDescription>
      </DialogContent>
    </Dialog>,
    locale,
  );
  return screen.getByRole("dialog");
}

describe("Dialog", () => {
  it("is bounded to the viewport and scrolls inside, so the footer stays reachable", () => {
    const dialog = openDialog();
    expect(dialog.className).toMatch(/max-h-\[calc\(100dvh-2rem\)\]/);
    expect(dialog.className).toMatch(/\boverflow-y-auto\b/);
  });

  it("names its close button in the page's language", () => {
    openDialog("th");
    expect(screen.getByRole("button", { name: "ปิด" })).toBeInTheDocument();
  });

  it("names its close button in English", () => {
    openDialog("en");
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("drops its zoom and fade under reduced motion", () => {
    const dialog = openDialog();
    expect(dialog.className).toMatch(/motion-reduce:animate-none/);
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    expect(overlay?.className).toMatch(/motion-reduce:animate-none/);
  });
});

describe("Spinner", () => {
  it("is decorative by default, with no hardcoded English label", () => {
    const { container } = renderWithIntl(
      <p role="status">
        <Spinner />
        กำลังคิด…
      </p>,
    );
    const svg = container.querySelector('[data-slot="spinner"]');
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).not.toHaveAttribute("role");
    expect(svg).not.toHaveAttribute("aria-label");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("is a labelled status only when given a label", () => {
    renderWithIntl(<Spinner aria-label="กำลังโหลด" />);
    expect(screen.getByRole("status", { name: "กำลังโหลด" })).toBeInTheDocument();
  });

  it("stops spinning under reduced motion", () => {
    const { container } = renderWithIntl(<Spinner />);
    expect(container.querySelector("svg")?.getAttribute("class")).toMatch(/motion-reduce:animate-none/);
  });
});

describe("Popover", () => {
  it("drops its zoom and slide under reduced motion", () => {
    renderWithIntl(
      <>
        <Popover open>
          <PopoverTrigger>p</PopoverTrigger>
          <PopoverContent>popover</PopoverContent>
        </Popover>
      </>,
    );
    for (const slot of ["popover-content"]) {
      const element = document.querySelector(`[data-slot="${slot}"]`);
      expect(element, slot).not.toBeNull();
      expect(element?.className, slot).toMatch(/motion-reduce:animate-none/);
    }
  });
});

describe("Trace collapsible", () => {
  it("opens and closes without a height animation under reduced motion", () => {
    renderWithIntl(
      <Trace>
        <TraceCollapsible defaultOpen>
          <TraceCollapsibleTrigger>Sources</TraceCollapsibleTrigger>
          <TraceCollapsibleContent>rows</TraceCollapsibleContent>
        </TraceCollapsible>
      </Trace>,
    );
    const panel = document.querySelector('[data-slot="trace-collapsible-content"]');
    expect(panel?.className).toMatch(/motion-reduce:transition-none/);
    const chevron = screen.getByRole("button", { name: "Sources" }).querySelector('[data-slot="trace-icon"]');
    expect(chevron?.className).toMatch(/motion-reduce:transition-none/);
  });
});

describe("Table", () => {
  it("is one named scroll region that the keyboard can reach when given a label", () => {
    renderWithIntl(
      <Table scrollLabel="ตารางเว็บไซต์" containerClassName="rounded-xl border">
        <TableBody>
          <TableRow>
            <TableCell>cell</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const region = screen.getByRole("region", { name: "ตารางเว็บไซต์" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region.className).toMatch(/overflow-x-auto/);
    expect(region.className).toMatch(/rounded-xl border/);
    expect(region.className).toMatch(/focus-visible:ring-ring\b/);
    expect(region.querySelector("table")).not.toBeNull();
  });

  it("stays a plain wrapper without a label", () => {
    const { container } = renderWithIntl(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>cell</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="table-container"]')).not.toHaveAttribute("tabindex");
  });
});

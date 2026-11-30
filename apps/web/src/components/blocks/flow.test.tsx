import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { BlockActionsProvider } from "./context";
import { flowFixtures } from "./fixtures-flow";
import { renderFlow } from "./flow";
import type { BlockData } from "./types";

const fx = (k: string) => flowFixtures.find((f) => f.block.kind === k)!.block;

function setup(block: BlockData, interactive = true) {
  const ask = vi.fn();
  const view = renderWithIntl(
    <BlockActionsProvider value={{ ask, interactive }}>{renderFlow(block)}</BlockActionsProvider>,
  );
  return { ask, ...view };
}

describe("flow blocks", () => {
  it("renders every fixture and ignores foreign kinds", () => {
    for (const f of flowFixtures) {
      const { container, unmount } = setup(f.block);
      expect(container.textContent?.length).toBeGreaterThan(0);
      unmount();
    }
    expect(renderFlow({ kind: "hotline-x" } as unknown as BlockData)).toBeNull();
  });

  it("quick replies ask and lock after a pick", () => {
    const { ask } = setup(fx("quick-replies"));
    fireEvent.click(screen.getByRole("button", { name: "ต้องใช้เอกสารอะไร" }));
    expect(ask).toHaveBeenCalledWith("ต้องใช้เอกสารอะไร");
    expect(screen.getByRole("button", { name: /ไปทำที่ไหนได้บ้าง/ })).toBeDisabled();
  });

  it("is read-only when not interactive", () => {
    setup(fx("choice-picker"), false);
    expect(screen.getByRole("button", { name: "60–69" })).toBeDisabled();
  });

  it("booking confirms the chosen slot", () => {
    const { ask } = setup(fx("booking"));
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันคิว 10:00" }));
    expect(ask).toHaveBeenCalledWith("ยืนยันคิว 10:00");
  });

  it("handoff shows domain, safe link and the no-OTP line", () => {
    setup(fx("handoff"));
    expect(screen.getAllByText("bangkok.go.th").length).toBeGreaterThan(0);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("rel")).toContain("noreferrer");
    expect(screen.getByText(/ไม่ขอรหัสผ่านหรือ OTP/)).toBeInTheDocument();
  });

  it("hotline and emergency use tel: links", () => {
    const a = setup(fx("hotline"));
    expect(screen.getByRole("link")).toHaveAttribute("href", "tel:1548");
    a.unmount();
    setup(fx("emergency"));
    expect(screen.getAllByRole("link")).toHaveLength(4);
    expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", "tel:1669");
  });

  it("searching is a polite live region", () => {
    const { container } = setup(fx("searching"));
    expect(container.querySelector("[aria-live=polite]")).not.toBeNull();
    expect(container.querySelector("[data-slot=spinner]")).not.toBeNull();
  });

  it("privacy guard never renders the original", () => {
    const { container } = setup(fx("privacy-guard"));
    expect(container.textContent).toContain("1-XXXX");
    expect(container.textContent).not.toContain("67890");
  });

  it("offline retry asks again", () => {
    const { ask } = setup(fx("offline"));
    fireEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(ask).toHaveBeenCalledWith("ลองอีกครั้ง");
  });

  it("consent sends the agreed text", () => {
    const { ask } = setup(fx("consent"));
    fireEvent.click(screen.getByRole("button", { name: "ยินยอมและส่ง" }));
    expect(ask).toHaveBeenCalledWith("ยินยอมและส่ง");
  });

  it("doc reader shows fields and the not-stored line", () => {
    setup(fx("doc-reader"));
    expect(screen.getByText("1,250 บาท")).toBeInTheDocument();
    expect(screen.getByText(/ไม่ถูกเก็บไว้/)).toBeInTheDocument();
  });

  it("visual guide steps with next and back", () => {
    setup(fx("visual-guide"));
    expect(screen.getByText("ขั้นที่ 1 จาก 4")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ย้อนกลับ" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ถัดไป" }));
    expect(screen.getByText("ขั้นที่ 2 จาก 4")).toBeInTheDocument();
  });

  it("renders in English", () => {
    renderWithIntl(<BlockActionsProvider value={{ interactive: true }}>{renderFlow(fx("consent"))}</BlockActionsProvider>, "en");
    expect(screen.getByRole("button", { name: "Agree and send" })).toBeInTheDocument();
  });
});

import { act, render, screen } from "@testing-library/react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import VoiceLabPage from "./page";

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));

const params = Promise.resolve({ locale: "th" }) as never;
const searchParams = Promise.resolve({});

describe("voice lab page", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(notFound).mockReset();
  });

  it("is not found in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.mocked(notFound).mockImplementation(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    expect(() => VoiceLabPage({ params, searchParams })).toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("renders the lab in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await act(async () => {
      render(
        <Suspense fallback="loading">
          <VoiceLabPage params={params} searchParams={searchParams} />
        </Suspense>,
      );
    });
    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: "Voice lab" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "เริ่มพูด" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "พิมพ์คำถามแทน" })).toBeInTheDocument();
  });
});

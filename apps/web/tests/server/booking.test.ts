import { afterEach, describe, expect, it, vi } from "vitest";

import { POST as chat } from "@/app/api/chat/route";
import * as llmModule from "@/server/llm";

type Chunk = { type: string; [key: string]: unknown };
type Turn = { role: "user" | "assistant"; text: string };

async function send(messages: Turn[]): Promise<Chunk[]> {
  const response = await chat(
    new Request("http://test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages, locale: "th", thread_id: "t1" }),
    }),
  );
  const lines = (await response.text()).split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6));
  return lines.slice(0, -1).map((line) => JSON.parse(line) as Chunk);
}

const blockOf = (chunks: Chunk[]) => chunks.find((chunk) => chunk.type === "data-block")?.data as { kind: string; [key: string]: unknown };
const textOf = (chunks: Chunk[]) => chunks.filter((chunk) => chunk.type === "text-delta").map((chunk) => String(chunk.delta)).join("");

afterEach(() => vi.restoreAllMocks());

describe("simulated queue booking through /api/chat", () => {
  it("books, asks consent and says plainly nothing was booked, without a model call", async () => {
    const getLlm = vi.spyOn(llmModule, "getLlm");
    const ask = "อยากจองคิวที่ สำนักงานเขตบางนา";

    const pick = await send([{ role: "user", text: ask }]);
    const booking = blockOf(pick);
    expect(booking).toMatchObject({ kind: "booking", office: "สำนักงานเขตบางนา", mock: true });
    expect(textOf(pick)).toContain("จำลอง");
    const slot = (booking.slots as string[])[1];

    const history: Turn[] = [
      { role: "user", text: ask },
      { role: "assistant", text: textOf(pick) },
      { role: "user", text: `ยืนยันคิว ${slot}` },
    ];
    const consent = blockOf(await send(history));
    expect(consent).toMatchObject({ kind: "consent", to: "สำนักงานเขตบางนา" });
    expect(consent.fields).toContain("เบอร์โทรศัพท์");

    const asked = [...history, { role: "assistant" as const, text: "ก่อนส่งคำขอจอง" }];
    const done = blockOf(await send([...asked, { role: "user", text: "ยินยอมและส่ง" }]));
    expect(done).toMatchObject({ kind: "callout", tone: "success" });
    expect(done.text).toContain(slot);
    expect(done.text).toContain("ยังไม่ได้จองกับสำนักงานเขตจริง");

    const declined = blockOf(await send([...asked, { role: "user", text: "ไม่ส่ง" }]));
    expect(declined).toMatchObject({ kind: "callout", tone: "info" });
    expect(declined.text).toContain("ไม่ได้ส่งข้อมูล");

    expect(getLlm).not.toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { POST as chat } from "@/app/api/chat/route";
import * as llmModule from "@/server/llm";
import { fakeEmbedding, type Llm } from "@/server/llm";

type Chunk = { type: string; [key: string]: unknown };

const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(32).fill(0)]).toString("base64")}`;

async function send(text: string): Promise<{ status: number; chunks: Chunk[]; raw: string }> {
  const response = await chat(
    new Request("http://test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", text, image: JPEG }], locale: "th", thread_id: "t1" }),
    }),
  );
  const raw = await response.text();
  const chunks = raw
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as Chunk);
  return { status: response.status, chunks, raw };
}

const blockOf = (chunks: Chunk[], kind: string) =>
  chunks.find((chunk) => chunk.type === "data-block" && (chunk.data as { kind: string }).kind === kind)?.data as
    | Record<string, unknown>
    | undefined;

afterEach(() => vi.restoreAllMocks());

describe("POST /api/chat with a document photo", () => {
  it("answers with a labelled sample in demo mode, and logs no text", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => void logged.push(String(line)));
    const { status, chunks } = await send("จดหมายลับเฉพาะการทดสอบ");
    expect(status).toBe(200);
    expect(blockOf(chunks, "doc-reader")).toMatchObject({ kind: "doc-reader", mock: true, photo: false });
    expect(blockOf(chunks, "quick-replies")).toBeDefined();
    const text = chunks.filter((chunk) => chunk.type === "text-delta").map((chunk) => chunk.delta).join("");
    expect(text).toContain("โหมดสาธิต");
    const line = JSON.parse(logged.find((entry) => entry.includes('"event":"chat"')) ?? "{}") as { intent?: string; stages?: object };
    expect(line.intent).toBe("document");
    expect(Object.keys(line.stages ?? {})).toContain("vision_ms");
    expect(logged.join("\n")).not.toContain("จดหมายลับ");
    expect(logged.join("\n")).not.toContain("base64");
  });

  it("never echoes an ID or account number the model read off the page", async () => {
    let sawImage = false;
    const reader: Llm = {
      name: "openai",
      object: (input) => {
        sawImage = input.image?.mediaType === "image/jpeg";
        return Promise.resolve({
          kind: "government",
          title: "ใบแจ้งค่าปรับ",
          agency: "กองบังคับการตำรวจจราจร",
          fields: [
            { label: "จาก", value: "กองบังคับการตำรวจจราจร" },
            { label: "เลขบัตร", value: "1 2345 67890 12 3" },
            { label: "ยอด", value: "500 บาท" },
          ],
          due_date: "15 ธ.ค. 2569",
          explanation: "ผู้ถือบัตร 1234567890123 ต้องชำระค่าปรับ โอนเข้าบัญชี 123-4-56789-0",
          follow_ups: ["จ่ายค่าปรับที่ไหน"],
        } as never);
      },
      async *text() {},
      embed: (text) => Promise.resolve(fakeEmbedding(text, 1024)),
    };
    vi.spyOn(llmModule, "getLlm").mockReturnValue(reader);
    const { chunks, raw } = await send("ต้องทำอะไร");
    expect(sawImage).toBe(true);
    expect(blockOf(chunks, "doc-reader")?.fields).toEqual([
      { label: "จาก", value: "กองบังคับการตำรวจจราจร" },
      { label: "ยอด", value: "500 บาท" },
    ]);
    expect(raw).not.toMatch(/1\s?2345\s?67890|56789/);
    // The deadline is said plainly even though the model's explanation left it out.
    expect(raw).toContain("15 ธ.ค. 2569");
  });
});

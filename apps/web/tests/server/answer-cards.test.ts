import { afterEach, describe, expect, it, vi } from "vitest";

import { POST as chat } from "@/app/api/chat/route";
import { query, vectorLiteral } from "@/server/db";
import { type CardsDraft, cardsSchema } from "@/server/enrich";
import { INTENT_INSTRUCTIONS } from "@/server/intent";
import * as llmModule from "@/server/llm";
import { fakeEmbedding } from "@/server/llm";
import { tokenize } from "@/server/thai";

const QUESTION = "แจ้งย้ายเข้าต้องทำภายในกี่วัน ค่าปรับเท่าไหร่";
const PAGE = "การแจ้งย้ายเข้า ต้องแจ้งที่สำนักงานเขตภายใน 15 วัน นับแต่วันย้ายเข้า หากเกินกำหนดมีค่าปรับไม่เกิน 1,000 บาท";

async function addPage(url: string, text: string) {
  await query("insert into domains (domain, tier, status, name_th, scope, crawl_tier) values ('example.go.th','T1','active','สำนักงานเขตตัวอย่าง','bangkok','A')");
  await query("insert into pages (url, domain, status) values ($1,'example.go.th','indexed')", [url]);
  const [document] = await query<{ id: string }>(
    `insert into documents (page_url, domain, canonical_url, title, content_hash, fetched_at, scope, kind)
     values ($1,'example.go.th',$1,'การแจ้งย้ายที่อยู่','hash',now(),'bangkok','service_info') returning id`,
    [url],
  );
  await query(
    `insert into chunks (document_id, ordinal, heading_path, text, token_count, embedding, tsv)
     values ($1,0,'การแจ้งย้าย',$2,20,$3::vector,to_tsvector('simple',$4))`,
    [document.id, text, vectorLiteral(fakeEmbedding(text, 1024)), tokenize(text).join(" ").toLowerCase()],
  );
}

/** A model that routes to `ask`, answers with a citation, and proposes the given cards. */
function mockModel(cards: Partial<CardsDraft>) {
  const empty = Object.fromEntries(Object.keys(cardsSchema.shape).map((key) => [key, null]));
  vi.spyOn(llmModule, "getLlm").mockReturnValue({
    name: "openai",
    object: ({ instructions }) =>
      Promise.resolve(
        instructions === INTENT_INSTRUCTIONS
          ? { intent: "ask", confidence: 1, query_th: QUESTION, district_mention: null, agency_hint: null, scope_hint: "bangkok", case_id_mention: null }
          : { ...empty, ...cards },
      ) as never,
    async *text() {
      yield "ต้องแจ้งย้ายเข้าภายใน 15 วัน หากเกินมีค่าปรับไม่เกิน 1,000 บาท [1]";
    },
    embed: (text) => Promise.resolve(fakeEmbedding(text, 1024)),
  });
}

async function blocks(): Promise<{ id: string; data: { kind: string } }[]> {
  const response = await chat(
    new Request("http://test/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", text: QUESTION }], locale: "th", thread_id: "t1" }),
    }),
  );
  return (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)) as { type: string; id: string; data: { kind: string } })
    .filter((chunk) => chunk.type === "data-block");
}

afterEach(() => vi.restoreAllMocks());

describe("answer cards", () => {
  it("adds a backed card after the answer and before the follow-up chips, and drops one with an invented amount", async () => {
    await addPage("https://example.go.th/move", PAGE);
    const fine = { label: "ค่าปรับ ถ้าเกิน 15 วัน", value: "ไม่เกิน 1,000 บาท", kind: "fine" as const };
    const fee = { label: "ค่าธรรมเนียม", value: "ไม่เสีย", kind: "fee" as const };
    mockModel({ fees: { items: [fee, fine], total: { label: "ต้องเตรียม (ยื่นตรงเวลา)", value: "0 บาท" } } });
    const ids = (await blocks()).map((block) => block.id);
    expect(ids.indexOf("block-fees")).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf("block-fees")).toBeLessThan(ids.indexOf("block-quick-replies"));

    mockModel({ fees: { items: [{ ...fine, value: "500 บาท" }], total: { label: "ต้องเตรียม", value: "500 บาท" } } });
    expect((await blocks()).map((block) => block.id)).not.toContain("block-fees");
  });
});

/** Live lookup on official sites when the index cannot answer (decision 20). The web is stubbed. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { answer, type AnswerChunk } from "@/server/answer";
import { query, vectorLiteral } from "@/server/db";
import { keywordIntent } from "@/server/intent";
import { fakeEmbedding, type Llm, type Turn } from "@/server/llm";
import { tokenize } from "@/server/thai";

const LIVE_URL = "https://www.dep.go.th/th/disabled-person-id-card";
const LIVE_HTML = `<html><head><title>บัตรประจำตัวคนพิการ</title></head><body><main>
  <p>การขอมีบัตรประจำตัวคนพิการครั้งแรก ใช้บัตรประชาชน ทะเบียนบ้าน และเอกสารรับรองความพิการจากแพทย์ ยื่นได้ที่ศูนย์บริการคนพิการจังหวัด</p>
  <p>ถ้าคนพิการไม่ได้ไปยื่นเอง ให้เตรียมรูปถ่ายขนาด 1 นิ้ว จำนวน 2 รูป และบัตรประชาชนกับทะเบียนบ้านของผู้ดูแลที่ยื่นแทน บัตรมีอายุ 8 ปีนับจากวันออกบัตร</p>
</main></body></html>`;

async function addPage(url: string, text: string) {
  await query("insert into domains (domain, tier, status, name_th, scope, crawl_tier) values ('example.go.th','T1','active','สำนักงานเขตตัวอย่าง','bangkok','A') on conflict do nothing");
  await query("insert into pages (url, domain, status) values ($1,'example.go.th','indexed')", [url]);
  const [document] = await query<{ id: string }>(
    `insert into documents (page_url, domain, canonical_url, title, content_hash, fetched_at, scope, kind)
     values ($1,'example.go.th',$1,'หน้าอื่น',$2,now(),'bangkok','service_info') returning id`,
    [url, `hash-${url}`],
  );
  await query(
    `insert into chunks (document_id, ordinal, heading_path, text, token_count, embedding, tsv)
     values ($1,0,null,$2,20,$3::vector,to_tsvector('simple',$4))`,
    [document.id, text, vectorLiteral(fakeEmbedding(text, 1024)), tokenize(text).join(" ").toLowerCase()],
  );
}

/** The model answers from its own knowledge unless the prompt holds the live page, which it then cites. */
function browsingLlm(found: string[], calls: Turn[][]): Llm {
  return {
    name: "openai",
    object: () => Promise.reject(new Error("not used")),
    async *text({ messages }) {
      calls.push(messages);
      if (messages.at(-1)?.content.includes("ศูนย์บริการคนพิการจังหวัด")) {
        yield "ใช้บัตรประชาชน ทะเบียนบ้าน ";
        yield "และเอกสารรับรองความพิการ [1]";
        return;
      }
      yield "GENE";
      yield "RAL:\nติดต่อศูนย์บริการคนพิการ";
      yield "ใกล้บ้าน";
    },
    embed: (text) => Promise.resolve(fakeEmbedding(text, 1024)),
    searchWeb: () => Promise.resolve(found.map((url) => ({ url, title: null }))),
  };
}

function stubWeb() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/robots.txt")) {
      return new Response("", { status: 404 });
    }
    const response = new Response(LIVE_HTML, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    Object.defineProperty(response, "url", { value: url });
    return response;
  });
}

async function run(llm: Llm, question = "ทำบัตรคนพิการ ต้องใช้อะไร") {
  const chunks: AnswerChunk[] = [];
  await answer({ llm, intent: { ...keywordIntent(question), intent: "ask" }, question, history: [], locale: "th" }, (chunk) => chunks.push(chunk));
  const meta = chunks.find((chunk) => chunk.type === "data-answer");
  return {
    text: chunks.flatMap((chunk) => (chunk.type === "text-delta" ? [chunk.delta] : [])).join(""),
    guidance: chunks.flatMap((chunk) => (chunk.type === "data-guidance" ? [chunk.data.text] : [])).at(-1),
    data: meta?.type === "data-answer" ? meta.data : undefined,
  };
}

afterEach(() => vi.restoreAllMocks());

describe("live lookup", () => {
  it("answers from an official page read live when the index has nothing", async () => {
    stubWeb();
    const calls: Turn[][] = [];
    const { text, guidance, data } = await run(browsingLlm([LIVE_URL], calls));
    expect(calls).toHaveLength(1);
    expect(text).toBe("ใช้บัตรประชาชน ทะเบียนบ้าน และเอกสารรับรองความพิการ [1]");
    expect(guidance).toBeUndefined();
    expect(data?.citations.map((citation) => [citation.url, citation.source_type])).toEqual([[LIVE_URL, "thai_gov"]]);
  });

  it("drops the reply it started from index pages that did not answer, and answers from the live page", async () => {
    await addPage("https://example.go.th/other", "บัตรคนพิการ ต้องใช้อะไร ประกาศรับสมัครงานของสำนักงานเขต");
    stubWeb();
    const calls: Turn[][] = [];
    const { text, guidance, data } = await run(browsingLlm([LIVE_URL], calls));
    expect(calls).toHaveLength(2);
    expect(calls[0].at(-1)?.content).toContain("ประกาศรับสมัครงาน");
    expect(text).toContain("[1]");
    expect(guidance).toBeUndefined();
    expect(data?.citations.map((citation) => citation.url)).toEqual([LIVE_URL]);
  });

  it("keeps the held reply, whole, when the lookup finds nothing official", async () => {
    await addPage("https://example.go.th/other", "บัตรคนพิการ ต้องใช้อะไร ประกาศรับสมัครงานของสำนักงานเขต");
    stubWeb();
    const calls: Turn[][] = [];
    const { text, guidance, data } = await run(browsingLlm(["https://example.com/not-official"], calls));
    expect(calls).toHaveLength(1);
    expect(text).toBe("");
    expect(guidance).toBe("ติดต่อศูนย์บริการคนพิการใกล้บ้าน");
    expect(data?.citations).toEqual([]);
  });

  it("does not look live when LIVE_BROWSE=off", async () => {
    process.env.LIVE_BROWSE = "off";
    try {
      const calls: Turn[][] = [];
      const search = vi.fn(() => Promise.resolve([]));
      const { guidance } = await run({ ...browsingLlm([LIVE_URL], calls), searchWeb: search });
      expect(search).not.toHaveBeenCalled();
      expect(guidance).toBe("ติดต่อศูนย์บริการคนพิการใกล้บ้าน");
    } finally {
      delete process.env.LIVE_BROWSE;
    }
  });
});

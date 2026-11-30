import { describe, expect, it } from "vitest";

import type { Llm } from "@/server/llm";
import { clarifyText, isPlanReply, makePlan, mergeHits } from "@/server/plan";
import type { Hit } from "@/server/retrieve";

function hit(id: number): Hit {
  return {
    chunkId: id,
    documentId: id,
    text: "t",
    headingPath: null,
    url: `https://example.go.th/${id}`,
    title: null,
    domain: "example.go.th",
    district: null,
    scope: "national",
    fetchedAt: new Date(0),
    agencyId: null,
    tier: "official",
    sourceType: "thai_gov",
    nameTh: null,
    nameEn: null,
    nameEnSource: null,
    similarity: 0.5,
    score: 0.5,
  };
}

describe("isPlanReply", () => {
  it("recognises the Thai and English leads in the last assistant turn", () => {
    expect(isPlanReply([{ role: "user", content: "แม่ป่วย" }, { role: "assistant", content: "ขอถามก่อนวางแผน: แม่ใช้สิทธิอะไร" }])).toBe(true);
    expect(isPlanReply([{ role: "assistant", content: "Before I plan this: which scheme?" }])).toBe(true);
    expect(isPlanReply([{ role: "assistant", content: "ปัญหาอยู่ในเขตไหน" }])).toBe(false);
    expect(isPlanReply([])).toBe(false);
  });
});

describe("clarifyText", () => {
  it("prefixes the question with the lead", () => {
    expect(clarifyText("th", "สิทธิอะไร")).toBe("ขอถามก่อนวางแผน: สิทธิอะไร");
    expect(clarifyText("en", "Which scheme?")).toBe("Before I plan this: Which scheme?");
  });
});

describe("mergeHits", () => {
  it("takes up to 3 per task in task order, drops repeats, caps at 15 without crowding out the last task", () => {
    const merged = mergeHits([[hit(1), hit(2), hit(3), hit(4)], [hit(2), hit(5)], []]);
    expect(merged.hits.map((h) => h.chunkId)).toEqual([1, 2, 3, 5]);
    expect(merged.taskOf).toEqual([0, 0, 0, 1]);
    const many = mergeHits(Array.from({ length: 6 }, (_, t) => [1, 2, 3].map((k) => hit(t * 10 + k))));
    expect(many.hits).toHaveLength(15);
    expect(new Set(many.taskOf).size).toBe(6);
  });
});

describe("makePlan", () => {
  const llm = (result: unknown): Llm => ({ name: "openai", object: () => Promise.resolve(result as never), text: async function* () {}, embed: () => Promise.resolve([]) });
  const tasks = [{ label: "สิทธิรักษา", query_th: "สิทธิผู้ป่วยติดเตียง บัตรทอง" }, { label: "บัตรคนพิการ", query_th: "ทำบัตรคนพิการ" }];

  it("never asks twice", async () => {
    const plan = await makePlan({ llm: llm({ clarify: { question: "สิทธิอะไร", options: ["บัตรทอง"] }, tasks }), question: "ไม่แน่ใจ", history: [{ role: "user", content: "แม่ป่วย" }, { role: "assistant", content: "ขอถามก่อนวางแผน: สิทธิอะไร" }], locale: "th" });
    expect(plan?.clarify).toBeNull();
    expect(plan?.tasks).toHaveLength(2);
  });

  it("returns null with fewer than 2 tasks or on a model error", async () => {
    expect(await makePlan({ llm: llm({ clarify: null, tasks: tasks.slice(0, 1) }), question: "q", history: [], locale: "th" })).toBeNull();
    const failing = { ...llm(null), object: () => Promise.reject(new Error("x")) };
    expect(await makePlan({ llm: failing, question: "q", history: [], locale: "th" })).toBeNull();
  });

  it("drops blank tasks and options, and a blank question is no question", async () => {
    const blank = [...tasks, { label: " ", query_th: "x" }, { label: "y", query_th: "" }];
    const plan = await makePlan({ llm: llm({ clarify: { question: "  ", options: ["บัตรทอง"] }, tasks: blank }), question: "แม่ป่วย", history: [], locale: "th" });
    expect(plan?.clarify).toBeNull();
    expect(plan?.tasks).toEqual(tasks);
    const kept = await makePlan({ llm: llm({ clarify: { question: "สิทธิอะไร", options: ["บัตรทอง", " "] }, tasks }), question: "แม่ป่วย", history: [], locale: "th" });
    expect(kept?.clarify?.options).toEqual(["บัตรทอง"]);
    expect(await makePlan({ llm: llm({ clarify: null, tasks: [tasks[0], { label: "", query_th: "" }] }), question: "q", history: [], locale: "th" })).toBeNull();
  });

  it("keeps a clarify question on the first turn and caps tasks at 6", async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ label: `l${i}`, query_th: `q${i}` }));
    const plan = await makePlan({ llm: llm({ clarify: { question: "สิทธิอะไร", options: ["บัตรทอง"] }, tasks: many }), question: "แม่ป่วย", history: [], locale: "th" });
    expect(plan?.clarify?.question).toBe("สิทธิอะไร");
    expect(plan?.tasks).toHaveLength(6);
  });
});

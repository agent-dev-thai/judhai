// @vitest-environment node
/**
 * The stage demo, run for real (model and index from the environment). Run it before going on stage:
 *   set -a; . ../../.env; set +a; DEMO_LIVE=on DEMO_RUNS=3 npx vitest run --project unit --silent=false src/server/demo.live.test.ts
 * Each run prints the plan, so a weak one can be read, and checks the points the demo leans on.
 */
import { describe, expect, it } from "vitest";

import { runChat } from "@/server/chat-fold";

const live = process.env.DEMO_LIVE === "on";
const runs = Number(process.env.DEMO_RUNS ?? 1);

type Part = { type: string; text?: string; url?: string; data?: { kind?: string; question?: string; options?: string[] } };
type Reply = { official: string; urls: string[] };

function body(messages: { role: "user" | "assistant"; text: string }[]) {
  return { messages, locale: "th" as const, thread_id: "T-demo-live", context: {} };
}

/** The stage script: the situation, the playbook's question, the chosen option, then the plan. */
async function stage(situation: string, option: string): Promise<Reply> {
  const first = (await runChat(body([{ role: "user", text: situation }]))).parts as Part[];
  const clarify = first.find((part) => part.type === "data-clarify")?.data;
  expect(clarify?.question).toMatch(/^ขอถามก่อนวางแผน/);
  expect(clarify?.options).toContain(option);

  const started = Date.now();
  const second = (
    await runChat(
      body([
        { role: "user", text: situation },
        { role: "assistant", text: clarify!.question! },
        { role: "user", text: option },
      ]),
    )
  ).parts as Part[];
  const text = second
    .filter((part) => part.type === "text" || part.type === "data-guidance")
    .map((part) => part.text ?? JSON.stringify(part.data))
    .join("\n");
  const official = second
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
  const urls = second.filter((part) => part.type === "source-url").map((part) => part.url!);
  console.log(`--- ${Date.now() - started} ms ---\n${text}\n--- sources ---\n${urls.join("\n")}`);
  return { official, urls };
}

const agencies = (urls: string[]) => new Set(urls.map((url) => new URL(url).hostname)).size;
const rounds = Array.from({ length: runs }, (_, run) => run + 1);

describe.skipIf(!live)("stage demo (live)", () => {
  it.each(rounds)(
    "run %i: stroke parent coming home",
    async () => {
      const { official, urls } = await stage("แม่ป่วยเส้นเลือดสมอง ใกล้ออกจาก รพ. ต้องดูแลที่บ้าน ต้องทำอะไรบ้าง", "บัตรทอง");
      const checks = {
        // The demo's key line, in the cited part (not the general guidance after it).
        carerOnCard: official.split("\n").some((line) => ["ชื่อ", "ผู้ดูแล", "บัตร", "ลดหย่อน"].every((word) => line.includes(word))),
        haveReady: /\*\*เตรียมไว้\*\*/.test(official),
        depCited: urls.some((url) => url.includes("dep.go.th")),
        agencies: agencies(urls),
      };
      console.log(checks);
      expect(checks.carerOnCard).toBe(true);
      expect(checks.haveReady).toBe(true);
      expect(checks.depCited).toBe(true);
      expect(checks.agencies).toBeGreaterThanOrEqual(3);
    },
    180_000,
  );

  it.each(rounds)(
    "run %i: father died",
    async () => {
      const { official, urls } = await stage("พ่อเสียชีวิตที่โรงพยาบาลเมื่อคืน ต้องทำอะไรบ้าง", "ประกันสังคม");
      const checks = {
        deathCertificate: /มรณบัตร/.test(official),
        administrator: /ผู้จัดการมรดก/.test(official),
        haveReady: /\*\*เตรียมไว้\*\*/.test(official),
        ssoCited: urls.some((url) => url.includes("info.go.th")),
        agoCited: urls.some((url) => url.includes("ago.go.th")),
        agencies: agencies(urls),
      };
      console.log(checks);
      expect(checks.deathCertificate).toBe(true);
      expect(checks.administrator).toBe(true);
      expect(checks.haveReady).toBe(true);
      expect(checks.agencies).toBeGreaterThanOrEqual(3);
    },
    180_000,
  );
});

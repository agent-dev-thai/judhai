"use client";

import { BlockActionsProvider, BlockView } from "@/components/blocks";
import type { BlockData } from "@/components/blocks";

const answer: BlockData[] = [
  { kind: "text", text: "ไม่ต้องแจ้งความค่ะ ทำบัตรใหม่ได้ใน 3 ขั้นตอน" },
  {
    kind: "steps",
    steps: [
      { title: "ไม่ต้องแจ้งความ", detail: "แจ้งบัตรหายที่สำนักทะเบียนได้เลย" },
      { title: "ยื่นภายใน 60 วัน", detail: "สำนักงานเขตหรืออำเภอใดก็ได้" },
      { title: "ค่าธรรมเนียม 100 บาท", detail: "จ่ายตอนยื่นคำขอ" },
    ],
  },
  { kind: "callout", tone: "warning", text: "ถ้าบัตรถูกขโมย ควรแจ้งความด้วย" },
  { kind: "sources", sources: [{ title: "การทำบัตรประชาชนกรณีบัตรหาย", url: "https://www.bora.dopa.go.th/", agency: "กรมการปกครอง" }] },
  { kind: "actions" },
  { kind: "location-request" },
  { kind: "quick-replies", options: ["ต้องใช้เอกสารอะไร", "ให้คนอื่นไปแทนได้ไหม"] },
];

/** One whole chat answer composed of blocks (design sheet C·0): user pill, then the blocks in a 14px column. */
export function AnswerComposition() {
  return (
    <div className="mx-auto w-full max-w-[720px] px-4 py-6">
      <BlockActionsProvider value={{ interactive: true, ask: () => {}, shareLocation: () => {} }}>
        <div className="flex flex-col gap-3.5 rounded-3xl bg-[#fafafa] p-4 dark:bg-card/40">
          <div className="max-w-[80%] self-end rounded-3xl bg-[#efeff1] px-[18px] py-3 text-base leading-normal dark:bg-muted">
            บัตรประชาชนหาย ทำไงดี
          </div>
          {answer.map((block, i) => (
            <BlockView key={i} block={block} />
          ))}
        </div>
      </BlockActionsProvider>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";

import { Composer } from "@/components/chat/composer";
import { ComposerVoice } from "@/components/chat/composer-voice";
import { ChatMessageList, ChatTitle } from "@/components/chat/message-list";
import type { BlockData } from "@/components/blocks";
import type { ChatMessage } from "@/lib/chat-types";

export type DemoCase = "id-card" | "welfare" | "not-found" | "emergency" | "derived";

const block = (id: string, data: BlockData): ChatMessage["parts"][number] => ({ type: "data-block", id, data });
const text = (value: string): ChatMessage["parts"][number] => ({ type: "text", text: value });
const user = (id: string, value: string, spoken = false): ChatMessage => ({
  id,
  role: "user",
  parts: [
    text(value),
    ...(spoken
      ? [{ type: "data-spoken" as const, data: { lines: [], general: false, done: true } }]
      : []),
  ],
});

const ID_STEPS: Extract<BlockData, { kind: "steps" }>["steps"] = [
  { title: "ไม่ต้องแจ้งความ", detail: "แจ้งบัตรหายกับเจ้าหน้าที่ที่สำนักทะเบียนได้เลย" },
  { title: "ยื่นภายใน 60 วัน", detail: "สำนักงานเขต อำเภอ หรือเทศบาลไหนก็ได้" },
  { title: "เอกสารที่มีรูปถ่าย", detail: "เช่น ใบขับขี่ พาสปอร์ต ถ้าไม่มี พาเจ้าบ้านไปรับรอง" },
  { title: "ค่าธรรมเนียม 100 บาท", detail: "จ่ายที่สำนักทะเบียนตอนยื่นคำขอ" },
];

const source = (agency: string, title: string) => ({ agency, title, url: "https://example.gov.th/" });

const ID_CARD: ChatMessage[] = [
  user("u1", "บัตรประชาชนหาย ทำไงดี"),
  {
    id: "a1",
    role: "assistant",
    parts: [
      text("ไม่ต้องกังวลค่ะ ทำบัตรใหม่ได้ใน 4 ขั้นตอน"),
      block("b1", { kind: "steps", steps: ID_STEPS }),
      block("b2", { kind: "callout", tone: "warning", text: "ถ้าบัตรถูกขโมย ควรแจ้งความด้วย กันคนแอบเอาไปใช้" }),
      block("b3", { kind: "sources", sources: [source("กรมการปกครอง", "ทำบัตรประชาชนใหม่")] }),
      block("b4", { kind: "actions" }),
    ],
  },
];

const FOLLOW_UP: ChatMessage = {
  id: "a2",
  role: "assistant",
  parts: [text("ให้ช่วยหาที่ทำบัตรใกล้คุณไหมคะ"), block("b5", { kind: "location-request" })],
};
const HOTLINE: ChatMessage = {
  id: "a3",
  role: "assistant",
  parts: [block("b6", { kind: "hotline", name: "สายด่วนกรมการปกครอง", number: "1548", intro: "อยากคุยกับเจ้าหน้าที่" })],
};

/** What the kit's chat boards show after the user shares a location: the request is replaced by the places found. */
const SHARED: ChatMessage[] = [
  user("u2", "ใช้ตำแหน่งตอนนี้"),
  {
    id: "a4",
    role: "assistant",
    parts: [
      text("เจอ 2 แห่งใกล้คุณค่ะ"),
      block("b7", {
        kind: "map-list",
        places: [
          { id: "mochit", name: "จุดบริการด่วน สถานีหมอชิต", hours: "ถึง 20:00 · เปิดเสาร์–อาทิตย์", open: true, distanceKm: 1.2 },
          { id: "chatuchak", name: "สำนักงานเขตจตุจักร", hours: "วันทำการ 08:30–15:30", open: false, distanceKm: 2.8 },
        ],
      }),
      block("b8", { kind: "sources", sources: [source("กรุงเทพมหานคร", "สำนักงานเขต")] }),
    ],
  },
];

const WELFARE: ChatMessage[] = [
  user("u1", "ผู้สูงอายุได้สวัสดิการอะไรบ้าง", true),
  {
    id: "a1",
    role: "assistant",
    parts: [
      text("ผู้ที่อายุ 60 ปีขึ้นไป มีสิทธิหลักๆ แบบนี้ค่ะ"),
      block("b1", {
        kind: "steps",
        numbered: false,
        steps: [
          { title: "เบี้ยยังชีพรายเดือน", detail: "600–1,000 บาท ยิ่งอายุมาก ยิ่งได้มาก" },
          { title: "รักษาพยาบาล", detail: "ใช้สิทธิบัตรทองที่โรงพยาบาลรัฐ" },
          { title: "กองทุนผู้สูงอายุ", detail: "กู้ยืมไปประกอบอาชีพ ไม่มีดอกเบี้ย" },
          { title: "ส่วนลดค่าเดินทาง", detail: "เช่น รถไฟฟ้า MRT ลดครึ่งราคา" },
        ],
      }),
      block("b3", { kind: "sources", sources: [source("กรมกิจการผู้สูงอายุ", "สวัสดิการผู้สูงอายุ")] }),
      block("b4", { kind: "actions" }),
    ],
  },
];

const answerPart = (notFound: boolean, withCitation = false): ChatMessage["parts"][number] => ({
  type: "data-answer",
  data: {
    answer_id: "demo",
    not_found: notFound,
    refused: false,
    as_of: notFound ? null : "2026-11-20",
    translated: false,
    citations: withCitation
      ? [
          {
            source_id: "1",
            url: "https://example.gov.th/id",
            title: "ทำบัตรประชาชนใหม่",
            domain: "example.gov.th",
            trust_tier: "T1",
            agency: { id: "dopa", name: "กรมการปกครอง" },
            fetched_at: "2026-11-20T03:00:00Z",
            is_stale: false,
          },
        ]
      : [],
  },
});

/** Replies as the server sends them (text, source-url, data-answer): the client derives the blocks. */
const NOT_FOUND: ChatMessage[] = [
  user("u1", "ขอใบรับรองการเลี้ยงนกแก้ว"),
  {
    id: "a1",
    role: "assistant",
    parts: [
      text("hidden"),
      block("h1", { kind: "hotline", name: "สายด่วนสำนักงานเขต", number: "1555" }),
      answerPart(true),
    ],
  },
];
const EMERGENCY: ChatMessage[] = [
  user("u1", "มีคนหมดสติ ทำยังไง"),
  {
    id: "a1",
    role: "assistant",
    parts: [
      text("โทรขอความช่วยเหลือทันทีค่ะ"),
      block("e1", {
        kind: "emergency",
        lines: [
          { number: "1669", text: "เหตุฉุกเฉินทางการแพทย์" },
          { number: "191", text: "แจ้งเหตุด่วนเหตุร้าย" },
        ],
        reassure: "ใจเย็นๆ ค่ะ ความช่วยเหลือกำลังไป",
      }),
    ],
  },
];
const DERIVED: ChatMessage[] = [
  user("u1", "บัตรประชาชนหาย ทำไงดี", true),
  {
    id: "a1",
    role: "assistant",
    parts: [
      text(
        "ทำบัตรใหม่ได้ 3 ขั้นตอนค่ะ\n\n1. **ไม่ต้องแจ้งความ** แจ้งบัตรหายที่สำนักทะเบียนได้เลย\n2. **ยื่นภายใน 60 วัน** สำนักงานเขตไหนก็ได้\n3. **ค่าธรรมเนียม 100 บาท** จ่ายตอนยื่นคำขอ [1]\n\nเตรียมเอกสารที่มีรูปถ่ายไปด้วยนะคะ",
      ),
      { type: "source-url", sourceId: "1", url: "https://example.gov.th/id", title: "ทำบัตรประชาชนใหม่" },
      answerPart(false, true),
    ],
  },
];

const TITLES: Record<DemoCase, string> = {
  "id-card": "บัตรประชาชนหาย",
  welfare: "สวัสดิการผู้สูงอายุ",
  "not-found": "ไม่พบข้อมูล",
  emergency: "เหตุฉุกเฉิน",
  derived: "บัตรประชาชนหาย",
};

/** Static boards of the ถามรัฐ kit (03, 05, 08), rendered through the real message list and composer. Dev only. */
export function ChatDemo({ caseId, big }: { caseId: DemoCase; big: boolean }) {
  const [shared, setShared] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!big) return;
    document.documentElement.dataset.textSize = "large";
    window.dispatchEvent(new Event("bkk:text-size"));
    return () => {
      delete document.documentElement.dataset.textSize;
      window.dispatchEvent(new Event("bkk:text-size"));
    };
  }, [big]);

  // The boards open at the top of the thread; only sharing the location scrolls to the end.
  useEffect(() => {
    if (shared) return;
    const reset = () => document.querySelector("[data-slot=message-scroller-viewport]")?.scrollTo({ top: 0 });
    const timers = [50, 300, 800].map((ms) => window.setTimeout(reset, ms));
    return () => timers.forEach(window.clearTimeout);
  }, [shared, caseId]);

  const messages =
    caseId === "welfare"
      ? WELFARE
      : caseId === "not-found"
        ? NOT_FOUND
        : caseId === "emergency"
          ? EMERGENCY
          : caseId === "derived"
            ? DERIVED
            : shared
        ? [...ID_CARD, { ...FOLLOW_UP, parts: [FOLLOW_UP.parts[0]] }, ...SHARED, HOTLINE]
        : [...ID_CARD, FOLLOW_UP, HOTLINE];

  return (
    <div data-chat-shell className="flex min-h-0 w-full flex-1 flex-col">
      <ChatTitle>{TITLES[caseId]}</ChatTitle>
      <ChatMessageList
        messages={messages}
        status="ready"
        autoScroll={shared}
        allInteractive
        onShareLocation={() => setShared(true)}
      />
      <Composer
        value={draft}
        onChange={setDraft}
        onSubmit={() => setDraft("")}
        labels={{ input: "พิมพ์คำถาม", placeholder: "ถามต่อได้เลย", send: "ส่ง", stop: "หยุด" }}
        extra={<ComposerVoice forceShow />}
      />
    </div>
  );
}

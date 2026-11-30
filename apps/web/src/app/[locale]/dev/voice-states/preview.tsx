"use client";

import type { ChatMessage, SpokenLine } from "@/lib/chat-types";
import { initialVoiceState, type VoiceState } from "@/components/voice/voice-machine";
import { VoiceView } from "@/components/voice/voice-view";

const line = (text: string, kind: SpokenLine["kind"] = "body"): SpokenLine => ({ text, sig: "x", kind });
const LINES = [
  line("ไม่ต้องแจ้งความค่ะ"),
  line("ยื่นทำบัตรใหม่ที่สำนักงานเขตใดก็ได้ ภายใน 60 วัน ค่าธรรมเนียม 100 บาท"),
  line("ต้องการให้ช่วยหาที่ใกล้คุณไหมคะ"),
  line("กรมการปกครอง", "closing"),
];
const QUESTION = "บัตรประชาชนหาย ต้องทำอย่างไรบ้าง";

function build(name: string): VoiceState {
  const base = initialVoiceState(true);
  const turn = { ...base, heard: QUESTION };
  switch (name) {
    case "intro":
      return initialVoiceState(false);
    case "warming":
      return { ...base, phase: "warming" };
    case "idle":
      return { ...turn, phase: "idle", lines: LINES, answer: { id: "a", written: "", report: false, choices: [] } };
    case "listening":
      return { ...base, phase: "listening", ready: true };
    case "heard":
      return { ...turn, phase: "heard" };
    case "thinking":
      return { ...turn, phase: "thinking", committed: true, filler: "none" };
    case "error":
      return { ...base, phase: "error", error: "permission" };
    default:
      return { ...turn, phase: "speaking", committed: true, lines: LINES, current: LINES.length - 1, queued: LINES.length };
  }
}

const EARLIER: ChatMessage[] = [];

export function Preview({ state, width }: { state: string; width?: number }) {
  return (
    <div className="mx-auto flex min-h-0 flex-1 flex-col" style={width ? { width, maxWidth: "100%" } : { width: "100%" }}>
      <VoiceView state={build(state)} earlier={EARLIER} level={state === "listening" ? 0.3 : 0} speed={0.85} dispatch={() => {}} onSpeed={() => {}} />
    </div>
  );
}

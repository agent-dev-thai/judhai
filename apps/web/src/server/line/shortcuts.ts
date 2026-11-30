/**
 * Fixed replies to the "ask" texts of the rich menu and the intent chips. On their own these phrases ask
 * nothing, so the model would only guess (help, unclear, or a search for the phrase itself). Like the
 * emergency shortcut, they need no model call, no daily slot, no rate limit and no thread.
 */
import th from "@/messages/th.json";

import { quickReplyOf } from "./flex/limits";
import { ASK_COMMAND } from "./rich-menu";
import type { LineMessage } from "./types";

/** The "ask" chip of the welcome, cleared and clarify replies (`chat.intentOptions.ask`). */
export const ASK_CHIP = th.chat.intentOptions.ask;

const ASK_TEXTS = new Set([ASK_COMMAND, ASK_CHIP]);
const ASK_PROMPT = "พิมพ์คำถามได้เลย เช่น เอกสารที่ต้องใช้ ค่าธรรมเนียม หรือสถานที่ติดต่อ หรือแตะตัวอย่างด้านล่าง";
/** The web chat's example chips (`home.chips`): real questions the index covers. */
const EXAMPLES = [th.home.chips.id, th.home.chips.elderly, th.home.chips.car];

/** True only for exactly one of the "ask" texts (surrounding spaces aside). */
export function isAskCommand(text: string): boolean {
  return ASK_TEXTS.has(text.trim());
}

export function askPromptMessage(): LineMessage {
  return { type: "text", text: ASK_PROMPT, quickReply: quickReplyOf(EXAMPLES) };
}

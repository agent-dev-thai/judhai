/** Dev-only card gallery (`LINE_DEV_GALLERY=on`): every block fixture, rendered the way a real answer is. */
import { allFixtures } from "@/components/blocks/fixtures";
import type { ChatMessage } from "@/lib/chat-types";
import { toLineMessages } from "./flex/compose";
import type { LineMessage } from "./types";

const MAX_MESSAGES = 5;

/** Each fixture through `toLineMessages`, packed in order so a fixture's messages stay on one page. */
function pages(): LineMessage[][] {
  const out: LineMessage[][] = [];
  let current: LineMessage[] = [];
  for (const fixture of allFixtures) {
    const message: ChatMessage = {
      id: `gallery-${fixture.code}`,
      role: "assistant",
      parts: [{ type: "data-block", id: `block-${fixture.code}`, data: fixture.block }],
    };
    const { messages } = toLineMessages(message, {});
    if (current.length > 0 && current.length + messages.length > MAX_MESSAGES) {
      out.push(current);
      current = [];
    }
    current.push(...messages);
  }
  if (current.length > 0) out.push(current);
  return out;
}

/** Page `page` (from 1) of the gallery; no messages when there is no such page. */
export function galleryPage(page: number): { messages: LineMessage[]; hasMore: boolean } {
  const all = pages();
  const index = page - 1;
  if (!Number.isInteger(index) || index < 0 || index >= all.length) return { messages: [], hasMore: false };
  return { messages: all[index], hasMore: index < all.length - 1 };
}

/**
 * The LINE rich menu: four equal cells under the chat. Pure data, no imports, so `scripts/line-rich-menu.ts`
 * (plain Node, no `@/` alias) and the unit test can both use it. Each cell sends a text message. The first
 * three are the chips the web chat and the welcome message use (`chat.intentOptions`, plus "ถามเรื่องบริการราชการ"
 * and "ติดตามเรื่องที่แจ้งไว้"). The first is answered directly with a "type your question" prompt and example
 * chips (`shortcuts.ts`); the next two go through the normal report and status flow. The last sends
 * "เบอร์ฉุกเฉิน", which the bot answers directly with the emergency numbers card. Neither direct answer calls
 * the model or counts against the daily cap.
 */
export const RICH_MENU_NAME = "bkk-aio-main";
export const RICH_MENU_WIDTH = 2500;
export const RICH_MENU_HEIGHT = 843;
/** LINE allows at most 14 characters on the chat bar. */
export const RICH_MENU_CHAT_BAR_TEXT = "เมนู";

/** The text the emergency cell sends; the handler answers exactly this text with the numbers card. */
export const EMERGENCY_COMMAND = "เบอร์ฉุกเฉิน";
/** The text the "ask" cell sends; the handler answers exactly this text with the ask prompt. */
export const ASK_COMMAND = "ถามเรื่องบริการราชการ";

export type RichMenuEntry = { label: string; text: string; icon: "ask" | "report" | "status" | "emergency" };

// prettier-ignore
export const RICH_MENU_ENTRIES: readonly RichMenuEntry[] = [
  { label: "ถามบริการ", text: ASK_COMMAND, icon: "ask" },
  { label: "แจ้งปัญหา", text: "แจ้งปัญหา", icon: "report" },
  { label: "ติดตามเรื่อง", text: "ติดตามเรื่องที่แจ้งไว้", icon: "status" },
  { label: "เบอร์ฉุกเฉิน", text: EMERGENCY_COMMAND, icon: "emergency" },
];

export type RichMenuPayload = {
  size: { width: number; height: number };
  selected: boolean;
  name: string;
  chatBarText: string;
  areas: {
    bounds: { x: number; y: number; width: number; height: number };
    action: { type: "message"; label?: string; text: string };
  }[];
};

/** The body of `POST /v2/bot/richmenu`. */
export function richMenuPayload(): RichMenuPayload {
  const cell = RICH_MENU_WIDTH / RICH_MENU_ENTRIES.length;
  return {
    size: { width: RICH_MENU_WIDTH, height: RICH_MENU_HEIGHT },
    selected: true,
    name: RICH_MENU_NAME,
    chatBarText: RICH_MENU_CHAT_BAR_TEXT,
    areas: RICH_MENU_ENTRIES.map((entry, i) => ({
      bounds: { x: i * cell, y: 0, width: cell, height: RICH_MENU_HEIGHT },
      action: { type: "message", label: entry.label, text: entry.text },
    })),
  };
}

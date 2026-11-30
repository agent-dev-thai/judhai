"use client";

import { createContext, useContext } from "react";

/** What a block may ask the chat to do. All optional so a block renders alone in the gallery. */
export type BlockActions = {
  /** Send this text as the user's next message (quick replies, choices, "ask about this"). */
  ask?: (text: string) => void;
  /** Reply with a location the user chose (C07). `null` position means a typed district name. */
  /** Returns "outside" when the position is not in Bangkok, so the block can say so and keep the typed field. */
  shareLocation?: (input: { lat: number; lng: number } | { district: string }) => void | "outside";
  /** C06 and similar: copy text to the clipboard, read text aloud, share text. All optional; blocks fall back to the browser. */
  copy?: (text: string) => void;
  /** An empty `text` means "the whole answer"; `onState` follows the speech so the button can show it. */
  listen?: (text: string, onState: (speaking: boolean) => void) => void;
  share?: (input: { title?: string; text: string; url?: string }) => void;
  /** C28: try the failed reply again. */
  retry?: () => void;
  /** True inside a chat message: the user's own (already masked) bubble is in the thread, so blocks do not repeat it. */
  inChat?: boolean;
  /** Only the newest assistant message can be answered. Older blocks render read-only. */
  interactive: boolean;
};

const Ctx = createContext<BlockActions>({ interactive: false });

export const BlockActionsProvider = Ctx.Provider;
export function useBlockActions(): BlockActions {
  return useContext(Ctx);
}

/**
 * The plain-text conventions the answer prompt asks the model for and the chat turns into blocks
 * (`components/chat/derive-blocks.ts`). Shared so the prompt and the parser never drift apart.
 */

/** Starts the line of an answer's one important warning (C04), followed by a colon. */
export const WARNING_LABEL = { th: "ข้อควรระวัง", en: "Important" } as const;

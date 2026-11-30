/**
 * The task the home page opens the chat for, carried as `/ask?start=<intent>`.
 * Only the three task intents are valid; anything else (missing, repeated or
 * unknown) falls back to the plain chat.
 */
export const STARTERS = ["ask", "report", "status"] as const;

export type Starter = (typeof STARTERS)[number];

export function parseStarter(
  value: string | readonly string[] | null | undefined,
): Starter | undefined {
  return STARTERS.find((starter) => starter === value);
}

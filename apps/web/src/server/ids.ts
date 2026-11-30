import { randomInt } from "node:crypto";

const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // no look-alike characters

/** `A-XXXXXXXX` style id. Random, because with no accounts the id is the only access control. */
export function newId(prefix: string): string {
  let id = `${prefix}-`;
  for (let i = 0; i < 8; i++) {
    id += ALPHABET[randomInt(ALPHABET.length)];
  }
  return id;
}

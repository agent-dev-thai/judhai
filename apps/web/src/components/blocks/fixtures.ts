import type { BlockData } from "./types";
import { basicsFixtures } from "./fixtures-basics";
import { flowFixtures } from "./fixtures-flow";
import { placesFixtures } from "./fixtures-places";

export type BlockFixture = { title: string; code: string; block: BlockData };

/** Every block with sample content, in C-code order. Used by the /dev/blocks gallery and the coverage test. */
export const allFixtures: BlockFixture[] = [...basicsFixtures, ...placesFixtures, ...flowFixtures].sort(
  (a, b) => a.code.localeCompare(b.code),
);

"use client";

import type { ReactNode } from "react";

import { renderBasics } from "./basics";
import { renderFlow } from "./flow";
import { renderPlaces } from "./places";
import type { BlockData } from "./types";

/**
 * The block registry. Each group file owns its kinds and returns `null` for the rest, so adding a
 * block touches one group file. Groups: basics (C01–C06, C11–C14, C34, C38), places (C07–C10,
 * C15–C18, C35), flow (C19–C33, C36–C37).
 */
export function BlockView({ block }: { block: BlockData }): ReactNode {
  return renderBasics(block) ?? renderPlaces(block) ?? renderFlow(block) ?? null;
}

export type { BlockData, BlockKind } from "./types";
export { BlockActionsProvider, useBlockActions, type BlockActions } from "./context";

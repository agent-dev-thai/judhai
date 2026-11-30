"use client";

import type { ReactNode } from "react";

import { usePathname } from "@/i18n/navigation";

/** The marketing landing page has its own nav, so the app header steps aside there. */
export function HideOnLanding({ children }: { children: ReactNode }) {
  return usePathname() === "/" ? null : <>{children}</>;
}

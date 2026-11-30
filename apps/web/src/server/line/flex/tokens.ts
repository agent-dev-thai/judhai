import type { AgencyTag } from "@/lib/chat-types";

/** Literal colours from the app's globals.css (LINE Flex cannot use CSS variables). */
export const COLOR = {
  primary: "#0b6b4b",
  foreground: "#0f1b2d",
  muted: "#5b6573",
  accent: "#e8f3ee",
  secondary: "#f0f2f4",
  destructive: "#c8372d",
  destructiveSoft: "#fbe9e7",
  warning: "#946000",
  warningSoft: "#fbf1dc",
  info: "#1f6fb2",
  infoSoft: "#e7f0f9",
  white: "#ffffff",
} as const;

export const AGENCY_DOT: Record<AgencyTag, string> = {
  bma: "#0b6b4b",
  mea: "#946000",
  mwa: "#1f6fb2",
  doh: "#48546a",
  police: "#3f4bb8",
  other: "#6e6e73",
};

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import type { Agency, AgencyTag as AgencyTagName } from "@/lib/chat-types";
import { langOf } from "@/lib/text";
import { cn } from "@/lib/utils";

/** Soft tints for meaning. The text always says the meaning too. */
export const tone = {
  warning: "bg-warning-soft text-warning",
  info: "bg-info-soft text-info",
  danger: "bg-destructive-soft text-destructive",
} as const;

const AGENCY_DOT: Record<AgencyTagName, string> = {
  bma: "bg-agency-bma",
  mea: "bg-agency-mea",
  mwa: "bg-agency-mwa",
  doh: "bg-agency-doh",
  police: "bg-agency-police",
  other: "bg-agency-other",
};

/** Agency name with its colour dot. Unknown agencies get the neutral dot. */
export function AgencyTag({
  agency,
  className,
}: {
  agency: Agency;
  className?: string;
}) {
  const dot = AGENCY_DOT[agency.tag ?? "other"] ?? AGENCY_DOT.other;

  return (
    <Badge
      variant="outline"
      className={cn("h-auto max-w-full gap-1.5 whitespace-normal", className)}
    >
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dot)} />
      <span lang={langOf(agency.name)}>{agency.name}</span>
    </Badge>
  );
}

export function MockTag() {
  const t = useTranslations("common");
  return <Badge variant="secondary">{t("mockTag")}</Badge>;
}

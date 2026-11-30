import { useTranslations } from "next-intl";
import { useId } from "react";

import { AgencyTag, MockTag, tone } from "@/components/parts/tags";
import { LocalDate } from "@/components/site/local-date";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import type { CaseStatus, CaseStep } from "@/lib/chat-types";
import { langOf } from "@/lib/text";
import { cn } from "@/lib/utils";

const STEP_TONE: Record<CaseStep, string | undefined> = {
  received: undefined,
  forwarded: tone.info,
  in_progress: tone.info,
  needs_info: tone.warning,
  done: undefined,
};

function StatusBadge({ step }: { step: CaseStep }) {
  const t = useTranslations("caseStatus.status");
  return (
    <Badge
      variant={step === "done" ? "default" : "secondary"}
      className={STEP_TONE[step]}
    >
      {t(step)}
    </Badge>
  );
}

const linkClass =
  "inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4";

/** One case: where it is, who holds it and its steps so far. */
function CaseBlock({
  item,
  linkToCase,
}: {
  item: CaseStatus;
  linkToCase: boolean;
}) {
  const t = useTranslations("caseStatus");
  const titleId = useId();
  const last = item.timeline.length - 1;

  return (
    <Card as="article" className="w-full rounded-[22px] ring-foreground/8 [--card-spacing:--spacing(5)] lg:rounded-3xl" aria-labelledby={titleId}>
      <CardHeader>
        <CardTitle as="h2" id={titleId} lang={langOf(item.issue_label)} className="text-[1.25rem] font-normal">
          {item.issue_label}
        </CardTitle>
        {/* Badges and the agency sit on rows under the title, never in a column beside it: a column
            squeezed the title to a word per line and the agency label into a circle on a phone. */}
        <CardDescription className="flex flex-wrap items-center gap-2">
          <AgencyTag agency={item.agency} />
          <span lang={langOf(item.district.name)}>{item.district.name}</span>
        </CardDescription>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge step={item.status} />
          {item.is_overdue ? (
            <Badge className={tone.danger}>{t("overdue")}</Badge>
          ) : null}
          {item.is_mock ? <MockTag /> : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <p className="leading-[1.6]">{item.plain}</p>
        {item.expected_done ? (
          <p className="text-muted-foreground">
            {t.rich("expectedDone", {
              date: () => <LocalDate value={item.expected_done as string} />,
            })}
          </p>
        ) : null}
        {item.timeline.length > 0 ? (
          <ol aria-label={t("timeline")} className="flex flex-col gap-1">
            {item.timeline.map((entry, index) => (
              <li
                key={`${entry.step}-${entry.date}-${index}`}
                aria-current={index === last ? "step" : undefined}
                className={cn(
                  "flex flex-wrap items-baseline justify-between gap-x-3 rounded-[12px] px-3 py-2",
                  index === last ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground",
                )}
              >
                <span>{t(`status.${entry.step}`)}</span>
                <span className="text-sm tabular-nums">
                  <LocalDate value={entry.date} />
                </span>
              </li>
            ))}
          </ol>
        ) : null}
      </CardContent>

      <CardFooter className="flex flex-wrap gap-x-4 border-t-foreground/8 bg-transparent">
        {linkToCase ? (
          <Link
            href={`/case/${encodeURIComponent(item.case_id)}`}
            className={linkClass}
          >
            {t("view")} <span className="ml-1 font-medium">{item.case_id}</span>
          </Link>
        ) : null}
        <Link
          href={`/report/${encodeURIComponent(item.report_id)}`}
          className={linkClass}
        >
          {t("viewReport")}{" "}
          <span className="ml-1 font-medium">{item.report_id}</span>
        </Link>
      </CardFooter>
    </Card>
  );
}

export function CaseStatusList({
  cases,
  linkToCase = true,
}: {
  cases: CaseStatus[];
  /** False on the case's own page. */
  linkToCase?: boolean;
}) {
  return (
    <div className="flex w-full flex-col gap-3">
      {cases.map((item) => (
        <CaseBlock key={item.case_id} item={item} linkToCase={linkToCase} />
      ))}
    </div>
  );
}

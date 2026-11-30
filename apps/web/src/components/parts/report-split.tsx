"use client";

import { CopyIcon, InfoIcon, Undo2Icon, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { AgencyTag, MockTag, tone } from "@/components/parts/tags";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import { submitReport } from "@/lib/api";
import type { Report, ReportCase } from "@/lib/chat-types";
import { isHttpUrl, langOf } from "@/lib/text";
import { cn } from "@/lib/utils";

const linkClass = "font-medium text-primary underline underline-offset-4";

/**
 * A report split into one case per responsible agency. Everything here is sample data and the
 * submission is simulated; the card says so before and after submitting.
 *
 * As a draft it offers Submit (mock) and Edit. Edit removes a case; a removed case stays in the list
 * with Restore until the report is submitted. Focus follows the change (Remove → Restore → Remove)
 * and each change is announced politely. Once submitted, focus moves to the confirmation, which
 * gives copyable numbers and links to the report and case pages.
 */
export function ReportSplit({
  report,
  onSubmitted,
  readOnly = false,
}: {
  report: Report;
  /** Receives the `Report` returned by `POST /api/reports/{id}/submit`. It has its own id. */
  onSubmitted?: (report: Report) => void;
  /** On the report page: no submit, no edit, no link to itself. */
  readOnly?: boolean;
}) {
  const t = useTranslations("report");
  const common = useTranslations("common");
  const locale = useLocale();
  const titleId = useId();
  const [local, setLocal] = useState<Report | null>(null);
  const [editing, setEditing] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [state, setState] = useState<"idle" | "submitting" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");

  const focusable = useRef(new Map<string, HTMLElement>());
  const focusNext = useRef<string | null>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const focusConfirmation = useRef(false);

  // The chat swaps in the submitted report; until it does, show the one the server returned.
  const shown = report.status === "submitted" ? report : (local ?? report);
  const draft = shown.status === "draft";
  const kept = shown.cases.filter((item) => !removed.includes(item.case_id));
  const submitting = state === "submitting";

  useEffect(() => {
    if (focusNext.current) {
      focusable.current.get(focusNext.current)?.focus();
      focusNext.current = null;
    }
  }, [removed, editing]);

  useEffect(() => {
    if (!draft && focusConfirmation.current) {
      focusConfirmation.current = false;
      confirmation.current?.focus();
    }
  }, [draft]);

  function register(key: string) {
    return (element: HTMLElement | null) => {
      if (element) {
        focusable.current.set(key, element);
      } else {
        focusable.current.delete(key);
      }
    };
  }

  function remove(item: ReportCase) {
    focusNext.current = `restore:${item.case_id}`;
    setRemoved((current) => [...current, item.case_id]);
    setAnnouncement(t("removedCase", { issue: item.issue_label }));
  }

  function restore(item: ReportCase) {
    // Outside edit mode there is no Remove button to land on; the case's title takes focus instead.
    focusNext.current = editing
      ? `remove:${item.case_id}`
      : `title:${item.case_id}`;
    setRemoved((current) => current.filter((id) => id !== item.case_id));
    setAnnouncement(t("restoredCase", { issue: item.issue_label }));
  }

  async function submit() {
    setState("submitting");
    try {
      const submitted = await submitReport(
        shown.report_id,
        removed.length > 0 ? kept.map((item) => item.case_id) : undefined,
        locale,
      );
      focusConfirmation.current = true;
      setLocal(submitted);
      setRemoved([]);
      setEditing(false);
      setState("idle");
      onSubmitted?.(submitted);
    } catch {
      // The server's error text is never shown.
      setState("failed");
    }
  }

  async function copy(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setAnnouncement(t("copied"));
    } catch {
      setAnnouncement(t("copyFailed"));
    }
  }

  return (
    <Card as="section" aria-labelledby={titleId} className="w-full rounded-[22px] ring-foreground/8 [--card-spacing:--spacing(5)] lg:rounded-3xl">
      <CardHeader>
        <CardTitle as="h2" id={titleId} className="text-[1.25rem] font-normal">
          {t("title")}
        </CardTitle>
        <CardDescription>
          {t("district")}:{" "}
          <span lang={langOf(shown.district.name)}>{shown.district.name}</span>
        </CardDescription>
        {/* Under the title, not in a column beside it, so the title keeps the card's full width. */}
        <div className="flex flex-wrap gap-1.5">
          <Badge variant={draft ? "outline" : "default"}>
            {draft ? t("draft") : t("submitted")}
          </Badge>
          {shown.is_mock ? <MockTag /> : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {draft ? (
          <div className="flex flex-col gap-1">
            <p>{t("summaryDraft", { count: kept.length })}</p>
            <p className="flex items-start gap-2 text-muted-foreground">
              <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t("notSentDraft")}</span>
            </p>
            {editing ? (
              <p className="text-muted-foreground">{t("editHint")}</p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-1 rounded-[16px] bg-accent p-4">
            <h3
              ref={confirmation}
              tabIndex={-1}
              className="text-base font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              {t("submittedTitle")}
            </h3>
            <p>{t("submittedNotSent")}</p>
            <p className="text-muted-foreground">
              {t("submittedSummary", { count: shown.cases.length })}
            </p>
            <div className="flex flex-wrap items-center gap-x-2">
              <span>
                {t("reportId")}:{" "}
                <span className="font-medium">{shown.report_id}</span>
              </span>
              <CopyButton
                label={t("copyReportId", { id: shown.report_id })}
                onClick={() => void copy(shown.report_id)}
              />
              {readOnly ? null : (
                <Link
                  href={`/report/${encodeURIComponent(shown.report_id)}`}
                  className={cn(linkClass, "inline-flex min-h-11 items-center")}
                >
                  {t("view")}
                </Link>
              )}
            </div>
          </div>
        )}

        <ItemGroup className="gap-2">
          {shown.cases.map((item) => {
            const isRemoved = draft && removed.includes(item.case_id);
            return (
              <Item
                key={item.case_id}
                variant={isRemoved ? "muted" : "outline"}
                role="listitem"
              >
                <ItemContent>
                  <ItemTitle
                    ref={register(`title:${item.case_id}`)}
                    tabIndex={-1}
                    lang={langOf(item.issue_label)}
                    className={cn(
                      "line-clamp-none text-base outline-none",
                      isRemoved && "text-muted-foreground line-through",
                    )}
                  >
                    {item.issue_label}
                  </ItemTitle>
                  {/* Under the title, with the full width: beside it, the label squeezed the reason text. */}
                  <AgencyTag
                    agency={item.agency}
                    className="my-1 self-start px-3 py-1 text-base"
                  />
                  {isRemoved ? (
                    <ItemDescription className="line-clamp-none">
                      {t("removedNote")}
                    </ItemDescription>
                  ) : (
                    <>
                      <ItemDescription className="line-clamp-none">
                        {item.reason}
                        {item.rule_verified &&
                        item.rule_source_url &&
                        isHttpUrl(item.rule_source_url) ? (
                          <>
                            {" "}
                            <a
                              href={item.rule_source_url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {t("ruleSource")}
                              <span className="sr-only">
                                {" "}
                                {common("opensInNewTab")}
                              </span>
                            </a>
                          </>
                        ) : null}
                      </ItemDescription>
                      {item.note ? (
                        <ItemDescription className="line-clamp-none">
                          {item.note}
                        </ItemDescription>
                      ) : null}
                    </>
                  )}
                </ItemContent>
                {draft && !readOnly && (isRemoved || editing) ? (
                  <ItemActions>
                    {draft && !readOnly && isRemoved ? (
                      <Button
                        ref={register(`restore:${item.case_id}`)}
                        variant="outline"
                        className="min-h-11 rounded-full px-5"
                        aria-label={t("restoreCase", { issue: item.issue_label })}
                        disabled={submitting}
                        onClick={() => restore(item)}
                      >
                        <Undo2Icon aria-hidden />
                        {t("restore")}
                      </Button>
                    ) : null}
                    {draft && !readOnly && editing && !isRemoved ? (
                      <Button
                        ref={register(`remove:${item.case_id}`)}
                        variant="ghost"
                        size="icon-lg"
                        className="size-11"
                        aria-label={t("removeCase", { issue: item.issue_label })}
                        disabled={kept.length <= 1 || submitting}
                        onClick={() => remove(item)}
                      >
                        <XIcon />
                      </Button>
                    ) : null}
                  </ItemActions>
                ) : null}
                {isRemoved ? null : (
                  <ItemFooter className="flex-wrap justify-start text-xs text-muted-foreground">
                    {item.is_default_route ? (
                      <Badge className={tone.info}>{t("defaultRoute")}</Badge>
                    ) : null}
                    {item.rule_verified ? null : (
                      <Badge className={tone.warning}>
                        {t("unverifiedRule")}
                      </Badge>
                    )}
                    <span>
                      {item.eta_days === null
                        ? t("etaUnknown")
                        : t("eta", { days: item.eta_days })}
                    </span>
                    {item.eta_is_mock ? <MockTag /> : null}
                    <span>{t("channel", { channel: item.channel })}</span>
                    {draft ? null : (
                      <span className="inline-flex flex-wrap items-center gap-x-1">
                        {t("caseId")}:{" "}
                        <Link
                          href={`/case/${encodeURIComponent(item.case_id)}`}
                          className={cn(
                            linkClass,
                            "inline-flex min-h-11 items-center",
                          )}
                        >
                          {item.case_id}
                        </Link>
                        <CopyButton
                          label={t("copyCaseId", { id: item.case_id })}
                          onClick={() => void copy(item.case_id)}
                        />
                      </span>
                    )}
                  </ItemFooter>
                )}
              </Item>
            );
          })}
        </ItemGroup>
      </CardContent>

      {draft && !readOnly ? (
        <CardFooter className="flex-wrap gap-2 border-t-foreground/8 bg-transparent">
          <Button className="min-h-11 rounded-full px-5" disabled={submitting} onClick={submit}>
            {submitting ? <Spinner aria-hidden /> : null}
            {submitting ? t("submitting") : t("submit")}
          </Button>
          <Button
            variant="outline"
            className="min-h-11 rounded-full px-5"
            disabled={submitting}
            aria-pressed={editing}
            onClick={() => setEditing((current) => !current)}
          >
            {editing ? t("doneEditing") : t("edit")}
          </Button>
          {state === "failed" ? (
            <Alert variant="destructive" className="basis-full">
              <AlertDescription>{t("submitError")}</AlertDescription>
            </Alert>
          ) : null}
        </CardFooter>
      ) : null}

      {/* One polite message per change: removed, restored, copied. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </Card>
  );
}

function CopyButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      className="size-11"
      aria-label={label}
      onClick={onClick}
    >
      <CopyIcon />
    </Button>
  );
}

"use client";

/**
 * Report by voice (docs/superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md § States):
 * after the draft is spoken the screen asks "ส่งเรื่องเลยไหมคะ" with two large buttons. Voice never sends
 * on its own: only the "ส่ง" tap does. Once sent (simulated) it shows the report and case numbers, each
 * copyable, and a link to the report page.
 */
import { CheckIcon, CopyIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import type { Report } from "@/lib/chat-types";
import { langOf } from "@/lib/text";
import { cn } from "@/lib/utils";

/** Voice-screen targets: at least 56 px tall, 20 px text, wrapping Thai labels. */
const LARGE = "h-auto min-h-14 whitespace-normal px-4 text-xl leading-snug";

function Cases({ report }: { report: Report }) {
  return (
    <ul className="flex flex-col gap-2">
      {report.cases.map((item) => (
        <li key={item.case_id} className="flex flex-col">
          <span className="font-medium">{item.issue_label}</span>
          <span className="text-muted-foreground" lang={langOf(item.agency.name)}>
            {item.agency.name}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ReportConfirm({
  draft,
  sending,
  failed,
  onSend,
  onKeep,
}: {
  draft: Report;
  sending: boolean;
  failed: boolean;
  onSend: () => void;
  onKeep: () => void;
}) {
  const t = useTranslations("voice.submit");
  const tr = useTranslations("report");
  const titleId = useId();
  const sendRef = useRef<HTMLButtonElement>(null);
  // After a failed send, focus is back on "ส่ง" to try again.
  useEffect(() => {
    if (failed) sendRef.current?.focus();
  }, [failed]);
  return (
    <section aria-labelledby={titleId} data-testid="voice-report-confirm" className="flex flex-col gap-4 rounded-xl border p-4">
      <h2 id={titleId} className="text-2xl font-semibold">
        {t("confirm")}
      </h2>
      <p>
        {tr("district")}: <span lang={langOf(draft.district.name)}>{draft.district.name}</span>
      </p>
      <Cases report={draft} />
      <p className="text-muted-foreground">{tr("notSentDraft")}</p>
      {failed ? <p className="font-medium">{t("failed")}</p> : null}
      <div className="grid grid-cols-2 gap-3">
        {/* While sending both stay focusable (aria-disabled), so focus never drops to the page. */}
        <Button ref={sendRef} className={cn(LARGE, "min-h-16 text-2xl")} disabled={sending} focusableWhenDisabled onClick={onSend}>
          {sending ? (
            <>
              <Spinner aria-hidden />
              {t("sending")}
            </>
          ) : (
            t("send")
          )}
        </Button>
        <Button
          variant="outline"
          className={cn(LARGE, "min-h-16 text-2xl")}
          disabled={sending}
          focusableWhenDisabled
          onClick={onKeep}
        >
          {t("notYet")}
        </Button>
      </div>
    </section>
  );
}

function CopyButton({ id, label }: { id: string; label: string }) {
  const t = useTranslations("voice.submit");
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      // Clipboard blocked: the number stays on screen to select by hand.
    }
  }
  return (
    <Button variant="outline" aria-label={copied ? `${label} · ${t("copied")}` : label} className={LARGE} onClick={() => void copy()}>
      {copied ? <CheckIcon aria-hidden className="size-5" /> : <CopyIcon aria-hidden className="size-5" />}
      {copied ? t("copied") : t("copy")}
    </Button>
  );
}

export function ReportSent({ report }: { report: Report }) {
  const t = useTranslations("voice.submit");
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  // The confirmation takes focus once, like the typed chat's report card.
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section aria-labelledby={titleId} data-testid="voice-report-sent" className="flex flex-col gap-4 rounded-xl bg-muted/50 p-4">
      <h2
        id={titleId}
        ref={title}
        tabIndex={-1}
        className="text-2xl font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        {t("sent")}
      </h2>
      <dl className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <dt className="text-muted-foreground">{t("reportId")}</dt>
          <dd className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">{report.report_id}</span>
            <CopyButton id={report.report_id} label={t("copyReportId", { id: report.report_id })} />
          </dd>
        </div>
        {report.cases.map((item) => (
          <div key={item.case_id} className="flex flex-col gap-1">
            <dt className="text-muted-foreground">
              {t("caseId")} · {item.issue_label}
            </dt>
            <dd className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">{item.case_id}</span>
              <CopyButton id={item.case_id} label={t("copyCaseId", { id: item.case_id })} />
            </dd>
          </div>
        ))}
      </dl>
      <Link
        href={`/report/${encodeURIComponent(report.report_id)}`}
        className={cn(buttonVariants({ variant: "default" }), LARGE, "self-start px-6")}
      >
        {t("view")}
      </Link>
    </section>
  );
}

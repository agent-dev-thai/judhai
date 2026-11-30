"use client";

import { useTranslations } from "next-intl";

import { BlockActionsProvider, BlockView, type BlockActions } from "@/components/blocks";
import { AnswerMeta, CheckWithAgency, GeneralGuidance } from "@/components/parts/answer-meta";
import { AnswerText } from "@/components/parts/answer-text";
import { CaseStatusList } from "@/components/parts/case-status";
import { Clarify, type ClarifyChoice } from "@/components/parts/clarify";
import { IncompleteNotice } from "@/components/parts/incomplete-notice";
import { ReportSplit } from "@/components/parts/report-split";
import { ANSWER_KINDS, deriveNodes, plainAnswer, renumberCitations, type Derived } from "@/components/chat/derive-blocks";
import { useDeriveLabels } from "@/components/chat/use-derive-labels";
import { ListenAnswerButton } from "@/components/chat/listen-answer-button";
import { WaveformIcon } from "@/components/site/icons";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { copyText, shareText, toggleSpeak } from "@/lib/answer-actions";
import { spokenText } from "@/lib/chat-transport";
import { messagePhoto } from "@/lib/photo";
import type {
  AnswerData,
  ChatMessage,
  Report,
  SourceUrlPart,
} from "@/lib/chat-types";

export type MessagePartsProps = {
  message: ChatMessage;
  /** True while this message is the one being streamed. */
  streaming?: boolean;
  /** Only the newest message's questions can be answered. */
  interactive?: boolean;
  /** Slug of the thread's district, for the not-found link. */
  district?: string;
  onClarify?: (choice: ClarifyChoice) => void;
  /** A block asks the chat to send this text (quick replies, "ask about this"). */
  onAsk?: (text: string) => void;
  /** A block replies with a place: coordinates, or a typed district name. */
  onShareLocation?: (input: { lat: number; lng: number } | { district: string }) => void | "outside";
  /** The submitted report has its own id; `draftId` names the draft it replaces. */
  onReportSubmitted?: (report: Report, draftId: string) => void;
  /** The question was asked by voice: the answer offers a big "listen" button above its sources. */
  viaVoice?: boolean;
  /** Tries the cut-off reply again. Offered only on an interactive, incomplete reply. */
  onRetry?: () => void;
};

/**
 * Renders one message by part type (docs/spec/07 § Chat architecture). A new
 * flow adds one case here and one component in `components/parts`.
 */
export function MessageParts({
  message: raw,
  streaming = false,
  interactive = false,
  district,
  onClarify,
  onAsk,
  onShareLocation,
  onReportSubmitted,
  onRetry,
  viaVoice = false,
}: MessagePartsProps) {
  const tc = useTranslations("chat");
  const labels = useDeriveLabels(district);
  const voiceLabel = tc("viaVoice");
  const message = raw.role === "user" ? raw : renumberCitations(raw);
  if (message.role === "user") {
    const text = message.parts
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("");
    // A neutral pill on the right, like the reference chat: the answer, not the question, carries colour.
    const spoken = message.parts.some((part) => part.type === "data-spoken");
    const pill = (
      <Bubble align="end" variant="secondary" className={spoken ? "max-w-none" : undefined}>
        <BubbleContent className="rounded-3xl border-0 px-[18px] py-3 text-[1.0625rem] leading-normal whitespace-pre-wrap">{text}</BubbleContent>
      </Bubble>
    );
    // A document photo (C29) sits above its question, like the kit's sheet: in memory only, so a restored
    // thread shows the question alone.
    const photo = messagePhoto(message.parts);
    if (photo) {
      return (
        <div data-slot="bubble-group" className="flex max-w-[92%] flex-col items-end gap-2 self-end">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL */}
          <img
            src={photo}
            alt={tc("photoSent")}
            className="box-border h-[9.375rem] w-[7.5rem] shrink-0 rotate-2 rounded-2xl border border-foreground/[0.08] bg-card object-cover"
          />
          {pill}
        </div>
      );
    }
    if (!spoken) {
      return pill;
    }
    return (
      <div data-slot="bubble-group" className="flex max-w-[92%] flex-col items-end gap-1 self-end">
        {pill}
        <p className="flex items-center gap-1 text-[12px] leading-normal text-muted-foreground">
          <WaveformIcon aria-hidden className="size-3" />
          {voiceLabel}
        </p>
      </div>
    );
  }

  const sources: SourceUrlPart[] = [];
  let answer: AnswerData | undefined;
  let guidancePart: string | undefined;
  let textStreaming = false;
  const texts: string[] = [];
  for (const part of message.parts) {
    if (part.type === "source-url") {
      sources.push(part);
    } else if (part.type === "data-answer") {
      answer = part.data;
    } else if (part.type === "data-guidance") {
      guidancePart = part.data.text;
    } else if (part.type === "text") {
      texts.push(part.text);
      textStreaming ||= part.state === "streaming";
    }
  }
  // Not found: any text already streamed is hidden, and so are its sources.
  const notFound = answer?.not_found === true;
  // A reply the model wrote with no citation: all its text parts are guidance, ahead of any guidance part.
  const textIsGuidance = answer?.general === true;
  const guidance =
    [...(textIsGuidance ? texts : []), guidancePart]
      .filter((text): text is string => !!text?.trim())
      .join("\n\n") || undefined;
  const cited = sources.map((source) => ({
    id: source.sourceId,
    url: source.url,
    title: source.title,
  }));
  // A voice reply cut off after its first spoken lines (barge-in, or the voice screen closed) has no
  // written part yet: its spoken lines are all there is to show.
  const spokenOnly =
    !answer &&
    !texts.some((text) => text.trim()) &&
    guidance === undefined &&
    message.parts.every((part) => part.type === "data-spoken" || part.type === "data-intent" || part.type === "step-start")
      ? spokenText(message)
      : "";
  // Cut off by Stop, an error or a closed tab: the closing `data-answer` never arrived.
  const incomplete =
    !streaming &&
    !answer &&
    (textStreaming || guidance !== undefined || sources.length > 0 || spokenOnly !== "");
  const nodes = deriveNodes(message, {
    streaming,
    complete: !streaming && !incomplete,
    textIsGuidance,
    labels,
  });
  // Official text first, then guidance: the same order the reader sees.
  const answerPlain = [plainAnswer(message), guidance].filter(Boolean).join("\n\n");
  // Copy, share and listen work on this message's own text; the chat sends everything else.
  const actions: BlockActions = {
    ask: onAsk,
    inChat: true,
    shareLocation: onShareLocation,
    interactive,
    copy: (text) => void copyText(text.trim() || answerPlain),
    listen: (text, onState) => toggleSpeak(text.trim() || answerPlain, onState),
    share: (input) => void shareText({ ...input, text: input.text.trim() || answerPlain }),
  };

  // One answer, one block (docs: answer layout): what answers the question first, then the cited text,
  // then the sources with the caveat, then any place or contact card, and the action bar once at the end.
  // Follow-up questions are the next step of the chat, so they sit below the block, not inside it.
  const kindOf = (node: Derived) => (node.type === "block" ? node.block.kind : undefined);
  const sourceNodes = nodes.filter((node) => kindOf(node) === "sources");
  const trailingNodes = nodes.filter((node) => TRAILING.has(kindOf(node) ?? ""));
  const actionNodes = nodes.filter((node) => kindOf(node) === "actions");
  const followNodes = nodes.filter((node) => kindOf(node) === "quick-replies");
  const bodyNodes = nodes.filter(
    (node) => !["sources", "actions", "quick-replies"].includes(kindOf(node) ?? "") && !TRAILING.has(kindOf(node) ?? ""),
  );
  const showGuidance = guidance !== undefined && !notFound;
  // Official, cited text first; guidance follows under its own tag, so the tag can only mean the text below it.
  const citedBody = bodyNodes.some(
    (node) => node.type === "text" || (node.type === "block" && ANSWER_KINDS.has(node.block.kind)),
  );

  return (
    <BlockActionsProvider value={actions}>
      {showGuidance && !citedBody ? <GeneralGuidance text={guidance} /> : null}
      {bodyNodes.map(renderNode)}
      {showGuidance && citedBody ? <GeneralGuidance text={guidance} /> : null}
      {spokenOnly ? (
        <p className="text-base leading-[1.7] whitespace-pre-wrap">{spokenOnly}</p>
      ) : null}
      {incomplete ? (
        <IncompleteNotice onRetry={interactive ? onRetry : undefined} />
      ) : null}
      {viaVoice && message.parts.length > 0 ? <ListenAnswerButton /> : null}
      {sourceNodes.length > 0 || showGuidance ? (
        // The caveat sits beside the closed chip; once the list opens it drops below it, not off to the right.
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 has-[[aria-expanded=true]]:flex-col">
          {sourceNodes.map(renderNode)}
          {showGuidance ? <CheckWithAgency /> : null}
        </div>
      ) : null}
      {trailingNodes.map(renderNode)}
      {actionNodes.length > 0 ? (
        <div className="mt-1 border-t border-border pt-3">{actionNodes.map(renderNode)}</div>
      ) : null}
      {followNodes.length > 0 ? <div className="mt-2">{followNodes.map(renderNode)}</div> : null}
    </BlockActionsProvider>
  );

  function renderNode(node: Derived) {
    const key = node.key;
    if (node.type === "text") {
      // No bubble: the answer is plain body text on the page.
      return <AnswerText key={key} text={node.text} sources={cited} streaming={node.streaming} />;
    }
    if (node.type === "block") {
      const kind = node.block.kind;
      return (
        <div
          key={key}
          // The kit sets a card that asks for a place 2px closer to its question, and the hotline card 4px further from the answer.
          className={kind === "location-request" ? "-mt-0.5" : kind === "hotline" ? "mt-1" : undefined}
        >
          <BlockView block={node.block} />
        </div>
      );
    }
    const part = node.part;
    switch (part.type) {
      case "data-answer":
        return <AnswerMeta key={key} data={part.data} district={district} hideAsOf={node.hideAsOf} />;

      case "data-clarify":
        return (
          <Clarify key={key} data={part.data} disabled={!interactive} onSelect={(choice) => onClarify?.(choice)} />
        );

      case "data-report":
        return (
          <ReportSplit
            key={key}
            report={part.data}
            onSubmitted={(submitted) => onReportSubmitted?.(submitted, part.data.report_id)}
          />
        );

      case "data-case-status":
        return <CaseStatusList key={key} cases={part.data.cases} />;

      // Framing parts carry nothing to show.
      default:
        return null;
    }
  }
}

/** Cards that act on the answer (where to go, who to call): after the sources, before the action bar. */
const TRAILING = new Set<string>(["location-request", "map-list", "hotline"]);

// The swap also runs in voice mode, outside React, so it lives with the thread.
export { replaceReportPart } from "@/lib/thread-store";

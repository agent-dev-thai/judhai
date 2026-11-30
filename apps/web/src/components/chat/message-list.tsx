"use client";

import { ArrowDownIcon, HistoryIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { BlockView } from "@/components/blocks";
import { MessageParts, type MessagePartsProps } from "@/components/chat/message-parts";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { MAX_TURNS } from "@/lib/chat-transport";
import type { ChatMessage, Report } from "@/lib/chat-types";

/** The conversation title, centred in the top bar (the kit's chat boards). Fixed, so it sits over the header. */
export function ChatTitle({ children }: { children: string }) {
  // The text is drawn from an attribute, so the thread's own first message stays the only copy for assistive tech.
  return (
    <p
      data-chat-title
      data-title={children}
      aria-hidden="true"
      className="pointer-events-none fixed top-3.5 right-30 left-20 z-20 truncate text-center font-heading text-[17px] leading-normal font-bold before:content-[attr(data-title)] lg:top-0 lg:right-80 lg:left-80 lg:text-[17px] lg:leading-[76px] lg:text-muted-foreground"
    />
  );
}

/** True when the message before this one was asked by voice (a user message carrying `data-spoken`). */
export function isVoiceTurn(message: ChatMessage | undefined): boolean {
  return message?.role === "user" && message.parts.some((part) => part.type === "data-spoken");
}

export type ChatMessageListProps = Pick<
  MessagePartsProps,
  "district" | "onClarify" | "onAsk" | "onShareLocation" | "onRetry"
> & {
  messages: ChatMessage[];
  status: "submitted" | "streaming" | "ready" | "error";
  /** Index from which answers use the thread (older messages are display only). */
  windowStart?: number;
  /** Shown while the reply has not started. */
  waitingLabel?: string;
  /** A finished first step ("understood your question"), once the intent is known. */
  understoodLabel?: string;
  /** Rendered in place of the thread when it is empty. */
  empty?: ReactNode;
  /** Follow the newest message. Default true; the dev boards turn it off to show the top. */
  autoScroll?: boolean;
  /** Every message accepts answers, not only the newest (dev boards). */
  allInteractive?: boolean;
  onReportSubmitted?: (messageId: string, report: Report, draftId: string) => void;
};

/**
 * The thread: a centred 720px column, 16px between messages (18px from lg), the only vertical scroller.
 * Used by the real chat and by /dev/chat.
 */
export function ChatMessageList({
  messages,
  status,
  windowStart = 0,
  waitingLabel,
  understoodLabel,
  empty,
  autoScroll = true,
  allInteractive = false,
  district,
  onRetry,
  onClarify,
  onAsk,
  onShareLocation,
  onReportSubmitted,
}: ChatMessageListProps) {
  const t = useTranslations("chat");
  const busy = status === "submitted" || status === "streaming";

  return (
    <MessageScrollerProvider autoScroll={autoScroll}>
      <MessageScroller className="min-h-20 flex-1">
        <MessageScrollerViewport aria-label={t("messagesLabel")}>
          {/* Items carry 8px (9px from lg) above and below, so the gaps add up to the kit's 16/18px. The
              padding also keeps focus rings and the 44px citation targets inside content-visibility's clip. */}
          <MessageScrollerContent
            className="mx-auto w-full max-w-[calc(45rem+5rem)] gap-0 px-5 pt-0 pb-4 lg:gap-0.5 lg:px-10 *:data-[slot=message-scroller-item]:-mx-3 *:data-[slot=message-scroller-item]:px-3 *:data-[slot=message-scroller-item]:py-2"
            aria-busy={busy}
          >
            {messages.length === 0 ? <MessageScrollerItem>{empty}</MessageScrollerItem> : null}

            {messages.map((message, index) => {
              const newest = index === messages.length - 1;
              const senderId = `sender-${message.id}`;
              return (
                <MessageScrollerItem
                  key={message.id}
                  messageId={message.id}
                  scrollAnchor={message.role === "user"}
                  // The context-window mark moves one message on when a reply completes: it leaves one item and
                  // enters the next. Those two items must not be the browser's scroll anchor, or the reader's
                  // place shifts by the mark's height.
                  className={
                    windowStart > 0 && (index === windowStart || index === windowStart - 1)
                      ? "[overflow-anchor:none]"
                      : undefined
                  }
                >
                  {windowStart > 0 && index === windowStart ? (
                    <Marker variant="border" className="mb-4">
                      <MarkerIcon>
                        <HistoryIcon />
                      </MarkerIcon>
                      <MarkerContent>{t("contextWindow", { count: MAX_TURNS })}</MarkerContent>
                    </Marker>
                  ) : null}
                  {/* The sender is static text, so a streaming reply is never re-announced under a new name. */}
                  <Message
                    role="article"
                    aria-labelledby={senderId}
                    align={message.role === "user" ? "end" : "start"}
                  >
                    <MessageContent className="gap-3 lg:gap-3.5">
                      <span id={senderId} className="sr-only">
                        {t(message.role === "user" ? "you" : "assistant")}
                      </span>
                      <MessageParts
                        message={message}
                        streaming={newest && status === "streaming"}
                        interactive={(newest || allInteractive) && !busy}
                        viaVoice={isVoiceTurn(messages[index - 1])}
                        district={district}
                        onRetry={onRetry}
                        onClarify={onClarify}
                        onAsk={onAsk}
                        onShareLocation={onShareLocation}
                        onReportSubmitted={(report, draftId) =>
                          onReportSubmitted?.(message.id, report, draftId)
                        }
                      />
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              );
            })}

            {waitingLabel ? (
              <MessageScrollerItem>
                {/* C25: the steps say what is happening. */}
                <div role="status">
                <BlockView
                  block={{
                    kind: "searching",
                    steps: [
                      ...(understoodLabel ? [{ label: understoodLabel, done: true }] : []),
                      { label: waitingLabel, done: false },
                    ],
                  }}
                />
                </div>
              </MessageScrollerItem>
            ) : null}

            {messages.length > 0 ? (
              <p className="py-2 text-center text-xs leading-normal text-muted-foreground lg:hidden">
                {t("footerShort")}
              </p>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton className="motion-reduce:transition-none">
          <ArrowDownIcon />
          <span className="sr-only">{t("scrollToEnd")}</span>
        </MessageScrollerButton>
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

"use client";

import { useChat } from "@ai-sdk/react";
import {
  CircleAlertIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { redact } from "@/lib/redact";
import { BlockActionsProvider, BlockView } from "@/components/blocks";
import { Composer } from "@/components/chat/composer";
import { ComposerVoice } from "@/components/chat/composer-voice";
import { ChatMessageList, ChatTitle } from "@/components/chat/message-list";
import { replaceReportPart } from "@/components/chat/message-parts";
import { Suggestions } from "@/components/chat/suggestions";
import { AppHome } from "@/components/site/app-home";
import type { ClarifyChoice } from "@/components/parts/clarify";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { routing } from "@/i18n/routing";
import {
  type ChatFailure,
  chatFailureOf,
  contextStart,
  createChatTransport,
  isFailedSend,
} from "@/lib/chat-transport";
import type {
  ChatContext,
  ChatMessage,
  Intent,
  Report,
} from "@/lib/chat-types";
import { findDistrictInText, getDemoDistrict, isDemoDistrict } from "@/lib/demo-cases";
import { nearestDistrict } from "@/lib/district-geo";
import { detectEmergency } from "@/lib/emergency";
import {
  AGE_ASK_KIND,
  AGE_BANDS,
  ageAskOptions,
  ageChoiceFromText,
  saveAgeChoice,
  shouldAskAge,
  withoutAgeAsk,
} from "@/lib/reader";
import { setUserPosition } from "@/lib/user-position";
import { parseStarter } from "@/lib/starter";
import {
  lastThreadSave,
  loadThread,
  NEW_CHAT_EVENT,
  saveThread,
  subscribeThreadSaves,
  takePendingPrompt,
  takePromptFromHash,
  type Thread,
} from "@/lib/thread-store";

const noop = () => () => {};

/** False during server render and hydration, true afterwards. */
function useIsClient() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/** The last report in the thread, so "where is my case" can resolve it. */
function lastReportId(messages: ChatMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    for (const part of messages[i].parts) {
      if (part.type === "data-report") {
        return part.data.report_id;
      }
    }
  }
  return undefined;
}

type SessionState = {
  locale: string;
  context: ChatContext;
  messages: ChatMessage[];
};

/**
 * The transport and the values it reads at send time, so a language switch
 * applies to the next reply only and existing messages keep their language.
 */
function createSession(thread: Thread, locale: string) {
  const state: SessionState = {
    locale,
    context: thread.context,
    messages: thread.messages,
  };
  const transport = createChatTransport(() => {
    const reportId = lastReportId(state.messages);
    return {
      locale: routing.locales.find((item) => item === state.locale) ?? "th",
      threadId: thread.id,
      context: {
        ...state.context,
        ...(reportId ? { report_id: reportId } : {}),
      },
    };
  });
  return {
    transport,
    /** The thread as of the last render, for callbacks that must not change with every message. */
    messages: () => state.messages,
    update(next: Partial<SessionState>) {
      Object.assign(state, next);
    },
  };
}

/**
 * The thread lives in `sessionStorage`, which the server cannot read, so the
 * chat mounts only in the browser.
 */
export function Chat() {
  const isClient = useIsClient();
  if (!isClient) {
    return <ChatFrame />;
  }
  return <ClientChat />;
}

/** Starting over is the header's "new chat": it stores an empty thread, so this only restores the stored one. */
function ClientChat() {
  const [thread, setThread] = useState(loadThread);
  // "New chat" stores an empty thread and fires this event: load it, which re-keys (and so resets) the chat.
  useEffect(() => {
    const startOver = () => {
      // Drop ?start= and ?district= so the new chat does not reopen a task starter.
      window.history.replaceState(null, "", window.location.pathname);
      setUserPosition(null);
      setThread(loadThread());
    };
    window.addEventListener(NEW_CHAT_EVENT, startOver);
    return () => window.removeEventListener(NEW_CHAT_EVENT, startOver);
  }, []);
  return <ChatThread key={thread.id} initial={thread} />;
}

function ChatFrame({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      {children}
    </div>
  );
}

const FAILURE_COPY = {
  generic: "errorBody",
  rate_limited: "errorRateLimited",
  invalid: "errorInvalid",
  offline: "errorOffline",
} as const satisfies Record<ChatFailure, string>;

function ChatThread({ initial }: { initial: Thread }) {
  const t = useTranslations("chat");
  const locale = useLocale();
  const [input, setInputState] = useState("");
  // Read from callbacks, which may hold an older render's `input`.
  const inputRef = useRef("");
  const setInput = useCallback((value: string) => {
    inputRef.current = value;
    setInputState(value);
  }, []);
  // The text of the last send, put back in the box if the send fails.
  const lastSent = useRef("");
  // True while the newest user turn is a send that failed before any reply.
  const failedSend = useRef(false);
  // The failed turn's text, when it was put back in the box; otherwise null.
  const restored = useRef<string | null>(null);
  const [failure, setFailure] = useState<{ kind: ChatFailure; draftKept: boolean }>();
  // "unavailable" when this tab cannot store the thread: the chat goes on in memory.
  const persisted = useSyncExternalStore(
    subscribeThreadSaves,
    lastThreadSave,
    () => "saved" as const,
  );
  const [intent, setIntent] = useState<Intent>();
  // The home page opens `/ask?start=report|status|ask`. The chat mounts only in the browser, so the URL can be read here.
  const [starter] = useState(() =>
    parseStarter(new URLSearchParams(window.location.search).get("start")),
  );
  // A district page links to `/ask?start=…&district=<slug>`, so a new report need not ask for it.
  // A restored thread keeps its own context.
  const [context, setContext] = useState<ChatContext>(() => {
    const district = new URLSearchParams(window.location.search).get("district");
    return initial.messages.length === 0 && district && isDemoDistrict(district)
      ? { ...initial.context, district }
      : initial.context;
  });

  const [session] = useState(() =>
    createSession({ ...initial, context }, locale),
  );
  useEffect(() => {
    session.update({ locale, context });
  }, [session, locale, context]);

  const { messages, sendMessage, setMessages, status, stop, regenerate } =
    useChat<ChatMessage>({
      id: initial.id,
      messages: initial.messages,
      transport: session.transport,
      onData: (part) => {
        if (part.type === "data-intent") {
          setIntent(part.data.intent);
        }
      },
      // Server error text is never kept or shown: only the kind of failure.
      onError: (error) => {
        const sendFailed = isFailedSend(error);
        failedSend.current = sendFailed;
        // A send that got no reply goes back in the box, unless the user already typed something new.
        const draftKept = sendFailed && !inputRef.current.trim() && lastSent.current !== "";
        restored.current = draftKept ? lastSent.current : null;
        if (draftKept) {
          setInput(lastSent.current);
        }
        setFailure({ kind: chatFailureOf(error), draftKept });
      },
    });

  useEffect(() => {
    session.update({ messages });
    // A reply cut off by Stop or an error is still worth keeping. If this tab cannot store it, the
    // chat goes on in memory and says that a reload loses it (see `persisted`).
    saveThread({ id: initial.id, messages, context });
  }, [session, messages, context, initial.id]);

  const busy = status === "submitted" || status === "streaming";
  // A chat opened to report a problem or track a case is not asked the age question: only answers use it.
  const plainChat = starter !== "report" && starter !== "status";

  const send = useCallback(
    (typed: string, photo?: string) => {
      // Sensitive values are masked here, before the text reaches the thread, storage or the request.
      const text = redact(typed).text;
      // The age question is showing. A chip arrives here as its label, and a typed age ("65 ค่ะ") or a
      // typed decline ("ไม่บอก") counts as its choice: remember it, then answer the held question. Regenerating drops the age question
      // from the thread and sends the turn before it, now with the band (the transport reads it at send
      // time). Nothing is added to the thread, so a typed reply is neither sent nor stored.
      const ageAsk = ageAskOptions(session.messages().at(-1));
      // A photo is never an answer to the age question.
      const picked = photo ? undefined : ageAsk?.find((option) => option.label === text)?.value;
      const ageChoice = picked ?? (ageAsk && !photo ? ageChoiceFromText(text) : undefined);
      if (ageChoice) {
        if (!picked) {
          // The answer was typed: it has been read, so it leaves the box. A chip leaves a draft alone.
          setInput("");
        }
        saveAgeChoice(ageChoice);
        setIntent(undefined);
        setFailure(undefined);
        void regenerate();
        return;
      }
      setIntent(undefined);
      setFailure(undefined);
      setInput("");
      // Re-sending the restored text replaces the failed turn instead of repeating it. Any other text
      // keeps the failed turn, so the user's earlier words never end up nowhere.
      if (failedSend.current && restored.current !== null && text === restored.current) {
        setMessages((current) =>
          current.at(-1)?.role === "user" ? current.slice(0, -1) : current,
        );
      }
      failedSend.current = false;
      restored.current = null;
      lastSent.current = text;
      if (ageAsk) {
        // Typed something else past the age question: that is "prefer not to say". The question goes,
        // the held message stays, and both are answered together.
        // Unless another tab has answered meanwhile: that answer stands.
        if (shouldAskAge()) {
          saveAgeChoice("skip");
        }
        setMessages(withoutAgeAsk);
      } else if (
        session.messages().length === 0 &&
        plainChat &&
        // A document photo is read as it is: the age band does not change what it says.
        !photo &&
        shouldAskAge() &&
        // An emergency is never held back: it goes out at once, and the question waits for another day.
        !detectEmergency(text, locale === "en" ? "en" : "th")
      ) {
        // The reader's first question ever: hold it and ask their age band once, in the thread. No
        // request is made until they answer (handled at the top of this function).
        setMessages([
          { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] },
          {
            id: crypto.randomUUID(),
            role: "assistant",
            parts: [
              {
                type: "data-clarify",
                data: {
                  kind: AGE_ASK_KIND,
                  question: t("ageAsk.question"),
                  options: [...AGE_BANDS, "skip" as const].map((value) => ({
                    value,
                    label: t(`ageAsk.options.${value}`),
                  })),
                },
              },
            ],
          },
        ]);
        return;
      }
      // The photo rides in the message as a file part, in memory only: the thread store drops it, and
      // the transport sends it with this turn alone (lib/chat-transport.ts).
      void sendMessage(photo ? { text, files: [{ type: "file", mediaType: "image/jpeg", url: photo }] } : { text });
    },
    [sendMessage, setMessages, setInput, regenerate, session, plainChat, locale, t],
  );

  // A prompt handed over from the home page is sent once, on the tick after mount. Sending inside the
  // effect itself loses it in development: React Strict Mode tears every effect down once right after
  // mount, and useChat stops its chat on teardown, which cancels a send that has only just started.
  // The timer is cancelled by that teardown and set again by the re-run, so exactly one send happens.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      // Through this tab's storage, or in the URL fragment when the home page could not store it.
      const pending = takePendingPrompt() ?? takePromptFromHash();
      if (pending?.trim()) {
        send(pending.trim());
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [send]);

  function retry() {
    setIntent(undefined);
    setFailure(undefined);
    failedSend.current = false;
    restored.current = null;
    // The turn is sent again from the thread, so the copy in the box is no longer needed.
    if (inputRef.current === lastSent.current) {
      setInput("");
    }
    void regenerate();
  }

  function onClarify(choice: ClarifyChoice) {
    if (choice.district) {
      const district = choice.district;
      const next = { ...context, district };
      setContext(next);
      // The next request is sent before the effect above runs.
      session.update({ context: next });
    }
    send(choice.text);
  }

  // A block's location reply is sent as plain text. Coordinates never leave the browser: they are
  // resolved here to the nearest district centre (approximate) and only the district is sent and
  // set as the thread's district, so the answer is about that district and does not ask again.
  // A typed name that matches a known district does the same.
  function onShareLocation(input: { lat: number; lng: number } | { district: string }): void | "outside" {
    let slug: string | null = null;
    if ("district" in input) {
      slug = findDistrictInText(input.district);
      if (!slug) {
        send(input.district);
        return;
      }
    } else {
      const found = nearestDistrict(input.lat, input.lng);
      if (!found) return "outside";
      setUserPosition({ lat: input.lat, lng: input.lng });
      slug = found.slug;
    }
    const district = getDemoDistrict(slug, locale === "en" ? "en" : "th");
    const next = { ...context, district: slug };
    setContext(next);
    session.update({ context: next });
    const name = district?.name ?? slug;
    send(
      locale === "en"
        ? `${t("derived.locationNearby")} (${name} District)`
        : `${t("derived.locationNearby")} (เขต${name})`,
    );
  }

  function onReportSubmitted(messageId: string, report: Report, draftId: string) {
    setMessages((current) =>
      current.map((message) =>
        message.id === messageId
          ? replaceReportPart(message, draftId, report)
          : message,
      ),
    );
  }

  // A restored thread wins over the starter. Ask is the plain chat.
  const taskStarter =
    messages.length === 0 && (starter === "report" || starter === "status")
      ? starter
      : undefined;

  // Older messages stay on screen, but answers use only the last six turns: say where they begin.
  const windowStart = contextStart(messages, { streaming: status === "streaming" });

  const last = messages.at(-1);
  const waiting =
    status === "submitted" ||
    (status === "streaming" && last?.role === "assistant" && last.parts.length === 0);
  const readingPhoto = messages.findLast((message) => message.role === "user")?.parts.some((part) => part.type === "file") === true;

  const composerLabels = {
    input: t("inputLabel"),
    placeholder: taskStarter
      ? t(`starters.${taskStarter}.placeholder`)
      : messages.length > 0
        ? t("followUpPlaceholder")
        : t("placeholder"),
    placeholderWide:
      !taskStarter && messages.length === 0 ? t("placeholderWide") : undefined,
    send: t("send"),
    stop: t("stop"),
  };

  const storageWarning =
    persisted === "unavailable" ? (
      <p
        role="status"
        className="mx-auto flex w-full max-w-180 items-start gap-1.5 px-5 pb-2 text-[0.8125rem] text-warning"
      >
        <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t("storageUnavailable")}
      </p>
    ) : null;

  // No messages and no task starter: the app home (kit boards 01 and 07) is the empty state.
  if (messages.length === 0 && !taskStarter) {
    return (
      <ChatFrame>
        {storageWarning}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AppHome
            onAsk={send}
            chips={<Suggestions onSelect={send} disabled={busy} />}
            composer={
              <Composer
                bare
                value={input}
                onChange={setInput}
                onSubmit={send}
                onStop={() => void stop()}
                busy={busy}
                labels={composerLabels}
                photos
                extra={<ComposerVoice />}
              />
            }
          />
        </div>
      </ChatFrame>
    );
  }

  const title = messages.find((message) => message.role === "user")?.parts.find((part) => part.type === "text");

  return (
    <ChatFrame>
      {title?.type === "text" ? <ChatTitle>{title.text.slice(0, 120)}</ChatTitle> : null}
      {storageWarning}
      <ChatMessageList
        messages={messages}
        status={status}
        windowStart={windowStart}
        waitingLabel={waiting ? t(readingPhoto ? "waiting.document" : `waiting.${intent ?? "default"}`) : undefined}
        understoodLabel={waiting && intent ? t("derived.understood") : undefined}
        district={context.district}
        // After an error the alert below already offers Retry.
        onRetry={status === "error" ? undefined : retry}
        onClarify={onClarify}
        onAsk={send}
        onShareLocation={onShareLocation}
        onReportSubmitted={onReportSubmitted}
        empty={
          <div className="flex flex-col items-center gap-4 py-10 text-center">
            <h2 className="text-[2rem] leading-[1.15] font-normal lg:text-[2.5rem]">
              {taskStarter ? t(`starters.${taskStarter}.title`) : t("greetingTitle")}
            </h2>
            <p className="max-w-prose text-[1.1875rem] leading-normal text-muted-foreground">
              {taskStarter ? t(`starters.${taskStarter}.body`) : t("greetingBody")}
            </p>
            {taskStarter ? null : <Suggestions onSelect={send} disabled={busy} />}
          </div>
        }
      />

      {status === "error" && failure?.kind === "offline" ? (
        // C28: no connection. The block carries the retry; the failed text stays in the box as before.
        <div role="alert" className="mx-auto mb-2 w-[calc(100%-2rem)] max-w-180">
          <BlockActionsProvider value={{ interactive: true, retry }}>
            <BlockView block={{ kind: "offline", text: t(FAILURE_COPY.offline) }} />
          </BlockActionsProvider>
          {failure.draftKept ? <p className="mt-1 text-sm text-muted-foreground">{t("draftKept")}</p> : null}
        </div>
      ) : status === "error" ? (
        // Server error text is never shown: one sentence for the kind of failure, attached above the composer.
        <Alert className="mx-auto mb-2 w-[calc(100%-2rem)] max-w-180 rounded-[20px] border-foreground/8 bg-card px-4 py-3 shadow-sm *:[svg]:text-muted-foreground">
          <CircleAlertIcon />
          <AlertTitle className="font-semibold">
            {t(FAILURE_COPY[failure?.kind ?? "generic"])}
          </AlertTitle>
          {failure?.draftKept || failure?.kind !== "invalid" ? (
            <AlertDescription className="flex flex-wrap items-center gap-x-3">
              {failure?.draftKept ? <p className="mb-0!">{t("draftKept")}</p> : null}
              {/* Sending the same invalid message again cannot help; the user edits it instead. */}
              {failure?.kind === "invalid" ? null : (
                <Button
                  variant="link"
                  className="h-auto min-h-11 px-0 text-sm text-primary underline"
                  onClick={retry}
                >
                  {t("retry")}
                </Button>
              )}
            </AlertDescription>
          ) : null}
        </Alert>
      ) : null}

      <Composer
        value={input}
        onChange={setInput}
        onSubmit={send}
        onStop={() => void stop()}
        busy={busy}
        labels={composerLabels}
        autoFocus={taskStarter !== undefined}
        photos
        extra={<ComposerVoice />}
      />
    </ChatFrame>
  );
}

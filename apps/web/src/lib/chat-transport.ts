/** `useChat` transport: posts the body defined in docs/spec/03-api-data.md § Chat. */
import { DefaultChatTransport } from "ai";

import { API_URL } from "@/lib/api";
import type {
  ChatContext,
  ChatMessage,
  ChatRequestBody,
} from "@/lib/chat-types";
import { messagePhoto } from "@/lib/photo";
import { AGE_ASK_KIND, readerAgeBand } from "@/lib/reader";

export const MAX_TURNS = 6;
export const MAX_USER_MESSAGE_CHARS = 1000;

export type ChatRequestState = {
  locale: ChatRequestBody["locale"];
  threadId: string;
  context: ChatContext;
  /** Voice mode: the reply also carries signed `data-spoken` lines, streamed first. */
  voice?: boolean;
};

const CHOICE_MARKER = /\[asked the reader: ([^\]]+)\]\s*$/;

/**
 * How a choice-picker block (C20) travels in the assistant turn's text: its question and options in a
 * short marker after the answer, so the model sees what was asked and the server can tell that the
 * next message answers it (`parseChoiceMarker`).
 */
export function choiceMarker(question: string, options: string[]): string {
  const clean = (value: string) => value.replace(/[[\]|]/g, " ").replace(/\s+/g, " ").trim();
  return `[asked the reader: ${[question, ...options].map(clean).join(" | ")}]`;
}

/** The question and options of a choice marker at the end of `text`, else null. */
export function parseChoiceMarker(text: string): { question: string; options: string[] } | null {
  const match = CHOICE_MARKER.exec(text);
  if (!match) {
    return null;
  }
  const [question, ...options] = match[1].split(" | ").map((value) => value.trim());
  return question && options.length ? { question, options } : null;
}

/**
 * The text of one turn. An answer is its official text, then a blank line, then its general guidance
 * (`data-guidance`), so a guidance-only reply is still a turn and the model keeps its context. An
 * assistant turn that was only a question (`data-clarify`) is sent as that question, so the server can
 * read the user's next message as its answer. A turn that was only a report or a case status is sent
 * as a short marker, so the server sees that the flow ended there and reads the next message on its own.
 * A choice-picker block adds its question as a marker after the answer (`choiceMarker`).
 * A voice reply cut off before any written part is sent as the lines it had already spoken. A reply
 * that read a document photo starts with what the document is and its key fields, so later turns can
 * refer to it without the photo.
 */
export function messageText(message: ChatMessage): string {
  const text = [docSummary(message), message.parts.map((part) => (part.type === "text" ? part.text : "")).join("").trim()]
    .filter(Boolean)
    .join("\n\n");
  const guidance = message.parts
    .map((part) => (part.type === "data-guidance" ? part.data.text : ""))
    .join("")
    .trim();
  let picker = "";
  for (const part of message.parts) {
    if (part.type === "data-block" && part.data.kind === "choice-picker") {
      picker = choiceMarker(part.data.question, part.data.options);
    }
  }
  if (text || guidance || picker) {
    return [text, guidance, picker].filter(Boolean).join("\n\n");
  }
  for (const part of message.parts) {
    if (part.type === "data-clarify" && part.data.question) {
      // The chat's own age question is never a turn: no transport sends it, whatever follows it.
      if (part.data.kind === AGE_ASK_KIND) {
        return "";
      }
      return part.data.question;
    }
    if (part.type === "data-report") {
      return `[sample report ${part.data.report_id}: ${part.data.status}]`;
    }
    if (part.type === "data-case-status") {
      const ids = part.data.cases.map((item) => item.case_id).join(", ");
      return `[sample case status: ${ids}]`;
    }
  }
  // A voice reply cut off before its written answer: what was already spoken is the turn.
  return spokenText(message);
}

/** "[document: title; label: value; …]" for a reply with a doc-reader block (fields already redacted). */
function docSummary(message: ChatMessage): string {
  for (const part of message.parts) {
    if (part.type === "data-block" && part.data.kind === "doc-reader") {
      const fields = part.data.fields.map((field) => `${field.label}: ${field.value}`);
      return `[document: ${[part.data.question, ...fields].join("; ")}]`;
    }
  }
  return "";
}

/** The spoken lines of a voice reply, joined; empty when it has none. */
export function spokenText(message: ChatMessage): string {
  for (const part of message.parts) {
    if (part.type === "data-spoken") {
      return part.data.lines.map((line) => line.text.trim()).filter(Boolean).join(" ");
    }
  }
  return "";
}

/** A turn the request carries: a user or assistant message with some text. */
function isSentTurn(
  message: ChatMessage,
): message is ChatMessage & { role: "user" | "assistant" } {
  return (message.role === "user" || message.role === "assistant") && messageText(message) !== "";
}

/**
 * Index of the oldest message on screen that the next answer will use, so the thread can mark where
 * the six-turn window begins. The next request also carries the new question, so only `MAX_TURNS - 1`
 * of the turns already on screen go with it. A reply that is still streaming is left out, so the mark
 * does not move while it arrives. 0 when every message fits.
 */
export function contextStart(
  messages: ChatMessage[],
  { streaming = false }: { streaming?: boolean } = {},
): number {
  let end = messages.length;
  if (streaming && messages.at(-1)?.role === "assistant") {
    end -= 1;
  }
  let counted = 0;
  for (let index = end - 1; index >= 0; index--) {
    if (isSentTurn(messages[index])) {
      counted += 1;
      if (counted === MAX_TURNS - 1) {
        return index;
      }
    }
  }
  return 0;
}

/** Last six turns as text, newest last. Turns with no text are left out. */
export function buildChatRequestBody(
  messages: ChatMessage[],
  state: ChatRequestState,
): ChatRequestBody {
  const turns: ChatRequestBody["messages"] = [];
  for (const message of messages) {
    if (isSentTurn(message)) {
      turns.push({ role: message.role, text: messageText(message) });
    }
  }

  const recent = turns.slice(-MAX_TURNS);
  const newest = recent.at(-1);
  if (newest?.role === "user") {
    newest.text = newest.text.slice(0, MAX_USER_MESSAGE_CHARS);
    // A document photo goes with the turn it was attached to, once; earlier turns are text only.
    const last = messages.at(-1);
    const photo = last?.role === "user" ? messagePhoto(last.parts) : undefined;
    if (photo) {
      newest.image = photo;
    }
  }

  return {
    messages: recent,
    locale: state.locale,
    thread_id: state.threadId,
    context: state.context,
    ...(state.voice ? { voice: true } : {}),
  };
}

/**
 * Why a send failed, as far as the browser can tell. The daily limit is not
 * here: the server answers it as a normal assistant message.
 */
export type ChatFailure = "rate_limited" | "invalid" | "offline" | "generic";

/**
 * The request never produced a reply: the network failed or the server said
 * no. It carries the kind only, never the server's text.
 */
export class ChatRequestError extends Error {
  constructor(readonly kind: ChatFailure) {
    super(`Chat request failed: ${kind}`);
    this.name = "ChatRequestError";
  }
}

function failureForStatus(status: number): ChatFailure {
  if (status === 429) {
    return "rate_limited";
  }
  if (status === 400 || status === 422) {
    return "invalid";
  }
  return "generic";
}

/**
 * Wraps `fetch` for the transport so a failed request is named from its HTTP
 * status (or as offline, when the device says so) before the SDK reads the body. An abort passes
 * through untouched, so Stop is not reported as an error.
 */
export function guardedFetch(fetchImpl: typeof fetch = (...args) => fetch(...args)): typeof fetch {
  return async (input, init) => {
    let response: Response;
    try {
      response = await fetchImpl(input, init);
    } catch (error) {
      // fetch rejects with a TypeError for any network-level failure (CORS, DNS, a reset), not only
      // for a lost connection. Only a device that reports itself offline is called offline.
      if (error instanceof TypeError) {
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        throw new ChatRequestError(offline ? "offline" : "generic");
      }
      throw error;
    }
    if (!response.ok) {
      // The body is the server's text; it is dropped unread.
      void response.body?.cancel().catch(() => {});
      throw new ChatRequestError(failureForStatus(response.status));
    }
    return response;
  };
}

/** The kind of failure to tell the user about. A device that reports itself offline is offline. */
export function chatFailureOf(error: unknown): ChatFailure {
  if (error instanceof ChatRequestError && error.kind !== "generic") {
    return error.kind;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "offline";
  }
  return "generic";
}

/** True when the send itself failed, before any reply: the user's text goes back in the box. */
export function isFailedSend(error: unknown): boolean {
  return error instanceof ChatRequestError;
}

/**
 * `getState` is read at send time, so locale and context are always current. The reader's age band,
 * when this browser holds one, is added to the context here, so the chat and voice mode both send it.
 */
export function createChatTransport(
  getState: () => ChatRequestState,
  api = `${API_URL}/chat`,
) {
  return new DefaultChatTransport<ChatMessage>({
    api,
    fetch: guardedFetch(),
    prepareSendMessagesRequest: ({ messages }) => {
      const state = getState();
      const ageBand = readerAgeBand();
      return {
        body: buildChatRequestBody(
          messages,
          ageBand ? { ...state, context: { ...state.context, age_band: ageBand } } : state,
        ),
      };
    },
  });
}

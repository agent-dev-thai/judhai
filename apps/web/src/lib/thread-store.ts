/**
 * The chat thread lives in `sessionStorage` only: messages, the selected
 * district and the last report ID. Closing the tab ends the thread. Writes
 * report whether they reached storage, so the chat can say when a reload
 * would lose the thread (storage blocked or full).
 */
import { MAX_USER_MESSAGE_CHARS } from "@/lib/chat-transport";
import { redact } from "@/lib/redact";
import type { ChatContext, ChatMessage, Report } from "@/lib/chat-types";

const THREAD_KEY = "chat.thread.v1";
const PENDING_PROMPT_KEY = "chat.pending-prompt.v1";
const PROMPT_HASH_KEY = "prompt";

/** `unavailable`: storage is blocked or full; the data lives in memory only. */
export type StoreOutcome = "saved" | "unavailable";

export type Thread = {
  id: string;
  messages: ChatMessage[];
  context: ChatContext;
};

export function newThread(): Thread {
  return { id: crypto.randomUUID(), messages: [], context: {} };
}

export function loadThread(): Thread {
  try {
    const raw = window.sessionStorage.getItem(THREAD_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<Thread>;
      if (typeof stored.id === "string" && Array.isArray(stored.messages)) {
        return {
          id: stored.id,
          messages: stored.messages,
          context: stored.context ?? {},
        };
      }
    }
  } catch {
    // Storage blocked or unreadable: start a fresh thread.
  }
  return newThread();
}

// The outcome of the last thread save, as a tiny store the chat reads with useSyncExternalStore.
let lastSave: StoreOutcome = "saved";
const saveListeners = new Set<() => void>();

export function subscribeThreadSaves(listener: () => void): () => void {
  saveListeners.add(listener);
  return () => {
    saveListeners.delete(listener);
  };
}

export function lastThreadSave(): StoreOutcome {
  return lastSave;
}

/** The message without file parts: a document photo lives in memory only and is never stored. */
function withoutFiles(message: ChatMessage): ChatMessage {
  return message.parts.some((part) => part.type === "file")
    ? { ...message, parts: message.parts.filter((part) => part.type !== "file") }
    : message;
}

export function saveThread(thread: Thread): StoreOutcome {
  let outcome: StoreOutcome;
  try {
    window.sessionStorage.setItem(THREAD_KEY, JSON.stringify({ ...thread, messages: thread.messages.map(withoutFiles) }));
    outcome = "saved";
  } catch {
    // Storage blocked or full: the thread still works for this page view.
    outcome = "unavailable";
  }
  if (outcome !== lastSave) {
    lastSave = outcome;
    saveListeners.forEach((listener) => listener());
  }
  return outcome;
}

/**
 * A prompt typed on the home page, handed to the chat page. It goes through
 * `sessionStorage`, not the query string, so the text never reaches a server
 * log. When storage is unavailable the caller hands it over in the URL
 * fragment instead (`promptHandoffHash`).
 */
export function setPendingPrompt(text: string): StoreOutcome {
  try {
    window.sessionStorage.setItem(PENDING_PROMPT_KEY, redact(text).text);
    return "saved";
  } catch {
    return "unavailable";
  }
}

export function takePendingPrompt(): string | null {
  try {
    const text = window.sessionStorage.getItem(PENDING_PROMPT_KEY);
    if (text !== null) {
      window.sessionStorage.removeItem(PENDING_PROMPT_KEY);
    }
    return text;
  } catch {
    return null;
  }
}

/**
 * The fallback handoff: `#prompt=<text>`, capped at the message limit. A
 * fragment is never sent to the server, so the text stays out of request logs.
 */
export function promptHandoffHash(text: string): string {
  const params = new URLSearchParams({
    [PROMPT_HASH_KEY]: redact(text).text.slice(0, MAX_USER_MESSAGE_CHARS),
  });
  return `#${params.toString()}`;
}

/** Reads a prompt handed over in the fragment once, and removes it from the address bar. */
export function takePromptFromHash(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const text = params.get(PROMPT_HASH_KEY);
  if (text === null) {
    return null;
  }
  const { pathname, search } = window.location;
  // `null`, as the Next.js docs do: a state carrying Next's own `__NA` flag makes its patched
  // replaceState skip the router sync, and the router would later write the fragment back.
  window.history.replaceState(null, "", `${pathname}${search}`);
  return text.slice(0, MAX_USER_MESSAGE_CHARS);
}

/**
 * Replaces the draft `draftId` in the message with the submitted report, which has its own id. The typed
 * chat and voice mode both use it, so either one shows the submitted report afterwards.
 */
export function replaceReportPart(message: ChatMessage, draftId: string, report: Report): ChatMessage {
  if (!message.parts.some((part) => part.type === "data-report" && part.data.report_id === draftId)) {
    return message;
  }
  return {
    ...message,
    parts: message.parts.map((part) =>
      part.type === "data-report" && part.data.report_id === draftId ? { ...part, data: report } : part,
    ),
  };
}

/** Fired by the header's "new chat" after it stores an empty thread, so a chat that is already open starts over. */
export const NEW_CHAT_EVENT = "bkk:new-chat";

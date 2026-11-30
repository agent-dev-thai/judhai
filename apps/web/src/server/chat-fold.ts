/** Runs the chat pipeline in-process and folds its chunk stream into the final assistant message. */
import { readUIMessageStream, type InferUIMessageChunk } from "ai";

import type { ChatMessage } from "@/lib/chat-types";
import { chatStream, type ChatRequest } from "@/server/chat";

/**
 * A run that did not produce a complete reply: the pipeline reported an error, the request was aborted,
 * or the stream was empty. The message is fixed on purpose: provider errors can quote the prompt, which
 * holds the user's question, so no error text is carried over.
 */
export class ChatRunError extends Error {
  override name = "ChatRunError";
  constructor(reason: "pipeline_error" | "aborted" | "empty_stream") {
    super(`chat run failed: ${reason}`);
  }
}

/**
 * Folds a chunk stream into its final message; rejects with ChatRunError unless it ended cleanly. When
 * `abortSignal` fires it rejects at once with "aborted", even if a stage that does not take the signal
 * (the classifier, retrieval) is still waiting, so a hung model call never leaves the caller waiting.
 */
export async function foldChatStream(
  stream: ReadableStream<InferUIMessageChunk<ChatMessage>>,
  abortSignal?: AbortSignal,
): Promise<ChatMessage> {
  const fold = readFinal(stream, abortSignal);
  if (!abortSignal) return fold;
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new ChatRunError("aborted"));
    if (abortSignal.aborted) onAbort();
    else abortSignal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([fold, aborted]);
  } finally {
    abortSignal.removeEventListener("abort", onAbort);
    // The losing fold may still settle later; its outcome is no longer wanted.
    fold.catch(() => undefined);
  }
}

async function readFinal(
  stream: ReadableStream<InferUIMessageChunk<ChatMessage>>,
  abortSignal?: AbortSignal,
): Promise<ChatMessage> {
  let last: ChatMessage | undefined;
  let failed = false;
  for await (const message of readUIMessageStream<ChatMessage>({
    stream,
    onError: () => {
      failed = true;
    },
  })) {
    last = message;
  }
  // An abort usually ends the stream with an error part too; it is reported as what it is.
  if (abortSignal?.aborted) {
    throw new ChatRunError("aborted");
  }
  if (failed) {
    throw new ChatRunError("pipeline_error");
  }
  if (!last) {
    throw new ChatRunError("empty_stream");
  }
  return last;
}

export function runChat(body: ChatRequest, abortSignal?: AbortSignal): Promise<ChatMessage> {
  return foldChatStream(chatStream(body, abortSignal), abortSignal);
}

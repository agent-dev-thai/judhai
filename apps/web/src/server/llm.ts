/**
 * The three model operations the server needs, behind one small interface, so the
 * provider is a setting. `fake` makes no network calls: tests and demo mode.
 */
import { createHash } from "node:crypto";

import { createOpenAI } from "@ai-sdk/openai";
import { embed, generateText, Output, streamText } from "ai";
import type { z } from "zod";

import { config, type Provider } from "@/server/config";
import { tokenize } from "@/server/thai";

export type Role = "main" | "fast";
export type Turn = { role: "user" | "assistant"; content: string };

export type Llm = {
  name: Provider;
  /** One call that returns an object matching `schema`. With `image`, the model also sees that one picture. */
  object<T>(input: {
    role: Role;
    instructions: string;
    prompt: string;
    schema: z.ZodType<T>;
    maxOutputTokens?: number;
    image?: ImageInput;
    abortSignal?: AbortSignal;
  }): Promise<T>;
  /** Streamed answer text. */
  text(input: { role: Role; instructions: string; messages: Turn[]; maxOutputTokens?: number; abortSignal?: AbortSignal }): AsyncIterable<string>;
  /** One vector of length EMBEDDING_DIM. */
  embed(text: string): Promise<number[]>;
  /**
   * Live web search limited to the given domains (and their subdomains): the pages it found, best first.
   * Only the OpenAI provider has it; the caller fetches and reads each page itself.
   */
  searchWeb?(input: { query: string; allowedDomains: string[]; blockedDomains: string[]; abortSignal?: AbortSignal }): Promise<WebResult[]>;
};

export type WebResult = { url: string; title: string | null };

/** One picture for a vision call: base64 bytes (no `data:` prefix) and their media type. */
export type ImageInput = { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" };

const SEARCH_INSTRUCTIONS = `Search the web for the official Thai government pages that answer the user's question about a government service. Prefer the page of the agency that runs the service. Reply with one short sentence; the pages you found are what matters.`;

export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderError";
  }
}

/**
 * A provider error reduced to its type and HTTP status. The SDK's own errors carry the whole request
 * (`requestBodyValues`, the messages), which holds what the user typed, so they never leave this module.
 */
function safeProviderError(error: unknown): ProviderError {
  const name = error instanceof Error ? error.name : "unknown";
  const status = typeof (error as { statusCode?: unknown } | null)?.statusCode === "number" ? ` ${(error as { statusCode: number }).statusCode}` : "";
  return new ProviderError(`model request failed: ${name}${status}`);
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function realLlm(name: "openai" | "openrouter"): Llm {
  const settings = config();
  const apiKey = name === "openai" ? settings.openaiApiKey : settings.openrouterApiKey;
  if (!apiKey) {
    throw new ProviderError(`${name === "openai" ? "OPENAI_API_KEY" : "OPENROUTER_API_KEY"} is not set`);
  }
  const provider = createOpenAI({
    apiKey,
    baseURL: name === "openai" ? settings.openaiBaseUrl : "https://openrouter.ai/api/v1",
    name,
  });
  const model = (role: Role) => provider.chat(role === "main" ? settings.mainModel : settings.fastModel);
  const reasoning = (role: Role) => (role === "main" ? settings.mainReasoning : settings.fastReasoning);

  return {
    name,
    async object({ role, instructions, prompt, schema, maxOutputTokens = 2000, image, abortSignal }) {
      if (!image) {
        const { output } = await generateText({
          model: model(role),
          instructions,
          prompt,
          output: Output.object({ schema }),
          maxOutputTokens,
          abortSignal,
          reasoning: reasoning(role),
        });
        return output;
      }
      try {
        const { output } = await generateText({
          model: model(role),
          instructions,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                // High detail: small print (reference numbers, dates) must be legible.
                { type: "file", data: image.base64, mediaType: image.mediaType, providerOptions: { openai: { imageDetail: "high" } } },
              ],
            },
          ],
          output: Output.object({ schema }),
          maxOutputTokens,
          abortSignal,
          reasoning: reasoning(role),
        });
        return output;
      } catch (error) {
        // The SDK error carries the request, image included: only its type leaves this module.
        if (isAbort(error)) {
          throw error;
        }
        throw safeProviderError(error);
      }
    },
    async *text({ role, instructions, messages, maxOutputTokens = 2000, abortSignal }) {
      // `streamText` reports a failed request as an error part, which `textStream` drops, so a broken
      // reply would end like a finished one. Its default handler also prints the error, request
      // included, to the console. Capture the error here, keep it out of the logs, and throw it.
      let failure: ProviderError | undefined;
      const result = streamText({
        model: model(role),
        instructions,
        messages,
        maxOutputTokens,
        abortSignal,
        reasoning: reasoning(role),
        onError: ({ error }) => {
          if (!isAbort(error)) {
            failure ??= safeProviderError(error);
          }
        },
      });
      try {
        for await (const delta of result.textStream) {
          yield delta;
        }
      } catch (error) {
        if (isAbort(error)) {
          throw error;
        }
        throw failure ?? safeProviderError(error);
      }
      if (failure) {
        throw failure;
      }
    },
    ...(name === "openai"
      ? {
          async searchWeb({ query, allowedDomains, blockedDomains, abortSignal }: Parameters<NonNullable<Llm["searchWeb"]>>[0]) {
            try {
              const result = await generateText({
                // The Responses API: the chat completions endpoint has no domain filter.
                model: provider.responses(settings.fastModel),
                instructions: SEARCH_INSTRUCTIONS,
                prompt: query,
                tools: {
                  web_search: provider.tools.webSearch({
                    filters: { allowedDomains, ...(blockedDomains.length ? { blockedDomains } : {}) },
                    searchContextSize: "low",
                    userLocation: { type: "approximate", country: "TH", city: "Bangkok", timezone: "Asia/Bangkok" },
                  }),
                },
                toolChoice: { type: "tool", toolName: "web_search" },
                maxOutputTokens: 800,
                abortSignal,
                reasoning: reasoning("fast"),
              });
              const found: WebResult[] = [];
              const seen = new Set<string>();
              const add = (url: string, title: string | null) => {
                if (!seen.has(url)) {
                  seen.add(url);
                  found.push({ url, title });
                }
              };
              // Pages the answer cited first, then everything else the search returned.
              for (const source of result.sources) {
                if (source.sourceType === "url") {
                  add(source.url, source.title ?? null);
                }
              }
              for (const step of result.steps) {
                for (const toolResult of step.toolResults) {
                  const output = toolResult.output as { sources?: Array<{ type: string; url?: string }> } | undefined;
                  for (const source of output?.sources ?? []) {
                    if (source.type === "url" && source.url) {
                      add(source.url, null);
                    }
                  }
                }
              }
              return found;
            } catch (error) {
              if (isAbort(error)) {
                throw error;
              }
              throw safeProviderError(error);
            }
          },
        }
      : {}),
    async embed(text) {
      // OpenAI's text-embedding-3 models can be cut to EMBEDDING_DIM; other models have a fixed size.
      const dimensions = name === "openai" ? settings.embeddingDim : undefined;
      const { embedding } = await embed({ model: provider.embedding(settings.embeddingModel), value: text, dimensions });
      if (embedding.length !== settings.embeddingDim) {
        throw new ProviderError(`embedding has ${embedding.length} dimensions, the index expects ${settings.embeddingDim}`);
      }
      return embedding;
    },
  };
}

/** Hashed bag-of-words vector: texts that share words land close together. Deterministic. */
export function fakeEmbedding(text: string, dim: number): number[] {
  const vector = new Array<number>(dim).fill(0);
  const tokens = tokenize(text.toLowerCase());
  for (const token of tokens.length ? tokens : [text]) {
    const digest = createHash("sha256").update(token, "utf8").digest();
    for (let k = 0; k < 8; k += 2) {
      vector[digest.readUInt16BE(k) % dim] += digest[8 + k] % 2 ? 1 : -1;
    }
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

function fakeLlm(): Llm {
  return {
    name: "fake",
    object() {
      return Promise.reject(new ProviderError("the fake provider has no structured output"));
    },
    // The answer module quotes the best source itself in demo mode and never calls this.
    async *text() {},
    embed(text) {
      return Promise.resolve(fakeEmbedding(text, config().embeddingDim));
    },
  };
}

export function getLlm(): Llm {
  const { provider } = config();
  if (provider === "fake") {
    return fakeLlm();
  }
  if (provider === "openai" || provider === "openrouter") {
    return realLlm(provider);
  }
  throw new ProviderError(`Unknown LLM_PROVIDER: ${String(provider)} (use openai, openrouter or fake)`);
}

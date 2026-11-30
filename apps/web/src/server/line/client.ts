import type { LineMessage } from "./types";

const BASE = "https://api.line.me/v2/bot";
/** LINE allows 5–60 s. The animation stops by itself when the reply arrives, so the longest is safe. */
const LOADING_SECONDS = 60;
/** A hung LINE call ends here (as status 0) instead of running until the function is killed. */
export const LINE_API_TIMEOUT_MS = 8_000;

export type LineResult = { ok: true } | { ok: false; status: number };

export interface LineClient {
  reply(replyToken: string, messages: LineMessage[]): Promise<LineResult>;
  startLoading(userId: string): Promise<void>;
  validateReply(messages: LineMessage[]): Promise<LineResult & { detail?: unknown }>;
}

export function createLineClient(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  o: { timeoutMs?: number } = {},
): LineClient {
  const timeoutMs = o.timeoutMs ?? LINE_API_TIMEOUT_MS;
  async function post(path: string, body: unknown): Promise<Response | null> {
    try {
      return await fetchImpl(`${BASE}${path}`, {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch {
      return null;
    }
  }

  return {
    async reply(replyToken, messages) {
      const res = await post("/message/reply", { replyToken, messages });
      if (!res) return { ok: false, status: 0 };
      return res.ok ? { ok: true } : { ok: false, status: res.status };
    },

    async startLoading(userId) {
      await post("/chat/loading/start", { chatId: userId, loadingSeconds: LOADING_SECONDS });
    },

    async validateReply(messages) {
      const res = await post("/message/validate/reply", { messages });
      if (!res) return { ok: false, status: 0 };
      if (res.ok) return { ok: true };
      const detail: unknown = await res.json().catch(() => undefined);
      return { ok: false, status: res.status, detail };
    },
  };
}

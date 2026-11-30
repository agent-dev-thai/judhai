/**
 * In-memory request limits for the voice routes, like `allowRequest` in chat.ts. Best effort on
 * serverless hosts, where each instance counts separately; nothing is persisted.
 */

/** A sliding one-minute window per key: true while the key has made fewer than `perMinute` requests. */
export function perMinute(limit: number): (key: string, now?: number) => boolean {
  const hits = new Map<string, number[]>();
  return (key, now = Date.now()) => {
    const recent = (hits.get(key) ?? []).filter((time) => now - time < 60_000);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

/** The caller's address, as the chat route reads it. */
export function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

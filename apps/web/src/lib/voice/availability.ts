/**
 * Whether voice mode can run on this deployment (GET /api/voice/session): a real model provider, an
 * way to listen (`stt`: OpenAI realtime or Paxa batch) and a signing key for speech. `concurrency` is how many speak requests the
 * player may run at once (the server's `PAXA_CONCURRENCY` with Paxa, 2 with OpenAI). Asked once per
 * page load; an answer that says "available" is kept, a failure is asked again next time.
 */
import { useEffect, useState } from "react";

import { API_URL } from "@/lib/api";

export type SttName = "openai" | "paxa";
export type VoiceAvailability = { available: boolean; concurrency: number; stt: SttName };

const UNAVAILABLE: VoiceAvailability = { available: false, concurrency: 1, stt: "openai" };

let cached: Promise<VoiceAvailability> | null = null;

/** For tests. */
export function resetVoiceAvailability() {
  cached = null;
}

export function fetchVoiceAvailability(): Promise<VoiceAvailability> {
  if (!cached) {
    const request: Promise<VoiceAvailability> = fetch(`${API_URL}/voice/session`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return UNAVAILABLE;
        const body = (await response.json()) as Partial<VoiceAvailability>;
        const concurrency = Number.isInteger(body.concurrency) && body.concurrency! >= 1 ? body.concurrency! : 1;
        return { available: body.available === true, concurrency, stt: (body.stt === "paxa" ? "paxa" : "openai") as SttName };
      })
      .catch(() => UNAVAILABLE);
    cached = request;
    void request.then((result) => {
      if (!result.available && cached === request) cached = null;
    });
  }
  return cached;
}

/** Undefined until known. */
export function useVoiceAvailability(enabled = true): VoiceAvailability | undefined {
  const [availability, setAvailability] = useState<VoiceAvailability>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchVoiceAvailability().then((result) => {
      if (live) setAvailability(result);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return availability;
}

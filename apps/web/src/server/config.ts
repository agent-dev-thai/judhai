/**
 * Server settings, read from the environment at call time. In development the
 * repo-root `.env` is loaded by next.config.ts; on a host they are set there.
 */
import { PAXA_DEFAULT_VOICE } from "@/server/speech/voices";

export type Provider = "openai" | "openrouter" | "fake";
/** Which service turns speech into text in voice mode. */
export type SttProvider = "openai" | "paxa";
/** Which service reads answers aloud. `auto`: Paxa when allowed, OpenAI as the fallback. */
export type TtsProvider = "auto" | "paxa" | "openai";

function number(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(parsed) ? parsed : fallback;
}

/** A whole number of at least 1; anything else (empty, 0, negative, a fraction, text) is the fallback. */
function count(value: string | undefined, fallback: number): number {
  const trimmed = (value ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const parsed = Number(trimmed);
  return parsed >= 1 ? parsed : fallback;
}

const REASONING = ["provider-default", "none", "minimal", "low", "medium", "high"] as const;
export type Reasoning = (typeof REASONING)[number];

function reasoning(value: string | undefined, fallback: Reasoning): Reasoning {
  return (REASONING as readonly string[]).includes(value ?? "") ? (value as Reasoning) : fallback;
}

export function config() {
  const env = process.env;
  const provider = (env.LLM_PROVIDER ?? "fake") as Provider;
  return {
    provider,
    openaiApiKey: env.OPENAI_API_KEY ?? "",
    openaiBaseUrl: env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
    openrouterApiKey: env.OPENROUTER_API_KEY ?? "",
    mainModel: env.LLM_MODEL_ID ?? "",
    fastModel: env.LLM_FAST_MODEL_ID ?? "",
    /**
     * Reasoning effort for the fast model (intent). `none` by default with OpenAI: routing needs no
     * reasoning, and it cuts the classifier's time by about a third. `provider-default` leaves it to the
     * provider, the default on OpenRouter, whose models differ in what they accept.
     */
    fastReasoning: reasoning(env.LLM_FAST_REASONING, provider === "openai" ? "none" : "provider-default"),
    /** Reasoning effort for the answer model. The provider's default unless set (none, low, medium, high). */
    mainReasoning: reasoning(env.LLM_MAIN_REASONING, "provider-default"),
    embeddingModel: env.EMBEDDING_MODEL_ID ?? "",
    embeddingDim: number(env.EMBEDDING_DIM, 1024),
    databaseUrl: env.DATABASE_URL ?? "postgresql://bkk:bkk@localhost:5433/bkk",
    staleDays: number(env.STALE_DAYS, 30),
    similarityThreshold: number(env.SIMILARITY_THRESHOLD, 0.35),
    hybridSearch: env.HYBRID_SEARCH !== "false",
    intentMinConfidence: number(env.INTENT_MIN_CONFIDENCE, 0.6),
    rateLimitPerMin: number(env.RATE_LIMIT_PER_MIN, 20),
    /** Chat requests answered per day across all visitors. 0 means no cap (local development). */
    dailyChatLimit: number(env.DAILY_CHAT_LIMIT, 0),
    /** When the index cannot answer: let the model give labelled general guidance (true) or show "not found" (false). */
    generalAnswers: env.GENERAL_ANSWERS !== "off",
    /**
     * When the index has nothing for a question: search official domains live, read the pages found and
     * answer from them with citations (decision 20). Needs the OpenAI provider. `off` turns it off.
     */
    liveBrowse: env.LIVE_BROWSE !== "off",
    /**
     * Live weather, PM2.5 and TMD warning blocks (C15–C17), fetched from Open-Meteo and data.tmd.go.th.
     * On by default with a real provider, off with the fake one so tests and demos never touch the network.
     */
    liveData: env.LIVE_DATA ? env.LIVE_DATA !== "off" : provider !== "fake",
    /** Paxa Labs text-to-speech. Empty means spoken answers use OpenAI. */
    paxaApiKey: env.PAXA_API_KEY ?? "",
    /** Paxa's free plan is for evaluation only: its audio may reach visitors only on a paid plan (`on`). */
    paxaPublicOutput: env.PAXA_PUBLIC_OUTPUT === "on",
    /**
     * Speak requests Paxa may serve at once for one visitor. The free plan allows 1; set 2 once the
     * Paxa Starter plan is bought. A second request on the free plan is refused (429) and the answer
     * switches to the OpenAI voice.
     */
    paxaConcurrency: count(env.PAXA_CONCURRENCY, 1),
    /**
     * Listening in voice mode. `openai` (default): live realtime transcription straight from the browser.
     * `paxa`: the browser records each turn and our server forwards it to Paxa's batch STT (audio passes
     * through our server, never stored or logged). Needs `PAXA_API_KEY` and `PAXA_PUBLIC_OUTPUT=on`.
     */
    sttProvider: (env.STT_PROVIDER === "paxa" ? "paxa" : "openai") as SttProvider,
    /**
     * Spoken answers. `auto` (default): Paxa when its key is set and output is public, else OpenAI, with
     * OpenAI as the fallback if Paxa fails. `paxa` or `openai`: only that service, never the other.
     */
    ttsProvider: (env.TTS_PROVIDER === "paxa" || env.TTS_PROVIDER === "openai" ? env.TTS_PROVIDER : "auto") as TtsProvider,
    /** Paxa voice id for spoken answers. */
    ttsVoice: env.TTS_VOICE || PAXA_DEFAULT_VOICE,
    /** HMAC key for spoken lines, so /api/voice/speak only speaks text this server wrote. */
    // Trimmed: a pasted value often ends in a newline, and whitespace alone is not a secret.
    voiceSigningSecret: (env.VOICE_SIGNING_SECRET ?? "").trim(),
    /** AES-256 key (base64, 32 bytes) for saved profiles. Empty = the profile routes answer 503. `openssl rand -base64 32` */
    profileEncKey: (env.PROFILE_ENC_KEY ?? "").trim(),
    /** LINE Official Account chat front door. */
    line: {
      channelSecret: (env.LINE_CHANNEL_SECRET ?? "").trim(),
      accessToken: (env.LINE_CHANNEL_ACCESS_TOKEN ?? "").trim(),
      /** LINE answers per day, separate from the web cap. 0 means no cap. */
      dailyLimit: number(env.DAILY_LINE_LIMIT, 0),
      /** `on` exposes the dev-only Flex card gallery. */
      devGallery: env.LINE_DEV_GALLERY === "on",
    },
  };
}

/** True when both LINE secrets are set, so the webhook can verify and reply. */
export function lineConfigured(): boolean {
  const { channelSecret, accessToken } = config().line;
  return channelSecret !== "" && accessToken !== "";
}

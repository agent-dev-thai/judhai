/**
 * The voices answers are spoken in, shared by the speak route (`tts.ts`) and the script that makes the
 * bundled phrase clips (`scripts/build-voice-phrases.ts`), so a fixed phrase sounds like the answer
 * around it. No imports: the script runs this file directly with Node.
 */
export const PCM_SAMPLE_RATE = 24_000;

export const PAXA_TTS_URL = "https://api.paxalabs.com/v1/tts";
export const PAXA_MODEL = "paxa-tts-flash-v2";
/** The Paxa voice when `TTS_VOICE` is not set. */
export const PAXA_DEFAULT_VOICE = "baitoey";

export const OPENAI_TTS_MODEL = "gpt-4o-mini-tts";
/** A female OpenAI voice, matching the female Paxa voice and the ค่ะ the spoken answers end with. */
export const OPENAI_VOICE = "nova";
export const OPENAI_INSTRUCTIONS = "Speak Thai clearly and warmly, at a calm pace, for an older listener.";

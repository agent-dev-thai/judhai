# Voice Mode and Visual Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A streaming talk-and-listen voice mode for older Thai users, plus the america.gov-style restyle of the chat, ready for the 2026-11-30 demo.

**Architecture:** Browser streams mic audio to OpenAI realtime transcription over WebRTC with a short-lived secret minted by our server. The final transcript goes through the existing `/api/chat` pipeline with `voice: true`, which streams a signed `data-spoken` part (server-written provenance lines plus model-written spoken sentences, one per line) before the written answer. Each spoken line is sent to `/api/voice/speak`, which streams 16-bit PCM from Paxa (OpenAI fallback) into a Web Audio scheduler.

**Tech Stack:** Next.js 16, React 19, AI SDK 7 (`transcribe`, `generateSpeech`), `@ai-sdk/openai`, Paxa REST (`fetch`), Web Audio, WebRTC, next-intl, stock shadcn, Vitest, CDP browser tests.

**Spec:** `docs/superpowers/specs/2026-11-26-voice-mode-and-visual-pass-design.md`

## Global Constraints

- No new runtime dependency. Paxa via `fetch` to `https://api.paxalabs.com/v1/tts` (and `/v1/stt` only in the bake-off).
- Keys stay server-side. The browser only ever receives an OpenAI client secret with a short TTL.
- Never log audio, transcripts, spoken text, or questions. Provider errors go through safe-error mapping like `src/server/llm.ts`.
- The model never names a source, agency, date or official status in spoken text; the server writes those lines from validated `data-answer`.
- Spoken answers are Thai, end with ค่ะ, one sentence per line. Voice mode hidden on `/en` and when `LLM_PROVIDER=fake`.
- One fixed voice per answer; a Paxa failure switches the whole answer to the OpenAI voice.
- `/api/voice/speak` speaks only server-signed text (HMAC, short expiry, max 400 chars per line).
- One voice question counts once against `DAILY_CHAT_LIMIT` (at `/api/chat`). `/api/voice/session`: 10/min per client, 200/day.
- Paxa audio may be public only when `PAXA_PUBLIC_OUTPUT=on`; otherwise production speaks with OpenAI TTS. Bundled phrase audio is generated with OpenAI until then.
- Targets: mic 96 px, secondary voice buttons ≥ 56 px, everything else ≥ 44 px. Voice text ≥ 20 px. Reduced motion respected. Contrast tests stay green.
- Stock shadcn, existing palette tokens, Thai/English catalog parity.
- Preserve every contract from the stabilization work (chat viewport sole scroller, starters, provenance and numbered citations, report flows and marker turns, async states and failed-send recovery, confirm-clear, LocalDate, welcome notice).
- Other sessions commit to `main` in this checkout; stage by explicit path only. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- iPhone Safari: first answer audio must play (AudioContext unlocked in the start tap) and the mic must work after audio playback.
- An answer that ends as guidance or not-found must never have been spoken as official.
- Barge-in mid-answer: playback stops, pending speak requests and the chat stream abort, listening starts, and no stale audio plays later.
- "พูดใหม่" during the countdown aborts the speculative chat request and nothing from it is spoken or saved.
- Paxa 429/503 mid-answer: the remaining lines and the already-requested ones all come from one voice (switch the whole answer).

---

### Task 1: Speech server — providers, `/api/voice/session`, `/api/voice/speak`

**Files:**
- Create: `apps/web/src/server/speech/tts.ts` (`TextToSpeech`, `paxaTts`, `openaiTts`, `pickTts()`)
- Create: `apps/web/src/server/speech/stt-session.ts` (`createTranscriptionSecret(locale)`)
- Create: `apps/web/src/server/speech/sign.ts` (`signSpoken(text): string`, `verifySpoken(text, sig): boolean`)
- Create: `apps/web/src/app/api/voice/session/route.ts`, `apps/web/src/app/api/voice/speak/route.ts`
- Modify: `apps/web/src/server/config.ts` (`paxaApiKey`, `paxaPublicOutput`, `ttsVoice`, `voiceSigningSecret`), `.env.example`, `apps/web/e2e/fake-app.ts` (pin new env)
- Test: `apps/web/tests/server/voice.test.ts`

**Interfaces:**
- Produces: `signSpoken(text: string): string` (HMAC-SHA256 over `text` + expiry, base64url, expiry 10 min); `verifySpoken(text: string, sig: string): boolean`.
- Produces: `POST /api/voice/session` → `{ secret: string, expires_at: number, model: string }` or `{ error: "rate_limited" | "unavailable" | "disabled" }`.
- Produces: `POST /api/voice/speak` body `{ text: string, sig: string, speed?: number, voice?: "openai" }` (the optional `voice: "openai"` hint forces the OpenAI voice so an answer that already switched keeps one voice) → `200 audio/pcm;rate=24000` streamed (16-bit LE mono), header `x-voice: paxa|openai`; `400 invalid`, `403 bad_signature`, `429 rate_limited`, `503 unavailable`.

- [ ] Write failing server tests: signature round-trip, tamper and expiry rejected; speak rejects unsigned/oversized text; speak streams Paxa PCM (stub `fetch` to Paxa returning chunked bytes) with `stream: true, format: "pcm", sample_rate: 24000, model: "paxa-tts-flash-v2", voice, speed, language: "th"`; Paxa 429/502/503 falls back to OpenAI (`generateSpeech` with `openai.speech("gpt-4o-mini-tts")`, PCM) and sets `x-voice: openai`; `PAXA_PUBLIC_OUTPUT` off → OpenAI; session route returns a secret from a stubbed OpenAI client-secret call with a transcription session config (Thai, server VAD) and is rate-limited; disabled when provider is fake; nothing in console output contains the text.
- [ ] Run and confirm RED.
- [ ] Implement. Verify against the installed AI SDK types for `generateSpeech`/`openai.speech` and the current OpenAI client-secret request shape (read the installed `openai` provider and the docs; do not guess field names).
- [ ] Manual check with the real keys from `.env` (local only): mint a secret and open a realtime transcription session from a Node script to confirm the model name accepted in realtime mode; stream one Paxa PCM sentence and record time to first byte. Put the numbers in the report.
- [ ] Run `pnpm test:server`, `pnpm test`, typecheck, lint; commit.

### Task 2: `data-spoken` — voice mode in the answer pipeline

**Files:**
- Modify: `apps/web/src/lib/chat-types.ts` (`SpokenData`, `ChatDataParts.spoken`), `apps/web/src/server/chat.ts` (request `voice?: boolean`), `apps/web/src/server/answer.ts`, `apps/web/src/lib/chat-transport.ts` (send `voice`)
- Create: `apps/web/src/server/spoken.ts` (templates and Thai spoken date/number helpers)
- Test: `apps/web/tests/server/api.test.ts`, `apps/web/src/server/spoken.test.ts`

**Interfaces:**
- Consumes: `signSpoken` from Task 1.
- Produces: `type SpokenLine = { text: string; sig: string; kind: "opening" | "body" | "closing" }`; `type SpokenData = { lines: SpokenLine[]; general: boolean; done: boolean }`, streamed as one `data-spoken` part with a fixed id that grows line by line, emitted before any `text-*` part when `voice: true`.
- Produces: `spokenThaiDate(iso: string): string` (e.g. "25 พฤศจิกายน 2569"), `spokenDigits(s: string): string`.

- [ ] Write failing tests: no `data-spoken` without `voice`; with `voice` and no retrieval hit, the first line is the fixed guidance opening; spoken body lines stream before written text; the model's spoken section (prompted first, one sentence per line, ended by a consumed delimiter) never reaches written text and vice versa; closing line built from validated citations (agency + spoken date) or the guidance closing when `general: true`; not-found, refusal, help, report and status replies use templates; every line has a valid signature; spoken text never contains URLs or `[n]`; written answer unchanged for non-voice requests (all existing tests green).
- [ ] RED, implement, GREEN. Keep `GENERAL:` handling intact; the spoken delimiter is handled by the same streaming splitter.
- [ ] Full suite, typecheck, lint; commit.

### Task 3: Client audio engine — realtime listening and PCM playback

**Files:**
- Create: `apps/web/src/lib/voice/realtime-stt.ts` (`startListening(opts): ListeningSession`)
- Create: `apps/web/src/lib/voice/pcm-player.ts` (`createPcmPlayer(ctx): PcmPlayer`)
- Create: `apps/web/src/lib/voice/phrases.ts` (`playPhrase(name)` for bundled clips)
- Test: `*.test.ts` beside each, with fake `RTCPeerConnection`, `MediaStream`, `AudioContext`, `fetch`

**Interfaces:**
- Produces: `ListeningSession = { stop(): void; cancel(): void; onPartial(cb: (text: string) => void); onFinal(cb: (text: string) => void); onError(cb: (kind: "permission" | "no_speech" | "network" | "unavailable") => void); level(): number }`. Uses `/api/voice/session`, WebRTC to OpenAI with the secret, data-channel transcription events; ends on server VAD end of speech, `stop()`, or 60 s; `no_speech` after 8 s without speech.
- Produces: `PcmPlayer = { enqueue(line: SpokenLine, speed: number): void; stop(): void; onIdle(cb): void; onLineStart(cb: (line) => void) }` — fetches `/api/voice/speak` per line in order (≤ 2 in flight; 1 if `x-ratelimit` says so), decodes Int16 PCM to Float32 `AudioBuffer`s, schedules gaplessly, `stop()` aborts fetches and silences immediately; a line whose response says `x-voice: openai` switches all later lines to request OpenAI (`voice=openai` hint) so the answer keeps one voice.
- Produces: `unlockAudio(): Promise<AudioContext>` for the first tap.

- [ ] Failing unit tests for: event mapping, stop/cancel, timeouts, permission denied; PCM decode correctness, gapless scheduling times, in-flight cap, stop aborts and nothing plays after, voice switch persists for the rest of the answer.
- [ ] RED, implement, GREEN; full suite; commit.

### Task 4: Voice mode screen

**Files:**
- Create: `apps/web/src/app/[locale]/voice/page.tsx`, `apps/web/src/components/voice/voice-mode.tsx`, `apps/web/src/components/voice/voice-machine.ts` (pure reducer)
- Modify: home hero and chat header (entry button), `messages/th.json`, `messages/en.json`
- Test: `voice-machine.test.ts`, `voice-mode.test.tsx`, `apps/web/e2e/voice-mode.test.ts` (stubbed `/api/voice/*` and realtime)

**Interfaces:**
- Consumes: Tasks 1–3. Shares the tab thread with the typed chat (`thread-store`), sends `voice: true`.
- States per spec: intro (first use) → idle → listening → heard (1.5 s countdown, speculative `/api/chat` already running; "พูดใหม่" aborts) → thinking (cached filler after 1.5 s of silence) → speaking (captions line by line) → idle; error states with spoken + shown sentence and one action. Barge-in from speaking. Speed 0.7–1.1 (default 0.85) in local storage. Replay last answer. "ดูคำตอบเต็ม" opens the chat at that answer.

- [ ] Failing reducer tests for every transition including barge-in and countdown cancel; component tests for labels, targets, single polite live region, keyboard (Space/Enter/Escape), hidden on `/en` and fake provider.
- [ ] Browser tests at 390×844 and 1440×900: full turn with stubs, barge-in, countdown cancel, reduced motion, no document overflow.
- [ ] RED, implement, GREEN; full suite including e2e; commit.

### Task 5: Visual pass of the chat and answer parts

**Files:**
- Modify: `apps/web/src/components/chat/chat.tsx`, `prompt.tsx`, `message-parts.tsx`, `apps/web/src/components/parts/answer-meta.tsx`, `answer-text.tsx`, `report-split.tsx`, `case-status.tsx`, `apps/web/src/components/site/header.tsx`, `demo-badge.tsx`, `apps/web/src/lib/chat-transport.ts` (`contextStart` off-by-one)
- Test: existing component tests + `apps/web/e2e/chat-layout.test.ts`, `shell-layout.test.ts`, `provenance.test.ts`

- [ ] Failing tests for: no bordered card around the thread; user message neutral pill (secondary tokens) and assistant without bubble; guidance rendered as normal text with one muted label line above and one below, no warning fill; composer white with visible border, mic button inside (puts text in the box for review via `/api/voice/session` single-utterance mode), round send; error card neutral above the composer; header ≤ 2 rows at 390 px; report card title not wrapping beside badges; agency labels not squeezed; `contextStart` counts `MAX_TURNS - 1` and ignores a streaming reply.
- [ ] RED, implement with stock shadcn and existing tokens, GREEN; contrast tests green; all three layout e2e files green; commit.

### Task 6: Bundled phrases, privacy copy, report by voice

**Files:**
- Create: `apps/web/scripts/build-voice-phrases.ts` (generates `public/voice/{name}.pcm` or `.mp3` via OpenAI, or Paxa when `PAXA_PUBLIC_OUTPUT=on`), `apps/web/public/voice/*`
- Modify: privacy page and welcome notice copy (both catalogs), `voice-mode.tsx` (report confirmation), `apps/web/src/server/report.ts` (spoken templates already from Task 2)
- Test: phrase manifest test, privacy copy tests, voice report e2e

- [ ] Phrases: start tone (synthesised in code), "กำลังฟังค่ะ", "รอสักครู่นะคะ", "ไม่ได้ยินเสียงค่ะ ลองแตะแล้วพูดใหม่นะคะ", permission, offline, rate limited, unavailable. Script is idempotent and records provider + voice in a manifest.
- [ ] Privacy: in voice mode the voice goes to OpenAI to become text; answers are read aloud by Paxa (or OpenAI) from our answer text; nothing stored; AI voice label on the voice screen.
- [ ] Report by voice: district question answered by voice; submit only via the large "ส่ง" button after the spoken confirmation. (First to cut after the fallback and Android check; see spec.)
- [ ] Tests RED → GREEN; full suite; commit.

### Task 7: Integration, real-device check, deploy prep

**Files:**
- Modify: `docs/spec/02-ux.md`, `docs/spec/07-frontend-reference.md`, `docs/DEPLOY.md` (new env vars)

- [ ] Full suite: `pnpm test`, `pnpm test:server`, `pnpm test:e2e`, typecheck, lint, build.
- [ ] Real Chrome (desktop) end to end with real keys locally: measured end-of-speech → first audio; barge-in; report by voice.
- [ ] iPhone Safari check by the user (instructions written for them) — first audio plays, mic after playback works.
- [ ] Docs and DEPLOY env list: `PAXA_API_KEY`, `PAXA_PUBLIC_OUTPUT`, `VOICE_SIGNING_SECRET`, `TTS_VOICE`.
- [ ] Commit; final review follows.

## Parallel research (not a plan task)

Bake-off of OpenAI vs Paxa in both directions, run by a research agent in the scratchpad with scripts outside the repo; produces clips, transcripts and latency tables, presented to the user as a private listening page. Its outcome may change `TTS_VOICE` and the STT provider; it does not block Tasks 1–5.
